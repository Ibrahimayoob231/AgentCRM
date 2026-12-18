"""Brings the database up to the latest schema using Alembic."""
from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import inspect

from .database import engine

BACKEND = Path(__file__).resolve().parent.parent


def upgrade():
    insp = inspect(engine)
    if insp.has_table("users") and "org_id" not in {c["name"] for c in insp.get_columns("users")}:
        raise RuntimeError("This database belongs to AgentCRM 2.0. Point DATABASE_URL at a new, empty database "
                           "(export your contacts to CSV from the old version and import them here).")
    cfg = Config()
    cfg.set_main_option("script_location", str(BACKEND / "migrations"))
    with engine.begin() as conn:
        if engine.dialect.name == "postgresql":  # several server processes may start at once
            conn.exec_driver_sql("SELECT pg_advisory_xact_lock(727274)")
        cfg.attributes["connection"] = conn
        command.upgrade(cfg, "head")
