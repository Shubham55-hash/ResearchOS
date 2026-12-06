from datetime import datetime, timezone
from sqlalchemy import Column, String, Text, Integer, JSON, ForeignKey, DateTime
from sqlalchemy.orm import relationship
from app.database import Base


def utc_now():
    return datetime.now(timezone.utc)


class WorkspaceSnapshot(Base):
    """Database model storing immutable snapshots of the research graph for Research DNA & Time Machine."""
    __tablename__ = "workspace_snapshots"

    id = Column(String(100), primary_key=True, index=True)
    workspace_id = Column(String(100), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    event_type = Column(String(100), nullable=False, index=True)
    # Types: question_created, paper_added, hypothesis_created, experiment_approved,
    # experiment_completed, result_created, hypothesis_updated, checkpoint
    title = Column(String(255), nullable=False)
    description = Column(Text, default="", nullable=False)
    node_count = Column(Integer, default=0, nullable=False)
    edge_count = Column(Integer, default=0, nullable=False)
    snapshot_data = Column(JSON, default=dict, nullable=False)  # {"nodes": [...], "edges": [...], "metadata": {...}}
    created_at = Column(DateTime, default=utc_now, nullable=False, index=True)

    workspace = relationship("Workspace", back_populates="snapshots")
