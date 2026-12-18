from .models import AuditLog


def record(db, user, action: str, detail: str = ""):
    """Adds to the session; the caller's commit saves it together with the change it describes."""
    db.add(AuditLog(org_id=user.org_id, user_name=user.name, action=action, detail=detail[:400]))
