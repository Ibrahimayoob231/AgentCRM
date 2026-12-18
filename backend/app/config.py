"""All configuration comes from environment variables (or backend/.env). Nothing secret lives in code."""
import logging
import os
import secrets
from pathlib import Path

from dotenv import load_dotenv

BASE = Path(__file__).resolve().parent.parent  # backend/
load_dotenv(BASE / ".env")
log = logging.getLogger("agentcrm")


def _bool(name: str, default: bool = False) -> bool:
    v = os.environ.get(name)
    return default if v is None or v == "" else v.strip().lower() in ("1", "true", "yes", "on")


def _db_url() -> str:
    url = os.environ.get("DATABASE_URL", "").strip()
    if not url:
        return f"sqlite:///{BASE / 'agentcrm_v3.db'}"
    # Hosting providers often hand out postgres:// URLs; SQLAlchemy + psycopg3 wants postgresql+psycopg://
    if url.startswith("postgres://"):
        url = "postgresql://" + url[len("postgres://"):]
    if url.startswith("postgresql://"):
        url = "postgresql+psycopg://" + url[len("postgresql://"):]
    return url


def _secret() -> str:
    key = os.environ.get("SECRET_KEY", "").strip()
    if key:
        return key
    # Dev convenience: generate once and keep it, so logins survive restarts. Set SECRET_KEY explicitly in production.
    f = BASE / ".secret_key"
    if f.exists():
        return f.read_text().strip()
    key = secrets.token_urlsafe(48)
    try:
        f.write_text(key)
        f.chmod(0o600)
    except OSError:
        log.warning("Could not persist a generated SECRET_KEY; sessions will reset on restart. Set SECRET_KEY.")
    return key


class Settings:
    database_url = _db_url()
    secret_key = _secret()
    token_hours = int(os.environ.get("TOKEN_HOURS", "12"))
    cookie_secure = _bool("COOKIE_SECURE", False)  # set true behind HTTPS
    allow_signup = _bool("ALLOW_SIGNUP", True)
    cors_origins = [o.strip() for o in os.environ.get("CORS_ORIGINS", "http://localhost:5173").split(",") if o.strip()]
    frontend_dist = os.environ.get("FRONTEND_DIST", str(BASE.parent / "frontend" / "dist"))

    # LLM
    anthropic_model = os.environ.get("ANTHROPIC_MODEL", "claude-sonnet-5-5")

    @property
    def anthropic_key(self) -> str:
        return os.environ.get("ANTHROPIC_API_KEY", "").strip()

    # SMTP (real email sending)
    @property
    def smtp_host(self) -> str:
        return os.environ.get("SMTP_HOST", "").strip()

    @property
    def smtp_port(self) -> int:
        return int(os.environ.get("SMTP_PORT", "587"))

    @property
    def smtp_user(self) -> str:
        return os.environ.get("SMTP_USER", "").strip()

    @property
    def smtp_password(self) -> str:
        return os.environ.get("SMTP_PASSWORD", "")

    @property
    def smtp_from(self) -> str:
        return os.environ.get("SMTP_FROM", "").strip() or self.smtp_user

    @property
    def smtp_ssl(self) -> bool:  # True = implicit TLS (port 465). False = STARTTLS (port 587).
        return _bool("SMTP_SSL", False)

    @property
    def is_sqlite(self) -> bool:
        return self.database_url.startswith("sqlite")


settings = Settings()
