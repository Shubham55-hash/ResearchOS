from datetime import datetime, timezone
from sqlalchemy import Column, String, Text, Float, JSON, ForeignKey, DateTime
from sqlalchemy.orm import relationship
from app.database import Base


def utc_now():
    return datetime.now(timezone.utc)


class ExperimentRun(Base):
    """Database model for local CPU benchmark experiment runs, logs, and empirical metrics."""
    __tablename__ = "experiment_runs"

    id = Column(String(100), primary_key=True, index=True)
    workspace_id = Column(String(100), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(255), nullable=False)
    template_type = Column(String(100), default="electricity_forecasting_comparison", nullable=False)
    status = Column(String(50), default="proposed", nullable=False)  # proposed, approved, running, completed, failed, cancelled
    configuration = Column(JSON, default=dict, nullable=False)
    metrics = Column(JSON, default=dict, nullable=False)
    passport = Column(JSON, default=dict, nullable=False)
    runtime_seconds = Column(Float, default=0.0, nullable=False)
    logs = Column(Text, default="", nullable=False)
    predictions_summary = Column(JSON, default=list, nullable=False)
    error_message = Column(Text, nullable=True)
    created_at = Column(DateTime, default=utc_now, nullable=False)
    updated_at = Column(DateTime, default=utc_now, onupdate=utc_now, nullable=False)

    workspace = relationship("Workspace", back_populates="experiment_runs")


# Alias for backwards compatibility
Experiment = ExperimentRun
