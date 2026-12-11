import json
import os
import uuid
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form, Response, status
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.workspace import Workspace
from app.models.paper import Paper
from app.models.canvas import CanvasNode, CanvasEdge
from app.schemas.paper import PaperUrlRequest, ClaimToNodeRequest, PaperResponse
from app.services.paper_analyst import PaperAnalystService
from app.services.file_storage import is_blob_reference, read_private_file
from app.services.llm_adapter import (
    classify_document_content,
    get_paper_analyst,
    ConfigurableLLMAdapter,
    answer_document_question,
)
from app.services.snapshot_service import SnapshotService

router = APIRouter(prefix="/workspaces/{workspace_id}/papers", tags=["Paper Ingestion & Analysis"])


def verify_workspace(workspace_id: str, db: Session) -> Workspace:
    ws = db.query(Workspace).filter(Workspace.id == workspace_id).first()
    if not ws:
        raise HTTPException(status_code=404, detail=f"Workspace {workspace_id} not found")
    return ws


def find_question(workspace_id: str, question_id: str | None, db: Session) -> CanvasNode | None:
    if question_id is None:
        return None
    question = db.query(CanvasNode).filter_by(
        workspace_id=workspace_id, id=question_id, node_type="question"
    ).first()
    if question is None:
        raise HTTPException(status_code=404, detail="Research question not found in this workspace.")
    return question


def _build_existing_paper_response(workspace_id: str, existing_paper: Paper, db: Session) -> PaperResponse:
    nodes = db.query(CanvasNode).filter(CanvasNode.workspace_id == workspace_id).all()
    paper_node = next(
        (n for n in nodes if (n.node_metadata or {}).get("paper_id") == existing_paper.id),
        None,
    )
    question_node = next(
        (n for n in nodes if n.node_type == "question" and (n.node_metadata or {}).get("paper_id") == existing_paper.id),
        None,
    )
    meta = dict(existing_paper.metadata_info or {})
    analysis_data = {
        "title": existing_paper.title,
        "authors": existing_paper.authors or [],
        "year": existing_paper.publication_year,
        "abstract": existing_paper.abstract or "",
        "pages_count": existing_paper.page_count or meta.get("pages_count") or 1,
        "research_question": meta.get("research_question", ""),
        "method": meta.get("method", ""),
        "main_findings": meta.get("main_findings", []),
        "dataset": meta.get("dataset", ""),
        "limitations": meta.get("limitations", []),
        "key_claims": meta.get("key_claims", []),
        "analysis_mode": meta.get("analysis_mode", "basic_extraction"),
        "disclaimer": meta.get("disclaimer"),
    }
    return PaperResponse(
        id=existing_paper.id,
        paper_node_id=paper_node.id if paper_node else "",
        question_node_id=question_node.id if question_node else None,
        title=existing_paper.title,
        authors=existing_paper.authors or [],
        abstract=existing_paper.abstract,
        local_pdf_path=existing_paper.local_pdf_path,
        source_url=existing_paper.source_url,
        publication_year=existing_paper.publication_year,
        checksum=existing_paper.checksum,
        page_count=existing_paper.page_count or 1,
        document_classification=existing_paper.document_classification or "research_paper",
        import_status=existing_paper.import_status or "duplicate_reused",
        is_duplicate=True,
        analysis=analysis_data,
        created_at=existing_paper.created_at,
    )


