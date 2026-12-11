import asyncio
import json
import uuid
from typing import List, Dict, Any
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.database import SessionLocal, get_db
from app.models.workspace import Workspace
from app.models.experiment import ExperimentRun
from app.models.canvas import CanvasNode, CanvasEdge
from app.schemas.experiment import (
    ExperimentProposePayload,
    ExperimentRunResponse,
)
from app.services.experiment_runner import LocalExperimentRunner
from app.services.snapshot_service import SnapshotService

router = APIRouter(prefix="/workspaces/{workspace_id}/experiments", tags=["Experiment Execution"])


def verify_workspace(workspace_id: str, db: Session) -> Workspace:
    ws = db.query(Workspace).filter(Workspace.id == workspace_id).first()
    if not ws:
        raise HTTPException(status_code=404, detail=f"Workspace {workspace_id} not found")
    return ws


def get_run_or_404(workspace_id: str, run_id: str, db: Session) -> ExperimentRun:
    run = db.query(ExperimentRun).filter(
        ExperimentRun.workspace_id == workspace_id,
        ExperimentRun.id == run_id
    ).first()

    if not run:
        # Check if run_id is a canvas node ID with a linked experiment run
        node = db.query(CanvasNode).filter(
            CanvasNode.workspace_id == workspace_id,
            CanvasNode.id == run_id
        ).first()
        if node and node.node_metadata and node.node_metadata.get("run_id"):
            linked_id = node.node_metadata.get("run_id")
            run = db.query(ExperimentRun).filter(
                ExperimentRun.workspace_id == workspace_id,
                ExperimentRun.id == linked_id
            ).first()

    if not run and (run_id.startswith("node-exp-") or run_id.startswith("node-result-")):
        suffix = run_id.replace("node-exp-", "").replace("node-result-", "")
        run = db.query(ExperimentRun).filter(
            ExperimentRun.workspace_id == workspace_id,
            ExperimentRun.id.endswith(suffix)
        ).first()

    if not run:
        raise HTTPException(status_code=404, detail=f"Experiment run {run_id} not found")
    return run


