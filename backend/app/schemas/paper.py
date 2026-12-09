from typing import Optional, List, Dict, Any
from datetime import datetime
from pydantic import BaseModel, Field, ConfigDict
from app.services.llm_adapter import PaperAnalysisResult


class PaperUrlRequest(BaseModel):
    url: str = Field(..., description="Open-access paper URL or arXiv link")
    question_id: Optional[str] = None


class ClaimToNodeRequest(BaseModel):
    claim_id: str
    claim_text: str
    source_reference: str
    target_node_type: str = "hypothesis"  # hypothesis, question, note


class PaperResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    paper_node_id: str
    question_node_id: Optional[str] = None
    title: str
    authors: List[str]
    abstract: Optional[str] = None
    local_pdf_path: Optional[str] = None
    source_url: Optional[str] = None
    publication_year: Optional[int] = None
    checksum: Optional[str] = None
    page_count: int = 1
    document_classification: str = "research_paper"
    import_status: str = "imported"
    is_duplicate: bool = False
    analysis: PaperAnalysisResult
    created_at: datetime
