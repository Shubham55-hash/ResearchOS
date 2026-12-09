from datetime import datetime, timezone
from sqlalchemy import Column, String, Text, DateTime, Boolean
from sqlalchemy.orm import relationship
from app.database import Base


def utc_now():
    return datetime.now(timezone.utc)


class Workspace(Base):
    """ResearchOS Workspace database model."""
    __tablename__ = "workspaces"

    id = Column(String(100), primary_key=True, index=True)
    name = Column(String(255), nullable=False)
    description = Column(Text, nullable=True)
    domain = Column(String(100), default="General Research", nullable=False)
    is_archived = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime, default=utc_now, nullable=False)
    updated_at = Column(DateTime, default=utc_now, onupdate=utc_now, nullable=False)

    nodes = relationship("CanvasNode", back_populates="workspace", cascade="all, delete-orphan")
    organization_suggestions = relationship("OrganizationSuggestion", cascade="all, delete-orphan")
    research_agents = relationship("ResearchAgent", cascade="all, delete-orphan")
    agent_evaluations = relationship("AgentEvaluation", cascade="all, delete-orphan")
    edges = relationship("CanvasEdge", back_populates="workspace", cascade="all, delete-orphan")
    agent_tasks = relationship("AgentTask", back_populates="workspace", cascade="all, delete-orphan")
    experiment_runs = relationship("ExperimentRun", back_populates="workspace", cascade="all, delete-orphan")
    snapshots = relationship("WorkspaceSnapshot", back_populates="workspace", cascade="all, delete-orphan", order_by="WorkspaceSnapshot.created_at")
    evidence_conflicts = relationship("EvidenceConflict", back_populates="workspace", cascade="all, delete-orphan", order_by="EvidenceConflict.created_at")
    research_memories = relationship("ResearchMemory", back_populates="workspace", cascade="all, delete-orphan", order_by="ResearchMemory.created_at")
    experiment_recommendations = relationship("ExperimentRecommendation", back_populates="workspace", cascade="all, delete-orphan", order_by="ExperimentRecommendation.created_at")
    activity_events = relationship("ActivityEvent", cascade="all, delete-orphan", order_by="ActivityEvent.created_at")
    datasets = relationship("Dataset", back_populates="workspace", cascade="all, delete-orphan", order_by="Dataset.created_at")
    shares = relationship("WorkspaceShare", back_populates="workspace", cascade="all, delete-orphan")
