from sqlalchemy import Column, String, Text, Integer, JSON, ForeignKey
from app.models.base import BaseModel


class Paper(BaseModel):
    """Research Paper model representing ingested scientific articles."""
    __tablename__ = "papers"

    workspace_id = Column(String(50), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=True, index=True)
    title = Column(String(500), nullable=False, index=True)
    authors = Column(JSON, default=list, nullable=False)
    abstract = Column(Text, nullable=True)
    doi = Column(String(100), unique=True, nullable=True, index=True)
    arxiv_id = Column(String(50), unique=True, nullable=True, index=True)
    source_url = Column(String(1000), nullable=True)
    local_pdf_path = Column(String(1000), nullable=True)
    publication_year = Column(Integer, nullable=True)
    checksum = Column(String(64), nullable=True, index=True)
    page_count = Column(Integer, default=1, nullable=False)
    document_classification = Column(String(50), default="research_paper", nullable=False)
    import_status = Column(String(50), default="imported", nullable=False)
    pages_text = Column(JSON, default=list, nullable=False)
    metadata_info = Column(JSON, default=dict, nullable=False)

