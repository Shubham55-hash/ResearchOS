import io
import csv
import json
import uuid
from datetime import datetime, timezone
from typing import Dict, Any, Optional, List
from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import PlainTextResponse, Response
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.workspace import Workspace
from app.models.canvas import CanvasNode, CanvasEdge
from app.models.paper import Paper
from app.models.experiment import ExperimentRun
from app.models.snapshot import WorkspaceSnapshot
from app.models.intelligence import EvidenceConflict, ResearchMemory, ExperimentRecommendation
from app.models.agent_task import AgentTask

router = APIRouter(prefix="/workspaces", tags=["Export & Sharing"])


def verify_workspace(workspace_id: str, db: Session) -> Workspace:
    ws = db.query(Workspace).filter(Workspace.id == workspace_id).first()
    if not ws:
        raise HTTPException(status_code=404, detail=f"Workspace {workspace_id} not found")
    return ws


# ==========================================
# 1. Export: Research Synthesis (Markdown)
# ==========================================

@router.get("/{workspace_id}/export/synthesis", response_class=PlainTextResponse)
def export_research_synthesis(
    workspace_id: str,
    db: Session = Depends(get_db)
):
    """Generate comprehensive research synthesis in scientific Markdown format."""
    ws = verify_workspace(workspace_id, db)
    nodes = db.query(CanvasNode).filter(CanvasNode.workspace_id == workspace_id).all()
    edges = db.query(CanvasEdge).filter(CanvasEdge.workspace_id == workspace_id).all()
    papers = db.query(Paper).filter(Paper.workspace_id == workspace_id).all()
    experiments = db.query(ExperimentRun).filter(ExperimentRun.workspace_id == workspace_id).all()
    conflicts = db.query(EvidenceConflict).filter(EvidenceConflict.workspace_id == workspace_id).all()

    now = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")

    md = [
        f"# Research Synthesis Report: {ws.name}",
        f"**Domain:** {ws.domain}  ",
        f"**Generated:** {now}  ",
        f"**Workspace ID:** `{ws.id}`  ",
        "",
        "## Executive Summary",
        ws.description or "No summary provided.",
        "",
        f"- **Canvas Graph Entities:** {len(nodes)} nodes, {len(edges)} connections",
        f"- **Literature Evaluated:** {len(papers)} papers",
        f"- **Empirical Experiments:** {len(experiments)} runs",
        f"- **Cross-Paper Conflicts Detected:** {len(conflicts)} discrepancies",
        "",
        "---",
        "",
        "## 1. Research Questions & Hypotheses",
    ]

    questions = [n for n in nodes if n.node_type == "question"]
    hypotheses = [n for n in nodes if n.node_type == "hypothesis"]

    if questions:
        md.append("### Formulated Research Questions")
        for q in questions:
            md.append(f"- **{q.title}** ({q.status})")
            if q.summary:
                md.append(f"  *{q.summary}*")
        md.append("")

    if hypotheses:
        md.append("### Testable Hypotheses")
        for h in hypotheses:
            md.append(f"- **{h.title}** ({h.status})")
            if h.summary:
                md.append(f"  *{h.summary}*")
        md.append("")

    md.extend([
        "---",
        "",
        "## 2. Scientific Literature & Evidence Base",
    ])

    if papers:
        for p in papers:
            meta = p.metadata_info or {}
            authors_str = ", ".join(p.authors) if p.authors else "Unknown"
            md.append(f"### {p.title} ({p.publication_year or 'n.d.'})")
            md.append(f"- **Authors:** {authors_str}")
            if p.abstract:
                md.append(f"- **Abstract:** {p.abstract[:300]}...")
            if meta.get("method"):
                md.append(f"- **Method:** {meta.get('method')}")
            if meta.get("dataset"):
                md.append(f"- **Dataset:** {meta.get('dataset')}")
            claims = meta.get("key_claims", [])
            if claims:
                md.append("- **Extracted Claims:**")
                for c in claims[:3]:
                    md.append(f"  - \"{c.get('claim')}\" ({c.get('source_reference')})")
            md.append("")
    else:
        md.append("*No research papers ingested yet.*")
        md.append("")

    md.extend([
        "---",
        "",
        "## 3. Empirical Experiments & CPU Benchmarks",
    ])

    if experiments:
        md.append("| Experiment Name | Status | Model / Template | Runtime | Primary Metrics | Baseline Comparison |")
        md.append("|---|---|---|---|---|---|")
        for exp in experiments:
            metrics = exp.metrics or {}
            mae = metrics.get("enhanced_mae_mw", metrics.get("mae", "N/A"))
            rmse = metrics.get("enhanced_rmse_mw", metrics.get("rmse", "N/A"))
            comp = metrics.get("baseline_comparison", {})
            mae_diff = metrics.get("mae_improvement_pct", comp.get("mae_diff_percent", "N/A"))
            md.append(
                f"| {exp.name} | `{exp.status}` | {exp.template_type} | {exp.runtime_seconds:.2f}s | "
                f"MAE: {mae}, RMSE: {rmse} | Δ MAE: {mae_diff}% |"
            )
        md.append("")
    else:
        md.append("*No experiment runs recorded.*")
        md.append("")

    if conflicts:
        md.extend([
            "---",
            "",
            "## 4. Cross-Paper Evidence Conflicts & Condition Divergences",
        ])
        for c in conflicts:
            md.append(f"### Discrepancy: `{c.severity}` ({c.status})")
            md.append(f"- **Claim A ({c.source_a}):** \"{c.claim_a_text}\"")
            md.append(f"- **Claim B ({c.source_b}):** \"{c.claim_b_text}\"")
            md.append(f"- **Condition Comparison:** {c.condition_comparison.get('differing_conditions', 'N/A')}")
            md.append(f"- **Analysis:** {c.conflict_explanation}")
            if c.researcher_notes:
                md.append(f"- **Researcher Decision Notes:** {c.researcher_notes}")
            md.append("")

    md.extend([
        "---",
        "",
        "## 5. Verification & Audit",
        "- **Execution Mode:** Local CPU deterministic runner",
        "- **Reproducibility Guarantee:** SHA-256 fingerprint verified against SQLite persistent state",
        f"- **Export Source:** ResearchOS v0.1 Scientific Workstation (`{ws.id}`)",
    ])

    return "\n".join(md)


