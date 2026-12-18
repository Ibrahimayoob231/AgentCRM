import csv
import io
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import EmailStr, TypeAdapter, ValidationError
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError

from . import scoring, tools
from .audit import record
from .deps import get_ctx, managers
from .models import STAGES, Action, Activity, Company, Contact, Deal, Email, Order, Task, Ticket, User, utcnow
from .schemas import ActivityIn, ContactIn, ContactPatch, DealIn, DealPatch, ImportIn, StageIn, TaskIn, TaskPatch
from .tools import Ctx, like

router = APIRouter(prefix="/api")
_email = TypeAdapter(EmailStr)


# ------------------------------------------------------------------ helpers
def company_id_for(ctx: Ctx, name: str, region: str = "") -> int | None:
    name = (name or "").strip()
    if not name:
        return None
    c = ctx.db.scalar(select(Company).where(Company.org_id == ctx.org, func.lower(Company.name) == name.lower()))
    if not c:
        c = Company(org_id=ctx.org, name=name, region=region)
        ctx.db.add(c)
        ctx.db.flush()
    elif region and not c.region:
        c.region = region
    return c.id


def owner_for(ctx: Ctx, owner_id: int | None) -> int:
    """Sales reps always own what they create; admins and managers may assign it to a colleague."""
    if owner_id is None or ctx.user.role == "sales":
        return ctx.uid
    if not ctx.db.scalar(select(User.id).where(User.id == owner_id, User.org_id == ctx.org, User.active.is_(True))):
        raise HTTPException(404, "Owner not found")
    return owner_id


def own(ctx: Ctx, model, rid: int, label: str):
    row = ctx.db.scalar(select(model).where(model.id == rid, *ctx.mine(model)))
    if not row:
        raise HTTPException(404, f"{label} not found")
    return row


def contact_row(c: Contact, company: str | None, s: dict | None):
    return dict(id=c.id, name=c.name, title=c.title, email=c.email, phone=c.phone, source=c.source, company=company,
                company_id=c.company_id, owner_id=c.owner_id, created=c.created, score=s["score"] if s else 0, band=s["band"] if s else "Cold",
                open_value=s["open_value"] if s else 0, days_silent=s["days_silent"] if s else None)


def _commit_unique(ctx: Ctx, msg: str):
    try:
        ctx.db.commit()
    except IntegrityError:
        ctx.db.rollback()
        raise HTTPException(409, msg)


# ------------------------------------------------------------------ dashboard
@router.get("/dashboard")
def dashboard(ctx: Ctx = Depends(get_ctx)):
    db, uid = ctx.db, ctx.uid
    p = tools.pipeline_summary(ctx)
    st = p["stages"]
    n_contacts = db.scalar(select(func.count()).select_from(Contact).where(*ctx.mine(Contact)))
    recent = db.execute(select(Activity, Contact.name).join(Contact, Contact.id == Activity.contact_id)
                        .where(*ctx.mine(Activity)).order_by(Activity.created.desc()).limit(8)).all()
    won, lost = st["Won"]["deals"], st["Lost"]["deals"]
    return dict(
        pipeline=p, hot=tools.top_leads(ctx, 5), stale=len(tools.stale_deals(ctx, 7, 100000)),
        pending=db.scalar(select(func.count()).select_from(Action).where(Action.user_id == uid, Action.status == "pending")),
        contacts=n_contacts,
        tasks=db.scalar(select(func.count()).select_from(Task).where(*ctx.mine(Task), Task.done.is_(False))),
        open_value=sum(st[s]["value"] for s in STAGES if s not in ("Won", "Lost")),
        won_value=st["Won"]["value"], win_rate=round(100 * won / (won + lost)) if won + lost else None,
        recent=[dict(type=a.type, note=a.note, created=a.created, contact=n, contact_id=a.contact_id) for a, n in recent])


