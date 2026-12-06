from typing import List, Dict, Any
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.workspace import Workspace
from app.schemas.snapshot import (
    WorkspaceSnapshotResponse,
    WorkspaceSnapshotCreatePayload,
    ResearchDNALineageResponse,
)
from app.services.snapshot_service import SnapshotService
from app.services.lineage_service import LineageService

router = APIRouter(prefix="/workspaces/{workspace_id}", tags=["Research DNA & Snapshots"])


def verify_workspace(workspace_id: str, db: Session) -> Workspace:
    ws = db.query(Workspace).filter(Workspace.id == workspace_id).first()
    if not ws:
        raise HTTPException(status_code=404, detail=f"Workspace {workspace_id} not found")
    return ws


@router.get("/snapshots", response_model=List[WorkspaceSnapshotResponse])
def list_snapshots(
    workspace_id: str,
    db: Session = Depends(get_db)
):
    """List all immutable graph snapshots chronologically for Time Machine replay."""
    verify_workspace(workspace_id, db)
    snapshots = SnapshotService.list_snapshots(workspace_id, db)
    # If no snapshots exist yet, initialize baseline snapshot
    if not snapshots:
        initial = SnapshotService.capture_snapshot(
            workspace_id=workspace_id,
            event_type="checkpoint",
            title="Initial Research Workspace Baseline",
            description="Initial state of the research canvas.",
            db=db,
        )
        snapshots = [initial]
    return snapshots


@router.post("/snapshots", response_model=WorkspaceSnapshotResponse, status_code=status.HTTP_201_CREATED)
def create_snapshot(
    workspace_id: str,
    payload: WorkspaceSnapshotCreatePayload,
    db: Session = Depends(get_db)
):
    """Create a manual checkpoint snapshot of the current research canvas state."""
    verify_workspace(workspace_id, db)
    snapshot = SnapshotService.capture_snapshot(
        workspace_id=workspace_id,
        event_type=payload.event_type,
        title=payload.title,
        description=payload.description or "",
        db=db,
        extra_metadata=payload.extra_metadata,
    )
    return snapshot


@router.get("/snapshots/{snapshot_id}", response_model=WorkspaceSnapshotResponse)
def get_snapshot(
    workspace_id: str,
    snapshot_id: str,
    db: Session = Depends(get_db)
):
    """Retrieve full details and node/edge data of a specific snapshot."""
    verify_workspace(workspace_id, db)
    snapshot = SnapshotService.get_snapshot(workspace_id, snapshot_id, db)
    if not snapshot:
        raise HTTPException(status_code=404, detail=f"Snapshot {snapshot_id} not found in workspace {workspace_id}")
    return snapshot


@router.post("/snapshots/{snapshot_id}/restore", response_model=WorkspaceSnapshotResponse)
def restore_snapshot(
    workspace_id: str,
    snapshot_id: str,
    db: Session = Depends(get_db)
):
    """
    Explicitly restores the live canvas to match a historical snapshot state.
    Note: Time Machine replay mode is read-only; this endpoint is only used when the user
    explicitly chooses to revert the active workspace to an earlier checkpoint.
    """
    verify_workspace(workspace_id, db)
    restored = SnapshotService.restore_snapshot(workspace_id, snapshot_id, db)
    if not restored:
        raise HTTPException(status_code=404, detail=f"Snapshot {snapshot_id} not found")
    return restored


@router.get("/lineage", response_model=ResearchDNALineageResponse)
def get_research_dna_lineage(
    workspace_id: str,
    db: Session = Depends(get_db)
):
    """
    Returns the Research DNA lineage chain:
    Question → Evidence → Hypothesis → Experiment → Result → Next Experiment
    with completeness scoring and connection paths.
    """
    verify_workspace(workspace_id, db)
    return LineageService.get_lineage(workspace_id, db)


@router.post("/lineage/auto-connect")
def auto_connect_lineage(
    workspace_id: str,
    db: Session = Depends(get_db)
):
    """Automatically constructs missing sequential links in the Research DNA chain."""
    verify_workspace(workspace_id, db)
    return LineageService.auto_connect_lineage(workspace_id, db)