def save_analyzed_paper(
    workspace: Workspace,
    result: dict,
    db: Session,
    source_url: str | None = None,
    question: CanvasNode | None = None,
) -> PaperResponse:
    analysis = result["analysis"]
    doc_class = result.get("document_classification") or classify_document_content(
        result.get("extracted_text", ""), analysis["title"]
    )
    pages_text = result.get("pages_text") or []
    page_count = int(result.get("page_count") or analysis.get("pages_count") or 1)
    node_type = result.get("node_type") or "paper"

    paper = Paper(
        workspace_id=workspace.id,
        title=analysis["title"],
        authors=analysis["authors"],
        abstract=analysis["abstract"],
        local_pdf_path=result["local_pdf_path"],
        source_url=source_url,
        publication_year=analysis["year"],
        checksum=result.get("checksum"),
        page_count=page_count,
        document_classification=doc_class,
        import_status="imported",
        pages_text=pages_text,
        metadata_info={**analysis, "extracted_text": result.get("extracted_text", ""), "pages_text": pages_text},
    )
    db.add(paper)
    db.flush()

    paper_node_id = f"node-{node_type}-{uuid.uuid4().hex[:8]}"
    if question is None:
        existing_nodes_count = db.query(CanvasNode).filter_by(workspace_id=workspace.id).count()
        pos_x = 120.0 + (existing_nodes_count * 30) % 300
        pos_y = 120.0 + (existing_nodes_count * 20) % 200
    else:
        linked_paper_count = db.query(CanvasEdge).filter_by(
            workspace_id=workspace.id, target=question.id, label="informs"
        ).count()
        pos_x = question.position_x + 360.0
        pos_y = question.position_y + linked_paper_count * 220.0

    abstract = analysis["abstract"]
    paper_node = CanvasNode(
        id=paper_node_id,
        workspace_id=workspace.id,
        node_type=node_type,
        title=analysis["title"],
        summary=abstract[:300] + ("..." if len(abstract) > 300 else ""),
        status="verified",
        source=source_url or f"PDF ({page_count} pages)",
        position_x=pos_x,
        position_y=pos_y,
        node_metadata={
            "paper_id": paper.id,
            "document_category": doc_class,
            "checksum": result.get("checksum"),
            "authors": analysis["authors"],
            "year": analysis["year"],
            "method": analysis["method"],
            "dataset": analysis["dataset"],
            "pages": page_count,
            "claims_count": len(analysis["key_claims"]),
            "analysis": {
                "analysis_mode": analysis.get("analysis_mode", "basic_extraction"),
                "document_title": analysis["title"],
                "document_classification": doc_class,
                "summary": abstract[:400],
                "key_information": [analysis.get("method", ""), analysis.get("dataset", "")],
                "important_findings": analysis.get("main_findings", []) if doc_class in {"research_paper", "technical_report"} else [],
                "limitations": analysis.get("limitations", []),
                "page_references": [f"Page 1–{page_count}"],
                "suggested_tags": [],
            },
        },
    )
    db.add(paper_node)

    generated_question = question is None and doc_class in {"research_paper", "technical_report"}
    if generated_question:
        question = CanvasNode(
            id=f"node-question-{uuid.uuid4().hex[:8]}",
            workspace_id=workspace.id,
            node_type="question",
            title="Formulated Research Question",
            summary=analysis["research_question"],
            status="active",
            source="Extracted from Paper",
            position_x=pos_x + 320.0,
            position_y=pos_y,
            node_metadata={"paper_id": paper.id, "derived_from": paper_node_id},
        )
        db.add(question)

    if question is not None:
        db.add(CanvasEdge(
            id=f"edge-{uuid.uuid4().hex[:8]}",
            workspace_id=workspace.id,
            source=paper_node_id,
            target=question.id,
            label="motivates" if generated_question else "informs",
            edge_type="smoothstep",
        ))
    workspace.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(paper)

    try:
        SnapshotService.capture_snapshot(
            workspace_id=workspace.id,
            event_type="paper_added",
            title=f"Paper Added: {paper.title[:50]}",
            description=f"Ingested a document with {page_count} pages and {len(analysis['key_claims'])} key claims.",
            db=db,
            extra_metadata={"paper_id": paper.id, "question_node_id": question.id if question else None},
        )
        if generated_question and question is not None:
            SnapshotService.capture_snapshot(
                workspace_id=workspace.id,
                event_type="question_created",
                title="Research Question Formulated",
                description=analysis["research_question"][:200],
                db=db,
                extra_metadata={"paper_id": paper.id, "question_node_id": question.id},
            )
    except Exception:
        pass

    from app.services.organization import suggest_organization
    if db.query(CanvasNode).filter_by(workspace_id=workspace.id).count() <= 500:
        suggest_organization(workspace.id, db)
    return PaperResponse(
        id=paper.id,
        paper_node_id=paper_node_id,
        question_node_id=question.id if question else None,
        title=paper.title,
        authors=paper.authors,
        abstract=paper.abstract,
        local_pdf_path=paper.local_pdf_path,
        source_url=paper.source_url,
        publication_year=paper.publication_year,
        checksum=paper.checksum,
        page_count=paper.page_count,
        document_classification=paper.document_classification,
        import_status=paper.import_status,
        is_duplicate=False,
        analysis=analysis,
        created_at=paper.created_at,
    )


