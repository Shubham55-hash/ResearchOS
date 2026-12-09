import hashlib
import os
import re
import uuid
from html.parser import HTMLParser
import httpx
from typing import Dict, Any, Optional, List
from app.services.pdf_extractor import PDFExtractor
from app.services.llm_adapter import get_paper_analyst, PaperAnalysisResult, classify_document_content

UPLOAD_DIR = os.path.join(os.getcwd(), "backend", "uploads", "papers")
os.makedirs(UPLOAD_DIR, exist_ok=True)


class _HTMLTextExtractor(HTMLParser):
    def __init__(self):
        super().__init__()
        self._skip = False
        self._in_title = False
        self.title = ""
        self.chunks: List[str] = []

    def handle_starttag(self, tag, attrs):
        if tag in {"script", "style", "noscript"}:
            self._skip = True
        elif tag == "title":
            self._in_title = True

    def handle_endtag(self, tag):
        if tag in {"script", "style", "noscript"}:
            self._skip = False
        elif tag == "title":
            self._in_title = False
        elif tag in {"p", "div", "h1", "h2", "h3", "li", "br"}:
            self.chunks.append("\n")

    def handle_data(self, data):
        if self._skip:
            return
        if self._in_title:
            self.title += data
        text = data.strip()
        if text:
            self.chunks.append(text + " ")


class PaperAnalystService:
    """End-to-end ingestion and structured extraction service for research papers and web sources."""

    @staticmethod
    def compute_checksum(file_bytes: bytes) -> str:
        return hashlib.sha256(file_bytes).hexdigest()

    @staticmethod
    def analyze_pdf_bytes(file_bytes: bytes, filename: str) -> Dict[str, Any]:
        checksum = PaperAnalystService.compute_checksum(file_bytes)

        # 1. Extract raw text and sections with PyMuPDF
        extraction = PDFExtractor.extract_from_bytes(file_bytes, filename)
        if not extraction.full_text or len(extraction.full_text.strip()) < 20:
            raise ValueError(
                "No extractable text found in this PDF. It appears to be scanned or image-only; please upload a text-searchable PDF."
            )

        # 2. Save PDF file to persistent local storage only after validation succeeds
        safe_filename = f"{uuid.uuid4().hex[:10]}_{re.sub(r'[^a-zA-Z0-9_.-]', '_', filename)}"
        file_path = os.path.join(UPLOAD_DIR, safe_filename)
        with open(file_path, "wb") as f:
            f.write(file_bytes)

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

        classification = classify_document_content(extraction.full_text, analysis.title)

        return {
            "local_pdf_path": file_path,
            "filename": filename,
            "checksum": checksum,
            "pages_text": extraction.pages_text,
            "page_count": extraction.pages_count,
            "document_classification": classification,
            "node_type": "paper",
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

        headers = {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        }
        with httpx.Client(timeout=30.0, follow_redirects=True, headers=headers) as client:
            resp = client.get(pdf_url)
            if resp.status_code != 200:
                raise ValueError(f"Failed to fetch resource from URL (HTTP {resp.status_code})")
            content_type = (resp.headers.get("content-type") or "").lower()
            file_bytes = resp.content

        is_pdf = "pdf" in content_type or file_bytes[:4] == b"%PDF" or pdf_url.lower().endswith(".pdf")
        if is_pdf:
            filename = os.path.basename(pdf_url.split("?")[0]) or "downloaded_paper.pdf"
            if not filename.endswith(".pdf"):
                filename += ".pdf"
            result = PaperAnalystService.analyze_pdf_bytes(file_bytes, filename)
            result["source_url"] = url
            return result

        # Webpage HTML ingestion
        parser = _HTMLTextExtractor()
        parser.feed(file_bytes.decode("utf-8", errors="ignore"))
        cleaned_text = re.sub(r"\n{3,}", "\n\n", "".join(parser.chunks)).strip()
        if len(cleaned_text) < 20:
            raise ValueError("Fetched webpage contained no readable text content.")

        title = parser.title.strip() or url
        pages_text = [{"page": 1, "text": cleaned_text[:20000], "char_count": len(cleaned_text)}]
        analyst = get_paper_analyst()
        analysis = analyst.analyze({
            "title": title,
            "authors": [],
            "abstract": cleaned_text[:600],
            "full_text": cleaned_text[:20000],
            "pages_count": 1,
            "metadata": {},
            "sections": {},
            "pages_text": pages_text,
        })
        return {
            "local_pdf_path": None,
            "filename": title,
            "checksum": PaperAnalystService.compute_checksum(file_bytes),
            "pages_text": pages_text,
            "page_count": 1,
            "document_classification": classify_document_content(cleaned_text, title),
            "node_type": "webpage",
            "source_url": url,
            "analysis": analysis.model_dump(),
            "extracted_text": cleaned_text[:20000],
        }
