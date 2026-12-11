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

    from app.models.dataset import Dataset
    from app.services.workspace_copy import remap_references
    dataset_id_map = {}
    for dataset in db.query(Dataset).filter_by(workspace_id=workspace_id).all():
        dataset_id = f"ds-{uuid.uuid4().hex}"
        dataset_id_map[dataset.id] = dataset_id
        values = {column.name: getattr(dataset, column.name) for column in Dataset.__table__.columns
                  if column.name not in {'id', 'workspace_id', 'created_at', 'updated_at'}}
        db.add(Dataset(id=dataset_id, workspace_id=new_id, **values))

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
            configuration=remap_references(r.configuration or {}, dataset_id_map),
            metrics=dict(r.metrics or {}),
            passport=remap_references(r.passport or {}, dataset_id_map),
            runtime_seconds=r.runtime_seconds,
            logs=r.logs,
            predictions_summary=list(r.predictions_summary or []),
            error_message=r.error_message,
        ))

    from app.services.workspace_copy import remap_references, snapshot_id_map
    source_nodes = db.query(CanvasNode).filter(CanvasNode.workspace_id == workspace_id).all()
    source_edges = db.query(CanvasEdge).filter(CanvasEdge.workspace_id == workspace_id).all()
    source_snapshots = db.query(WorkspaceSnapshot).filter(WorkspaceSnapshot.workspace_id == workspace_id).all()
    node_id_map = {n.id: f"node-{uuid.uuid4().hex}" for n in source_nodes}
    edge_id_map = {e.id: f"edge-{uuid.uuid4().hex}" for e in source_edges}
    identities = snapshot_id_map(source_snapshots, {**node_id_map, **edge_id_map, **run_id_map, **dataset_id_map, workspace_id: new_id})
    identities.update({s.id: f"snap-{uuid.uuid4().hex[:12]}" for s in source_snapshots})
    for n in source_nodes:
        nid = node_id_map[n.id]
        meta = remap_references(n.node_metadata or {}, identities, paper_id_map)
        db.add(CanvasNode(
            id=nid, workspace_id=new_id, node_type=n.node_type, title=n.title,
            summary=n.summary, status=n.status, source=n.source,
            position_x=n.position_x, position_y=n.position_y,
            parent_id=identities.get(n.parent_id, n.parent_id), node_metadata=meta,
        ))
    for e in source_edges:
        db.add(CanvasEdge(
            id=edge_id_map[e.id], workspace_id=new_id,
            source=node_id_map.get(e.source, e.source), target=node_id_map.get(e.target, e.target),
            source_handle=e.source_handle, target_handle=e.target_handle,
            label=e.label, edge_type=e.edge_type,
            rationale=e.rationale, supporting_evidence=list(e.supporting_evidence or []),
            approval_status=e.approval_status,
        ))
    for snap in source_snapshots:
        db.add(WorkspaceSnapshot(
            id=identities[snap.id],
            workspace_id=new_id,
            event_type=snap.event_type,
            title=snap.title,
            description=snap.description,
            node_count=snap.node_count,
            edge_count=snap.edge_count,
            snapshot_data=remap_references(snap.snapshot_data or {}, identities, paper_id_map),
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