@router.post("/upload", response_model=PaperResponse, status_code=status.HTTP_201_CREATED)
async def upload_and_analyze_pdf(
    workspace_id: str,
    file: UploadFile = File(...),
    question_id: str | None = Form(None),
    db: Session = Depends(get_db),
):
    """Analyze a PDF and connect it to an existing or extracted research question."""
    workspace = verify_workspace(workspace_id, db)
    question = find_question(workspace_id, question_id, db)

    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Only PDF files are supported for paper ingestion.")

    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="Uploaded PDF file is empty.")

    checksum = PaperAnalystService.compute_checksum(content)
    existing_paper = db.query(Paper).filter(
        Paper.workspace_id == workspace_id,
        Paper.checksum == checksum,
    ).first()
    if existing_paper:
        return _build_existing_paper_response(workspace_id, existing_paper, db)

    try:
        result = PaperAnalystService.analyze_pdf_bytes(content, file.filename)
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to process PDF: {str(e)}")

    return save_analyzed_paper(workspace, result, db, question=question)


@router.post("/url", response_model=PaperResponse, status_code=status.HTTP_201_CREATED)
def ingest_paper_url(
    workspace_id: str,
    payload: PaperUrlRequest,
    db: Session = Depends(get_db),
):
    """Analyze an open-access URL and connect it to an existing or extracted question."""
    workspace = verify_workspace(workspace_id, db)
    question = find_question(workspace_id, payload.question_id, db)

    try:
        result = PaperAnalystService.analyze_paper_url(payload.url)
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Failed to ingest paper from URL: {str(e)}")

    return save_analyzed_paper(workspace, result, db, source_url=payload.url, question=question)


@router.post("/{paper_id}/claim-to-node", status_code=status.HTTP_201_CREATED)
def convert_claim_to_node(
    workspace_id: str,
    paper_id: int,
    payload: ClaimToNodeRequest,
    db: Session = Depends(get_db)
):
    """Convert an extracted claim into an editable canvas node connected to the Paper node."""
    ws = verify_workspace(workspace_id, db)
    db_paper = db.query(Paper).filter(Paper.id == paper_id).first()
    if not db_paper:
        raise HTTPException(status_code=404, detail=f"Paper {paper_id} not found")

    # Find the paper node on canvas
    paper_node = db.query(CanvasNode).filter(
        CanvasNode.workspace_id == workspace_id,
        CanvasNode.node_type == "paper",
        CanvasNode.title == db_paper.title
    ).first()

    base_x = paper_node.position_x if paper_node else 200.0
    base_y = paper_node.position_y if paper_node else 200.0

    existing_claims = db.query(CanvasNode).filter(
        CanvasNode.workspace_id == workspace_id,
        CanvasNode.source == payload.source_reference
    ).count()

    node_id = f"node-{payload.target_node_type}-{uuid.uuid4().hex[:8]}"
    new_node = CanvasNode(
        id=node_id,
        workspace_id=workspace_id,
        node_type=payload.target_node_type,
        title=f"Claim: {payload.claim_text[:60]}...",
        summary=payload.claim_text,
        status="testable" if payload.target_node_type == "hypothesis" else "active",
        source=payload.source_reference,
        position_x=base_x + 320.0,
        position_y=base_y + 160.0 + (existing_claims * 80.0),
        node_metadata={
            "paper_id": db_paper.id,
            "claim_id": payload.claim_id,
            "source_reference": payload.source_reference,
        },
    )
    db.add(new_node)

    # If paper node exists, connect paper -> claim node
    if paper_node:
        edge = CanvasEdge(
            id=f"edge-{uuid.uuid4().hex[:8]}",
            workspace_id=workspace_id,
            source=paper_node.id,
            target=node_id,
            label="claims",
            edge_type="smoothstep",
        )
        db.add(edge)

    ws.updated_at = datetime.now(timezone.utc)
    db.commit()

    return {
        "status": "created",
        "node_id": node_id,
        "node_type": payload.target_node_type,
        "title": new_node.title,
    }