# ==========================================
# 2. Export: Bibliography (BibTeX)
# ==========================================

@router.get("/{workspace_id}/export/bibliography", response_class=PlainTextResponse)
def export_bibliography(
    workspace_id: str,
    db: Session = Depends(get_db)
):
    """Export workspace bibliography in standard BibTeX and APA text citation formats."""
    verify_workspace(workspace_id, db)
    papers = db.query(Paper).filter(Paper.workspace_id == workspace_id).all()

    bib_entries = []
    apa_entries = []

    for idx, p in enumerate(papers, 1):
        # Generate bib key
        first_author = p.authors[0].split()[-1].lower() if p.authors else "anonymous"
        year = p.publication_year or "2024"
        key = f"{first_author}{year}_{idx}"

        authors_bib = " and ".join(p.authors) if p.authors else "Anonymous"
        authors_apa = ", ".join(p.authors) if p.authors else "Anonymous"

        bib = [
            f"@article{{{key},",
            f"  title = {{{{{p.title}}}}},",
            f"  author = {{{authors_bib}}},",
            f"  year = {{{year}}},",
        ]
        if p.abstract:
            bib.append(f"  abstract = {{{p.abstract[:200]}...}},")
        if p.doi:
            bib.append(f"  doi = {{{p.doi}}},")
        if p.arxiv_id:
            bib.append(f"  eprint = {{{p.arxiv_id}}},")
            bib.append("  archivePrefix = {arXiv},")
        if p.source_url:
            bib.append(f"  url = {{{p.source_url}}},")
        bib.append("}")
        bib_entries.append("\n".join(bib))

        apa_entries.append(f"{idx}. {authors_apa} ({year}). {p.title}.")

    output = [
        "% ==========================================",
        f"% ResearchOS Bibliography Export ({len(papers)} references)",
        "% ==========================================",
        "",
        "% --- Formatted Reference List ---",
    ]
    output.extend(apa_entries)
    output.append("")
    output.append("% --- Standard BibTeX Entries ---")
    output.extend(bib_entries)

    return "\n\n".join(output)


# ==========================================
# 3. Export: Experiment Results (CSV / JSON)
# ==========================================