# ------------------------------------------------------------------ contacts
@router.get("/contacts")
def list_contacts(q: str = "", sort: str = "name", limit: int = 100, offset: int = 0, ctx: Ctx = Depends(get_ctx)):
    limit, offset = max(1, min(limit, 500)), max(0, offset)
    base = select(Contact, Company.name).outerjoin(Company, Company.id == Contact.company_id).where(*ctx.mine(Contact))
    if q.strip():
        p = like(q.strip())
        base = base.where(Contact.name.ilike(p, escape="\\") | Company.name.ilike(p, escape="\\") | Contact.email.ilike(p, escape="\\"))
    total = ctx.db.scalar(select(func.count()).select_from(base.subquery()))
    if sort == "score":
        rows = ctx.db.execute(base).all()
        sc = scoring.score_many(ctx, [c.id for c, _ in rows])
        rows.sort(key=lambda r: -sc[r[0].id]["score"])
        rows = rows[offset:offset + limit]
    else:
        rows = ctx.db.execute(base.order_by(Contact.name, Contact.id).limit(limit).offset(offset)).all()
        sc = scoring.score_many(ctx, [c.id for c, _ in rows])
    return dict(total=total, items=[contact_row(c, co, sc.get(c.id)) for c, co in rows])


@router.post("/contacts", status_code=201)
def create_contact(b: ContactIn, ctx: Ctx = Depends(get_ctx)):
    c = Contact(org_id=ctx.org, owner_id=owner_for(ctx, b.owner_id), name=b.name, email=b.email.lower(), title=b.title.strip(),
                phone=b.phone.strip(), source=b.source, company_id=company_id_for(ctx, b.company, b.region))
    ctx.db.add(c)
    _commit_unique(ctx, "A contact with this email already exists in your company")
    return dict(id=c.id)


# These two must be declared before /contacts/{cid}
@router.get("/contacts/export.csv")
def export_contacts(ctx: Ctx = Depends(get_ctx)):
    rows = ctx.db.execute(select(Contact, Company.name).outerjoin(Company, Company.id == Contact.company_id)
                          .where(*ctx.mine(Contact)).order_by(Contact.name)).all()
    sc = scoring.score_many(ctx)
    record(ctx.db, ctx.user, "contacts.exported", f"{len(rows)} contacts")
    ctx.db.commit()
    safe = lambda v: "'" + v if isinstance(v, str) and v[:1] in "=+-@\t\r" else v  # block spreadsheet formula injection
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow(["name", "email", "title", "company", "source", "phone", "score"])
    for c, co in rows:
        w.writerow([safe(c.name), safe(c.email), safe(c.title), safe(co or ""), c.source, safe(c.phone), sc[c.id]["score"]])
    return Response(out.getvalue(), media_type="text/csv", headers={"Content-Disposition": 'attachment; filename="agentcrm-contacts.csv"'})


@router.post("/contacts/import")
def import_contacts(b: ImportIn, ctx: Ctx = Depends(get_ctx)):
    reader = csv.DictReader(io.StringIO(b.csv_text.lstrip("\ufeff")))
    if not reader.fieldnames or "email" not in [f.strip().lower() for f in reader.fieldnames] or "name" not in [f.strip().lower() for f in reader.fieldnames]:
        raise HTTPException(400, "The CSV needs a header row with at least: name, email (optional: title, company, source, phone)")
    have = set(ctx.db.scalars(select(Contact.email).where(Contact.org_id == ctx.org)))
    created, dupes, bad = 0, 0, []
    for i, raw in enumerate(reader, start=2):
        if i > 5001:
            bad.append(dict(row=i, reason="Stopped at 5,000 rows per import"))
            break
        r = {(k or "").strip().lower(): (v or "").strip() for k, v in raw.items()}
        name = r.get("name", "")
        try:
            email = str(_email.validate_python(r.get("email", ""))).lower()
        except ValidationError:
            bad.append(dict(row=i, reason=f"Invalid email '{r.get('email', '')}'"))
            continue
        if not name:
            bad.append(dict(row=i, reason="Missing name"))
            continue
        if email in have:
            dupes += 1
            continue
        src = r.get("source", "").title()
        ctx.db.add(Contact(org_id=ctx.org, owner_id=ctx.uid, name=name[:160], email=email, title=r.get("title", "")[:120], phone=r.get("phone", "")[:40],
                           source=src if src in ("Referral", "Inbound", "Event", "Outbound") else "Inbound",
                           company_id=company_id_for(ctx, r.get("company", "")[:160])))
        have.add(email)
        created += 1
    record(ctx.db, ctx.user, "contacts.imported", f"{created} contacts")
    try:
        ctx.db.commit()
    except IntegrityError:
        ctx.db.rollback()
        raise HTTPException(409, "Some contacts were added by someone else during the import. Please import again.")
    return dict(created=created, duplicates=dupes, invalid=bad[:25])


