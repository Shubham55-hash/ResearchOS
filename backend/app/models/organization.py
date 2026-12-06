from sqlalchemy import Column, String, JSON, DateTime, ForeignKey, UniqueConstraint
from app.database import Base
from app.models.canvas import utc_now


class OrganizationSuggestion(Base):
    __tablename__ = "organization_suggestions"
    __table_args__ = (UniqueConstraint("workspace_id", "fingerprint"),)
    id = Column(String(100), primary_key=True)
    workspace_id = Column(String(100), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    kind = Column(String(30), nullable=False)
    fingerprint = Column(String(64), nullable=False)
    status = Column(String(30), default="proposed", nullable=False)
    payload = Column(JSON, default=dict, nullable=False)
    created_at = Column(DateTime, default=utc_now, nullable=False)
    updated_at = Column(DateTime, default=utc_now, onupdate=utc_now, nullable=False)
