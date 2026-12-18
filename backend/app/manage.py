"""Command-line helpers. Run from backend/:
    python -m app.manage check-db          test the connection and create/upgrade the tables
    python -m app.manage create-admin      create a company and its admin account
    python -m app.manage reset-password    set a new password for someone who is locked out
"""
import getpass
import sys

from sqlalchemy import select, text

from .database import SessionLocal, engine
from .migrate import upgrade
from .models import Organization, User
from .security import hash_password


def check_db():
    print("Connecting to", engine.url.render_as_string(hide_password=True))
    try:
        with engine.connect() as c:
            c.execute(text("SELECT 1"))
    except Exception as e:
        sys.exit(f"\nCould not connect.\n{str(e).splitlines()[0]}\n\nCheck that PostgreSQL is running and that the user, password, "
                 "host, port and database name in DATABASE_URL (backend/.env) are right.")
    upgrade()
    print("Connected. Tables are up to date.")


def _password() -> str:
    pw = getpass.getpass("Password (8+ characters): ")
    if len(pw) < 8 or len(pw) > 128:
        sys.exit("The password must be 8 to 128 characters.")
    if pw != getpass.getpass("Repeat password: "):
        sys.exit("The passwords don't match.")
    return pw


def create_admin():
    upgrade()
    company = input("Company name: ").strip()
    name = input("Your name: ").strip()
    email = input("Email: ").strip().lower()
    if not company or not name or "@" not in email:
        sys.exit("Company, name and a valid email are required.")
    with SessionLocal() as db:
        if db.scalar(select(User.id).where(User.email == email)):
            sys.exit("That email already has an account.")
        org = Organization(name=company[:160])
        db.add(org)
        db.flush()
        db.add(User(org_id=org.id, name=name[:120], email=email, role="admin", password_hash=hash_password(_password())))
        db.commit()
    print("Admin created. Sign in with that email.")


def reset_password():
    upgrade()
    email = input("Email of the account: ").strip().lower()
    with SessionLocal() as db:
        u = db.scalar(select(User).where(User.email == email))
        if not u:
            sys.exit("No account with that email.")
        u.password_hash, u.token_version, u.active = hash_password(_password()), u.token_version + 1, True
        db.commit()
    print("Password updated.")


COMMANDS = {"check-db": check_db, "create-admin": create_admin, "reset-password": reset_password}

if __name__ == "__main__":
    if len(sys.argv) != 2 or sys.argv[1] not in COMMANDS:
        sys.exit(__doc__)
    COMMANDS[sys.argv[1]]()