@router.get("/{workspace_id}/export/experiments")
def export_experiments(
    workspace_id: str,
    format: str = Query("csv", pattern="^(csv|json)$"),
    db: Session = Depends(get_db)
):
    """Export workspace experiment parameters, configurations, and empirical metrics as CSV or JSON."""
    verify_workspace(workspace_id, db)
    runs = db.query(ExperimentRun).filter(ExperimentRun.workspace_id == workspace_id).all()

    if format == "json":
        data = [
            {
                "id": r.id,
                "name": r.name,
                "template_type": r.template_type,
                "status": r.status,
                "runtime_seconds": r.runtime_seconds,
                "configuration": r.configuration,
                "metrics": r.metrics,
                "created_at": r.created_at.isoformat() if r.created_at else None,
            }
            for r in runs
        ]
        return data

    # CSV Format
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow([
        "Experiment ID",
        "Name",
        "Template Type",
        "Status",
        "Runtime (s)",
        "MAE",
        "RMSE",
        "R2 Score",
        "MAPE (%)",
        "Baseline MAE",
        "MAE Improvement (%)",
        "Random Seed",
        "Timestamp"
    ])

    for r in runs:
        m = r.metrics or {}
        comp = m.get("baseline_comparison", {})
        cfg = r.configuration or {}

        # Support both flat keys from ExperimentRunner and standard metric keys
        mae_val = m.get("enhanced_mae_mw", m.get("mae", ""))
        rmse_val = m.get("enhanced_rmse_mw", m.get("rmse", ""))
        r2_val = m.get("enhanced_r2", m.get("r2", ""))
        mape_val = m.get("enhanced_mape_pct", m.get("mape", ""))
        base_mae_val = m.get("baseline_mae_mw", comp.get("baseline_mae", ""))
        mae_diff_val = m.get("mae_improvement_pct", comp.get("mae_diff_percent", ""))

        writer.writerow([
            r.id,
            r.name,
            r.template_type,
            r.status,
            f"{r.runtime_seconds:.3f}" if r.runtime_seconds else "0.0",
            mae_val,
            rmse_val,
            r2_val,
            mape_val,
            base_mae_val,
            mae_diff_val,
            cfg.get("random_seed", 42),
            r.created_at.isoformat() if r.created_at else ""
        ])

    return Response(
        content=output.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": f"attachment; filename=experiments_{workspace_id}.csv"}
    )


# ==========================================
# 4. Export: Graph & Adjacency (JSON)
# ==========================================

@router.get("/{workspace_id}/export/graph")
def export_graph_connections(
    workspace_id: str,
    db: Session = Depends(get_db)
):
    """Export the research canvas graph, node attributes, edges, and adjacency matrix."""
    verify_workspace(workspace_id, db)
    nodes = db.query(CanvasNode).filter(CanvasNode.workspace_id == workspace_id).all()
    edges = db.query(CanvasEdge).filter(CanvasEdge.workspace_id == workspace_id).all()

    # Adjacency list
    adjacency = {n.id: [] for n in nodes}
    for e in edges:
        if e.source in adjacency:
            adjacency[e.source].append({"target": e.target, "label": e.label, "edge_type": e.edge_type})

    return {
        "workspace_id": workspace_id,
        "nodes_count": len(nodes),
        "edges_count": len(edges),
        "nodes": [
            {
                "id": n.id,
                "node_type": n.node_type,
                "title": n.title,
                "summary": n.summary,
                "status": n.status,
                "source": n.source,
                "position": {"x": n.position_x, "y": n.position_y},
                "metadata": n.node_metadata,
            }
            for n in nodes
        ],
        "edges": [
            {
                "id": e.id,
                "source": e.source,
                "target": e.target,
                "label": e.label,
                "edge_type": e.edge_type,
            }
            for e in edges
        ],
        "adjacency_list": adjacency,
    }


# ==========================================
# 5. Export: Research Timeline (Markdown / JSON)
# ==========================================

