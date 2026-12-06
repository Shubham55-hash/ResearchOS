from datetime import datetime, timezone
from sqlalchemy import Column, String, Text, Float, Boolean, JSON, ForeignKey, DateTime
from sqlalchemy.orm import relationship
from app.database import Base


def utc_now():
    return datetime.now(timezone.utc)


class AgentTask(Base):
    """Database model for AI Agent tasks, proposed actions, and verification audit trails."""
    __tablename__ = "agent_tasks"

    id = Column(String(100), primary_key=True, index=True)
    workspace_id = Column(String(100), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    agent_name = Column(String(100), nullable=False)
    task_description = Column(Text, nullable=False)
    status = Column(String(50), default="proposed", nullable=False)  # pending, running, proposed, approved, rejected, paused, cancelled, completed
    task_input = Column(JSON, default=dict, nullable=False)
    proposed_action = Column(JSON, default=dict, nullable=False)
    evidence_explanation = Column(Text, nullable=False)
    confidence_score = Column(Float, default=0.85, nullable=False)
    confidence_explanation = Column(Text, nullable=False)
    is_simulated = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime, default=utc_now, nullable=False)
    updated_at = Column(DateTime, default=utc_now, onupdate=utc_now, nullable=False)

    workspace = relationship("Workspace", back_populates="agent_tasks")
