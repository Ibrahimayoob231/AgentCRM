"""Admin area: team members, company settings and the audit log."""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from .audit import record
from .deps import admin_only, get_ctx
from .models import AuditLog, Contact, Organization, Task, User
from .schemas import OrgPatch, UserIn, UserPatch
from .security import hash_password
from .tools import Ctx

router = APIRouter(prefix="/api")


def _user(u: User, contacts: int = 0):
    return dict(id=u.id, name=u.name, email=u.email, role=u.role, active=u.active, last_login=u.last_login,
                contacts=contacts, pending_password=u.must_change_password)


def _org(o: Organization):
    return dict(name=o.name, monthly_target=o.monthly_target)


@router.get("/team/members")
def members(ctx: Ctx = Depends(get_ctx)):
    """Names only: used for owner pickers and report filters. Sales reps only see themselves."""
    q = select(User).where(User.org_id == ctx.org, User.active.is_(True)).order_by(User.name)
    if ctx.user.role == "sales":
        q = q.where(User.id == ctx.uid)
    return [dict(id=u.id, name=u.name, role=u.role) for u in ctx.db.scalars(q)]


@router.get("/team")
def team(ctx: Ctx = Depends(admin_only)):
    counts = dict(ctx.db.execute(select(Contact.owner_id, func.count()).where(Contact.org_id == ctx.org)
                                 .group_by(Contact.owner_id)).all())
    rows = ctx.db.scalars(select(User).where(User.org_id == ctx.org).order_by(User.active.desc(), User.name))
    return [_user(u, counts.get(u.id, 0)) for u in rows]


@router.post("/team", status_code=201)
def add_member(b: UserIn, ctx: Ctx = Depends(admin_only)):
    u = User(org_id=ctx.org, name=b.name, email=b.email.lower(), role=b.role,
             password_hash=hash_password(b.password), must_change_password=True)
    ctx.db.add(u)
    record(ctx.db, ctx.user, "user.created", f"{u.email} as {u.role}")
    try:
        ctx.db.commit()
    except IntegrityError:
        ctx.db.rollback()
        raise HTTPException(409, "An account with this email already exists")
    return _user(u)


@router.patch("/team/{uid}")
def update_member(uid: int, b: UserPatch, ctx: Ctx = Depends(admin_only)):
    # Lock the company row so two admins can't demote each other at the same moment.
    ctx.db.scalar(select(Organization.id).where(Organization.id == ctx.org).with_for_update())
    u = ctx.db.scalar(select(User).where(User.id == uid, User.org_id == ctx.org))
    if not u:
        raise HTTPException(404, "User not found")
    if uid == ctx.uid and (b.active is False or (b.role and b.role != "admin") or b.password):
        raise HTTPException(400, "You can't deactivate, demote or reset yourself here. Use Settings to change your password.")
    losing_admin = u.role == "admin" and u.active and (b.active is False or (b.role and b.role != "admin"))
    if losing_admin and ctx.db.scalar(select(func.count()).select_from(User).where(
            User.org_id == ctx.org, User.role == "admin", User.active.is_(True))) <= 1:
        raise HTTPException(400, "A company needs at least one active admin")
    changes = []
    if b.name:
        u.name = b.name
    if b.role and b.role != u.role:
        changes.append(f"role {u.role} → {b.role}")
        u.role = b.role
    if b.active is not None and b.active != u.active:
        changes.append("reactivated" if b.active else "deactivated")
        u.active = b.active
        u.token_version += 1
    if b.password:
        u.password_hash = hash_password(b.password)
        u.must_change_password = True
        u.token_version += 1
        changes.append("password reset")
    record(ctx.db, ctx.user, "user.updated", f"{u.email}: {', '.join(changes) or 'name'}")
    ctx.db.commit()
    return _user(u)


@router.post("/team/{uid}/transfer/{to}")
def transfer(uid: int, to: int, ctx: Ctx = Depends(admin_only)):
    """Hand one person's customers and open tasks to a colleague (for example when someone leaves)."""
    src = ctx.db.scalar(select(User).where(User.id == uid, User.org_id == ctx.org))
    dst = ctx.db.scalar(select(User).where(User.id == to, User.org_id == ctx.org, User.active.is_(True)))
    if not src or not dst:
        raise HTTPException(404, "User not found")
    contacts = ctx.db.query(Contact).filter(Contact.org_id == ctx.org, Contact.owner_id == uid).update({"owner_id": to})
    ctx.db.query(Task).filter(Task.org_id == ctx.org, Task.owner_id == uid, Task.done.is_(False)).update({"owner_id": to})
    record(ctx.db, ctx.user, "user.transfer", f"{contacts} contacts: {src.email} → {dst.email}")
    ctx.db.commit()
    return {"contacts": contacts}


@router.get("/org")
def get_org(ctx: Ctx = Depends(get_ctx)):
    return _org(ctx.db.get(Organization, ctx.org))


@router.patch("/org")
def patch_org(b: OrgPatch, ctx: Ctx = Depends(admin_only)):
    o = ctx.db.get(Organization, ctx.org)
    if b.name:
        o.name = b.name
    if b.monthly_target is not None:
        o.monthly_target = b.monthly_target
    record(ctx.db, ctx.user, "company.updated", f"{o.name}, monthly target {o.monthly_target:,.0f}")
    ctx.db.commit()
    return _org(o)


@router.get("/audit")
def audit_log(limit: int = 100, ctx: Ctx = Depends(admin_only)):
    rows = ctx.db.scalars(select(AuditLog).where(AuditLog.org_id == ctx.org).order_by(AuditLog.id.desc())
                          .limit(max(1, min(limit, 500))))
    return [dict(id=a.id, user=a.user_name, action=a.action, detail=a.detail, created=a.created) for a in rows]
