from sqlalchemy import Column, String, JSON, DateTime, ForeignKey
from app.database import Base
from app.models.canvas import utc_now


class ResearchAgent(Base):
    __tablename__ = 'research_agents'
    id = Column(String(100), primary_key=True)
    workspace_id = Column(String(100), ForeignKey('workspaces.id', ondelete='CASCADE'), index=True, nullable=False)
    name = Column(String(100), nullable=False)
    state = Column(String(30), default='proposed', nullable=False)
    configuration = Column(JSON, default=dict, nullable=False)
    versions = Column(JSON, default=list, nullable=False)
    events = Column(JSON, default=list, nullable=False)
    created_at = Column(DateTime, default=utc_now, nullable=False)
    updated_at = Column(DateTime, default=utc_now, onupdate=utc_now, nullable=False)


class AgentEvaluation(Base):
    __tablename__ = 'agent_evaluations'
    id = Column(String(100), primary_key=True)
    workspace_id = Column(String(100), ForeignKey('workspaces.id', ondelete='CASCADE'), index=True, nullable=False)
    task_id = Column(String(100), ForeignKey('agent_tasks.id', ondelete='CASCADE'), unique=True, nullable=False)
    agent_id = Column(String(100), ForeignKey('research_agents.id', ondelete='CASCADE'), nullable=False)
    components = Column(JSON, default=dict, nullable=False)
    feedback = Column(JSON, default=dict, nullable=False)
    created_at = Column(DateTime, default=utc_now, nullable=False)
