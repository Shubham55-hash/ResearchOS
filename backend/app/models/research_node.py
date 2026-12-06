from sqlalchemy import Column, String, Text, JSON, ForeignKey
from app.models.base import BaseModel


class ResearchNode(BaseModel):
    """Graph canvas node connecting hypotheses, questions, code, results, and memory."""
    __tablename__ = "research_nodes"

    node_type = Column(String(50), nullable=False)  # paper, hypothesis, question, experiment, dataset, note
    title = Column(String(255), nullable=False)
    content = Column(Text, nullable=True)
    status = Column(String(50), default="active", nullable=False)
    position_x = Column(JSON, nullable=True)  # React Flow coordinate snapshot
    position_y = Column(JSON, nullable=True)
    node_metadata = Column(JSON, default=dict, nullable=False)
