import uuid
from datetime import datetime, timezone
from typing import List
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from sqlalchemy import func

from app.database import get_db
from app.models.workspace import Workspace
from app.models.canvas import CanvasNode, CanvasEdge
from app.models.experiment import ExperimentRun
from app.schemas.workspace import WorkspaceCreate, WorkspaceUpdate, WorkspaceResponse

router = APIRouter(prefix="/workspaces", tags=["Workspaces"])


@router.get("", response_model=List[WorkspaceResponse])
def list_workspaces(db: Session = Depends(get_db)):
    """List all research workspaces with node and experiment counts."""
    workspaces = db.query(Workspace).order_by(Workspace.updated_at.desc()).all()

    result = []
    for ws in workspaces:
        nodes_count = db.query(func.count(CanvasNode.id)).filter(CanvasNode.workspace_id == ws.id).scalar() or 0
        exp_count = db.query(func.count(ExperimentRun.id)).filter(ExperimentRun.workspace_id == ws.id).scalar() or 0

        result.append(
            WorkspaceResponse(
                id=ws.id,
                name=ws.name,
                description=ws.description,
                domain=ws.domain,
                nodes_count=nodes_count,
                experiments_count=exp_count,
                created_at=ws.created_at,
                updated_at=ws.updated_at,
            )
        )
    return result


@router.post("", response_model=WorkspaceResponse, status_code=status.HTTP_201_CREATED)
def create_workspace(payload: WorkspaceCreate, db: Session = Depends(get_db)):
    """Create a new research workspace."""
    ws_id = payload.id or f"ws-{uuid.uuid4().hex[:10]}"
    ws = Workspace(
        id=ws_id,
        name=payload.name,
        description=payload.description,
        domain=payload.domain,
    )
    db.add(ws)
    db.commit()
    db.refresh(ws)
    return WorkspaceResponse(
        id=ws.id,
        name=ws.name,
        description=ws.description,
        domain=ws.domain,
        nodes_count=0,
        experiments_count=0,
        created_at=ws.created_at,
        updated_at=ws.updated_at,
    )


@router.get("/{workspace_id}", response_model=WorkspaceResponse)
def get_workspace(workspace_id: str, db: Session = Depends(get_db)):
    """Get single workspace by id."""
    ws = db.query(Workspace).filter(Workspace.id == workspace_id).first()
    if not ws:
        raise HTTPException(status_code=404, detail=f"Workspace {workspace_id} not found")

    nodes_count = db.query(func.count(CanvasNode.id)).filter(CanvasNode.workspace_id == ws.id).scalar() or 0
    exp_count = db.query(func.count(ExperimentRun.id)).filter(ExperimentRun.workspace_id == ws.id).scalar() or 0

    return WorkspaceResponse(
        id=ws.id,
        name=ws.name,
        description=ws.description,
        domain=ws.domain,
        nodes_count=nodes_count,
        experiments_count=exp_count,
        created_at=ws.created_at,
        updated_at=ws.updated_at,
    )


@router.put("/{workspace_id}", response_model=WorkspaceResponse)
def update_workspace(workspace_id: str, payload: WorkspaceUpdate, db: Session = Depends(get_db)):
    """Rename and update an existing research workspace."""
    ws = db.query(Workspace).filter(Workspace.id == workspace_id).first()
    if not ws:
        raise HTTPException(status_code=404, detail=f"Workspace {workspace_id} not found")

    if payload.name is not None and payload.name.strip():
        ws.name = payload.name.strip()
    if payload.description is not None:
        ws.description = payload.description.strip()
    if payload.domain is not None and payload.domain.strip():
        ws.domain = payload.domain.strip()

    ws.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(ws)

    nodes_count = db.query(func.count(CanvasNode.id)).filter(CanvasNode.workspace_id == ws.id).scalar() or 0
    exp_count = db.query(func.count(ExperimentRun.id)).filter(ExperimentRun.workspace_id == ws.id).scalar() or 0

    return WorkspaceResponse(
        id=ws.id,
        name=ws.name,
        description=ws.description,
        domain=ws.domain,
        nodes_count=nodes_count,
        experiments_count=exp_count,
        created_at=ws.created_at,
        updated_at=ws.updated_at,
    )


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
    """Duplicate an existing workspace along with its canvas nodes and edges."""
    import uuid
    src = db.query(Workspace).filter(Workspace.id == workspace_id).first()
    if not src:
        raise HTTPException(status_code=404, detail=f"Workspace {workspace_id} not found")
    new_id = f"ws-{uuid.uuid4().hex[:10]}"
    dup = Workspace(id=new_id, name=f"{src.name} (Copy)", domain=src.domain, description=src.description)
    db.add(dup)
    node_id_map: dict[str, str] = {}
    for n in db.query(CanvasNode).filter(CanvasNode.workspace_id == workspace_id).all():
        nid = f"node-{uuid.uuid4().hex[:10]}"
        node_id_map[n.id] = nid
        db.add(CanvasNode(
            id=nid, workspace_id=new_id, node_type=n.node_type, title=n.title,
            summary=n.summary, status=n.status, source=n.source,
            position_x=n.position_x, position_y=n.position_y,
            parent_id=n.parent_id, node_metadata=dict(n.node_metadata or {}),
        ))
    for e in db.query(CanvasEdge).filter(CanvasEdge.workspace_id == workspace_id).all():
        db.add(CanvasEdge(
            id=f"edge-{uuid.uuid4().hex[:10]}", workspace_id=new_id,
            source=node_id_map.get(e.source, e.source), target=node_id_map.get(e.target, e.target),
            label=e.label, edge_type=e.edge_type,
        ))
    db.commit()
    db.refresh(dup)
    nodes_count = db.query(CanvasNode).filter(CanvasNode.workspace_id == dup.id).count()
    return WorkspaceResponse(
        id=dup.id, name=dup.name, domain=dup.domain, description=dup.description,
        nodes_count=nodes_count, experiments_count=0,
        created_at=dup.created_at, updated_at=dup.updated_at,
    )


@router.get("/{workspace_id}/workflow")
def get_workspace_workflow(workspace_id: str, db: Session = Depends(get_db)):
    """Return centralized workflow progress and single primary recommended next action."""
    from app.services.workflow_service import compute_workspace_workflow
    ws = db.query(Workspace).filter(Workspace.id == workspace_id).first()
    if not ws:
        raise HTTPException(status_code=404, detail=f"Workspace {workspace_id} not found")
    return compute_workspace_workflow(workspace_id, db)
