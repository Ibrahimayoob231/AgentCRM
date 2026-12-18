"""Password hashing (argon2), session tokens (JWT in an httpOnly cookie) and login throttling."""
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError

from .config import settings

COOKIE = "agentcrm_session"
_ph = PasswordHasher()
# Verified against when the email is unknown, so response time doesn't reveal which emails exist.
_DUMMY = _ph.hash("not-a-real-password")


def hash_password(pw: str) -> str:
    return _ph.hash(pw)


def verify_password(pw: str, hashed: str | None) -> bool:
    try:
        return _ph.verify(hashed or _DUMMY, pw) and hashed is not None
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False


def make_token(user_id: int, version: int = 0) -> str:
    now = datetime.now(timezone.utc)
    return jwt.encode({"sub": str(user_id), "ver": version, "iat": now, "exp": now + timedelta(hours=settings.token_hours)},
                      settings.secret_key, algorithm="HS256")


def read_token(token: str) -> tuple[int, int] | None:
    """(user_id, token_version). The version lets a password change or deactivation end existing sessions."""
    try:
        data = jwt.decode(token, settings.secret_key, algorithms=["HS256"])
        return int(data["sub"]), int(data.get("ver", 0))
    except (jwt.PyJWTError, KeyError, ValueError, TypeError):
        return None


class LoginThrottle:
    """5 failed attempts per 15 minutes per (ip, email). In-memory: use Redis if you run several workers."""
    WINDOW, LIMIT = 15 * 60, 5

    def __init__(self):
        self.fails: dict[str, deque] = defaultdict(deque)

    def _prune(self, key):
        q, cutoff = self.fails[key], time.monotonic() - self.WINDOW
        while q and q[0] < cutoff:
            q.popleft()
        return q

    def blocked(self, key: str) -> bool:
        return len(self._prune(key)) >= self.LIMIT

    def fail(self, key: str):
        self._prune(key).append(time.monotonic())

    def clear(self, key: str):
        self.fails.pop(key, None)


throttle = LoginThrottle()
