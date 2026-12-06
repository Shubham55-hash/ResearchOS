import uuid
from typing import List, Dict, Any, Optional
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.workspace import Workspace
from app.models.experiment import ExperimentRun
from app.models.canvas import CanvasNode
from app.models.intelligence import EvidenceConflict, ResearchMemory, ExperimentRecommendation
from app.schemas.intelligence import (
    EvidenceConflictResponse,
    EvidenceConflictUpdatePayload,
    ResearchMemoryResponse,
    ErrorDiagnosisRequest,
    ErrorDiagnosisResponse,
    ExperimentRecommendationResponse,
    RecommendationActionPayload,
)
from app.services.intelligence.conflict_detector import ConflictDetectorService
from app.services.intelligence.research_memory import ResearchMemoryService
from app.services.intelligence.next_best_experiment import NextBestExperimentEngine
from app.services.snapshot_service import SnapshotService

router = APIRouter(prefix="/workspaces/{workspace_id}/intelligence", tags=["Research Intelligence"])


def verify_workspace(workspace_id: str, db: Session) -> Workspace:
    ws = db.query(Workspace).filter(Workspace.id == workspace_id).first()
    if not ws:
        raise HTTPException(status_code=404, detail=f"Workspace {workspace_id} not found")
    return ws


# ============================================================================
# 1. Evidence Conflict Detector Endpoints
# ============================================================================

@router.get("/conflicts", response_model=List[EvidenceConflictResponse])
def list_evidence_conflicts(
    workspace_id: str,
    db: Session = Depends(get_db)
):
    """List all detected evidence contradictions and condition discrepancies across papers."""
    verify_workspace(workspace_id, db)
    conflicts = db.query(EvidenceConflict).filter(
        EvidenceConflict.workspace_id == workspace_id
    ).order_by(EvidenceConflict.created_at.desc()).all()

    # Proactively scan if none exist yet
    if not conflicts:
        conflicts = ConflictDetectorService.analyze_workspace_claims(workspace_id, db)
    return conflicts


@router.post("/conflicts/scan", response_model=List[EvidenceConflictResponse])
def scan_evidence_conflicts(
    workspace_id: str,
    db: Session = Depends(get_db)
):
    """Trigger an on-demand pairwise claim contradiction scan across all workspace papers."""
    verify_workspace(workspace_id, db)
    return ConflictDetectorService.analyze_workspace_claims(workspace_id, db)


@router.put("/conflicts/{conflict_id}", response_model=EvidenceConflictResponse)
def update_conflict(
    workspace_id: str,
    conflict_id: str,
    payload: EvidenceConflictUpdatePayload,
    db: Session = Depends(get_db)
):
    """Researcher Control: Accept, dismiss, or edit an evidence conflict."""
    verify_workspace(workspace_id, db)
    if payload.status not in ["accepted", "dismissed", "edited"]:
        raise HTTPException(status_code=400, detail="Status must be 'accepted', 'dismissed', or 'edited'")

    updated = ConflictDetectorService.update_conflict_status(
        workspace_id=workspace_id,
        conflict_id=conflict_id,
        status=payload.status,
        notes=payload.researcher_notes,
        explanation=payload.conflict_explanation,
        db=db,
    )
    if not updated:
        raise HTTPException(status_code=404, detail="Conflict not found")
    return updated


# ============================================================================
# 2. Research Memory & Error Diagnosis Endpoints
# ============================================================================

@router.get("/memories", response_model=List[ResearchMemoryResponse])
def list_research_memories(
    workspace_id: str,
    db: Session = Depends(get_db)
):
    """Retrieve all past experiment outcomes, failure modes, and bugfix lessons."""
    verify_workspace(workspace_id, db)
    return ResearchMemoryService.list_memories(workspace_id, db)


@router.post("/memories/diagnose", response_model=ErrorDiagnosisResponse)
def diagnose_error_message(
    workspace_id: str,
    payload: ErrorDiagnosisRequest,
    db: Session = Depends(get_db)
):
    """Matches an error message or exception traceback against research memories to suggest verified fixes."""
    verify_workspace(workspace_id, db)
    return ResearchMemoryService.diagnose_error(workspace_id, payload.error_message, db)


# ============================================================================
# 3. Next-Best-Experiment Engine Endpoints
# ============================================================================

