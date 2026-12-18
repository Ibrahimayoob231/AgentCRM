from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from . import agent, emailer
from .audit import record
from .config import settings
from .database import engine, get_db
from .deps import get_ctx, managers, signed_in
from .models import Organization, User, utcnow
from .schemas import Login, PasswordChange, Register
from .security import COOKIE, hash_password, make_token, throttle, verify_password
from .seed import seed_sample
from .tools import Ctx

router = APIRouter(prefix="/api")


def _set_cookie(resp: Response, u: User):
    resp.set_cookie(COOKIE, make_token(u.id, u.token_version), max_age=settings.token_hours * 3600, httponly=True,
                    samesite="lax", secure=settings.cookie_secure, path="/")


def me_dict(db: Session, u: User):
    org = db.get(Organization, u.org_id)
    return dict(id=u.id, name=u.name, email=u.email, role=u.role, must_change_password=u.must_change_password,
                company=org.name)


@router.get("/health")
def health():
    return {"ok": True}


@router.get("/config")
def public_config():
    """What the login screen needs before anyone is signed in."""
    return dict(signup_enabled=settings.allow_signup, agent_mode=agent.mode())


@router.post("/auth/register", status_code=201)
def register(body: Register, resp: Response, db: Session = Depends(get_db)):
    """Creates a new company workspace; the person signing up becomes its admin."""
    if not settings.allow_signup:
        raise HTTPException(403, "Sign-up is disabled on this server")
    email = body.email.lower()
    if db.scalar(select(User.id).where(User.email == email)):
        raise HTTPException(409, "An account with this email already exists")
    org = Organization(name=body.company_name.strip() or f"{body.name}'s company")
    db.add(org)
    db.flush()
    u = User(org_id=org.id, email=email, name=body.name, role="admin",
             password_hash=hash_password(body.password), last_login=utcnow())
    db.add(u)
    try:
        db.flush()
        record(db, u, "company.created", org.name)
        db.commit()
    except IntegrityError:  # two sign-ups racing on the same email
        db.rollback()
        raise HTTPException(409, "An account with this email already exists")
    if body.sample_data:
        seed_sample(db, u)
    _set_cookie(resp, u)
    return me_dict(db, u)


@router.post("/auth/login")
def login(body: Login, request: Request, resp: Response, db: Session = Depends(get_db)):
    email = body.email.strip().lower()
    key = f"{request.client.host if request.client else '?'}|{email}"
    if throttle.blocked(key):
        raise HTTPException(429, "Too many failed attempts. Wait 15 minutes and try again.")
    u = db.scalar(select(User).where(User.email == email))
    ok = verify_password(body.password, u.password_hash if u else None)
    if not u or not ok or not u.active:
        throttle.fail(key)
        raise HTTPException(401, "Email or password is incorrect")
    throttle.clear(key)
    u.last_login = utcnow()
    record(db, u, "auth.login")
    db.commit()
    _set_cookie(resp, u)
    return me_dict(db, u)


@router.post("/auth/logout")
def logout(resp: Response):
    resp.delete_cookie(COOKIE, path="/")
    return {"ok": True}


@router.get("/auth/me")
def me(user: User = Depends(signed_in), db: Session = Depends(get_db)):
    return me_dict(db, user)


@router.post("/auth/password")
def change_password(body: PasswordChange, resp: Response, user: User = Depends(signed_in), db: Session = Depends(get_db)):
    key = f"pw|{user.id}"
    if throttle.blocked(key):
        raise HTTPException(429, "Too many failed attempts. Wait 15 minutes and try again.")
    if not verify_password(body.current_password, user.password_hash):
        throttle.fail(key)
        raise HTTPException(400, "Current password is incorrect")
    if body.new_password == body.current_password:
        raise HTTPException(400, "The new password must be different")
    user.password_hash = hash_password(body.new_password)
    user.must_change_password = False
    user.token_version += 1  # signs out every other session
    record(db, user, "auth.password_changed")
    db.commit()
    throttle.clear(key)
    _set_cookie(resp, user)
    return me_dict(db, user)


# ---- connections: what this server is wired to (never returns secrets)
@router.get("/integrations")
def integrations(ctx: Ctx = Depends(get_ctx)):
    llm = agent.mode() == "llm"
    return dict(
        database=dict(engine={"postgresql": "PostgreSQL", "sqlite": "SQLite"}.get(engine.dialect.name, engine.dialect.name),
                      hint="Set DATABASE_URL to switch to PostgreSQL." if settings.is_sqlite else "Connected through DATABASE_URL."),
        llm=dict(connected=llm, model=settings.anthropic_model if llm else None,
                 hint="Set ANTHROPIC_API_KEY to turn on the Claude agent."),
        email=dict(configured=emailer.configured(), host=settings.smtp_host or None, sender=settings.smtp_from or None,
                   hint="Set SMTP_HOST, SMTP_USER, SMTP_PASSWORD and SMTP_FROM to send real email."),
        signup_enabled=settings.allow_signup,
    )


@router.post("/integrations/test-email")
def test_email(ctx: Ctx = Depends(managers)):
    if not emailer.configured():
        raise HTTPException(400, "SMTP is not configured on the server")
    u = ctx.user
    try:
        emailer.deliver(u.email, "AgentCRM test email", "SMTP is working. Approved emails from AgentCRM will be delivered like this one.",
                        u.name, u.email)
    except emailer.EmailError as e:
        raise HTTPException(502, str(e))
    return {"sent_to": u.email}


@router.post("/sample-data")
def load_sample(ctx: Ctx = Depends(managers)):
    n = seed_sample(ctx.db, ctx.user)
    if not n:
        raise HTTPException(409, "Sample data only loads into an empty workspace")
    return {"contacts": n}
