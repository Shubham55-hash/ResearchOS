import hashlib
import json
import re
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from sqlalchemy.orm import Session

from app.models.agent_task import AgentTask
from app.models.canvas import CanvasEdge, CanvasNode
from app.models.experiment import ExperimentRun
from app.models.intelligence import EvidenceConflict, ResearchMemory
from app.models.organization import OrganizationSuggestion
from app.models.paper import Paper
from app.models.workspace import Workspace
from app.schemas.canvas import NodeResponse
from app.services.llm_adapter import ConfigurableLLMAdapter, get_paper_analyst
from app.services.snapshot_service import SnapshotService
from app.services.workflow_service import compute_workspace_workflow


def _extract_keywords(text: str) -> List[str]:
    words = re.findall(r"\b[a-zA-Z]{4,}\b", (text or "").lower())
    stops = {
        "this", "that", "with", "from", "have", "were", "which", "their", "about",
        "there", "these", "using", "into", "between", "study", "paper", "research",
        "results", "method", "approach", "data", "analysis",
    }
    return [w for w in words if w not in stops]


def identify_research_gaps(workspace_id: str, db: Session) -> Dict[str, Any]:
    """Analyze workspace papers, limitations, conflicts, and objective to propose grounded research questions."""
    ws = db.query(Workspace).filter(Workspace.id == workspace_id).first()
    if not ws:
        return {"proposals": [], "analysis_mode": "deterministic_extraction"}

    nodes = db.query(CanvasNode).filter(CanvasNode.workspace_id == workspace_id).all()
    papers = db.query(Paper).filter(Paper.workspace_id == workspace_id).all()
    conflicts = db.query(EvidenceConflict).filter(EvidenceConflict.workspace_id == workspace_id).all()

    sci_docs = [
        n for n in nodes
        if n.node_type in {"paper", "document", "webpage"}
        and (n.node_metadata or {}).get("document_category") not in {"business_document", "unknown"}
    ]
    evidence_nodes = [n for n in nodes if n.node_type == "evidence"]
    existing_questions = {n.title.strip().lower() for n in nodes if n.node_type == "question"}

    if not sci_docs and not evidence_nodes and not conflicts and not (ws.description or "").strip():
        return {
            "proposals": [],
            "analysis_mode": "deterministic_extraction",
            "message": "Import scientific papers, extract evidence, or define a research objective first.",
        }

    # Guard against business-document-only workspaces
    all_docs = [n for n in nodes if n.node_type in {"paper", "document", "webpage"}]
    if all_docs and not sci_docs and not evidence_nodes:
        return {
            "proposals": [],
            "analysis_mode": "deterministic_extraction",
            "message": "This workspace contains only non-scientific reference documents; scientific research gaps are not generated.",
        }

    proposals: List[Dict[str, Any]] = []
    analyst = get_paper_analyst()
    analysis_mode = "deterministic_extraction"

    source_context = [
        {
            "node_id": d.id,
            "title": d.title,
            "summary": (d.summary or "")[:300],
            "limitations": ((d.node_metadata or {}).get("analysis") or {}).get("limitations", ""),
            "findings": ((d.node_metadata or {}).get("analysis") or {}).get("important_findings", []),
        }
        for d in sci_docs[:6]
    ]
    conflict_context = [
        {
            "id": c.id,
            "claim_a": c.claim_a_text[:200],
            "claim_b": c.claim_b_text[:200],
            "explanation": c.conflict_explanation[:240],
        }
        for c in conflicts[:4]
    ]

    if isinstance(analyst, ConfigurableLLMAdapter):
        llm_res = analyst.complete_json(
            "Identify meaningful unresolved research questions strictly within the supplied workspace sources, limitations, and conflicts. "
            "Never claim a gap exists across all scientific literature without evidence; frame gaps relative to the analyzed workspace sources.",
            json.dumps({
                "objective": ws.description or ws.name,
                "documents": source_context,
                "evidence": [{"id": e.id, "title": e.title, "summary": (e.summary or "")[:200]} for e in evidence_nodes[:6]],
                "conflicts": conflict_context,
                "schema": {
                    "proposals": [
                        {
                            "question": "string (ending with ?)",
                            "identified_gap": "string",
                            "suggested_investigation": "string",
                            "source_ids": ["node_id"],
                        }
                    ]
                },
            }),
        )
        if llm_res and isinstance(llm_res.get("proposals"), list) and llm_res["proposals"]:
            analysis_mode = "llm_enhanced"
            node_map = {n.id: n for n in nodes}
            for idx, item in enumerate(llm_res["proposals"][:4], 1):
                if not isinstance(item, dict) or not item.get("question"):
                    continue
                q_text = str(item["question"]).strip()
                if q_text.lower() in existing_questions:
                    continue
                refs = [
                    {"node_id": sid, "title": node_map[sid].title}
                    for sid in (item.get("source_ids") or [])
                    if sid in node_map
                ]
                proposals.append({
                    "id": f"gap-{uuid.uuid4().hex[:8]}",
                    "question": q_text,
                    "identified_gap": str(item.get("identified_gap") or "Remains open across the analyzed workspace sources."),
                    "suggested_investigation": str(item.get("suggested_investigation") or "Design a controlled comparison."),
                    "source_references": refs,
                    "caveat": "Scoped to the currently analyzed workspace sources rather than the entire scientific literature.",
                    "analysis_mode": analysis_mode,
                })

    if not proposals:
        # 1. Generate from unresolved conflicts first
        for c in conflicts[:2]:
            q_text = f"Under identical dataset and evaluation conditions, how do the conflicting findings between {c.source_a[:35]} and {c.source_b[:35]} resolve?"
            if q_text.lower() not in existing_questions:
                proposals.append({
                    "id": f"gap-{hashlib.sha256(c.id.encode()).hexdigest()[:8]}",
                    "question": q_text,
                    "identified_gap": c.conflict_explanation,
                    "suggested_investigation": "Conduct a controlled evaluation comparing both methods on a common dataset and split.",
                    "source_references": [
                        {"node_id": str(c.paper_a_id or ""), "title": c.source_a},
                        {"node_id": str(c.paper_b_id or ""), "title": c.source_b},
                    ],
                    "caveat": "Based on divergent claims observed inside this workspace.",
                    "analysis_mode": analysis_mode,
                })

        # 2. Generate from documented paper limitations or extracted findings
        for doc in sci_docs[:3]:
            meta = doc.node_metadata or {}
            analysis = meta.get("analysis") or {}
            lims = analysis.get("limitations")
            lim_text = lims[0] if isinstance(lims, list) and lims else (str(lims) if lims else "")
            paper_rec = next((p for p in papers if p.id == meta.get("paper_id")), None)
            if not lim_text and paper_rec:
                p_lims = (paper_rec.metadata_info or {}).get("limitations") or []
                if p_lims:
                    lim_text = str(p_lims[0])

            kw = _extract_keywords(f"{ws.description or ''} {doc.title} {doc.summary or ''}")
            focus = " ".join(dict.fromkeys(kw[:4])) or doc.title[:50]
            if lim_text and "no external llm" not in lim_text.lower():
                q_text = f"Can a controlled experiment address the limitation reported in '{doc.title[:45]}': {lim_text[:90].rstrip('.')}?"
                gap_desc = f"Recorded limitation in '{doc.title}': {lim_text}"
            else:
                q_text = f"How do competing methods perform on {focus} when evaluated on the same dataset and split?"
                gap_desc = f"The relative performance and generalization across {focus} remain unverified within the workspace's current evidence."

            if q_text.lower() not in existing_questions:
                proposals.append({
                    "id": f"gap-{hashlib.sha256(f'{doc.id}:{q_text}'.encode()).hexdigest()[:8]}",
                    "question": q_text,
                    "identified_gap": gap_desc,
                    "suggested_investigation": "Formulate a testable hypothesis and run a controlled CPU comparison.",
                    "source_references": [{"node_id": doc.id, "title": doc.title}],
                    "caveat": "Scoped to the currently imported workspace sources; does not claim a literature-wide gap.",
                    "analysis_mode": analysis_mode,
                })

        # 3. Objective-grounded fallback when workspace only has objective or evidence
        if not proposals and ((ws.description or "").strip() or evidence_nodes):
            topic = (ws.description or "").strip() or (evidence_nodes[0].title if evidence_nodes else ws.name)
            q_text = f"What empirical factors most strongly drive outcomes for: {topic[:110].rstrip('.')}?"
            if q_text.lower() not in existing_questions:
                proposals.append({
                    "id": f"gap-{hashlib.sha256(q_text.encode()).hexdigest()[:8]}",
                    "question": q_text,
                    "identified_gap": "No controlled hypothesis or comparative experiment has yet been evaluated for this objective.",
                    "suggested_investigation": "Collect relevant baseline evidence and evaluate candidate models under identical conditions.",
                    "source_references": [{"node_id": e.id, "title": e.title} for e in evidence_nodes[:2]],
                    "caveat": "Derived from workspace objective and saved evidence.",
                    "analysis_mode": analysis_mode,
                })

    return {"proposals": proposals[:5], "analysis_mode": analysis_mode}