@router.get("/contacts/{cid}")
def get_contact(cid: int, ctx: Ctx = Depends(get_ctx)):
    try:
        d = tools.get_contact(ctx, cid)
    except tools.ToolError:
        raise HTTPException(404, "Contact not found")
    db = ctx.db
    d["contact"]["owner_id"] = db.get(Contact, cid).owner_id
    d["tasks"] = [dict(id=t.id, title=t.title, due=t.due, done=t.done, by_agent=t.by_agent) for t in
                  db.scalars(select(Task).where(Task.contact_id == cid, *ctx.mine(Task)).order_by(Task.done, Task.due))]
    d["emails"] = [dict(subject=e.subject, body=e.body, status=e.status, created=e.created) for e in
                   db.scalars(select(Email).where(Email.contact_id == cid, *ctx.mine(Email)).order_by(Email.created.desc()).limit(5))]
    d["activities"] = [dict(id=a.id, type=a.type, note=a.note, created=a.created) for a in
                       db.scalars(select(Activity).where(Activity.contact_id == cid, *ctx.mine(Activity)).order_by(Activity.created.desc()).limit(15))]
    d["orders"] = [dict(id=o.id, number=o.number, total=o.total, status=o.status, order_date=o.order_date) for o in
                   db.scalars(select(Order).where(Order.contact_id == cid, *ctx.mine(Order)).order_by(Order.order_date.desc()).limit(10))]
    d["tickets"] = [dict(id=t.id, number=t.number, subject=t.subject, status=t.status, priority=t.priority) for t in
                    db.scalars(select(Ticket).where(Ticket.contact_id == cid, *ctx.mine(Ticket)).order_by(Ticket.created.desc()).limit(10))]
    return d


@router.patch("/contacts/{cid}")
def patch_contact(cid: int, b: ContactPatch, ctx: Ctx = Depends(get_ctx)):
    c = own(ctx, Contact, cid, "Contact")
    data = b.model_dump(exclude_unset=True)
    if "company" in data:
        c.company_id = company_id_for(ctx, data.pop("company") or "")
    new_owner = data.pop("owner_id", None)
    if new_owner is not None:
        if ctx.user.role == "sales":
            raise HTTPException(403, "Only an admin or manager can reassign a contact")
        c.owner_id = owner_for(ctx, new_owner)
    if data.get("email"):
        data["email"] = data["email"].lower()
    for k, v in data.items():
        if v is not None:
            setattr(c, k, v.strip() if isinstance(v, str) else v)
    _commit_unique(ctx, "A contact with this email already exists in your company")
    return dict(id=c.id)


@router.delete("/contacts/{cid}", status_code=204)
def delete_contact(cid: int, ctx: Ctx = Depends(get_ctx)):
    c = own(ctx, Contact, cid, "Contact")
    if ctx.db.scalar(select(func.count()).select_from(Order).where(Order.contact_id == cid, Order.status != "Draft")):
        raise HTTPException(409, "This contact has order history, which must be kept for your sales records")
    record(ctx.db, ctx.user, "contact.deleted", f"{c.name} <{c.email}>")
    ctx.db.execute(delete(Contact).where(Contact.id == cid, Contact.org_id == ctx.org))  # children go with it (ON DELETE CASCADE)
    ctx.db.commit()


@router.post("/contacts/{cid}/activities", status_code=201)
def add_activity(cid: int, b: ActivityIn, ctx: Ctx = Depends(get_ctx)):
    own(ctx, Contact, cid, "Contact")
    a = Activity(org_id=ctx.org, contact_id=cid, type=b.type, note=b.note.strip())
    ctx.db.add(a)
    ctx.db.commit()
    return dict(id=a.id)


@router.get("/companies")
def companies(ctx: Ctx = Depends(get_ctx)):
    return [dict(id=c.id, name=c.name, industry=c.industry, region=c.region, size=c.size)
            for c in ctx.db.scalars(select(Company).where(Company.org_id == ctx.org).order_by(Company.name))]


