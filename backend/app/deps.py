from fastapi import Depends, HTTPException, Request
from sqlalchemy.orm import Session

from .database import get_db
from .models import User
from .security import COOKIE, read_token
from .tools import Ctx

SAFE = {"GET", "HEAD", "OPTIONS"}


def signed_in(request: Request, db: Session = Depends(get_db)) -> User:
    token, via_cookie = request.cookies.get(COOKIE), True
    auth = request.headers.get("authorization", "")
    if auth.lower().startswith("bearer "):
        token, via_cookie = auth[7:].strip(), False
    claims = read_token(token) if token else None
    user = db.get(User, claims[0]) if claims else None
    if not user or not user.active or user.token_version != claims[1]:
        raise HTTPException(401, "Not signed in")
    # Cookie sessions: state-changing requests must carry a custom header. Cross-site forms can't set one.
    if via_cookie and request.method not in SAFE and request.headers.get("x-requested-with") != "agentcrm":
        raise HTTPException(403, "Missing X-Requested-With header")
    return user


def current_user(user: User = Depends(signed_in)) -> User:
    if user.must_change_password:  # enforced here, not just in the UI
        raise HTTPException(403, "Change your temporary password first")
    return user


def get_ctx(user: User = Depends(current_user), db: Session = Depends(get_db)) -> Ctx:
    return Ctx(db=db, user=user)


def require(*roles: str):
    def check(ctx: Ctx = Depends(get_ctx)) -> Ctx:
        if ctx.user.role not in roles:
            raise HTTPException(403, "Your role doesn't allow this")
        return ctx
    return check


admin_only = require("admin")
managers = require("admin", "manager")