@router.post("/propose", response_model=ExperimentRunResponse, status_code=status.HTTP_201_CREATED)
def propose_experiment(
    workspace_id: str,
    payload: ExperimentProposePayload,
    db: Session = Depends(get_db)
):
    """Propose an experiment run. Initial status is 'proposed'; researcher approval is strictly required before execution."""
    ws = verify_workspace(workspace_id, db)

    config_raw = payload.configuration or {}
    try:
        config = LocalExperimentRunner.validate_configuration(
            config_raw,
            db=db,
            workspace_id=workspace_id,
            template_type=payload.template_type,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    run_id = f"exp-{uuid.uuid4().hex[:10]}"
    run = ExperimentRun(
        id=run_id,
        workspace_id=workspace_id,
        name=payload.name,
        template_type=payload.template_type,
        status="proposed",
        configuration=config,
        metrics={},
        runtime_seconds=0.0,
        logs="[SYSTEM] Experiment proposed. Awaiting researcher approval before execution.\n",
        predictions_summary=[],
    )
    db.add(run)

    rightmost_x = db.query(func.max(CanvasNode.position_x)).filter_by(workspace_id=workspace_id).scalar()
    db.add(CanvasNode(
        id=f"node-exp-{run_id[-6:]}",
        workspace_id=workspace_id,
        node_type="experiment",
        title=payload.name[:255],
        status=run.status,
        position_x=rightmost_x + 360.0 if rightmost_x is not None else 0.0,
        position_y=0.0,
        node_metadata={"run_id": run_id, "template": payload.template_type},
    ))

    ws.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(run)
    return run


@router.get("", response_model=List[ExperimentRunResponse])
def list_experiment_runs(
    workspace_id: str,
    db: Session = Depends(get_db)
):
    """List all proposed, approved, and executed experiment runs for the workspace."""
    verify_workspace(workspace_id, db)
    runs = db.query(ExperimentRun).filter(
        ExperimentRun.workspace_id == workspace_id
    ).order_by(ExperimentRun.created_at.desc()).all()
    return runs


@router.get("/compare")
def compare_experiment_runs(
    workspace_id: str,
    baseline_run_id: str = Query(...),
    candidate_run_id: str = Query(...),
    db: Session = Depends(get_db),
):
    """Feature 27: Compare two completed experiments while enforcing dataset and split compatibility."""
    verify_workspace(workspace_id, db)
    base = get_run_or_404(workspace_id, baseline_run_id, db)
    cand = get_run_or_404(workspace_id, candidate_run_id, db)
    if base.status != "completed" or cand.status != "completed":
        raise HTTPException(status_code=400, detail="Both runs must be completed before comparing metrics.")
    return LocalExperimentRunner.compare_runs(base, cand)


@router.get("/{run_id}", response_model=ExperimentRunResponse)
def get_experiment_run(
    workspace_id: str,
    run_id: str,
    db: Session = Depends(get_db)
):
    """Get single experiment run details, live logs, metrics, and prediction comparisons."""
    verify_workspace(workspace_id, db)
    return get_run_or_404(workspace_id, run_id, db)


@router.get("/{run_id}/logs")
def get_experiment_logs(
    workspace_id: str,
    run_id: str,
    db: Session = Depends(get_db)
):
    """Retrieve execution logs and runtime status for progress tracking."""
    verify_workspace(workspace_id, db)
    run = get_run_or_404(workspace_id, run_id, db)
    return {
        "id": run.id,
        "status": run.status,
        "runtime_seconds": run.runtime_seconds,
        "logs": run.logs,
        "error_message": run.error_message,
    }


@router.post("/{run_id}/approve", response_model=ExperimentRunResponse)
def approve_experiment(
    workspace_id: str,
    run_id: str,
    db: Session = Depends(get_db)
):
    """Researcher Control: Explicitly approve an experiment before execution."""
    verify_workspace(workspace_id, db)
    run = get_run_or_404(workspace_id, run_id, db)
    if run.status != "proposed":
        raise HTTPException(status_code=400, detail=f"Cannot approve experiment in '{run.status}' status.")

    run.status = "approved"
    ts = datetime.now(timezone.utc).strftime("%H:%M:%S")
    run.logs += f"[{ts}] Researcher approved experiment execution.\n"
    run.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(run)

    # Capture snapshot
    try:
        SnapshotService.capture_snapshot(
            workspace_id=workspace_id,
            event_type="experiment_approved",
            title=f"Experiment Approved: {run.name}",
            description="Researcher authorized local CPU execution.",
            db=db,
            extra_metadata={"run_id": run.id},
        )
    except Exception:
        pass

    return run


@router.get("/{run_id}/passport")
def get_experiment_passport(
    workspace_id: str,
    run_id: str,
    db: Session = Depends(get_db)
):
    """Retrieve full Experiment Passport metadata."""
    verify_workspace(workspace_id, db)

    # Handle agent proposal task ids or proposal prefixes gracefully
    if run_id.startswith("proposal-") or run_id.startswith("task-"):
        from app.models.agent_task import AgentTask
        raw_task_id = run_id.replace("proposal-", "")
        task = db.query(AgentTask).filter(
            AgentTask.workspace_id == workspace_id,
            AgentTask.id == raw_task_id
        ).first()
        if task:
            return {
                "id": run_id,
                "workspace_id": workspace_id,
                "name": task.task_description or "Agent Proposed Experiment",
                "status": "proposed",
                "passport": {},
                "metrics": {},
                "runtime_seconds": 0.0,
                "created_at": task.created_at.isoformat() if task.created_at else None,
            }

    run = get_run_or_404(workspace_id, run_id, db)
    return {
        "id": run.id,
        "workspace_id": run.workspace_id,
        "name": run.name,
        "status": run.status,
        "passport": run.passport or {},
        "metrics": run.metrics or {},
        "runtime_seconds": run.runtime_seconds,
        "created_at": run.created_at.isoformat() if run.created_at else None,
    }


@router.post("/{run_id}/rerun", response_model=ExperimentRunResponse, status_code=status.HTTP_201_CREATED)
def rerun_from_passport(
    workspace_id: str,
    run_id: str,
    db: Session = Depends(get_db),
):
    """Feature 29: Re-run an experiment using its saved Experiment Passport configuration."""
    verify_workspace(workspace_id, db)
    source_run = get_run_or_404(workspace_id, run_id, db)
    saved_cfg = dict((source_run.passport or {}).get("configuration") or source_run.configuration or {})
    try:
        validated = LocalExperimentRunner.validate_configuration(
            saved_cfg,
            db=db,
            workspace_id=workspace_id,
            template_type=source_run.template_type,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=f"Saved passport configuration invalid: {exc}")

    validated["parent_experiment_id"] = source_run.id
    new_run_id = f"exp-{uuid.uuid4().hex[:10]}"
    rerun = ExperimentRun(
        id=new_run_id,
        workspace_id=workspace_id,
        name=f"Rerun: {source_run.name[:55]}",
        template_type=source_run.template_type,
        status="proposed",
        configuration=validated,
        metrics={},
        runtime_seconds=0.0,
        logs=f"[{datetime.now(timezone.utc).strftime('%H:%M:%S')}] Re-run proposed from Experiment Passport {source_run.id}.\n",
        predictions_summary=[],
    )
    db.add(rerun)

    parent_node = db.query(CanvasNode).filter(
        CanvasNode.workspace_id == workspace_id,
        CanvasNode.node_type == "experiment",
        CanvasNode.node_metadata["run_id"].as_string() == source_run.id,
    ).first()
    child_node_id = f"node-exp-{new_run_id[-6:]}"
    db.add(CanvasNode(
        id=child_node_id,
        workspace_id=workspace_id,
        node_type="experiment",
        title=rerun.name[:255],
        summary=f"Reproduction rerun of Passport {source_run.id}",
        status="proposed",
        source=source_run.id,
        position_x=(parent_node.position_x + 320.0) if parent_node else 680.0,
        position_y=(parent_node.position_y + 120.0) if parent_node else 260.0,
        node_metadata={"run_id": new_run_id, "parent_run_id": source_run.id},
    ))
    if parent_node:
        db.add(CanvasEdge(
            id=f"edge-rerun-{new_run_id[-6:]}",
            workspace_id=workspace_id,
            source=parent_node.id,
            target=child_node_id,
            label="extends",
            edge_type="smoothstep",
        ))

    db.commit()
    db.refresh(rerun)
    return rerun


@router.post("/{run_id}/run", response_model=ExperimentRunResponse)
def execute_experiment(
    workspace_id: str,
    run_id: str,
    db: Session = Depends(get_db)
):
    """Execute an approved experiment using the local CPU runner."""
    verify_workspace(workspace_id, db)
    run = get_run_or_404(workspace_id, run_id, db)

    # Enforce approval workflow
    if run.status != "approved":
        raise HTTPException(
            status_code=400,
            detail=f"Experiment must be approved by the researcher before execution. Current status is '{run.status}'."
        )

    # Run execution on local CPU
    claimed = db.query(ExperimentRun).filter_by(workspace_id=workspace_id, id=run.id, status="approved").update({"status": "running"}, synchronize_session=False)
    if claimed != 1:
        db.rollback()
        raise HTTPException(409, "Experiment has already been started or cancelled.")
    db.commit()
    db.refresh(run)
    executed_run = LocalExperimentRunner.run_experiment(run, db)
    return executed_run


@router.post("/{run_id}/run-async", response_model=ExperimentRunResponse)
def execute_experiment_async(
    workspace_id: str,
    run_id: str,
    db: Session = Depends(get_db),
):
    """Feature 26: Start approved experiment execution asynchronously for live SSE streaming."""
    from app.config import settings

    if settings.RESEARCHOS_MANAGED:
        # A serverless invocation may stop running once it returns a response.
        return execute_experiment(workspace_id, run_id, db)

    verify_workspace(workspace_id, db)
    get_run_or_404(workspace_id, run_id, db)
    run = LocalExperimentRunner.claim_approved_run(workspace_id, run_id, db)
    if not run:
        db.expire_all()
        current = get_run_or_404(workspace_id, run_id, db)
        raise HTTPException(
            status_code=400,
            detail=f"Experiment must be approved before execution. Current status is '{current.status}'.",
        )
    try:
        LocalExperimentRunner.run_experiment_async(workspace_id, run.id, claimed=True)
    except Exception as exc:
        db.query(ExperimentRun).filter(
            ExperimentRun.workspace_id == workspace_id,
            ExperimentRun.id == run_id,
            ExperimentRun.status == "running",
        ).update(
            {
                ExperimentRun.status: "approved",
                ExperimentRun.updated_at: datetime.now(timezone.utc),
            },
            synchronize_session=False,
        )
        db.commit()
        raise HTTPException(503, "Could not start the worker. The experiment remains approved for retry.") from exc
    db.refresh(run)
    return run


@router.get("/{run_id}/stream")
async def stream_experiment_execution(
    workspace_id: str,
    run_id: str,
    db: Session = Depends(get_db),
):
    """Feature 26: Server-Sent Events stream for live experiment status and logs."""
    verify_workspace(workspace_id, db)
    get_run_or_404(workspace_id, run_id, db)

    async def event_generator():
        for _ in range(180):
            s_db = SessionLocal()
            try:
                current = s_db.query(ExperimentRun).filter_by(workspace_id=workspace_id, id=run_id).first()
                if not current:
                    yield f"data: {json.dumps({'error': 'Run not found'})}\n\n"
                    break
                live_log = LocalExperimentRunner.get_live_log_text(run_id)
                payload = {
                    "id": current.id,
                    "status": current.status,
                    "runtime_seconds": current.runtime_seconds,
                    "logs": live_log or current.logs,
                    "metrics": current.metrics or {},
                    "error_message": current.error_message,
                }
                yield f"data: {json.dumps(payload)}\n\n"
                if current.status in {"completed", "failed", "cancelled"}:
                    break
            finally:
                s_db.close()
            await asyncio.sleep(0.4)

    return StreamingResponse(event_generator(), media_type="text/event-stream")


@router.post("/{run_id}/cancel", response_model=ExperimentRunResponse)
def cancel_experiment(
    workspace_id: str,
    run_id: str,
    db: Session = Depends(get_db)
):
    """Cancel a proposed, approved, or running experiment."""
    verify_workspace(workspace_id, db)
    run = get_run_or_404(workspace_id, run_id, db)
    if run.status in {"completed", "failed"}:
        raise HTTPException(status_code=400, detail="Cannot cancel a finalized experiment.")
    if run.status == "cancelled":
        return run

    if run.status == "running":
        LocalExperimentRunner.cancel_running_experiment(run.id)

    now = datetime.now(timezone.utc)
    ts = now.strftime("%H:%M:%S")
    cancel_line = f"[{ts}] Researcher cancelled experiment run.\n"
    updated = (
        db.query(ExperimentRun)
        .filter(
            ExperimentRun.workspace_id == workspace_id,
            ExperimentRun.id == run_id,
            ExperimentRun.status.in_(["proposed", "approved", "running"]),
        )
        .update(
            {
                ExperimentRun.status: "cancelled",
                ExperimentRun.logs: (run.logs or "") + cancel_line,
                ExperimentRun.updated_at: now,
            },
            synchronize_session=False,
        )
    )
    db.commit()
    db.expire_all()
    run = get_run_or_404(workspace_id, run_id, db)
    if updated == 0 and run.status in {"completed", "failed"}:
        raise HTTPException(status_code=400, detail="Cannot cancel a finalized experiment.")
    return run


class ReproduceRequest(BaseModel):
    paper_id: str = Field(..., min_length=1)
    model_override: str | None = None
    dataset_id: str | None = None


@router.post("/reproduce")
def propose_reproduction(
    workspace_id: str,
    payload: ReproduceRequest,
    db: Session = Depends(get_db),
):
    """Feature 25: Convert a paper methodology into an editable CPU reproduction plan with honest fidelity labeling."""
    verify_workspace(workspace_id, db)
    from app.models.dataset import Dataset
    from app.models.paper import Paper

    paper = db.query(Paper).filter_by(workspace_id=workspace_id, id=payload.paper_id).first()
    paper_node = db.query(CanvasNode).filter_by(workspace_id=workspace_id, id=payload.paper_id).first()
    source_title = paper.title if paper else (paper_node.title if paper_node else payload.paper_id)
    source_text = " ".join(
        part for part in [
            getattr(paper, "abstract", "") or "",
            getattr(paper, "extracted_text", "")[:2000] if paper else "",
            paper_node.summary if paper_node and paper_node.summary else "",
        ] if part
    ).lower()

    # Check if workspace has a custom dataset or requested dataset_id
    ds = (
        db.query(Dataset).filter_by(workspace_id=workspace_id, id=payload.dataset_id).first()
        if payload.dataset_id
        else db.query(Dataset).filter_by(workspace_id=workspace_id).first()
    )

    model_map = {
        "LightGBM": "lightgbm",
        "HistGradientBoosting": "hist_gradient_boosting",
        "RandomForest": "random_forest",
        "Ridge": "ridge",
    }
    raw_choice = payload.model_override or (
        "lightgbm" if "lightgbm" in source_text else
        "random_forest" if "random forest" in source_text else
        "ridge" if "ridge" in source_text or "linear regression" in source_text else
        "hist_gradient_boosting"
    )
    normalized_model = model_map.get(raw_choice, raw_choice.lower())
    if normalized_model not in {"hist_gradient_boosting", "random_forest", "ridge", "lightgbm"}:
        normalized_model = "hist_gradient_boosting"

    # Honest fidelity classification (Feature 25 acceptance criteria)
    unsupported_markers = ("billion parameters", "multi-gpu", "diffusion", "vision transformer", "pretrain llm", "a100", "h100")
    if any(m in source_text for m in unsupported_markers):
        fidelity_label = "unsupported_reproduction"
        known_limitations = "Methodology requires large-scale GPU/multimodal training unsupported on the local CPU runner."
        run_status = "proposed"
    elif ds and not ds.is_builtin:
        fidelity_label = "approximate_reproduction"
        known_limitations = f"Runs local CPU model ({normalized_model}) against user-provided dataset '{ds.name}'."
        run_status = "proposed"
    elif any(k in source_text for k in ("electricity", "demand", "load forecasting", "gradient boosting", "ridge")):
        fidelity_label = "approximate_reproduction"
        known_limitations = "Uses local electricity demand benchmark CSV rather than external paper split."
        run_status = "proposed"
    else:
        fidelity_label = "method_demonstration"
        known_limitations = "Demonstrates the comparable tabular ML method on the local CPU benchmark dataset."
        run_status = "proposed"

    dataset_name = ds.name if ds else "public_electricity_demand_v1"
    template_type = "regression" if (ds and not ds.is_builtin) else "electricity_forecasting_comparison"
    plan = {
        "source_paper": source_title,
        "research_objective": f"Reproduce/evaluate methodology inspired by '{source_title}' on local CPU.",
        "dataset": dataset_name,
        "dataset_id": ds.id if ds else None,
        "dataset_version": f"v{ds.version}" if ds else "1.0.0",
        "preprocessing": "Chronological/holdout split with median imputation fit on training partition only.",
        "model": normalized_model,
        "hyperparameters": {"random_state": 42, "n_estimators": 50, "max_depth": 6, "lag_hours": [1, 2, 24], "rolling_windows": [6, 24]},
        "random_seed": 42,
        "train_test_split": 0.8,
        "evaluation_metrics": ["MAE", "RMSE", "R2", "MAPE"],
        "estimated_runtime": "< 5 seconds on laptop CPU" if fidelity_label != "unsupported_reproduction" else "Unsupported on local CPU",
        "environment_requirements": "Python 3.12, scikit-learn, lightgbm, pandas, numpy",
        "known_limitations": known_limitations,
        "assumptions": ["No lookahead leakage across holdout boundary", "CPU single-thread worker bounds"],
        "fidelity_label": fidelity_label,
        "approval_status": "proposed",
    }

    run_id = f"exp-{uuid.uuid4().hex[:10]}"
    cfg: Dict[str, Any] = {
        "model_type": normalized_model,
        "train_split_ratio": 0.8,
        "n_estimators": 50,
        "max_depth": 6,
        "lag_hours": [1, 2, 24],
        "rolling_windows": [6, 24],
        "use_calendar_features": True,
        "use_temperature_feature": True,
        "random_state": 42,
        "reproduction_plan": plan,
    }
    if ds:
        cfg["dataset_id"] = ds.id
        cfg["dataset_path"] = ds.file_path
        cfg["target_column"] = ds.default_target
        cfg["feature_columns"] = ds.default_features

    run = ExperimentRun(
        id=run_id,
        workspace_id=workspace_id,
        name=f"Repro: {source_title[:60]}",
        template_type=template_type,
        configuration=cfg,
        status=run_status,
        logs=f"[{datetime.now(timezone.utc).strftime('%H:%M:%S')}] Proposed reproduction plan ({fidelity_label}) for '{source_title}'.\n",
    )
    db.add(run)

    # Link reproduction experiment node to the paper node when present
    if fidelity_label != "unsupported_reproduction":
        exp_node_id = f"node-exp-{run_id[-6:]}"
        base_x = (paper_node.position_x + 340.0) if paper_node else 420.0
        base_y = paper_node.position_y if paper_node else 180.0
        db.add(CanvasNode(
            id=exp_node_id,
            workspace_id=workspace_id,
            node_type="experiment",
            title=run.name[:255],
            summary=f"[{fidelity_label}] {known_limitations}",
            status="proposed",
            source=source_title,
            position_x=base_x,
            position_y=base_y,
            node_metadata={"run_id": run_id, "fidelity_label": fidelity_label},
        ))
        if paper_node:
            db.add(CanvasEdge(
                id=f"edge-repro-{run_id[-6:]}",
                workspace_id=workspace_id,
                source=paper_node.id,
                target=exp_node_id,
                label="motivates",
                edge_type="smoothstep",
            ))

    db.commit()
    db.refresh(run)
    return {"plan": plan, "run": run}


class WhatIfRequest(BaseModel):
    question: str = Field(..., min_length=3, max_length=500)


@router.post("/{run_id}/what-if")
def propose_what_if(
    workspace_id: str,
    run_id: str,
    payload: WhatIfRequest,
    db: Session = Depends(get_db),
):
    """Feature 28: Convert a natural-language what-if question into a controlled child experiment branch."""
    import re
    verify_workspace(workspace_id, db)
    baseline = get_run_or_404(workspace_id, run_id, db)
    base_cfg = dict(baseline.configuration or {})
    new_cfg = dict(base_cfg)
    q = payload.question.lower()
    changes: dict[str, dict[str, object]] = {}

    prev_model = base_cfg.get("model_type") or base_cfg.get("enhanced_model") or "hist_gradient_boosting"
    if "lightgbm" in q or "lgbm" in q:
        new_cfg["model_type"] = "lightgbm"
        new_cfg["enhanced_model"] = "LightGBM"
        changes["model_type"] = {"from": prev_model, "to": "lightgbm"}
    elif "randomforest" in q or "random forest" in q:
        new_cfg["model_type"] = "random_forest"
        new_cfg["enhanced_model"] = "RandomForest"
        changes["model_type"] = {"from": prev_model, "to": "random_forest"}
    elif "ridge" in q or "linear" in q:
        new_cfg["model_type"] = "ridge"
        new_cfg["enhanced_model"] = "Ridge"
        changes["model_type"] = {"from": prev_model, "to": "ridge"}
    elif "gradient" in q or "gbdt" in q or "hist" in q:
        new_cfg["model_type"] = "hist_gradient_boosting"
        new_cfg["enhanced_model"] = "HistGradientBoosting"
        changes["model_type"] = {"from": prev_model, "to": "hist_gradient_boosting"}

    # Parse n_estimators / trees / capacity
    tree_match = re.search(r"(\d+)\s*(?:trees|estimators|iterations|n_estimators)", q)
    if tree_match:
        new_trees = max(5, min(300, int(tree_match.group(1))))
        new_cfg["n_estimators"] = new_trees
        changes["n_estimators"] = {"from": base_cfg.get("n_estimators", 50), "to": new_trees}
    elif "double" in q or "increase capacity" in q or "more trees" in q:
        cur_trees = int(base_cfg.get("n_estimators", 50))
        new_trees = min(300, cur_trees * 2)
        new_cfg["n_estimators"] = new_trees
        changes["n_estimators"] = {"from": cur_trees, "to": new_trees}

    # Parse max_depth
    depth_match = re.search(r"depth\s*(?:=|to|of)?\s*(\d+)", q)
    if depth_match:
        new_depth = max(2, min(20, int(depth_match.group(1))))
        new_cfg["max_depth"] = new_depth
        changes["max_depth"] = {"from": base_cfg.get("max_depth", 6), "to": new_depth}

    # Parse learning_rate
    lr_match = re.search(r"(?:learning rate|lr)\s*(?:=|to|of)?\s*(0?\.\d+)", q)
    if lr_match:
        new_lr = max(0.005, min(1.0, float(lr_match.group(1))))
        new_cfg["learning_rate"] = new_lr
        changes["learning_rate"] = {"from": base_cfg.get("learning_rate", 0.1), "to": new_lr}

    # Parse train/test split
    if "0.7" in q or "70%" in q:
        new_cfg["test_size"] = 0.3
        new_cfg["train_split_ratio"] = 0.7
        changes["test_size"] = {"from": base_cfg.get("test_size", 0.2), "to": 0.3}
    elif "0.9" in q or "90%" in q:
        new_cfg["test_size"] = 0.1
        new_cfg["train_split_ratio"] = 0.9
        changes["test_size"] = {"from": base_cfg.get("test_size", 0.2), "to": 0.1}

    if "no temp" in q or "without temp" in q or "remove weather" in q or "ablate weather" in q:
        new_cfg["use_temperature_feature"] = False
        changes["use_temperature_feature"] = {"from": base_cfg.get("use_temperature_feature", True), "to": False}
    if "no calendar" in q or "without calendar" in q:
        new_cfg["use_calendar_features"] = False
        changes["use_calendar_features"] = {"from": base_cfg.get("use_calendar_features", True), "to": False}

    if "seed" in q:
        new_seed = 123 if base_cfg.get("random_state", 42) == 42 else 42
        new_cfg["random_state"] = new_seed
        changes["random_state"] = {"from": base_cfg.get("random_state", 42), "to": new_seed}

    if not changes:
        prev_temp = bool(base_cfg.get("use_temperature_feature", True))
        new_cfg["use_temperature_feature"] = not prev_temp
        changes["use_temperature_feature"] = {"from": prev_temp, "to": not prev_temp}

    try:
        new_cfg = LocalExperimentRunner.validate_configuration(
            new_cfg,
            db=db,
            workspace_id=workspace_id,
            template_type=baseline.template_type,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=f"Invalid what-if variation: {exc}")

    new_cfg["parent_experiment_id"] = baseline.id
    new_cfg["what_if_question"] = payload.question

    var_run_id = f"exp-{uuid.uuid4().hex[:10]}"
    var_run = ExperimentRun(
        id=var_run_id,
        workspace_id=workspace_id,
        name=f"What-If: {baseline.name[:45]}",
        template_type=baseline.template_type,
        configuration=new_cfg,
        status="proposed",
        logs=f"[{datetime.now(timezone.utc).strftime('%H:%M:%S')}] Proposed What-If variation of {baseline.id}: {payload.question}\n",
    )
    db.add(var_run)

    # Create child canvas node linked via 'extends' edge to parent experiment
    parent_node = db.query(CanvasNode).filter(
        CanvasNode.workspace_id == workspace_id,
        CanvasNode.node_type == "experiment",
        CanvasNode.node_metadata["run_id"].as_string() == baseline.id,
    ).first()
    child_node_id = f"node-exp-{var_run_id[-6:]}"
    db.add(CanvasNode(
        id=child_node_id,
        workspace_id=workspace_id,
        node_type="experiment",
        title=var_run.name[:255],
        summary=f"What-If branch: {payload.question}",
        status="proposed",
        source=baseline.id,
        position_x=(parent_node.position_x + 320.0) if parent_node else 680.0,
        position_y=(parent_node.position_y + 90.0) if parent_node else 240.0,
        node_metadata={"run_id": var_run_id, "parent_run_id": baseline.id, "changed_parameters": changes},
    ))
    if parent_node:
        db.add(CanvasEdge(
            id=f"edge-whatif-{var_run_id[-6:]}",
            workspace_id=workspace_id,
            source=parent_node.id,
            target=child_node_id,
            label="extends",
            edge_type="smoothstep",
        ))

    db.commit()
    db.refresh(var_run)
    return {
        "baseline_id": baseline.id,
        "baseline_config": base_cfg,
        "proposed_config": new_cfg,
        "changed_parameters": changes,
        "expected_purpose": f"Controlled variation testing: {payload.question}",
        "run": var_run,
    }


@router.post("/{run_id}/recover")
def recover_failed_experiment(
    workspace_id: str,
    run_id: str,
    apply_fix: bool = False,
    db: Session = Depends(get_db),
):
    """Feature 28: Categorize a failed experiment, persist a Failure node, and propose/apply a Fix."""
    verify_workspace(workspace_id, db)
    failed = get_run_or_404(workspace_id, run_id, db)
    if failed.status != "failed":
        raise HTTPException(status_code=400, detail="Recovery is only applicable to failed experiment runs.")

    err_msg = (failed.error_message or failed.logs or "Unknown execution error").lower()
    stored_cat = (failed.passport or {}).get("error_category")
    category = stored_cat or "configuration_error"
    if not stored_cat:
        if "timeout" in err_msg or "timed out" in err_msg:
            category = "timeout_error"
        elif "split" in err_msg or "ratio" in err_msg or "test_size" in err_msg or "n_estimators" in err_msg:
            category = "invalid_hyperparameters"
        elif "model" in err_msg or "unsupported" in err_msg:
            category = "unsupported_model_configuration"
        elif "dataset" in err_msg or "missing" in err_msg or "file not found" in err_msg:
            category = "missing_dataset"

    failure_node_id = f"node-failure-{failed.id[-8:]}"
    if not db.query(CanvasNode).filter_by(workspace_id=workspace_id, id=failure_node_id).first():
        db.add(CanvasNode(
            id=failure_node_id,
            workspace_id=workspace_id,
            node_type="failure",
            title=f"Failure: {failed.name[:45]}",
            summary=f"[{category}] {failed.error_message or 'Execution failed'}",
            status="failed",
            source=failed.id,
            position_x=320.0,
            position_y=320.0,
            node_metadata={"run_id": failed.id, "category": category},
        ))

    fixed_cfg = dict(failed.configuration or {})
    cur_model = str(fixed_cfg.get("model_type") or fixed_cfg.get("enhanced_model") or "hist_gradient_boosting").lower()
    if cur_model not in {"hist_gradient_boosting", "random_forest", "ridge", "lightgbm"}:
        fixed_cfg["model_type"] = "hist_gradient_boosting"
    test_size = float(fixed_cfg.get("test_size", 0.2))
    if test_size < 0.05 or test_size > 0.5:
        fixed_cfg["test_size"] = 0.2
    ratio = float(fixed_cfg.get("train_split_ratio", 0.8))
    if ratio < 0.5 or ratio > 0.95:
        fixed_cfg["train_split_ratio"] = 0.8
    if category == "timeout_error":
        fixed_cfg["n_estimators"] = min(30, int(fixed_cfg.get("n_estimators", 50)))
        fixed_cfg["timeout_seconds"] = 60
    if category in {"missing_dataset", "dataset_error"}:
        fixed_cfg["dataset_path"] = "experiments/datasets/electricity_demand.csv"
        fixed_cfg.pop("dataset_id", None)

    fix_summary = (
        f"Resolved {category}: validated dataset path, split bounds (test_size={fixed_cfg.get('test_size', 0.2)}), "
        f"and CPU model '{fixed_cfg.get('model_type', 'hist_gradient_boosting')}'."
    )
    result: dict[str, object] = {
        "failure_node_id": failure_node_id,
        "category": category,
        "suggested_fix": fix_summary,
        "proposed_configuration": fixed_cfg,
        "applied": False,
    }

    if apply_fix:
        fix_node_id = f"node-fix-{failed.id[-8:]}"
        if not db.query(CanvasNode).filter_by(workspace_id=workspace_id, id=fix_node_id).first():
            db.add(CanvasNode(
                id=fix_node_id,
                workspace_id=workspace_id,
                node_type="fix",
                title=f"Fix: {failed.name[:45]}",
                summary=fix_summary,
                status="active",
                source=failed.id,
                position_x=520.0,
                position_y=320.0,
                node_metadata={"run_id": failed.id, "failure_node_id": failure_node_id, "category": category},
            ))
            db.add(CanvasEdge(
                id=f"edge-fix-{failed.id[-6:]}",
                workspace_id=workspace_id,
                source=fix_node_id,
                target=failure_node_id,
                label="resolves",
            ))
        retry_run = ExperimentRun(
            id=f"exp-{uuid.uuid4().hex[:10]}",
            workspace_id=workspace_id,
            name=f"Retry: {failed.name[:50]}",
            template_type=failed.template_type,
            configuration={**fixed_cfg, "parent_experiment_id": failed.id},
            status="proposed",
            logs=f"[{datetime.now(timezone.utc).strftime('%H:%M:%S')}] Proposed recovery run from {failed.id} ({category}).\n",
        )
        db.add(retry_run)
        result["fix_node_id"] = fix_node_id
        result["retry_run_id"] = retry_run.id
        result["applied"] = True

    db.commit()
    return result