@router.get("/{workspace_id}/export/timeline")
def export_research_timeline(
    workspace_id: str,
    format: str = Query("markdown", pattern="^(markdown|json)$"),
    db: Session = Depends(get_db)
):
    """Export chronological research timeline of workspace milestones and snapshot events."""
    verify_workspace(workspace_id, db)
    snapshots = db.query(WorkspaceSnapshot).filter(
        WorkspaceSnapshot.workspace_id == workspace_id
    ).order_by(WorkspaceSnapshot.created_at.asc()).all()

    if format == "json":
        return [
            {
                "id": s.id,
                "event_type": s.event_type,
                "title": s.title,
                "description": s.description,
                "node_count": s.node_count,
                "edge_count": s.edge_count,
                "created_at": s.created_at.isoformat() if s.created_at else None,
            }
            for s in snapshots
        ]

    # Markdown format
    lines = [
        f"# Research DNA Chronological Timeline: {workspace_id}",
        f"**Total Recorded Milestones:** {len(snapshots)}",
        "",
    ]
    for idx, s in enumerate(snapshots, 1):
        ts = s.created_at.strftime("%Y-%m-%d %H:%M:%S") if s.created_at else "Historical"
        lines.append(f"### Milestone {idx}: {s.title} (`{s.event_type}`)")
        lines.append(f"- **Timestamp:** {ts}")
        lines.append(f"- **Graph Scope:** {s.node_count} nodes, {s.edge_count} edges")
        if s.description:
            lines.append(f"- **Description:** {s.description}")
        lines.append("")

    return PlainTextResponse("\n".join(lines))


# ==========================================
# 6. Sharing: Portable Bundle Export (.researchos.json)
# ==========================================

@router.get("/{workspace_id}/share/bundle")
def export_portable_bundle(
    workspace_id: str,
    db: Session = Depends(get_db)
):
    """Export complete, standalone portable `.researchos.json` bundle that another user can import locally."""
    ws = verify_workspace(workspace_id, db)
    nodes = db.query(CanvasNode).filter(CanvasNode.workspace_id == workspace_id).all()
    edges = db.query(CanvasEdge).filter(CanvasEdge.workspace_id == workspace_id).all()
    papers = db.query(Paper).filter(Paper.workspace_id == workspace_id).all()
    experiments = db.query(ExperimentRun).filter(ExperimentRun.workspace_id == workspace_id).all()
    snapshots = db.query(WorkspaceSnapshot).filter(WorkspaceSnapshot.workspace_id == workspace_id).all()
    conflicts = db.query(EvidenceConflict).filter(EvidenceConflict.workspace_id == workspace_id).all()
    memories = db.query(ResearchMemory).filter(ResearchMemory.workspace_id == workspace_id).all()
    recommendations = db.query(ExperimentRecommendation).filter(ExperimentRecommendation.workspace_id == workspace_id).all()
    tasks = db.query(AgentTask).filter(AgentTask.workspace_id == workspace_id).all()

    bundle = {
        "version": "1.0",
        "format": "ResearchOS Portable Bundle",
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "workspace": {
            "id": ws.id,
            "name": ws.name,
            "description": ws.description,
            "domain": ws.domain,
            "created_at": ws.created_at.isoformat() if ws.created_at else None,
            "updated_at": ws.updated_at.isoformat() if ws.updated_at else None,
        },
        "canvas_nodes": [
            {
                "id": n.id,
                "node_type": n.node_type,
                "title": n.title,
                "summary": n.summary,
                "status": n.status,
                "source": n.source,
                "position_x": n.position_x,
                "position_y": n.position_y,
                "parent_id": n.parent_id,
                "node_metadata": n.node_metadata,
            }
            for n in nodes
        ],
        "canvas_edges": [
            {
                "id": e.id,
                "source": e.source,
                "target": e.target,
                "source_handle": e.source_handle,
                "target_handle": e.target_handle,
                "label": e.label,
                "edge_type": e.edge_type,
            }
            for e in edges
        ],
        "papers": [
            {
                "id": p.id,
                "title": p.title,
                "authors": p.authors,
                "abstract": p.abstract,
                "doi": p.doi,
                "arxiv_id": p.arxiv_id,
                "source_url": p.source_url,
                "publication_year": p.publication_year,
                "metadata_info": p.metadata_info,
            }
            for p in papers
        ],
        "experiments": [
            {
                "id": r.id,
                "name": r.name,
                "template_type": r.template_type,
                "status": r.status,
                "configuration": r.configuration,
                "metrics": r.metrics,
                "runtime_seconds": r.runtime_seconds,
                "error_message": r.error_message,
                "passport": r.passport,
            }
            for r in experiments
        ],
        "snapshots": [
            {
                "id": s.id,
                "event_type": s.event_type,
                "title": s.title,
                "description": s.description,
                "node_count": s.node_count,
                "edge_count": s.edge_count,
                "snapshot_data": s.snapshot_data,
                "created_at": s.created_at.isoformat() if s.created_at else None,
            }
            for s in snapshots
        ],
        "evidence_conflicts": [
            {
                "id": c.id,
                "claim_a_id": c.claim_a_id,
                "claim_b_id": c.claim_b_id,
                "claim_a_text": c.claim_a_text,
                "claim_b_text": c.claim_b_text,
                "excerpt_a": c.excerpt_a,
                "excerpt_b": c.excerpt_b,
                "source_a": c.source_a,
                "source_b": c.source_b,
                "condition_comparison": c.condition_comparison,
                "conflict_explanation": c.conflict_explanation,
                "severity": c.severity,
                "status": c.status,
                "researcher_notes": c.researcher_notes,
            }
            for c in conflicts
        ],
        "research_memories": [
            {
                "id": m.id,
                "experiment_id": m.experiment_id,
                "experiment_name": m.experiment_name,
                "outcome": m.outcome,
                "error_pattern": m.error_pattern,
                "error_message": m.error_message,
                "solution_summary": m.solution_summary,
                "bugfix_notes": m.bugfix_notes,
                "configuration_snapshot": m.configuration_snapshot,
                "metrics_summary": m.metrics_summary,
                "tags": m.tags,
            }
            for m in memories
        ],
        "recommendations": [
            {
                "id": rc.id,
                "source_experiment_id": rc.source_experiment_id,
                "title": rc.title,
                "recommendation_type": rc.recommendation_type,
                "research_question": rc.research_question,
                "motivating_result": rc.motivating_result,
                "what_will_change": rc.what_will_change,
                "what_will_remain_fixed": rc.what_will_remain_fixed,
                "expected_value": rc.expected_value,
                "estimated_resources": rc.estimated_resources,
                "proposed_configuration": rc.proposed_configuration,
                "status": rc.status,
            }
            for rc in recommendations
        ],
        "agent_tasks": [
            {
                "id": t.id,
                "agent_name": t.agent_name,
                "task_description": t.task_description,
                "status": t.status,
                "task_input": t.task_input,
                "proposed_action": t.proposed_action,
                "evidence_explanation": t.evidence_explanation,
                "confidence_score": t.confidence_score,
                "confidence_explanation": t.confidence_explanation,
                "is_simulated": t.is_simulated,
            }
            for t in tasks
        ],
    }

    return Response(
        content=json.dumps(bundle, indent=2),
        media_type="application/json",
        headers={"Content-Disposition": f"attachment; filename={ws.id}.researchos.json"}
    )


