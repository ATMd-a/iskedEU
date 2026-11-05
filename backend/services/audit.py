from sqlalchemy.orm import Session
from models_db import AuditLog, User


def log_audit(db: Session, current_user: User, action_type: str, description: str, dept_code: str | None = None):
    """
    Records one audit trail entry for a CRUD or scheduling action taken by a
    logged-in secretary or admin. Callers add this alongside the change
    they're already making and let their existing db.commit() cover both —
    this never commits on its own, so a failed request can't leave an audit
    entry for a change that didn't actually happen.
    """
    db.add(AuditLog(
        dept_code=dept_code,
        actor=f"{current_user.username} ({current_user.role.capitalize()})",
        action_type=action_type,
        description=description,
    ))