# ------------------------------------------------------------------ deals
@router.get("/deals")
def list_deals(ctx: Ctx = Depends(get_ctx)):
    last = (select(Activity.contact_id, func.max(Activity.created).label("t")).where(*ctx.mine(Activity))
            .group_by(Activity.contact_id).subquery())
    rows = ctx.db.execute(select(Deal, Contact.name, last.c.t).join(Contact, Contact.id == Deal.contact_id)
                          .outerjoin(last, last.c.contact_id == Contact.id).where(*ctx.mine(Deal))
                          .order_by(Deal.value.desc(), Deal.id)).all()
    now = datetime.now(timezone.utc)
    out = []
    for d, cname, t in rows:
        t = t.replace(tzinfo=timezone.utc) if t is not None and t.tzinfo is None else t
        out.append(dict(id=d.id, name=d.name, value=d.value, stage=d.stage, contact_id=d.contact_id, contact=cname,
                        updated=d.updated, days_silent=(now - t).days if t else None))
    return out


@router.post("/deals", status_code=201)
def create_deal(b: DealIn, ctx: Ctx = Depends(get_ctx)):
    own(ctx, Contact, b.contact_id, "Contact")
    d = Deal(org_id=ctx.org, contact_id=b.contact_id, name=b.name, value=b.value, stage=b.stage)
    ctx.db.add(d)
    ctx.db.commit()
    return dict(id=d.id)


@router.patch("/deals/{did}")
def patch_deal(did: int, b: DealPatch, ctx: Ctx = Depends(get_ctx)):
    d = own(ctx, Deal, did, "Deal")
    for k, v in b.model_dump(exclude_unset=True).items():
        if v is not None:
            setattr(d, k, v.strip() if isinstance(v, str) else v)
    d.updated = utcnow()
    ctx.db.commit()
    return dict(id=d.id, stage=d.stage)


@router.patch("/deals/{did}/stage")
def move_deal(did: int, b: StageIn, ctx: Ctx = Depends(get_ctx)):
    d = own(ctx, Deal, did, "Deal")
    d.stage, d.updated = b.stage, utcnow()
    ctx.db.commit()
    return dict(deal_id=d.id, stage=d.stage)


@router.delete("/deals/{did}", status_code=204)
def delete_deal(did: int, ctx: Ctx = Depends(get_ctx)):
    d = own(ctx, Deal, did, "Deal")
    record(ctx.db, ctx.user, "deal.deleted", d.name)
    ctx.db.execute(delete(Deal).where(Deal.id == did, Deal.org_id == ctx.org))
    ctx.db.commit()


# ------------------------------------------------------------------ tasks
@router.get("/tasks")
def list_tasks(ctx: Ctx = Depends(get_ctx)):
    rows = ctx.db.execute(select(Task, Contact.name).outerjoin(Contact, Contact.id == Task.contact_id).where(*ctx.mine(Task))
                          .order_by(Task.done, Task.due).limit(200)).all()
    return [dict(id=t.id, title=t.title, due=t.due, done=t.done, by_agent=t.by_agent, contact_id=t.contact_id, contact=n) for t, n in rows]


@router.post("/tasks", status_code=201)
def create_task(b: TaskIn, ctx: Ctx = Depends(get_ctx)):
    if b.contact_id is not None:
        own(ctx, Contact, b.contact_id, "Contact")
    t = Task(org_id=ctx.org, owner_id=ctx.uid, contact_id=b.contact_id, title=b.title, due=utcnow() + timedelta(days=b.due_in_days))
    ctx.db.add(t)
    ctx.db.commit()
    return dict(id=t.id)


@router.patch("/tasks/{tid}")
def patch_task(tid: int, b: TaskPatch, ctx: Ctx = Depends(get_ctx)):
    t = own(ctx, Task, tid, "Task")
    if b.done is not None:
        t.done = b.done
    if b.title:
        t.title = b.title.strip()
    ctx.db.commit()
    return dict(id=t.id, done=t.done)


@router.post("/tasks/{tid}/done")
def task_done(tid: int, ctx: Ctx = Depends(get_ctx)):
    t = own(ctx, Task, tid, "Task")
    t.done = True
    ctx.db.commit()
    return dict(ok=True)


@router.delete("/tasks/{tid}", status_code=204)
def delete_task(tid: int, ctx: Ctx = Depends(get_ctx)):
    own(ctx, Task, tid, "Task")
    ctx.db.execute(delete(Task).where(Task.id == tid, Task.org_id == ctx.org))
    ctx.db.commit()