def _resolve_document_text(node: CanvasNode, paper: Paper | None) -> tuple[str, list[dict]]:
    pages_text: list[dict] = []
    if paper:
        meta_info = paper.metadata_info or {}
        pages_text = list(paper.pages_text or meta_info.get("pages_text") or [])
        paper_text = (
            meta_info.get("extracted_text")
            or paper.abstract
            or ""
        )
        if not pages_text and paper_text.strip():
            pages_text = [{"page": 1, "text": paper_text}]
    else:
        paper_text = ""

    if paper_text.strip() == "No abstract text detected in document.":
        paper_text = ""
    raw_text = paper_text or (node.summary or "")
    if not pages_text and raw_text.strip() and raw_text.strip() != "No abstract text detected in document.":
        pages_text = [{"page": 1, "text": raw_text}]
    return raw_text, pages_text


def _find_paper_for_node(workspace_id: str, node: CanvasNode, db: Session) -> Paper | None:
    meta = dict(node.node_metadata or {})
    paper = None
    if meta.get("paper_id"):
        paper = db.query(Paper).filter(Paper.id == meta["paper_id"], Paper.workspace_id == workspace_id).first()
    if not paper:
        paper = db.query(Paper).filter(Paper.workspace_id == workspace_id, Paper.title == node.title).first()
    return paper


def _locate_page_for_text(snippet: str, pages_text: list[dict]) -> str:
    needle = snippet[:60].lower().strip()
    for p in pages_text:
        p_text = (p.get("text") or "").lower()
        if needle and needle in p_text:
            return f"Page {p.get('page', 1)}"
    return f"Page {pages_text[0].get('page', 1)}" if pages_text else "Page 1"


