import uuid
from datetime import datetime, timezone
from typing import List
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session
from sqlalchemy import func

from app.database import get_db
from app.models.workspace import Workspace
from app.models.canvas import CanvasNode, CanvasEdge
from app.models.experiment import ExperimentRun
from app.models.paper import Paper
from app.models.snapshot import WorkspaceSnapshot
from app.schemas.workspace import WorkspaceCreate, WorkspaceUpdate, WorkspaceResponse

router = APIRouter(prefix="/workspaces", tags=["Workspaces"])


def _build_workspace_response(ws: Workspace, db: Session) -> WorkspaceResponse:
    nodes_count = db.query(func.count(CanvasNode.id)).filter(CanvasNode.workspace_id == ws.id).scalar() or 0
    exp_count = db.query(func.count(ExperimentRun.id)).filter(ExperimentRun.workspace_id == ws.id).scalar() or 0
    return WorkspaceResponse(
        id=ws.id,
        name=ws.name,
        description=ws.description,
        domain=ws.domain,
        is_archived=bool(ws.is_archived),
        nodes_count=nodes_count,
        experiments_count=exp_count,
        created_at=ws.created_at,
        updated_at=ws.updated_at,
    )


@router.get("", response_model=List[WorkspaceResponse])
def list_workspaces(
    include_archived: bool = Query(False),
    db: Session = Depends(get_db),
):
    """List research workspaces with node and experiment counts."""
    query = db.query(Workspace)
    if not include_archived:
        query = query.filter(Workspace.is_archived.is_(False))
    workspaces = query.order_by(Workspace.updated_at.desc()).all()
    return [_build_workspace_response(ws, db) for ws in workspaces]


@router.post("", response_model=WorkspaceResponse, status_code=status.HTTP_201_CREATED)
def create_workspace(payload: WorkspaceCreate, db: Session = Depends(get_db)):
    """Create a new research workspace."""
    ws_id = payload.id or f"ws-{uuid.uuid4().hex[:10]}"
    ws = Workspace(
        id=ws_id,
        name=payload.name,
        description=payload.description,
        domain=payload.domain,
        is_archived=False,
    )
    db.add(ws)
    db.commit()
    db.refresh(ws)
    return _build_workspace_response(ws, db)


@router.get("/{workspace_id}", response_model=WorkspaceResponse)
def get_workspace(workspace_id: str, db: Session = Depends(get_db)):
    """Get single workspace by id."""
    ws = db.query(Workspace).filter(Workspace.id == workspace_id).first()
    if not ws:
        raise HTTPException(status_code=404, detail=f"Workspace {workspace_id} not found")
    return _build_workspace_response(ws, db)


@router.put("/{workspace_id}", response_model=WorkspaceResponse)
def update_workspace(workspace_id: str, payload: WorkspaceUpdate, db: Session = Depends(get_db)):
    """Rename, update metadata, or archive/unarchive an existing research workspace."""
    ws = db.query(Workspace).filter(Workspace.id == workspace_id).first()
    if not ws:
        raise HTTPException(status_code=404, detail=f"Workspace {workspace_id} not found")

    if payload.name is not None and payload.name.strip():
        ws.name = payload.name.strip()
    if payload.description is not None:
        ws.description = payload.description.strip()
    if payload.domain is not None and payload.domain.strip():
        ws.domain = payload.domain.strip()
    if payload.is_archived is not None:
        ws.is_archived = payload.is_archived

    ws.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(ws)
    return _build_workspace_response(ws, db)


@router.post("/{workspace_id}/archive", response_model=WorkspaceResponse)
def archive_workspace(workspace_id: str, archived: bool = True, db: Session = Depends(get_db)):
    """Archive or unarchive a workspace without deleting its research data."""
    ws = db.query(Workspace).filter(Workspace.id == workspace_id).first()
    if not ws:
        raise HTTPException(status_code=404, detail=f"Workspace {workspace_id} not found")
    ws.is_archived = archived
    ws.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(ws)
    return _build_workspace_response(ws, db)


