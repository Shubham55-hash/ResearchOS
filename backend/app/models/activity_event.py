from datetime import datetime, timezone
from sqlalchemy import Column, String, Text, JSON, ForeignKey, DateTime
from app.database import Base


def utc_now():
    return datetime.now(timezone.utc)


class ActivityEvent(Base):
    """Persistent activity log recording agent orchestration, approvals, experiments, and evolution events."""
    __tablename__ = "activity_events"

    id = Column(String(100), primary_key=True, index=True)
    workspace_id = Column(String(100), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    actor = Column(String(100), nullable=False)
    event_type = Column(String(60), nullable=False, index=True)
    summary = Column(Text, nullable=False)
    status = Column(String(40), default="recorded", nullable=False)
    details = Column(JSON, default=dict, nullable=False)
    created_at = Column(DateTime, default=utc_now, nullable=False, index=True)
