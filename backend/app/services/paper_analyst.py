import os
import re
import uuid
import httpx
from typing import Dict, Any, Optional
from app.services.pdf_extractor import PDFExtractor
from app.services.llm_adapter import get_paper_analyst, PaperAnalysisResult

UPLOAD_DIR = os.path.join(os.getcwd(), "backend", "uploads", "papers")
os.makedirs(UPLOAD_DIR, exist_ok=True)


class PaperAnalystService:
    """End-to-end ingestion and structured extraction service for research papers."""

    @staticmethod
    def analyze_pdf_bytes(file_bytes: bytes, filename: str) -> Dict[str, Any]:
        # 1. Save PDF file to persistent local storage
        safe_filename = f"{uuid.uuid4().hex[:10]}_{re.sub(r'[^a-zA-Z0-9_.-]', '_', filename)}"
        file_path = os.path.join(UPLOAD_DIR, safe_filename)
        with open(file_path, "wb") as f:
            f.write(file_bytes)

        # 2. Extract raw text and sections with PyMuPDF
        extraction = PDFExtractor.extract_from_bytes(file_bytes, filename)

        # 3. Analyze through LLM / Local Heuristic Adapter
        analyst = get_paper_analyst()
        analysis: PaperAnalysisResult = analyst.analyze({
            "title": extraction.title,
            "authors": extraction.authors,
            "abstract": extraction.abstract,
            "full_text": extraction.full_text,
            "pages_count": extraction.pages_count,
            "metadata": extraction.metadata,
            "sections": extraction.sections,
            "pages_text": extraction.pages_text,
        })

        return {
            "local_pdf_path": file_path,
            "filename": filename,
            "analysis": analysis.model_dump(),
            "extracted_text": extraction.full_text,
        }

    @staticmethod
    def analyze_paper_url(url: str) -> Dict[str, Any]:
        # Handle arXiv URLs: convert /abs/ to /pdf/
        pdf_url = url.strip()
        if "arxiv.org/abs/" in pdf_url:
            pdf_url = pdf_url.replace("arxiv.org/abs/", "arxiv.org/pdf/")
        if not pdf_url.endswith(".pdf") and "arxiv.org" in pdf_url:
            pdf_url += ".pdf"

        # Download PDF bytes
        headers = {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        }
        with httpx.Client(timeout=30.0, follow_redirects=True, headers=headers) as client:
            resp = client.get(pdf_url)
            if resp.status_code != 200:
                raise ValueError(f"Failed to fetch paper from URL (HTTP {resp.status_code})")
            file_bytes = resp.content

        filename = os.path.basename(pdf_url.split("?")[0]) or "downloaded_paper.pdf"
        if not filename.endswith(".pdf"):
            filename += ".pdf"

        result = PaperAnalystService.analyze_pdf_bytes(file_bytes, filename)
        result["source_url"] = url
        return result
