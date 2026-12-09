from datetime import datetime, timezone
from sqlalchemy import Column, String, Text, Float, JSON, ForeignKey, DateTime
from sqlalchemy.orm import relationship
from app.database import Base


def utc_now():
    return datetime.now(timezone.utc)


class CanvasNode(Base):
    """Research Canvas Node model supporting Paper, Question, Hypothesis, Dataset, Code, Note, Experiment, Result, Topic."""
    __tablename__ = "canvas_nodes"

    id = Column(String(100), primary_key=True, index=True)
    workspace_id = Column(String(100), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    node_type = Column(String(50), nullable=False)  # paper, question, hypothesis, dataset, code, note, experiment, result, topic
    title = Column(String(255), nullable=False)
    summary = Column(Text, nullable=True)
    status = Column(String(50), default="active", nullable=False)
    source = Column(String(255), nullable=True)
    position_x = Column(Float, default=100.0, nullable=False)
    position_y = Column(Float, default=100.0, nullable=False)
    parent_id = Column(String(100), nullable=True)  # For node/topic grouping
    node_metadata = Column(JSON, default=dict, nullable=False)
    created_at = Column(DateTime, default=utc_now, nullable=False)
    updated_at = Column(DateTime, default=utc_now, onupdate=utc_now, nullable=False)

    workspace = relationship("Workspace", back_populates="nodes")


class CanvasEdge(Base):
    """Canvas connecting edge model between research nodes."""
    __tablename__ = "canvas_edges"

    id = Column(String(100), primary_key=True, index=True)
    workspace_id = Column(String(100), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    source = Column(String(100), nullable=False, index=True)
    target = Column(String(100), nullable=False, index=True)
    source_handle = Column(String(50), nullable=True)
    target_handle = Column(String(50), nullable=True)
    label = Column(String(100), nullable=True)
    edge_type = Column(String(50), default="smoothstep", nullable=False)
    rationale = Column(Text, nullable=True)
    supporting_evidence = Column(JSON, default=list, nullable=False)
    approval_status = Column(String(30), default="approved", nullable=False)
    created_at = Column(DateTime, default=utc_now, nullable=False)
    updated_at = Column(DateTime, default=utc_now, onupdate=utc_now, nullable=False)

    workspace = relationship("Workspace", back_populates="edges")
