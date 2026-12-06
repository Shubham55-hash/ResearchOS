from datetime import datetime, timezone
from sqlalchemy import Column, String, Text, Integer, Float, JSON, ForeignKey, DateTime
from sqlalchemy.orm import relationship
from app.database import Base


def utc_now():
    return datetime.now(timezone.utc)


class EvidenceConflict(Base):
    """Database model storing detected potential contradictions and condition discrepancies between paper claims."""
    __tablename__ = "evidence_conflicts"

    id = Column(String(100), primary_key=True, index=True)
    workspace_id = Column(String(100), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    claim_a_id = Column(String(100), nullable=False)
    claim_b_id = Column(String(100), nullable=False)
    paper_a_id = Column(String(100), nullable=True)
    paper_b_id = Column(String(100), nullable=True)
    claim_a_text = Column(Text, nullable=False)
    claim_b_text = Column(Text, nullable=False)
    excerpt_a = Column(Text, default="", nullable=False)
    excerpt_b = Column(Text, default="", nullable=False)
    source_a = Column(String(255), default="", nullable=False)
    source_b = Column(String(255), default="", nullable=False)
    condition_comparison = Column(JSON, default=dict, nullable=False)
    # Structure: {"dataset_a": "...", "dataset_b": "...", "method_a": "...", "method_b": "...", "differing_conditions": "..."}
    conflict_explanation = Column(Text, nullable=False)
    severity = Column(String(50), default="conditional_discrepancy", nullable=False)
    # direct_contradiction, methodological_divergence, conditional_discrepancy
    status = Column(String(50), default="detected", nullable=False)
    # detected, accepted, dismissed, edited
    researcher_notes = Column(Text, nullable=True)
    created_at = Column(DateTime, default=utc_now, nullable=False)
    updated_at = Column(DateTime, default=utc_now, onupdate=utc_now, nullable=False)

    workspace = relationship("Workspace", back_populates="evidence_conflicts")


class ResearchMemory(Base):
    """Stores successful experiments, failures, error patterns, and bugfixes for agent and researcher retrieval."""
    __tablename__ = "research_memories"

    id = Column(String(100), primary_key=True, index=True)
    workspace_id = Column(String(100), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    experiment_id = Column(String(100), nullable=False, index=True)
    experiment_name = Column(String(255), nullable=False)
    outcome = Column(String(50), default="success", nullable=False)  # success, failure, bugfix
    error_pattern = Column(String(255), nullable=True, index=True)
    error_message = Column(Text, nullable=True)
    solution_summary = Column(Text, nullable=True)
    bugfix_notes = Column(Text, nullable=True)
    configuration_snapshot = Column(JSON, default=dict, nullable=False)
    metrics_summary = Column(JSON, default=dict, nullable=False)
    tags = Column(JSON, default=list, nullable=False)
    created_at = Column(DateTime, default=utc_now, nullable=False)

    workspace = relationship("Workspace", back_populates="research_memories")


class ExperimentRecommendation(Base):
    """Stores rule-based Next-Best-Experiment proposals generated after an experiment completes."""
    __tablename__ = "experiment_recommendations"

    id = Column(String(100), primary_key=True, index=True)
    workspace_id = Column(String(100), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    source_experiment_id = Column(String(100), nullable=False, index=True)
    title = Column(String(255), nullable=False)
    recommendation_type = Column(String(100), default="feature_expansion", nullable=False)
    # feature_expansion, architecture_ablation, hyperparameter_tuning
    research_question = Column(Text, nullable=False)
    motivating_result = Column(Text, nullable=False)
    what_will_change = Column(Text, nullable=False)
    what_will_remain_fixed = Column(Text, nullable=False)
    expected_value = Column(Text, nullable=False)
    estimated_resources = Column(Text, nullable=False)
    proposed_configuration = Column(JSON, default=dict, nullable=False)
    status = Column(String(50), default="proposed", nullable=False)
    # proposed, approved, rejected, executed
    researcher_feedback = Column(Text, nullable=True)
    created_at = Column(DateTime, default=utc_now, nullable=False)
    updated_at = Column(DateTime, default=utc_now, onupdate=utc_now, nullable=False)

    workspace = relationship("Workspace", back_populates="experiment_recommendations")
