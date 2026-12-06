import os
import re
import io
from typing import Dict, Any, List, Optional
import pymupdf


class PDFExtractionResult:
    def __init__(
        self,
        title: str,
        authors: List[str],
        abstract: str,
        full_text: str,
        pages_count: int,
        metadata: Dict[str, Any],
        sections: Dict[str, str],
        pages_text: List[Dict[str, Any]],
    ):
        self.title = title
        self.authors = authors
        self.abstract = abstract
        self.full_text = full_text
        self.pages_count = pages_count
        self.metadata = metadata
        self.sections = sections
        self.pages_text = pages_text


class PDFExtractor:
    """Extracts structured text, sections, and metadata from research PDFs using PyMuPDF."""

    @staticmethod
    def extract_from_bytes(file_bytes: bytes, filename: str = "paper.pdf") -> PDFExtractionResult:
        doc = pymupdf.open(stream=file_bytes, filetype="pdf")
        return PDFExtractor._process_document(doc, filename)

    @staticmethod
    def extract_from_path(file_path: str) -> PDFExtractionResult:
        doc = pymupdf.open(file_path)
        return PDFExtractor._process_document(doc, os.path.basename(file_path))

    @staticmethod
    def _process_document(doc: pymupdf.Document, default_title: str) -> PDFExtractionResult:
        pages_count = len(doc)
        pages_text = []
        full_text_parts = []

        # Read pages
        for page_idx in range(pages_count):
            page = doc[page_idx]
            text = page.get_text("text") or ""
            clean_text = text.strip()
            pages_text.append({
                "page": page_idx + 1,
                "text": clean_text,
                "char_count": len(clean_text)
            })
            if clean_text:
                full_text_parts.append(f"--- PAGE {page_idx + 1} ---\n" + clean_text)

        full_text = "\n\n".join(full_text_parts)

        # Extract metadata
        meta = doc.metadata or {}
        raw_title = (meta.get("title") or "").strip()
        raw_author = (meta.get("author") or "").strip()

        # If title is generic or empty, deduce from first page's top text blocks
        title = raw_title
        if not title or title.lower() in ("untitled", "unknown", "paper.pdf") or len(title) < 5:
            title = PDFExtractor._deduce_title(doc, default_title)

        authors = [a.strip() for a in re.split(r"[,;]| and ", raw_author) if a.strip()] if raw_author else []

        # Extract sections using header heuristics
        sections = PDFExtractor._segment_sections(full_text)
        abstract = sections.get("abstract", "")
        if not abstract and len(pages_text) > 0:
            # Fallback abstract heuristic from first page
            abstract = PDFExtractor._extract_abstract_fallback(pages_text[0]["text"])

        return PDFExtractionResult(
            title=title,
            authors=authors,
            abstract=abstract,
            full_text=full_text,
            pages_count=pages_count,
            metadata=meta,
            sections=sections,
            pages_text=pages_text,
        )

    @staticmethod
    def _deduce_title(doc: pymupdf.Document, default_title: str) -> str:
        if len(doc) == 0:
            return default_title.replace(".pdf", "").replace("_", " ").title()

        page0 = doc[0]
        blocks = page0.get_text("blocks")
        if blocks:
            # Sort by vertical position
            for b in blocks:
                text = b[4].strip()
                lines = [l.strip() for l in text.split("\n") if l.strip()]
                if lines:
                    first_line = lines[0]
                    # Exclude arxiv stamps or headers like 'arXiv:...'
                    if not first_line.lower().startswith("arxiv:") and len(first_line) > 10:
                        candidate = " ".join(lines[:2])
                        if len(candidate) > 10 and len(candidate) < 200:
                            return candidate

        return default_title.replace(".pdf", "").replace("_", " ").title()

    @staticmethod
    def _extract_abstract_fallback(page1_text: str) -> str:
        match = re.search(r"(?:Abstract|ABSTRACT)[\s:—–-]+(.*?)(?:(?:1\.?\s+|I\.?\s+)?(?:Introduction|INTRODUCTION)|\Z)", page1_text, re.DOTALL)
        if match:
            clean = match.group(1).strip()
            return clean[:1200]
        return ""

    @staticmethod
    def _segment_sections(full_text: str) -> Dict[str, str]:
        sections: Dict[str, str] = {}
        section_headers = [
            ("abstract", r"(?i)\babstract\b"),
            ("introduction", r"(?i)\b(?:1\.?\s+)?introduction\b"),
            ("methods", r"(?i)\b(?:(?:\d+\.?)?\s+)?(?:methodology|methods|proposed\s+approach|architecture)\b"),
            ("findings", r"(?i)\b(?:(?:\d+\.?)?\s+)?(?:results|findings|empirical\s+evaluation|experiments)\b"),
            ("limitations", r"(?i)\b(?:(?:\d+\.?)?\s+)?(?:limitations|discussion|threats\s+to\s+validity)\b"),
            ("conclusion", r"(?i)\b(?:(?:\d+\.?)?\s+)?(?:conclusion|concluding\s+remarks)\b"),
        ]

        # Scan for sections
        for sec_name, pattern in section_headers:
            match = re.search(pattern, full_text)
            if match:
                start_pos = match.end()
                # Take up to 2500 chars from section start
                content = full_text[start_pos:start_pos + 2500].strip()
                # Clean header artifacts
                content = re.sub(r"^[\s:—–-]+", "", content)
                sections[sec_name] = content

        return sections