@router.delete("/{workspace_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_workspace(workspace_id: str, db: Session = Depends(get_db)):
    """Delete workspace and all associated canvas nodes and edges."""
    ws = db.query(Workspace).filter(Workspace.id == workspace_id).first()
    if not ws:
        raise HTTPException(status_code=404, detail=f"Workspace {workspace_id} not found")
    db.delete(ws)
    db.commit()
    return None


@router.post("/bulk-delete")
def bulk_delete_workspaces(payload: dict, db: Session = Depends(get_db)):
    """Delete multiple workspaces at once by ID list."""
    ids = payload.get("workspace_ids") or []
    if not isinstance(ids, list) or not ids:
        raise HTTPException(status_code=422, detail="workspace_ids must be a non-empty list")
    targets = db.query(Workspace).filter(Workspace.id.in_(ids)).all()
    for ws in targets:
        db.delete(ws)
    db.commit()
    return {"deleted_count": len(targets)}


@router.post("/{workspace_id}/duplicate", response_model=WorkspaceResponse, status_code=status.HTTP_201_CREATED)
def duplicate_workspace(workspace_id: str, db: Session = Depends(get_db)):
    """Duplicate an existing workspace along with its nodes, edges, papers, experiments, and snapshots."""
    src = db.query(Workspace).filter(Workspace.id == workspace_id).first()
    if not src:
        raise HTTPException(status_code=404, detail=f"Workspace {workspace_id} not found")
    new_id = f"ws-{uuid.uuid4().hex[:10]}"
    dup = Workspace(id=new_id, name=f"{src.name} (Copy)", domain=src.domain, description=src.description, is_archived=False)
    db.add(dup)

    paper_id_map: dict[int, int] = {}
    for p in db.query(Paper).filter(Paper.workspace_id == workspace_id).all():
        new_p = Paper(
            workspace_id=new_id,
            title=p.title,
            authors=list(p.authors or []),
            abstract=p.abstract,
            source_url=p.source_url,
            local_pdf_path=p.local_pdf_path,
            publication_year=p.publication_year,
            checksum=p.checksum,
            page_count=p.page_count,
            document_classification=p.document_classification,
            import_status=p.import_status,
            pages_text=list(p.pages_text or []),
            metadata_info=dict(p.metadata_info or {}),
        )
        db.add(new_p)
        db.flush()
        paper_id_map[p.id] = new_p.id

    run_id_map: dict[str, str] = {}
    for r in db.query(ExperimentRun).filter(ExperimentRun.workspace_id == workspace_id).all():
        new_rid = f"exp-{uuid.uuid4().hex[:10]}"
        run_id_map[r.id] = new_rid
        db.add(ExperimentRun(
            id=new_rid,
            workspace_id=new_id,
            name=r.name,
            template_type=r.template_type,
            status=r.status,
            configuration=dict(r.configuration or {}),
            metrics=dict(r.metrics or {}),
            passport=dict(r.passport or {}),
            runtime_seconds=r.runtime_seconds,
            logs=r.logs,
            predictions_summary=list(r.predictions_summary or []),
            error_message=r.error_message,
        ))

    live_nodes = db.query(CanvasNode).filter(CanvasNode.workspace_id == workspace_id).all()
    node_id_map: dict[str, str] = {n.id: f"node-{uuid.uuid4().hex[:10]}" for n in live_nodes}
    for n in live_nodes:
        nid = node_id_map[n.id]
        meta = dict(n.node_metadata or {})
        if isinstance(meta.get("paper_id"), int) and meta["paper_id"] in paper_id_map:
            meta["paper_id"] = paper_id_map[meta["paper_id"]]
        if isinstance(meta.get("run_id"), str) and meta["run_id"] in run_id_map:
            meta["run_id"] = run_id_map[meta["run_id"]]
        if isinstance(meta.get("source_document_id"), str) and meta["source_document_id"] in node_id_map:
            meta["source_document_id"] = node_id_map[meta["source_document_id"]]
        remapped_parent = node_id_map.get(n.parent_id, n.parent_id) if n.parent_id else None
        db.add(CanvasNode(
            id=nid, workspace_id=new_id, node_type=n.node_type, title=n.title,
            summary=n.summary, status=n.status, source=n.source,
            position_x=n.position_x, position_y=n.position_y,
            parent_id=remapped_parent, node_metadata=meta,
        ))

    live_edges = db.query(CanvasEdge).filter(CanvasEdge.workspace_id == workspace_id).all()
    edge_id_map: dict[str, str] = {}
    for e in live_edges:
        eid = f"edge-{uuid.uuid4().hex[:10]}"
        edge_id_map[e.id] = eid
        db.add(CanvasEdge(
            id=eid, workspace_id=new_id,
            source=node_id_map.get(e.source, e.source), target=node_id_map.get(e.target, e.target),
            source_handle=e.source_handle, target_handle=e.target_handle,
            label=e.label, edge_type=e.edge_type,
            rationale=e.rationale, supporting_evidence=list(e.supporting_evidence or []),
            approval_status=e.approval_status,
        ))

    src_snapshots = db.query(WorkspaceSnapshot).filter(WorkspaceSnapshot.workspace_id == workspace_id).all()
    snap_id_map: dict[str, str] = {s.id: f"snap-{uuid.uuid4().hex[:12]}" for s in src_snapshots}

    def _remap_node_id(old_id: str) -> str:
        if old_id not in node_id_map:
            node_id_map[old_id] = f"node-{uuid.uuid4().hex[:10]}"
        return node_id_map[old_id]

    def _remap_edge_id(old_id: str) -> str:
        if old_id not in edge_id_map:
            edge_id_map[old_id] = f"edge-{uuid.uuid4().hex[:10]}"
        return edge_id_map[old_id]

    for snap in src_snapshots:
        raw_data = snap.snapshot_data or {}
        remapped_nodes = []
        for sn in raw_data.get("nodes", []):
            sn_copy = dict(sn)
            if isinstance(sn_copy.get("id"), str):
                sn_copy["id"] = _remap_node_id(sn_copy["id"])
            sn_copy["workspace_id"] = new_id
            if isinstance(sn_copy.get("parent_id"), str):
                sn_copy["parent_id"] = _remap_node_id(sn_copy["parent_id"])
            sn_meta = dict(sn_copy.get("node_metadata") or {})
            if isinstance(sn_meta.get("paper_id"), int) and sn_meta["paper_id"] in paper_id_map:
                sn_meta["paper_id"] = paper_id_map[sn_meta["paper_id"]]
            if isinstance(sn_meta.get("run_id"), str) and sn_meta["run_id"] in run_id_map:
                sn_meta["run_id"] = run_id_map[sn_meta["run_id"]]
            if isinstance(sn_meta.get("source_document_id"), str):
                sn_meta["source_document_id"] = _remap_node_id(sn_meta["source_document_id"])
            sn_copy["node_metadata"] = sn_meta
            remapped_nodes.append(sn_copy)

        remapped_edges = []
        for se in raw_data.get("edges", []):
            se_copy = dict(se)
            if isinstance(se_copy.get("id"), str):
                se_copy["id"] = _remap_edge_id(se_copy["id"])
            se_copy["workspace_id"] = new_id
            if isinstance(se_copy.get("source"), str):
                se_copy["source"] = _remap_node_id(se_copy["source"])
            if isinstance(se_copy.get("target"), str):
                se_copy["target"] = _remap_node_id(se_copy["target"])
            remapped_edges.append(se_copy)

        remapped_meta = dict(raw_data.get("metadata") or {})
        if isinstance(remapped_meta.get("run_id"), str) and remapped_meta["run_id"] in run_id_map:
            remapped_meta["run_id"] = run_id_map[remapped_meta["run_id"]]
        if isinstance(remapped_meta.get("restoring_to_snapshot_id"), str) and remapped_meta["restoring_to_snapshot_id"] in snap_id_map:
            remapped_meta["restoring_to_snapshot_id"] = snap_id_map[remapped_meta["restoring_to_snapshot_id"]]

        db.add(WorkspaceSnapshot(
            id=snap_id_map[snap.id],
            workspace_id=new_id,
            event_type=snap.event_type,
            title=snap.title,
            description=snap.description,
            node_count=snap.node_count,
            edge_count=snap.edge_count,
            snapshot_data={
                "nodes": remapped_nodes,
                "edges": remapped_edges,
                "metadata": remapped_meta,
            },
        ))
    db.commit()
    db.refresh(dup)
    return _build_workspace_response(dup, db)


@router.get("/{workspace_id}/workflow")
def get_workspace_workflow(workspace_id: str, db: Session = Depends(get_db)):
    """Return centralized workflow progress and single primary recommended next action."""
    from app.services.workflow_service import compute_workspace_workflow
    ws = db.query(Workspace).filter(Workspace.id == workspace_id).first()
    if not ws:
        raise HTTPException(status_code=404, detail=f"Workspace {workspace_id} not found")
    return compute_workspace_workflow(workspace_id, db)


@router.get("/{workspace_id}/mobile-summary")
def get_mobile_monitoring_summary(workspace_id: str, db: Session = Depends(get_db)):
    """Feature 36: Responsive mobile monitoring snapshot backed by live SQLite task/experiment state."""
    from app.models.activity_event import ActivityEvent
    from app.models.agent_task import AgentTask
    from app.models.experiment import ExperimentRun

    ws = db.query(Workspace).filter(Workspace.id == workspace_id).first()
    if not ws:
        raise HTTPException(status_code=404, detail=f"Workspace {workspace_id} not found")

    runs = (
        db.query(ExperimentRun)
        .filter(ExperimentRun.workspace_id == workspace_id)
        .order_by(ExperimentRun.updated_at.desc())
        .all()
    )
    tasks = (
        db.query(AgentTask)
        .filter(AgentTask.workspace_id == workspace_id)
        .order_by(AgentTask.updated_at.desc())
        .all()
    )
    events = (
        db.query(ActivityEvent)
        .filter(ActivityEvent.workspace_id == workspace_id)
        .order_by(ActivityEvent.created_at.desc())
        .limit(25)
        .all()
    )
    failure_nodes = (
        db.query(CanvasNode)
        .filter(CanvasNode.workspace_id == workspace_id, CanvasNode.node_type == "failure")
        .all()
    )

    active_experiments = [
        {
            "id": r.id,
            "name": r.name,
            "status": r.status,
            "template_type": r.template_type,
            "runtime_seconds": r.runtime_seconds,
            "metrics": r.metrics or {},
            "updated_at": r.updated_at.isoformat() if r.updated_at else None,
        }
        for r in runs[:10]
    ]

    pending_approvals = [
        {
            "kind": "experiment",
            "id": r.id,
            "title": r.name,
            "actor": "Experiment Engine",
            "summary": f"Template: {r.template_type} · Model: {(r.configuration or {}).get('model_type', 'N/A')}",
            "created_at": r.created_at.isoformat() if r.created_at else None,
        }
        for r in runs
        if r.status == "proposed"
    ] + [
        {
            "kind": "agent_task",
            "id": t.id,
            "title": t.task_description[:100],
            "actor": t.agent_name,
            "summary": (t.proposed_action or {}).get("proposal_summary") or t.evidence_explanation or "",
            "created_at": t.created_at.isoformat() if t.created_at else None,
        }
        for t in tasks
        if t.status in {"proposed", "paused"}
    ]

    failure_alerts = [
        {
            "id": r.id,
            "title": r.name,
            "message": r.error_message or "Execution failed",
            "category": (r.passport or {}).get("error_category", "execution_error"),
        }
        for r in runs
        if r.status == "failed"
    ] + [
        {"id": fn.id, "title": fn.title, "message": fn.summary or "Recorded failure", "category": "canvas_failure"}
        for fn in failure_nodes
    ]

    recent_activity = [
        {
            "id": ev.id,
            "actor": ev.actor,
            "event_type": ev.event_type,
            "summary": ev.summary,
            "status": ev.status,
            "created_at": ev.created_at.isoformat() if ev.created_at else None,
        }
        for ev in events
    ]

    return {
        "workspace": {
            "id": ws.id,
            "name": ws.name,
            "domain": ws.domain,
            "description": ws.description,
        },
        "active_experiments": active_experiments,
        "pending_approvals": pending_approvals,
        "failure_alerts": failure_alerts,
        "recent_activity": recent_activity,
    }