@router.get("/recommendations", response_model=List[ExperimentRecommendationResponse])
def list_experiment_recommendations(
    workspace_id: str,
    db: Session = Depends(get_db)
):
    """List rule-based next-best-experiment proposals generated from completed runs."""
    verify_workspace(workspace_id, db)
    recs = NextBestExperimentEngine.list_recommendations(workspace_id, db)

    # If none exist, check if any completed runs exist to generate proposals from
    if not recs:
        completed_run = db.query(ExperimentRun).filter(
            ExperimentRun.workspace_id == workspace_id,
            ExperimentRun.status == "completed",
        ).first()
        if completed_run:
            recs = NextBestExperimentEngine.generate_recommendations_for_run(completed_run, db)
    return recs


@router.put("/recommendations/{rec_id}", response_model=ExperimentRecommendationResponse)
def update_recommendation(
    workspace_id: str,
    rec_id: str,
    payload: RecommendationActionPayload,
    db: Session = Depends(get_db)
):
    """Researcher Control: Approve, reject, or customize a next-best-experiment proposal."""
    verify_workspace(workspace_id, db)
    if payload.status not in ["approved", "rejected", "edited"]:
        raise HTTPException(status_code=400, detail="Status must be 'approved', 'rejected', or 'edited'")

    updated = NextBestExperimentEngine.update_recommendation(
        workspace_id=workspace_id,
        rec_id=rec_id,
        status=payload.status,
        feedback=payload.researcher_feedback,
        config_override=payload.proposed_configuration,
        db=db,
    )
    if not updated:
        raise HTTPException(status_code=404, detail="Recommendation not found")
    return updated


@router.post("/recommendations/{rec_id}/materialize", status_code=status.HTTP_201_CREATED)
def materialize_recommendation_as_experiment(
    workspace_id: str,
    rec_id: str,
    db: Session = Depends(get_db)
):
    """Materializes an approved recommendation into an active proposed ExperimentRun and canvas node."""
    ws = verify_workspace(workspace_id, db)
    rec = db.query(ExperimentRecommendation).filter(
        ExperimentRecommendation.workspace_id == workspace_id,
        ExperimentRecommendation.id == rec_id,
    ).first()

    if not rec:
        raise HTTPException(status_code=404, detail="Recommendation not found")

    new_run_id = f"exp-{uuid.uuid4().hex[:10]}"
    new_run = ExperimentRun(
        id=new_run_id,
        workspace_id=workspace_id,
        name=rec.title,
        template_type="time_series_forecasting",
        status="proposed",
        configuration=rec.proposed_configuration,
        metrics={},
        runtime_seconds=0.0,
        logs=f"[INTELLIGENCE] Experiment materialized from recommendation {rec.id}.\nAwaiting researcher approval.\n",
        predictions_summary=[],
    )
    db.add(new_run)

    # Add Experiment Node on Canvas
    node_id = f"node-exp-{new_run_id[-6:]}"
    existing_count = db.query(CanvasNode).filter(CanvasNode.workspace_id == workspace_id).count()
    exp_node = CanvasNode(
        id=node_id,
        workspace_id=workspace_id,
        node_type="experiment",
        title=rec.title[:50],
        summary=rec.expected_value[:200],
        status="pending",
        source="Next-Best-Experiment Engine",
        position_x=760.0,
        position_y=200.0 + (existing_count * 25.0) % 250,
        node_metadata={"run_id": new_run_id, "recommendation_id": rec.id},
    )
    db.add(exp_node)

    rec.status = "executed"
    ws.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(new_run)

    # Capture snapshot
    try:
        SnapshotService.capture_snapshot(
            workspace_id=workspace_id,
            event_type="checkpoint",
            title=f"Materialized Next Experiment: {rec.title[:40]}",
            description=rec.expected_value,
            db=db,
            extra_metadata={"run_id": new_run_id, "recommendation_id": rec.id},
        )
    except Exception:
        pass

    return {
        "status": "materialized",
        "experiment_id": new_run.id,
        "experiment_node_id": node_id,
        "node_id": node_id,
        "experiment": {
            "id": new_run.id,
            "name": new_run.name,
            "status": new_run.status,
        },
        "recommendation_id": rec.id,
    }