@router.post("/{node_id}/analyze")
def analyze_document_node(
    workspace_id: str,
    node_id: str,
    db: Session = Depends(get_db),
):
    """Analyze an uploaded/linked document node, classify it, and persist content-grounded summary & findings."""
    import re
    ws = verify_workspace(workspace_id, db)
    node = db.query(CanvasNode).filter(
        CanvasNode.workspace_id == workspace_id,
        CanvasNode.id == node_id,
    ).first()
    if not node:
        raise HTTPException(status_code=404, detail=f"Document node '{node_id}' not found in workspace.")

    meta = dict(node.node_metadata or {})
    paper = _find_paper_for_node(workspace_id, node, db)
    raw_text, pages_text = _resolve_document_text(node, paper)
    if not raw_text.strip() or raw_text.strip() == "No abstract text detected in document.":
        raise HTTPException(
            status_code=422,
            detail="No extractable text found in this document. If it is a scanned PDF, please upload a text-searchable PDF or add notes manually.",
        )

    doc_category = meta.get("document_category") if meta.get("classification_overridden") else classify_document_content(raw_text, node.title)
    if paper:
        paper.document_classification = doc_category

    sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+", raw_text.replace("\n", " ")) if len(s.strip()) > 25]
    summary = " ".join(sentences[:2])[:400] if sentences else raw_text[:350].strip()
    later_sentences = [s for s in sentences[2:6] if s not in summary]
    key_info = later_sentences if later_sentences else [f"Document type: {doc_category.replace('_', ' ')}", f"Length: {len(raw_text)} characters"]
    findings = [s for s in sentences[:12] if any(w in s.lower() for w in ["show", "demonstrate", "improve", "result", "found", "reduce", "increase", "%"])][:3]

    entities = list(dict.fromkeys(re.findall(r"\b[A-Z][A-Za-z0-9&]+(?:\s+[A-Z][A-Za-z0-9&]+){1,4}\b", raw_text[:3000])))[:6]

    words = re.findall(r"\b[a-zA-Z]{4,}\b", raw_text[:3000].lower())
    stop = {"this", "that", "with", "from", "have", "were", "which", "their", "about", "there", "these", "using", "into", "between"}
    freq: dict[str, int] = {}
    for w in words:
        if w not in stop:
            freq[w] = freq.get(w, 0) + 1
    suggested_tags = [k for k, _ in sorted(freq.items(), key=lambda kv: kv[1], reverse=True)[:5]]

    obj_words = set(re.findall(r"\b[a-zA-Z]{4,}\b", (ws.description or "").lower()))
    overlap = obj_words.intersection(set(suggested_tags))
    relevance = (
        f"Directly relevant to workspace objective (shared concepts: {', '.join(sorted(overlap))})."
        if overlap
        else "Provides background context for the workspace."
    )

    next_actions = (
        ["Extract key claims to canvas", "Design CPU experiment", "Check evidence conflicts"]
        if doc_category in {"research_paper", "technical_report"}
        else ["Review key information", "Add personal notes", "Tag & organize"]
    )

    page_count = paper.page_count if paper and paper.page_count else len(pages_text) or 1
    analysis_mode = "deterministic_extraction"
    limitations_note = "Generated via local deterministic text extraction (no external LLM configured)."
    methodology = (paper.metadata_info or {}).get("method", "") if paper else ""

    analyst = get_paper_analyst()
    if isinstance(analyst, ConfigurableLLMAdapter):
        llm_out = analyst.complete_json(
            "Analyze the provided document strictly from its text and workspace objective. Never fabricate numbers or claims.",
            json.dumps({
                "title": node.title,
                "classification": doc_category,
                "workspace_objective": ws.description or "",
                "text": raw_text[:10000],
                "schema": {
                    "summary": "string",
                    "methodology": "string",
                    "important_findings": ["string"],
                    "key_information": ["string"],
                    "limitations": "string",
                    "relevance_to_objective": "string",
                },
            }),
        )
        if llm_out and llm_out.get("summary"):
            analysis_mode = "llm_enhanced"
            summary = str(llm_out["summary"])[:500]
            methodology = str(llm_out.get("methodology") or methodology)
            if isinstance(llm_out.get("key_information"), list) and llm_out["key_information"]:
                key_info = [str(k) for k in llm_out["key_information"]][:5]
            if doc_category in {"research_paper", "technical_report"} and isinstance(llm_out.get("important_findings"), list):
                findings = [str(f) for f in llm_out["important_findings"]][:5]
            limitations_note = str(llm_out.get("limitations") or limitations_note)
            relevance = str(llm_out.get("relevance_to_objective") or relevance)

    analysis = {
        "analysis_mode": analysis_mode,
        "document_title": node.title,
        "document_classification": doc_category,
        "summary": summary,
        "methodology": methodology,
        "key_information": key_info,
        "entities": entities,
        "important_findings": findings if doc_category in {"research_paper", "technical_report"} else [],
        "excerpts": sentences[:3],
        "page_references": [f"Page 1–{page_count}"] if page_count > 1 else ["Page 1"],
        "suggested_tags": suggested_tags,
        "limitations": limitations_note,
        "relevance_to_objective": relevance,
        "recommended_next_actions": next_actions,
        "analyzed_at": datetime.now(timezone.utc).isoformat(),
    }

    node.summary = summary
    node.node_metadata = {
        **meta,
        "document_category": doc_category,
        "tags": suggested_tags,
        "analysis": analysis,
    }
    ws.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(node)

    return {"node": node, "analysis": analysis}


class ExtractFactsRequest(BaseModel):
    apply: bool = False
    selected_facts: list[dict[str, object]] | None = None