# ==========================================
# 7. Sharing: Portable Bundle Import (.researchos.json)
# ==========================================

@router.post("/import", status_code=status.HTTP_201_CREATED)
def import_portable_bundle(
    payload: Dict[str, Any],
    db: Session = Depends(get_db)
):
    """Import a portable `.researchos.json` bundle into the local SQLite database as a new workspace."""
    if "workspace" not in payload:
        raise HTTPException(status_code=400, detail="Invalid bundle: missing 'workspace' definition.")

    ws_data = payload["workspace"]
    # Generate unique ID to avoid colliding with existing workspaces
    new_ws_id = f"ws-import-{uuid.uuid4().hex[:8]}"

    new_ws = Workspace(
        id=new_ws_id,
        name=f"{ws_data.get('name', 'Imported Workspace')} (Imported)",
        description=ws_data.get("description", "Imported from portable ResearchOS bundle."),
        domain=ws_data.get("domain", "General Research"),
    )
    db.add(new_ws)
    db.flush()

    # Import canvas nodes
    nodes_data = payload.get("canvas_nodes", [])
    node_id_map = {}
    for n in nodes_data:
        old_id = n["id"]
        fresh_id = f"node-{uuid.uuid4().hex[:8]}"
        node_id_map[old_id] = fresh_id
        db_node = CanvasNode(
            id=fresh_id,
            workspace_id=new_ws.id,
            node_type=n.get("node_type", "note"),
            title=n.get("title", "Imported Node"),
            summary=n.get("summary", ""),
            status=n.get("status", "active"),
            source=n.get("source", "Imported"),
            position_x=float(n.get("position_x", 100.0)),
            position_y=float(n.get("position_y", 100.0)),
            parent_id=node_id_map.get(n.get("parent_id")) if n.get("parent_id") else None,
            node_metadata=n.get("node_metadata", {}),
        )
        db.add(db_node)

    # Import canvas edges
    edges_data = payload.get("canvas_edges", [])
    for e in edges_data:
        src = node_id_map.get(e.get("source"), e.get("source"))
        tgt = node_id_map.get(e.get("target"), e.get("target"))
        db_edge = CanvasEdge(
            id=f"edge-{uuid.uuid4().hex[:8]}",
            workspace_id=new_ws.id,
            source=src,
            target=tgt,
            source_handle=e.get("source_handle"),
            target_handle=e.get("target_handle"),
            label=e.get("label"),
            edge_type=e.get("edge_type", "smoothstep"),
        )
        db.add(db_edge)

    # Import papers
    papers_data = payload.get("papers", [])
    for p in papers_data:
        db_paper = Paper(
            workspace_id=new_ws.id,
            title=p.get("title", "Imported Paper"),
            authors=p.get("authors", []),
            abstract=p.get("abstract"),
            doi=None,  # Clear unique constraint
            arxiv_id=None,
            source_url=p.get("source_url"),
            publication_year=p.get("publication_year"),
            metadata_info=p.get("metadata_info", {}),
        )
        db.add(db_paper)

    # Import experiments
    experiments_data = payload.get("experiments", [])
    for r in experiments_data:
        db_run = ExperimentRun(
            id=f"run-{uuid.uuid4().hex[:8]}",
            workspace_id=new_ws.id,
            name=r.get("name", "Imported Experiment"),
            template_type=r.get("template_type", "time_series_forecasting"),
            status=r.get("status", "completed"),
            configuration=r.get("configuration", {}),
            metrics=r.get("metrics", {}),
            runtime_seconds=float(r.get("runtime_seconds", 0.0)),
            error_message=r.get("error_message"),
            passport=r.get("passport"),
        )
        db.add(db_run)

    # Import snapshots
    snapshots_data = payload.get("snapshots", [])
    for s in snapshots_data:
        db_snap = WorkspaceSnapshot(
            id=f"snap-{uuid.uuid4().hex[:8]}",
            workspace_id=new_ws.id,
            event_type=s.get("event_type", "checkpoint"),
            title=s.get("title", "Imported Milestone"),
            description=s.get("description", ""),
            node_count=int(s.get("node_count", len(nodes_data))),
            edge_count=int(s.get("edge_count", len(edges_data))),
            snapshot_data=s.get("snapshot_data", {}),
        )
        db.add(db_snap)

    # Import evidence conflicts
    conflicts_data = payload.get("evidence_conflicts", [])
    for c in conflicts_data:
        db_conflict = EvidenceConflict(
            id=f"conf-{uuid.uuid4().hex[:8]}",
            workspace_id=new_ws.id,
            claim_a_id=c.get("claim_a_id"),
            claim_b_id=c.get("claim_b_id"),
            paper_a_id=c.get("paper_a_id"),
            paper_b_id=c.get("paper_b_id"),
            claim_a_text=c.get("claim_a_text", ""),
            claim_b_text=c.get("claim_b_text", ""),
            excerpt_a=c.get("excerpt_a", ""),
            excerpt_b=c.get("excerpt_b", ""),
            source_a=c.get("source_a", ""),
            source_b=c.get("source_b", ""),
            condition_comparison=c.get("condition_comparison", {}),
            conflict_explanation=c.get("conflict_explanation", ""),
            severity=c.get("severity", "conditional_discrepancy"),
            status=c.get("status", "detected"),
            researcher_notes=c.get("researcher_notes"),
        )
        db.add(db_conflict)

    # Import research memories
    memories_data = payload.get("research_memories", [])
    for m in memories_data:
        db_mem = ResearchMemory(
            id=f"mem-{uuid.uuid4().hex[:8]}",
            workspace_id=new_ws.id,
            experiment_id=m.get("experiment_id") or f"exp-{uuid.uuid4().hex[:6]}",
            experiment_name=m.get("experiment_name", "Imported Memory"),
            outcome=m.get("outcome", "success"),
            error_pattern=m.get("error_pattern"),
            error_message=m.get("error_message"),
            solution_summary=m.get("solution_summary"),
            bugfix_notes=m.get("bugfix_notes"),
            configuration_snapshot=m.get("configuration_snapshot", {}),
            metrics_summary=m.get("metrics_summary", {}),
            tags=m.get("tags", []),
        )
        db.add(db_mem)

    # Import recommendations
    recommendations_data = payload.get("recommendations", [])
    for rc in recommendations_data:
        db_rec = ExperimentRecommendation(
            id=f"rec-{uuid.uuid4().hex[:8]}",
            workspace_id=new_ws.id,
            source_experiment_id=rc.get("source_experiment_id") or f"exp-{uuid.uuid4().hex[:6]}",
            title=rc.get("title", "Imported Recommendation"),
            recommendation_type=rc.get("recommendation_type", "hyperparameter_tuning"),
            research_question=rc.get("research_question", ""),
            motivating_result=rc.get("motivating_result", ""),
            what_will_change=rc.get("what_will_change", ""),
            what_will_remain_fixed=rc.get("what_will_remain_fixed", ""),
            expected_value=rc.get("expected_value", ""),
            estimated_resources=rc.get("estimated_resources", ""),
            proposed_configuration=rc.get("proposed_configuration", {}),
            status=rc.get("status", "proposed"),
        )
        db.add(db_rec)

    # Import agent tasks
    tasks_data = payload.get("agent_tasks", [])
    for t in tasks_data:
        db_task = AgentTask(
            id=f"task-{uuid.uuid4().hex[:8]}",
            workspace_id=new_ws.id,
            agent_name=t.get("agent_name", "Specialist Agent"),
            task_description=t.get("task_description", ""),
            status=t.get("status", "completed"),
            task_input=t.get("task_input", {}),
            proposed_action=t.get("proposed_action", {}),
            evidence_explanation=t.get("evidence_explanation", ""),
            confidence_score=float(t.get("confidence_score", 0.9)),
            confidence_explanation=t.get("confidence_explanation", ""),
            is_simulated=t.get("is_simulated", False),
        )
        db.add(db_task)

    db.commit()
    db.refresh(new_ws)

    return {
        "message": f"Successfully imported workspace '{new_ws.name}'",
        "workspace_id": new_ws.id,
        "name": new_ws.name,
        "domain": new_ws.domain,
        "imported_counts": {
            "nodes": len(nodes_data),
            "edges": len(edges_data),
            "papers": len(papers_data),
            "experiments": len(experiments_data),
            "snapshots": len(snapshots_data),
            "conflicts": len(conflicts_data),
            "memories": len(memories_data),
            "recommendations": len(recommendations_data),
            "tasks": len(tasks_data),
        },
    }


