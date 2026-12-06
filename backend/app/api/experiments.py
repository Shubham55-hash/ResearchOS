import uuid
from typing import List, Dict, Any
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.database import get_db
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
        config = LocalExperimentRunner.validate_configuration(config_raw)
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
    executed_run = LocalExperimentRunner.run_experiment(run, db)
    return executed_run


@router.post("/{run_id}/cancel", response_model=ExperimentRunResponse)
def cancel_experiment(
    workspace_id: str,
    run_id: str,
    db: Session = Depends(get_db)
):
    """Cancel a proposed or approved experiment run."""
    verify_workspace(workspace_id, db)
    run = get_run_or_404(workspace_id, run_id, db)
    if run.status in ["completed", "failed"]:
        raise HTTPException(status_code=400, detail="Cannot cancel a finalized experiment.")

    run.status = "cancelled"
    ts = datetime.now(timezone.utc).strftime("%H:%M:%S")
    run.logs += f"[{ts}] Researcher cancelled experiment run.\n"
    run.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(run)
    return run


class ReproduceRequest(BaseModel):
    paper_id: str = Field(..., min_length=1)
    model_override: str | None = None


@router.post("/reproduce")
def propose_reproduction(
    workspace_id: str,
    payload: ReproduceRequest,
    db: Session = Depends(get_db),
):
    """Feature 06: Generate a structured reproduction plan from a paper and propose a CPU experiment."""
    verify_workspace(workspace_id, db)
    from app.models.paper import Paper
    paper = db.query(Paper).filter_by(workspace_id=workspace_id, id=payload.paper_id).first()
    paper_node = db.query(CanvasNode).filter_by(workspace_id=workspace_id, id=payload.paper_id).first()
    source_title = paper.title if paper else (paper_node.title if paper_node else payload.paper_id)

    enhanced_model = payload.model_override if payload.model_override in {"HistGradientBoosting", "RandomForest", "Ridge"} else "HistGradientBoosting"
    plan = {
        "source_paper": source_title,
        "research_objective": f"Method demonstration inspired by '{source_title}' on public time-series forecasting.",
        "dataset": "public_electricity_demand_v1",
        "dataset_version": "1.0.0",
        "preprocessing": "Chronological train/test split; lag & rolling window features fit on training partition only.",
        "model": enhanced_model,
        "hyperparameters": {"random_state": 42, "lag_hours": [1, 2, 24], "rolling_windows": [6, 24]},
        "random_seed": 42,
        "train_test_split": 0.8,
        "evaluation_metrics": ["MAE", "RMSE", "MAPE"],
        "estimated_runtime": "< 5 seconds on laptop CPU",
        "environment_requirements": "Python 3.11+, scikit-learn, pandas, numpy",
        "known_limitations": "Uses local public electricity demand benchmark rather than original paper's private/large-scale dataset.",
        "assumptions": ["Chronological ordering preserved", "No external covariates beyond temperature & calendar"],
        "fidelity_label": "method_demonstration",
        "approval_status": "proposed",
    }

    run_id = f"exp-{uuid.uuid4().hex[:10]}"
    run = ExperimentRun(
        id=run_id,
        workspace_id=workspace_id,
        name=f"Repro: {source_title[:60]}",
        template_type="time_series_forecasting",
        configuration={
            "enhanced_model": enhanced_model,
            "train_split_ratio": 0.8,
            "lag_hours": [1, 2, 24],
            "rolling_windows": [6, 24],
            "use_calendar_features": True,
            "use_temperature_feature": True,
            "random_state": 42,
            "reproduction_plan": plan,
        },
        status="proposed",
        logs=f"[{datetime.now(timezone.utc).strftime('%H:%M:%S')}] Proposed reproduction plan ({plan['fidelity_label']}) for '{source_title}'.\n",
    )
    db.add(run)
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
    """Feature 07: Convert a natural-language what-if question into a controlled experimental variation."""
    verify_workspace(workspace_id, db)
    baseline = get_run_or_404(workspace_id, run_id, db)
    base_cfg = dict(baseline.configuration or {})
    new_cfg = dict(base_cfg)
    q = payload.question.lower()
    changes: dict[str, dict[str, object]] = {}

    if "randomforest" in q or "random forest" in q:
        new_cfg["enhanced_model"] = "RandomForest"
        changes["enhanced_model"] = {"from": base_cfg.get("enhanced_model"), "to": "RandomForest"}
    elif "ridge" in q or "linear" in q:
        new_cfg["enhanced_model"] = "Ridge"
        changes["enhanced_model"] = {"from": base_cfg.get("enhanced_model"), "to": "Ridge"}
    elif "gradient" in q or "gbdt" in q or "hist" in q:
        new_cfg["enhanced_model"] = "HistGradientBoosting"
        changes["enhanced_model"] = {"from": base_cfg.get("enhanced_model"), "to": "HistGradientBoosting"}

    if "0.7" in q or "70%" in q:
        new_cfg["train_split_ratio"] = 0.7
        changes["train_split_ratio"] = {"from": base_cfg.get("train_split_ratio", 0.8), "to": 0.7}
    elif "0.9" in q or "90%" in q:
        new_cfg["train_split_ratio"] = 0.9
        changes["train_split_ratio"] = {"from": base_cfg.get("train_split_ratio", 0.8), "to": 0.9}

    if "seed" in q:
        new_seed = 123 if base_cfg.get("random_state", 42) == 42 else 42
        new_cfg["random_state"] = new_seed
        changes["random_state"] = {"from": base_cfg.get("random_state", 42), "to": new_seed}

    if not changes:
        # Default controlled variation: toggle temperature feature
        prev_temp = bool(base_cfg.get("use_temperature_feature", True))
        new_cfg["use_temperature_feature"] = not prev_temp
        changes["use_temperature_feature"] = {"from": prev_temp, "to": not prev_temp}

    new_cfg["parent_experiment_id"] = baseline.id
    new_cfg["what_if_question"] = payload.question

    var_run = ExperimentRun(
        id=f"exp-{uuid.uuid4().hex[:10]}",
        workspace_id=workspace_id,
        name=f"What-If: {baseline.name[:45]}",
        template_type=baseline.template_type,
        configuration=new_cfg,
        status="proposed",
        logs=f"[{datetime.now(timezone.utc).strftime('%H:%M:%S')}] Proposed What-If variation of {baseline.id}: {payload.question}\n",
    )
    db.add(var_run)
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
    """Feature 08: Categorize a failed experiment, create Failure node, and propose/apply a structured Fix."""
    verify_workspace(workspace_id, db)
    failed = get_run_or_404(workspace_id, run_id, db)
    if failed.status != "failed":
        raise HTTPException(status_code=400, detail="Recovery is only applicable to failed experiment runs.")

    err_msg = (failed.error_message or failed.logs or "Unknown execution error").lower()
    category = "configuration_error"
    if "split" in err_msg or "ratio" in err_msg:
        category = "invalid_hyperparameters"
    elif "model" in err_msg or "unsupported" in err_msg:
        category = "unsupported_model_configuration"
    elif "dataset" in err_msg or "missing" in err_msg:
        category = "missing_dataset"

    failure_node_id = f"node-failure-{failed.id}"
    if not db.query(CanvasNode).filter_by(workspace_id=workspace_id, id=failure_node_id).first():
        db.add(CanvasNode(
            id=failure_node_id,
            workspace_id=workspace_id,
            node_type="failure",
            title=f"Failure: {failed.name}",
            summary=f"[{category}] {failed.error_message or 'Execution failed'}",
            status="failed",
            source=failed.id,
            position_x=320.0,
            position_y=320.0,
            node_metadata={"run_id": failed.id, "category": category},
        ))

    fixed_cfg = dict(failed.configuration or {})
    fixed_cfg["enhanced_model"] = fixed_cfg.get("enhanced_model") if fixed_cfg.get("enhanced_model") in {"HistGradientBoosting", "RandomForest", "Ridge"} else "HistGradientBoosting"
    ratio = float(fixed_cfg.get("train_split_ratio", 0.8))
    if ratio <= 0.1 or ratio >= 0.95:
        fixed_cfg["train_split_ratio"] = 0.8

    result: dict[str, object] = {
        "failure_node_id": failure_node_id,
        "category": category,
        "proposed_configuration": fixed_cfg,
        "applied": False,
    }

    if apply_fix:
        fix_node_id = f"node-fix-{failed.id}"
        if not db.query(CanvasNode).filter_by(workspace_id=workspace_id, id=fix_node_id).first():
            db.add(CanvasNode(
                id=fix_node_id,
                workspace_id=workspace_id,
                node_type="fix",
                title=f"Fix: {failed.name}",
                summary="Validated model & train_split_ratio within supported CPU bounds.",
                status="active",
                source=failed.id,
                position_x=520.0,
                position_y=320.0,
                node_metadata={"run_id": failed.id, "failure_node_id": failure_node_id},
            ))
            db.add(CanvasEdge(
                id=f"edge-{uuid.uuid4().hex[:8]}",
                workspace_id=workspace_id,
                source=fix_node_id,
                target=failure_node_id,
                label="fixes",
            ))
        retry_run = ExperimentRun(
            id=f"exp-{uuid.uuid4().hex[:10]}",
            workspace_id=workspace_id,
            name=f"Retry: {failed.name[:50]}",
            template_type=failed.template_type,
            configuration={**fixed_cfg, "parent_experiment_id": failed.id},
            status="proposed",
            logs=f"[{datetime.now(timezone.utc).strftime('%H:%M:%S')}] Proposed recovery run from {failed.id}.\n",
        )
        db.add(retry_run)
        result["fix_node_id"] = fix_node_id
        result["retry_run_id"] = retry_run.id
        result["applied"] = True

    db.commit()
    return result