def approve_research_question(
    workspace_id: str,
    question: str,
    identified_gap: str,
    suggested_investigation: str,
    source_ids: List[str],
    db: Session,
) -> Dict[str, Any]:
    """Materialize a reviewed research question node and link it to supporting sources."""
    ws = db.query(Workspace).filter(Workspace.id == workspace_id).first()
    if not ws:
        raise ValueError("Workspace not found")

    clean_q = question.strip()
    existing = db.query(CanvasNode).filter(
        CanvasNode.workspace_id == workspace_id,
        CanvasNode.node_type == "question",
    ).all()
    for ex in existing:
        if ex.title.strip().lower() == clean_q.lower():
            return {"node": NodeResponse.model_validate(ex).model_dump(), "reused": True}

    count = db.query(CanvasNode).filter(CanvasNode.workspace_id == workspace_id).count()
    q_id = f"node-question-{uuid.uuid4().hex[:8]}"
    q_node = CanvasNode(
        id=q_id,
        workspace_id=workspace_id,
        node_type="question",
        title=clean_q[:255],
        summary=f"{identified_gap}\n\nSuggested investigation: {suggested_investigation}".strip(),
        status="active",
        source="Research Gap Identification",
        position_x=220.0 + (count % 3) * 280.0,
        position_y=240.0 + (count // 3) * 180.0,
        node_metadata={
            "identified_gap": identified_gap,
            "suggested_investigation": suggested_investigation,
            "source_ids": source_ids,
        },
    )
    db.add(q_node)

    valid_sources = {
        n.id for n in db.query(CanvasNode).filter(CanvasNode.workspace_id == workspace_id, CanvasNode.id.in_(source_ids)).all()
    } if source_ids else set()
    for sid in valid_sources:
        db.add(CanvasEdge(
            id=f"edge-{uuid.uuid4().hex[:8]}",
            workspace_id=workspace_id,
            source=sid,
            target=q_id,
            label="motivates",
            rationale=identified_gap[:240],
        ))

    ws.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(q_node)

    try:
        SnapshotService.capture_snapshot(
            workspace_id=workspace_id,
            event_type="question_created",
            title=f"Question Added: {q_node.title[:50]}",
            description=identified_gap[:200],
            db=db,
            extra_metadata={"node_id": q_node.id},
        )
    except Exception:
        pass

    db.refresh(q_node)
    return {"node": NodeResponse.model_validate(q_node).model_dump(), "reused": False}


def propose_hypotheses(
    workspace_id: str,
    question_id: Optional[str],
    evidence_ids: List[str],
    db: Session,
) -> Dict[str, Any]:
    """Generate testable hypothesis proposals grounded in a research question and workspace evidence."""
    ws = db.query(Workspace).filter(Workspace.id == workspace_id).first()
    if not ws:
        return {"proposals": [], "analysis_mode": "deterministic_extraction"}

    nodes = db.query(CanvasNode).filter(CanvasNode.workspace_id == workspace_id).all()
    node_map = {n.id: n for n in nodes}

    question_node = node_map.get(question_id) if question_id else next((n for n in nodes if n.node_type == "question"), None)
    ev_nodes = [node_map[eid] for eid in evidence_ids if eid in node_map] if evidence_ids else [n for n in nodes if n.node_type == "evidence"][:5]
    sci_docs = [
        n for n in nodes
        if n.node_type in {"paper", "document", "webpage"}
        and (n.node_metadata or {}).get("document_category") not in {"business_document", "unknown"}
    ]

    if not question_node and not ev_nodes and not sci_docs:
        return {
            "proposals": [],
            "analysis_mode": "deterministic_extraction",
            "message": "Add a research question or scientific evidence before generating hypotheses.",
        }

    analyst = get_paper_analyst()
    analysis_mode = "deterministic_extraction"
    proposals: List[Dict[str, Any]] = []

    if isinstance(analyst, ConfigurableLLMAdapter):
        llm_res = analyst.complete_json(
            "Convert the research question and workspace evidence into testable scientific hypotheses. "
            "Every hypothesis must specify independent_variable, dependent_variable, controlled_conditions, validation_method, and rationale.",
            json.dumps({
                "objective": ws.description or ws.name,
                "question": question_node.title if question_node else "",
                "evidence": [{"id": e.id, "title": e.title, "summary": (e.summary or "")[:240]} for e in ev_nodes],
                "schema": {
                    "proposals": [
                        {
                            "title": "string",
                            "statement": "string",
                            "independent_variable": "string",
                            "dependent_variable": "string",
                            "controlled_conditions": "string",
                            "validation_method": "string",
                            "rationale": "string",
                        }
                    ]
                },
            }),
        )
        if llm_res and isinstance(llm_res.get("proposals"), list):
            analysis_mode = "llm_enhanced"
            for item in llm_res["proposals"][:3]:
                if not isinstance(item, dict) or not item.get("statement"):
                    continue
                proposals.append({
                    "id": f"hyp-{uuid.uuid4().hex[:8]}",
                    "title": str(item.get("title") or item["statement"][:70]),
                    "statement": str(item["statement"]),
                    "independent_variable": str(item.get("independent_variable") or "Model architecture / feature configuration"),
                    "dependent_variable": str(item.get("dependent_variable") or "Evaluation error metric (MAE / RMSE)"),
                    "controlled_conditions": str(item.get("controlled_conditions") or "Same dataset, feature pipeline, and chronological split"),
                    "validation_method": str(item.get("validation_method") or "Controlled comparative experiment"),
                    "rationale": str(item.get("rationale") or "Grounded in workspace evidence."),
                    "question_id": question_node.id if question_node else None,
                    "evidence_ids": [e.id for e in ev_nodes],
                    "is_verified_finding": False,
                    "analysis_mode": analysis_mode,
                })

    if not proposals:
        q_text = question_node.title if question_node else (ws.description or ws.name)
        combined = f"{q_text} {' '.join(e.summary or e.title for e in ev_nodes)}".lower()
        is_forecasting = any(k in combined for k in ["forecast", "demand", "electricity", "boosting", "gbdt", "time", "ridge", "mae"])
        if is_forecasting:
            proposals.append({
                "id": f"hyp-{uuid.uuid4().hex[:8]}",
                "title": "Non-linear Gradient Boosting reduces forecasting MAE vs Ridge baseline",
                "statement": "Gradient boosting models incorporating weather and historical lag features will produce lower forecasting error than an autoregressive linear Ridge baseline.",
                "independent_variable": "Forecasting algorithm (HistGradientBoosting vs Ridge)",
                "dependent_variable": "Mean Absolute Error (MAE) and RMSE",
                "controlled_conditions": "Same dataset, feature set, random seed (42), and chronological 80/20 split",
                "validation_method": "Comparative local CPU forecasting experiment",
                "rationale": f"Derived from question '{q_text[:90]}' and {len(ev_nodes)} evidence item(s).",
                "question_id": question_node.id if question_node else None,
                "evidence_ids": [e.id for e in ev_nodes],
                "is_verified_finding": False,
                "analysis_mode": analysis_mode,
            })
        else:
            ev_hint = ev_nodes[0].summary[:120] if ev_nodes and ev_nodes[0].summary else "collected workspace evidence"
            proposals.append({
                "id": f"hyp-{uuid.uuid4().hex[:8]}",
                "title": f"Testable prediction for: {q_text[:60]}",
                "statement": f"Controlling dataset and split conditions for '{q_text[:90]}', the proposed method will measurably outperform the baseline approach ({ev_hint}).",
                "independent_variable": "Experimental method or parameter variation",
                "dependent_variable": "Primary quantitative evaluation metric",
                "controlled_conditions": "Identical dataset partition, preprocessing, and random seed",
                "validation_method": "Controlled baseline vs variation experiment",
                "rationale": f"Synthesized from workspace question and {len(ev_nodes)} supporting evidence item(s).",
                "question_id": question_node.id if question_node else None,
                "evidence_ids": [e.id for e in ev_nodes],
                "is_verified_finding": False,
                "analysis_mode": analysis_mode,
            })

    return {"proposals": proposals, "analysis_mode": analysis_mode}


def approve_hypothesis(
    workspace_id: str,
    title: str,
    statement: str,
    independent_variable: str,
    dependent_variable: str,
    controlled_conditions: str,
    validation_method: str,
    rationale: str,
    question_id: Optional[str],
    evidence_ids: List[str],
    db: Session,
) -> Dict[str, Any]:
    """Approve and materialize a structured hypothesis node with semantic edges."""
    ws = db.query(Workspace).filter(Workspace.id == workspace_id).first()
    if not ws:
        raise ValueError("Workspace not found")

    clean_title = title.strip() or statement.strip()[:100]
    existing = db.query(CanvasNode).filter(
        CanvasNode.workspace_id == workspace_id,
        CanvasNode.node_type == "hypothesis",
    ).all()
    for ex in existing:
        if ex.title.strip().lower() == clean_title.lower():
            return {"node": NodeResponse.model_validate(ex).model_dump(), "reused": True}

    count = db.query(CanvasNode).filter(CanvasNode.workspace_id == workspace_id).count()
    h_id = f"node-hyp-{uuid.uuid4().hex[:8]}"
    h_node = CanvasNode(
        id=h_id,
        workspace_id=workspace_id,
        node_type="hypothesis",
        title=clean_title[:255],
        summary=statement.strip(),
        status="testable",
        source="Proposed Hypothesis (Unverified Prediction)",
        position_x=380.0 + (count % 3) * 260.0,
        position_y=360.0 + (count // 3) * 180.0,
        node_metadata={
            "independent_variable": independent_variable.strip(),
            "dependent_variable": dependent_variable.strip(),
            "controlled_conditions": controlled_conditions.strip(),
            "validation_method": validation_method.strip(),
            "rationale": rationale.strip(),
            "is_verified_finding": False,
            "question_id": question_id,
            "evidence_ids": evidence_ids,
        },
    )
    db.add(h_node)

    if question_id:
        q_node = db.query(CanvasNode).filter(CanvasNode.workspace_id == workspace_id, CanvasNode.id == question_id).first()
        if q_node:
            db.add(CanvasEdge(
                id=f"edge-{uuid.uuid4().hex[:8]}",
                workspace_id=workspace_id,
                source=q_node.id,
                target=h_id,
                label="motivates",
                rationale=rationale[:240],
            ))

    if evidence_ids:
        ev_nodes = db.query(CanvasNode).filter(CanvasNode.workspace_id == workspace_id, CanvasNode.id.in_(evidence_ids)).all()
        for ev in ev_nodes:
            db.add(CanvasEdge(
                id=f"edge-{uuid.uuid4().hex[:8]}",
                workspace_id=workspace_id,
                source=ev.id,
                target=h_id,
                label="supports",
                rationale="Evidence informs testable hypothesis.",
            ))

    ws.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(h_node)

    try:
        SnapshotService.capture_snapshot(
            workspace_id=workspace_id,
            event_type="hypothesis_created",
            title=f"Hypothesis Approved: {h_node.title[:50]}",
            description=statement[:200],
            db=db,
            extra_metadata={"node_id": h_node.id},
        )
    except Exception:
        pass

    db.refresh(h_node)
    return {"node": NodeResponse.model_validate(h_node).model_dump(), "reused": False}


def get_copilot_context(workspace_id: str, selected_node_id: Optional[str], db: Session) -> Dict[str, Any]:
    """Gather objective, selected node, workflow, pending approvals, and relevant research memory for Copilot."""
    ws = db.query(Workspace).filter(Workspace.id == workspace_id).first()
    if not ws:
        return {}

    workflow = compute_workspace_workflow(workspace_id, db)
    selected_node = (
        db.query(CanvasNode).filter(CanvasNode.workspace_id == workspace_id, CanvasNode.id == selected_node_id).first()
        if selected_node_id
        else None
    )

    pending_tasks = db.query(AgentTask).filter(AgentTask.workspace_id == workspace_id, AgentTask.status == "proposed").all()
    pending_runs = db.query(ExperimentRun).filter(ExperimentRun.workspace_id == workspace_id, ExperimentRun.status == "proposed").all()
    pending_org = db.query(OrganizationSuggestion).filter(OrganizationSuggestion.workspace_id == workspace_id, OrganizationSuggestion.status == "proposed").all()

    memories = (
        db.query(ResearchMemory)
        .filter(ResearchMemory.workspace_id == workspace_id)
        .order_by(ResearchMemory.created_at.desc())
        .limit(5)
        .all()
    )
    conflicts = db.query(EvidenceConflict).filter(EvidenceConflict.workspace_id == workspace_id).all()

    return {
        "workspace_id": workspace_id,
        "workspace_name": ws.name,
        "objective": ws.description or "",
        "selected_node": {
            "id": selected_node.id,
            "node_type": selected_node.node_type,
            "title": selected_node.title,
            "summary": selected_node.summary,
            "status": selected_node.status,
        } if selected_node else None,
        "workflow": workflow,
        "pending_approvals": {
            "agent_tasks": [{"id": t.id, "agent": t.agent_name, "description": t.task_description} for t in pending_tasks],
            "experiments": [{"id": r.id, "name": r.name} for r in pending_runs],
            "organization": [{"id": o.id, "kind": o.kind, "title": (o.payload or {}).get("title", "")} for o in pending_org],
            "total": len(pending_tasks) + len(pending_runs) + len(pending_org),
        },
        "relevant_memories": [
            {
                "id": m.id,
                "experiment_name": m.experiment_name,
                "outcome": m.outcome,
                "summary": m.solution_summary or m.error_message or "",
            }
            for m in memories
        ],
        "conflicts_count": len(conflicts),
    }


def copilot_chat(
    workspace_id: str,
    message: str,
    selected_node_id: Optional[str],
    db: Session,
) -> Dict[str, Any]:
    """Answer researcher queries grounded in workspace state and propose executable application actions."""
    ctx = get_copilot_context(workspace_id, selected_node_id, db)
    if not ctx:
        raise ValueError("Workspace not found")

    nodes = db.query(CanvasNode).filter(CanvasNode.workspace_id == workspace_id).all()
    runs = db.query(ExperimentRun).filter(ExperimentRun.workspace_id == workspace_id).all()

    q_terms = set(_extract_keywords(message))
    scored_nodes = []
    for n in nodes:
        text = f"{n.title} {n.summary or ''} {n.source or ''}"
        n_terms = set(_extract_keywords(text))
        overlap = len(q_terms.intersection(n_terms))
        if n.id == selected_node_id:
            overlap += 3
        if overlap > 0:
            scored_nodes.append((overlap, n))
    scored_nodes.sort(key=lambda pair: pair[0], reverse=True)
    top_nodes = [n for _, n in scored_nodes[:5]]
    if not top_nodes:
        top_nodes = nodes[:4]

    proposed_actions: List[Dict[str, Any]] = []
    msg_low = message.lower()

    if any(k in msg_low for k in ["gap", "question", "unresolved", "what next", "investigate"]):
        proposed_actions.append({"key": "identify_gaps", "label": "Identify Research Gaps & Questions"})
    if any(k in msg_low for k in ["hypothes", "predict", "testable"]):
        proposed_actions.append({"key": "generate_hypothesis", "label": "Generate Testable Hypothesis"})
    if any(k in msg_low for k in ["experiment", "run", "model", "benchmark", "test"]):
        proposed_actions.append({"key": "open_experiments", "label": "Open Experiment Runner"})
    if any(k in msg_low for k in ["conflict", "disagree", "contradict"]):
        proposed_actions.append({"key": "open_conflicts", "label": "Inspect Evidence Conflicts"})
    if any(k in msg_low for k in ["memory", "fail", "error", "fix"]):
        proposed_actions.append({"key": "open_memories", "label": "Search Research Memory"})
    if any(k in msg_low for k in ["paper", "upload", "import", "pdf"]):
        proposed_actions.append({"key": "import_document", "label": "Import Research Paper"})

    next_act = (ctx.get("workflow") or {}).get("next_action")
    if next_act and not any(a["key"] == next_act.get("key") for a in proposed_actions):
        proposed_actions.append({
            "key": next_act["key"],
            "label": next_act["label"],
            "target_id": next_act.get("target_id"),
        })

    analyst = get_paper_analyst()
    analysis_mode = "deterministic_extraction"
    reply = ""

    if isinstance(analyst, ConfigurableLLMAdapter):
        llm_reply = analyst.complete_text(
            "You are ResearchOS Copilot. Answer concisely using ONLY the supplied workspace objective, nodes, experiments, and memories. "
            "If something is not present in the workspace, state that clearly without fabricating results.",
            json.dumps({
                "question": message,
                "objective": ctx["objective"],
                "selected_node": ctx["selected_node"],
                "relevant_nodes": [{"id": n.id, "type": n.node_type, "title": n.title, "summary": (n.summary or "")[:240]} for n in top_nodes],
                "experiments": [{"name": r.name, "status": r.status, "metrics": r.metrics} for r in runs[:5]],
                "memories": ctx["relevant_memories"],
                "pending_approvals": ctx["pending_approvals"]["total"],
            }),
        )
        if llm_reply:
            analysis_mode = "llm_enhanced"
            reply = llm_reply

    if not reply:
        parts = []
        if ctx["selected_node"]:
            sn = ctx["selected_node"]
            parts.append(f"Focusing on selected {sn['node_type']} '{sn['title']}' ({sn['status']}).")
        if top_nodes:
            refs = "; ".join(f"[{n.node_type}] {n.title}" for n in top_nodes[:3])
            parts.append(f"Relevant workspace items: {refs}.")
        completed = [r for r in runs if r.status == "completed"]
        if completed:
            latest = completed[0]
            mae = (latest.metrics or {}).get("enhanced_mae_mw")
            parts.append(
                f"Latest completed experiment '{latest.name}'" + (f" measured MAE {mae} MW." if mae is not None else " completed.")
            )
        if ctx["pending_approvals"]["total"] > 0:
            parts.append(f"You have {ctx['pending_approvals']['total']} item(s) awaiting researcher approval.")
        if next_act:
            parts.append(f"Recommended next step: {next_act['label']} — {next_act['reason']}")
        reply = " ".join(parts) if parts else "Your workspace is empty. Start by setting an objective or importing a research paper."

    return {
        "reply": reply,
        "analysis_mode": analysis_mode,
        "grounded_sources": [{"id": n.id, "node_type": n.node_type, "title": n.title} for n in top_nodes],
        "proposed_actions": proposed_actions[:4],
        "context": ctx,
    }