@router.post("/{node_id}/extract-facts")
def extract_facts_from_node(
    workspace_id: str,
    node_id: str,
    payload: ExtractFactsRequest,
    db: Session = Depends(get_db),
):
    """Extract distinct, verifiable facts from a document node with real page references, preview, and duplicate prevention."""
    import hashlib
    import re
    ws = verify_workspace(workspace_id, db)
    node = db.query(CanvasNode).filter(
        CanvasNode.workspace_id == workspace_id,
        CanvasNode.id == node_id,
    ).first()
    if not node:
        raise HTTPException(status_code=404, detail=f"Document node '{node_id}' not found.")

    meta = dict(node.node_metadata or {})
    paper = _find_paper_for_node(workspace_id, node, db)
    raw_text, pages_text = _resolve_document_text(node, paper)

    existing_nodes = db.query(CanvasNode).filter(CanvasNode.workspace_id == workspace_id).all()
    existing_hashes = {
        (n.node_metadata or {}).get("fact_hash")
        for n in existing_nodes
        if (n.node_metadata or {}).get("fact_hash")
    }

    doc_cat = meta.get("document_category") or classify_document_content(raw_text, node.title)
    rel_label = "provides_evidence" if doc_cat in {"research_paper", "technical_report"} else "contains_fact"

    if not payload.apply:
        proposed = []
        seen_local = set()
        page_entries = pages_text or [{"page": 1, "text": raw_text}]
        for p_entry in page_entries:
            p_num = int(p_entry.get("page") or 1)
            p_text = re.sub(r"---\s*PAGE\s+\d+\s*---", " ", str(p_entry.get("text") or "")).replace("\n", " ")
            clauses = [
                c.strip()
                for c in re.split(r"(?<=[.!?])\s+|;\s+", p_text)
                if len(c.strip()) > 20
            ]
            for clause in clauses:
                norm = re.sub(r"[^\w\s]", "", re.sub(r"\s+", " ", clause.lower())).strip()
                fhash = hashlib.sha256(f"{workspace_id}:{node.id}:{norm}".encode()).hexdigest()[:16]
                if fhash in seen_local:
                    continue
                seen_local.add(fhash)
                proposed.append({
                    "id": f"fact-{fhash}",
                    "fact_hash": fhash,
                    "title": f"Fact {len(proposed) + 1}: {clause[:48]}{'...' if len(clause) > 48 else ''}",
                    "content": clause,
                    "category": doc_cat,
                    "source_document_id": node.id,
                    "page_reference": f"Page {p_num}",
                    "excerpt": clause,
                    "already_exists": fhash in existing_hashes,
                })
                if len(proposed) >= 12:
                    break
            if len(proposed) >= 12:
                break
        return {"proposed_facts": proposed, "relationship_label": rel_label}

    created_nodes = []
    reused_nodes = []
    skipped_count = 0
    facts_to_add = payload.selected_facts or []
    for idx, fact in enumerate(facts_to_add):
        content = str(fact.get("content") or "").strip()
        if not content:
            continue
        norm = re.sub(r"[^\w\s]", "", re.sub(r"\s+", " ", content.lower())).strip()
        fhash = str(fact.get("fact_hash") or hashlib.sha256(f"{workspace_id}:{node.id}:{norm}".encode()).hexdigest()[:16])
        new_id = f"node-fact-{fhash[:10]}"
        existing_node = db.query(CanvasNode).filter_by(workspace_id=workspace_id, id=new_id).first()
        if fhash in existing_hashes or existing_node is not None:
            reused_nodes.append(existing_node.id if existing_node else new_id)
            skipped_count += 1
            continue
        existing_hashes.add(fhash)
        new_node = CanvasNode(
            id=new_id,
            workspace_id=workspace_id,
            node_type="evidence",
            title=str(fact.get("title") or content[:60]),
            summary=content,
            status="active",
            source=node.title,
            position_x=node.position_x + 340.0,
            position_y=node.position_y + (idx * 170.0),
            node_metadata={
                "fact_hash": fhash,
                "source_document_id": node.id,
                "page_reference": fact.get("page_reference") or _locate_page_for_text(content, pages_text),
                "excerpt": str(fact.get("excerpt") or content),
                "category": fact.get("category", doc_cat),
            },
        )
        db.add(new_node)
        edge_id = f"edge-{hashlib.sha256(f'{workspace_id}:{node.id}:{new_id}:{rel_label}'.encode()).hexdigest()[:12]}"
        if not db.query(CanvasEdge).filter_by(workspace_id=workspace_id, id=edge_id).first():
            db.add(CanvasEdge(
                id=edge_id,
                workspace_id=workspace_id,
                source=node.id,
                target=new_id,
                label=rel_label,
                edge_type="smoothstep",
            ))
        created_nodes.append(new_id)

    if created_nodes:
        node.node_metadata = {**meta, "facts_extracted": True}
        ws.updated_at = datetime.now(timezone.utc)
        db.commit()

    return {
        "created_count": len(created_nodes),
        "reused_count": len(reused_nodes),
        "skipped_count": skipped_count,
        "created_node_ids": created_nodes,
        "reused_node_ids": reused_nodes,
        "message": "All available facts have already been extracted." if not created_nodes else f"Added {len(created_nodes)} new fact(s).",
    }


from app.access import require_workspace_owner