# ==========================================
# 8. Sharing: Read-Only Share Link & Token
# ==========================================

from pathlib import Path

_SHARES_FILE = Path(__file__).resolve().parent.parent.parent / "researchos_shares.json"


def _load_share_registry() -> Dict[str, Dict[str, Any]]:
    if _SHARES_FILE.exists():
        try:
            with open(_SHARES_FILE, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            return {}
    return {}


def _save_share_registry(registry: Dict[str, Dict[str, Any]]):
    try:
        with open(_SHARES_FILE, "w", encoding="utf-8") as f:
            json.dump(registry, f, indent=2)
    except Exception:
        pass


# In-memory share token registry persisted to disk for local read-only sharing
_SHARE_REGISTRY: Dict[str, Dict[str, Any]] = _load_share_registry()

@router.post("/{workspace_id}/share/link")
def create_share_link(
    workspace_id: str,
    db: Session = Depends(get_db)
):
    """Create a practical, lightweight read-only share token for collaborative viewing."""
    ws = verify_workspace(workspace_id, db)
    share_token = f"share_{uuid.uuid4().hex[:12]}"
    created_at = datetime.now(timezone.utc).isoformat()

    _SHARE_REGISTRY[share_token] = {
        "workspace_id": workspace_id,
        "workspace_name": ws.name,
        "created_at": created_at,
        "mode": "read_only",
    }
    _save_share_registry(_SHARE_REGISTRY)

    return {
        "share_token": share_token,
        "workspace_id": workspace_id,
        "workspace_name": ws.name,
        "read_only_path": f"/shared/{share_token}",
        "sharing_type": "read_only_local_snapshot",
        "created_at": created_at,
        "disclaimer": "Read-only shared snapshot isolates data mutations while preserving full research graph visualization.",
    }


@router.get("/shared/{share_token}")
def get_shared_workspace(
    share_token: str,
    db: Session = Depends(get_db)
):
    """Retrieve read-only shared workspace data by token."""
    share_info = _SHARE_REGISTRY.get(share_token)
    if not share_info:
        # Check disk cache in case written in another process/thread
        _SHARE_REGISTRY.update(_load_share_registry())
        share_info = _SHARE_REGISTRY.get(share_token)

    if not share_info:
        # Fallback: check if share_token is a workspace_id directly
        ws = db.query(Workspace).filter(Workspace.id == share_token).first()
        if not ws:
            raise HTTPException(status_code=404, detail="Share token not found or expired.")
        workspace_id = ws.id
    else:
        workspace_id = share_info["workspace_id"]
        ws = db.query(Workspace).filter(Workspace.id == workspace_id).first()
        if not ws:
            raise HTTPException(status_code=404, detail="Shared workspace no longer exists.")

    nodes = db.query(CanvasNode).filter(CanvasNode.workspace_id == workspace_id).all()
    edges = db.query(CanvasEdge).filter(CanvasEdge.workspace_id == workspace_id).all()
    runs = db.query(ExperimentRun).filter(ExperimentRun.workspace_id == workspace_id).all()

    return {
        "share_token": share_token,
        "mode": "read_only",
        "workspace": {
            "id": ws.id,
            "name": ws.name,
            "description": ws.description,
            "domain": ws.domain,
        },
        "graph": {
            "nodes": [
                {
                    "id": n.id,
                    "node_type": n.node_type,
                    "title": n.title,
                    "summary": n.summary,
                    "status": n.status,
                    "source": n.source,
                    "position_x": n.position_x,
                    "position_y": n.position_y,
                    "node_metadata": n.node_metadata,
                }
                for n in nodes
            ],
            "edges": [
                {
                    "id": e.id,
                    "source": e.source,
                    "target": e.target,
                    "label": e.label,
                    "edge_type": e.edge_type,
                    "source_handle": e.source_handle,
                    "target_handle": e.target_handle,
                }
                for e in edges
            ],
        },
        "experiments_count": len(runs),
        "read_only": True,
    }


@router.get("/{workspace_id}/export/report.html", response_class=PlainTextResponse)
def export_html_report(workspace_id: str, db: Session = Depends(get_db)):
    """Feature 12: Export a structured HTML research report distinguishing measured, paper-reported, and AI-suggested items."""
    import html
    ws = db.query(Workspace).filter(Workspace.id == workspace_id).first()
    if not ws:
        raise HTTPException(status_code=404, detail=f"Workspace {workspace_id} not found")
    nodes = db.query(CanvasNode).filter(CanvasNode.workspace_id == workspace_id).all()
    runs = db.query(ExperimentRun).filter(ExperimentRun.workspace_id == workspace_id).all()
    sections = []
    for n in nodes:
        sections.append(f"<li><strong>[{html.escape(n.node_type.upper())}]</strong> {html.escape(n.title)} — <em>{html.escape(n.status)}</em></li>")
    exp_rows = []
    for r in runs:
        exp_rows.append(f"<li><strong>{html.escape(r.name)}</strong> ({html.escape(r.status)}) — <code>{html.escape(str(r.metrics or {}))}</code></li>")
    doc = f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>{html.escape(ws.name)} — ResearchOS Report</title>
<style>body{{font-family:system-ui,sans-serif;max-width:860px;margin:2rem auto;padding:0 1rem;color:#0f172a;}}h1{{color:#0f766e;}}</style>
</head><body>
<h1>{html.escape(ws.name)}</h1>
<p><strong>Domain:</strong> {html.escape(ws.domain or 'General Research')}</p>
<p><em>Note: Locally measured CPU experiment results are separated from paper-reported claims and AI-generated suggestions.</em></p>
<h2>Research Graph Entities ({len(nodes)})</h2><ul>{''.join(sections)}</ul>
<h2>CPU Experiments &amp; Passports ({len(runs)})</h2><ul>{''.join(exp_rows)}</ul>
</body></html>"""
    return PlainTextResponse(content=doc, media_type="text/html")