@router.get("/{paper_id}/file", dependencies=[Depends(require_workspace_owner)])
def get_paper_pdf_file(workspace_id: str, paper_id: int, db: Session = Depends(get_db)):
    """Serve the original uploaded PDF for the embedded document reader."""
    verify_workspace(workspace_id, db)
    paper = db.query(Paper).filter(Paper.id == paper_id, Paper.workspace_id == workspace_id).first()
    if not paper or not paper.local_pdf_path:
        raise HTTPException(status_code=404, detail="Original PDF file is not available in local storage.")
    if is_blob_reference(paper.local_pdf_path):
        try:
            content = read_private_file(paper.local_pdf_path)
        except FileNotFoundError as exc:
            raise HTTPException(404, "Original PDF file is not available.") from exc
        return Response(content, media_type="application/pdf", headers={"Cache-Control": "private, no-store"})
    from pathlib import Path
    from app.services.paper_analyst import UPLOAD_DIR
    pdf_path = Path(paper.local_pdf_path).resolve()
    if not pdf_path.is_relative_to(Path(UPLOAD_DIR).resolve()):
        raise HTTPException(status_code=403, detail="Original document is outside managed upload storage.")
    if not pdf_path.is_file():
        raise HTTPException(status_code=404, detail="Original PDF file is not available in local storage.")
    return FileResponse(pdf_path, media_type="application/pdf", filename=pdf_path.name)


@router.get("/{node_id}/reader")
def get_document_reader_data(workspace_id: str, node_id: str, db: Session = Depends(get_db)):
    """Return page-by-page extracted text, PDF viewer URL, and linked evidence excerpts for highlighting."""
    verify_workspace(workspace_id, db)
    node = db.query(CanvasNode).filter(CanvasNode.workspace_id == workspace_id, CanvasNode.id == node_id).first()
    if not node:
        raise HTTPException(status_code=404, detail=f"Document node '{node_id}' not found.")

    paper = _find_paper_for_node(workspace_id, node, db)
    raw_text, pages_text = _resolve_document_text(node, paper)
    has_pdf = bool(paper and paper.local_pdf_path and (
        is_blob_reference(paper.local_pdf_path) or os.path.isfile(paper.local_pdf_path)
    ))

    evidence_nodes = db.query(CanvasNode).filter(
        CanvasNode.workspace_id == workspace_id,
        CanvasNode.node_type == "evidence",
    ).all()
    highlights = []
    for ev in evidence_nodes:
        ev_meta = ev.node_metadata or {}
        if ev_meta.get("source_document_id") == node.id or ev.source == node.title:
            highlights.append({
                "node_id": ev.id,
                "title": ev.title,
                "excerpt": ev_meta.get("excerpt") or ev.summary or "",
                "page_reference": ev_meta.get("page_reference") or "Page 1",
            })

    return {
        "node_id": node.id,
        "paper_id": paper.id if paper else None,
        "title": node.title,
        "source_url": paper.source_url if paper else node.source,
        "has_pdf": has_pdf,
        "pdf_path": f"/api/v1/workspaces/{workspace_id}/papers/{paper.id}/file" if has_pdf and paper else None,
        "page_count": len(pages_text) or (paper.page_count if paper else 1),
        "pages": pages_text,
        "raw_text": raw_text,
        "highlights": highlights,
    }


class DocumentQuestionRequest(BaseModel):
    question: str = Field(..., min_length=2, max_length=1000)


@router.post("/{node_id}/ask")
def ask_document_question(
    workspace_id: str,
    node_id: str,
    payload: DocumentQuestionRequest,
    db: Session = Depends(get_db),
):
    """Feature 15: Answer a researcher question grounded strictly in the target document's pages."""
    verify_workspace(workspace_id, db)
    node = db.query(CanvasNode).filter(CanvasNode.workspace_id == workspace_id, CanvasNode.id == node_id).first()
    if not node:
        raise HTTPException(status_code=404, detail=f"Document node '{node_id}' not found.")

    paper = _find_paper_for_node(workspace_id, node, db)
    _, pages_text = _resolve_document_text(node, paper)
    result = answer_document_question(payload.question.strip(), pages_text, node.title)
    if not result.get('supported'):
        result['answer'] = 'Not supported by the document. ' + result['answer']
    return result


@router.get("/{node_id}/read")
def read_document_node(workspace_id: str, node_id: str, db: Session = Depends(get_db)):
    """Compatibility alias for the existing inline document reader."""
    return get_document_reader_data(workspace_id, node_id, db)
