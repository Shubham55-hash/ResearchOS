import hashlib
import json
import os
import subprocess
import sys
import tempfile
import threading
import time
import math
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from sqlalchemy.orm import Session

from app.database import SessionLocal
from app.models.canvas import CanvasEdge, CanvasNode
from app.models.dataset import Dataset
from app.models.experiment import ExperimentRun
from app.services.dataset_service import (
    BUILTIN_ELECTRICITY_REFERENCE,
    DatasetService,
    materialize_dataset,
    normalize_dataset_reference,
)
from app.services.file_storage import is_blob_reference
from app.services.snapshot_service import SnapshotService


SUPPORTED_TEMPLATES = {
    "electricity_forecasting_comparison",
    "time_series_forecasting",
    "regression",
    "classification",
    "model_comparison",
    "feature_ablation",
    "hyperparameter_comparison",
}

SUPPORTED_MODELS = {
    "hist_gradient_boosting",
    "random_forest",
    "ridge",
    "lightgbm",
    "logistic_regression",
}

_BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
_LIVE_LOGS_DIR = os.path.join(tempfile.gettempdir(), "researchos_exp_logs")
os.makedirs(_LIVE_LOGS_DIR, exist_ok=True)

_PROCESS_LOCK = threading.Lock()
_RUNNING_PROCESSES: Dict[str, subprocess.Popen] = {}
_CANCELLED_RUNS: set[str] = set()


def _normalize_model_name(raw_model: Any) -> str:
    if not isinstance(raw_model, str):
        return "hist_gradient_boosting"
    low = raw_model.lower().strip()
    if "lgb" in low or "lightgbm" in low or "light_gbm" in low:
        return "lightgbm"
    if "hist" in low or "gbdt" in low:
        return "hist_gradient_boosting"
    if "forest" in low:
        return "random_forest"
    if "logistic" in low:
        return "logistic_regression"
    if "ridge" in low or "linear" in low:
        return "ridge"
    return low


class LocalExperimentRunner:
    """Executes deterministic CPU ML experiments in isolated subprocesses with resource & timeout guards."""

    @staticmethod
    def validate_configuration(
        config: Dict[str, Any],
        db: Optional[Session] = None,
        workspace_id: Optional[str] = None,
        template_type: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Validates experiment parameters and resolves dataset paths safely."""
        cfg = dict(config or {})
        dataset_id = cfg.get("dataset_id")
        dataset_path = cfg.get("dataset_path")

        if dataset_id and db is not None and workspace_id:
            ds = db.query(Dataset).filter_by(workspace_id=workspace_id, id=dataset_id).first()
            if not ds:
                raise ValueError(f"Dataset '{dataset_id}' not found in workspace.")
            dataset_path = ds.file_path
            if not cfg.get("target_column") and ds.default_target:
                cfg["target_column"] = ds.default_target
            if not cfg.get("feature_columns") and ds.default_features:
                cfg["feature_columns"] = ds.default_features

        # Authorize the path before opening it or inspecting its schema. Keep the
        # shipped benchmark and legacy paths that resolve to this workspace's registry.
        dataset_path = normalize_dataset_reference(dataset_path or BUILTIN_ELECTRICITY_REFERENCE)
        allowed = {BUILTIN_ELECTRICITY_REFERENCE}
        if db is not None and workspace_id:
            allowed.update(normalize_dataset_reference(ds.file_path) for ds in db.query(Dataset).filter_by(workspace_id=workspace_id))
        if dataset_path not in allowed:
            raise ValueError('Choose a registered workspace dataset or the built-in benchmark.')
        if not is_blob_reference(dataset_path):
            with materialize_dataset(dataset_path) as local_path:
                if local_path.suffix.lower() != ".csv" or not local_path.is_file():
                    raise ValueError("Dataset file not found.")

        test_size = 0.2
        if "test_size" in cfg and cfg["test_size"] is not None:
            test_size = float(cfg["test_size"])
        elif "train_split_ratio" in cfg and cfg["train_split_ratio"] is not None:
            test_size = round(1.0 - float(cfg["train_split_ratio"]), 4)

        if test_size < 0.05 or test_size > 0.5:
            raise ValueError("test_size must be between 0.05 and 0.5 for valid evaluation.")

        n_estimators = int(cfg.get("n_estimators", 50))
        if n_estimators < 5 or n_estimators > 300:
            raise ValueError("n_estimators must be between 5 and 300.")
        alpha = float(cfg.get('alpha', 1.0))
        if not math.isfinite(alpha) or not 0 < alpha <= 10000:
            raise ValueError('alpha must be finite and between 0 and 10000 (exclusive of zero).')

        max_depth = int(cfg.get("max_depth", 6) or 6)
        if max_depth < 2 or max_depth > 20:
            raise ValueError("max_depth must be between 2 and 20.")

        learning_rate = float(cfg.get("learning_rate", 0.1))
        if learning_rate <= 0.0 or learning_rate > 1.0:
            raise ValueError("learning_rate must be between 0.001 and 1.0.")

        timeout_seconds = int(cfg.get("timeout_seconds", 45))
        if timeout_seconds < 5 or timeout_seconds > 120:
            raise ValueError("timeout_seconds must be between 5 and 120.")

        raw_model = cfg.get("model_type") or cfg.get("enhanced_model", "hist_gradient_boosting")
        model_type = _normalize_model_name(raw_model)
        if model_type not in SUPPORTED_MODELS:
            raise ValueError(
                f"Unsupported model_type '{model_type}'. Choose from: {sorted(SUPPORTED_MODELS)}."
            )

        if template_type == "classification" and model_type == "ridge":
            raise ValueError("Ridge is a regression model. Choose a supported classifier.")
        if template_type and template_type != "classification" and model_type == "logistic_regression":
            raise ValueError("Logistic regression requires the classification template.")

        raw_lags = cfg.get("lag_hours", [1, 2, 24])
        lag_hours = [int(x) for x in raw_lags if int(x) >= 1] if isinstance(raw_lags, list) else [1, 2, 24]
        if not lag_hours:
            lag_hours = [1, 2, 24]

        raw_rolls = cfg.get("rolling_windows", [6, 24])
        rolling_windows = [int(x) for x in raw_rolls if int(x) >= 2] if isinstance(raw_rolls, list) else [6, 24]

        friendly_model_map = {
            "lightgbm": "LightGBM",
            "hist_gradient_boosting": "HistGradientBoosting",
            "random_forest": "RandomForest",
            "ridge": "Ridge",
            "logistic_regression": "LogisticRegression",
        }
        normalized: Dict[str, Any] = {
            "dataset_path": dataset_path,
            "test_size": test_size,
            "train_split_ratio": round(1.0 - test_size, 4),
            "n_estimators": n_estimators,
            "alpha": alpha,
            "max_depth": max_depth,
            "learning_rate": learning_rate,
            "random_state": int(cfg.get("random_state", 42)),
            "model_type": model_type,
            "enhanced_model": friendly_model_map.get(model_type, model_type),
            "lag_hours": lag_hours,
            "rolling_windows": rolling_windows,
            "use_calendar_features": bool(cfg.get("use_calendar_features", True)),
            "use_temperature_feature": bool(cfg.get("use_temperature_feature", True)),
            "timeout_seconds": timeout_seconds,
        }
        for optional_key in (
            "dataset_id",
            "target_column",
            "feature_columns",
            "parent_experiment_id",
            "what_if_question",
            "reproduction_plan",
        ):
            if cfg.get(optional_key) is not None:
                normalized[optional_key] = cfg[optional_key]

        # Validate dataset compatibility against target & template when template specified
        if template_type and template_type.lower() in SUPPORTED_TEMPLATES:
            compat = DatasetService.validate_compatibility(
                dataset_path=dataset_path,
                template_type=template_type,
                target_column=normalized.get("target_column"),
                feature_columns=normalized.get("feature_columns"),
            )
            if not compat["compatible"]:
                raise ValueError(" ; ".join(compat["issues"]))
            normalized["target_column"] = compat["resolved_target"]
            normalized["feature_columns"] = compat["resolved_features"]

        return normalized

    @staticmethod
    def get_live_log_text(run_id: str) -> str:
        log_path = os.path.join(_LIVE_LOGS_DIR, f"{run_id}.log")
        if os.path.exists(log_path):
            try:
                with open(log_path, "r", encoding="utf-8") as f:
                    return f.read()
            except Exception:
                return ""
        return ""

    @staticmethod
    def cancel_running_experiment(run_id: str) -> bool:
        with _PROCESS_LOCK:
            _CANCELLED_RUNS.add(run_id)
            proc = _RUNNING_PROCESSES.get(run_id)
        if proc and proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(timeout=3)
            except Exception:
                proc.kill()
            return True
        return False

    @staticmethod
    def claim_approved_run(workspace_id: str, run_id: str, db: Session) -> Optional[ExperimentRun]:
        """Atomically claim an approved run by transitioning approved -> running."""
        now = datetime.now(timezone.utc)
        claimed = (
            db.query(ExperimentRun)
            .filter(
                ExperimentRun.workspace_id == workspace_id,
                ExperimentRun.id == run_id,
                ExperimentRun.status == "approved",
            )
            .update(
                {
                    ExperimentRun.status: "running",
                    ExperimentRun.updated_at: now,
                },
                synchronize_session=False,
            )
        )
        db.commit()
        if claimed == 0:
            return None
        with _PROCESS_LOCK:
            _CANCELLED_RUNS.discard(run_id)
        db.expire_all()
        return db.query(ExperimentRun).filter_by(workspace_id=workspace_id, id=run_id).first()

    @staticmethod
    def run_experiment_async(workspace_id: str, run_id: str, claimed: bool = False) -> None:
        """Spawn a daemon thread that runs the isolated worker so API returns immediately and SSE streams logs."""
        def _bg():
            db = SessionLocal()
            try:
                if claimed:
                    run = db.query(ExperimentRun).filter_by(workspace_id=workspace_id, id=run_id).first()
                    if not run or run.status != "running":
                        return
                    LocalExperimentRunner.run_experiment(run, db, already_claimed=True)
                else:
                    run = LocalExperimentRunner.claim_approved_run(workspace_id, run_id, db)
                    if run:
                        LocalExperimentRunner.run_experiment(run, db, already_claimed=True)
            finally:
                db.close()

        t = threading.Thread(target=_bg, daemon=True, name=f"exp-worker-{run_id}")
        t.start()

    @staticmethod
    def _is_terminal_in_db(run: ExperimentRun, db: Session) -> Optional[str]:
        row = (
            db.query(ExperimentRun.status)
            .filter(ExperimentRun.workspace_id == run.workspace_id, ExperimentRun.id == run.id)
            .first()
        )
        if row and row[0] in {"completed", "failed", "cancelled"}:
            return row[0]
        return None

    @staticmethod
    def run_experiment(run: ExperimentRun, db: Session, already_claimed: bool = False) -> ExperimentRun:
        """Execute the experiment in a resource-bounded CPU worker subprocess."""
        start_time = time.perf_counter()
        live_log_path = os.path.join(_LIVE_LOGS_DIR, f"{run.id}.log")
        try:
            if os.path.exists(live_log_path):
                os.remove(live_log_path)
        except Exception:
            pass

        if not already_claimed:
            with _PROCESS_LOCK:
                _CANCELLED_RUNS.discard(run.id)

        try:
            with _PROCESS_LOCK:
                cancelled_before_start = run.id in _CANCELLED_RUNS
            if cancelled_before_start or LocalExperimentRunner._is_terminal_in_db(run, db):
                with _PROCESS_LOCK:
                    _CANCELLED_RUNS.discard(run.id)
                db.refresh(run)
                if run.status not in {"completed", "failed", "cancelled"}:
                    run.status = "cancelled"
                    run.runtime_seconds = round(time.perf_counter() - start_time, 2)
                    run.logs = (run.logs or "") + "\n[CANCELLED] Terminated by researcher."
                    run.updated_at = datetime.now(timezone.utc)
                    db.commit()
                    db.refresh(run)
                return run

            config = LocalExperimentRunner.validate_configuration(
                run.configuration,
                db=db,
                workspace_id=run.workspace_id,
                template_type=run.template_type,
            )
            if LocalExperimentRunner._is_terminal_in_db(run, db):
                db.refresh(run)
                return run
            run.configuration = config
            run.status = "running"
            run.logs = f"[{datetime.now(timezone.utc).strftime('%H:%M:%S')}] Starting isolated CPU worker...\n"
            db.commit()

            with tempfile.TemporaryDirectory() as tmp_dir, materialize_dataset(config["dataset_path"]) as input_csv:
                in_path = os.path.join(tmp_dir, "job_input.json")
                out_path = os.path.join(tmp_dir, "job_output.json")
                with open(in_path, "w", encoding="utf-8") as f:
                    json.dump(
                        {
                            "run_id": run.id,
                            "name": run.name,
                            "template_type": run.template_type,
                            "configuration": {**config, "dataset_path": str(input_csv)},
                            "live_log_path": live_log_path,
                        },
                        f,
                    )

                env = {
                    **os.environ,
                    "PYTHONPATH": _BACKEND_DIR + os.pathsep + os.environ.get("PYTHONPATH", ""),
                    "OMP_NUM_THREADS": "1",
                    "OPENBLAS_NUM_THREADS": "1",
                    "MKL_NUM_THREADS": "1",
                    "NUMEXPR_NUM_THREADS": "1",
                    "LOKY_MAX_CPU_COUNT": "1",
                }
                with _PROCESS_LOCK:
                    if run.id in _CANCELLED_RUNS or LocalExperimentRunner._is_terminal_in_db(run, db):
                        _CANCELLED_RUNS.discard(run.id)
                        db.refresh(run)
                        if run.status not in {"completed", "failed", "cancelled"}:
                            run.status = "cancelled"
                            run.runtime_seconds = round(time.perf_counter() - start_time, 2)
                            run.logs = (run.logs or "") + "\n[CANCELLED] Terminated by researcher."
                            run.updated_at = datetime.now(timezone.utc)
                            db.commit()
                            db.refresh(run)
                        return run
                    proc = subprocess.Popen(
                        [sys.executable, "-m", "app.services.experiment_worker", in_path, out_path],
                        cwd=os.getcwd(),
                        env=env,
                        stdout=subprocess.PIPE,
                        stderr=subprocess.PIPE,
                        text=True,
                    )
                    _RUNNING_PROCESSES[run.id] = proc

                try:
                    _, stderr_txt = proc.communicate(timeout=int(config.get("timeout_seconds", 45)))
                except subprocess.TimeoutExpired:
                    proc.kill()
                    proc.communicate()
                    raise TimeoutError(
                        f"Experiment timed out after {config.get('timeout_seconds', 45)}s CPU limit."
                    )
                finally:
                    with _PROCESS_LOCK:
                        _RUNNING_PROCESSES.pop(run.id, None)

                with _PROCESS_LOCK:
                    was_cancelled = run.id in _CANCELLED_RUNS
                    _CANCELLED_RUNS.discard(run.id)

                if was_cancelled:
                    if LocalExperimentRunner._is_terminal_in_db(run, db) in {"completed", "failed"}:
                        db.refresh(run)
                        return run
                    run.status = "cancelled"
                    run.runtime_seconds = round(time.perf_counter() - start_time, 2)
                    run.logs = LocalExperimentRunner.get_live_log_text(run.id) + "\n[CANCELLED] Terminated by researcher."
                    run.updated_at = datetime.now(timezone.utc)
                    db.commit()
                    db.refresh(run)
                    return run

                if not os.path.exists(out_path):
                    raise RuntimeError(f"Worker exited (code {proc.returncode}) without result: {stderr_txt[:400]}")

                with open(out_path, "r", encoding="utf-8") as f:
                    worker_res = json.load(f)

            if worker_res.get("status") != "completed":
                raise RuntimeError(
                    f"[{worker_res.get('error_category', 'model_error')}] "
                    f"{worker_res.get('error_message', 'Worker execution failed')}"
                )

            metrics = worker_res["metrics"]
            preds = worker_res["predictions_summary"]
            total_runtime = float(worker_res["runtime_seconds"])
            logs_txt = worker_res["logs"]
            dataset_hash = worker_res.get("dataset_hash", "unknown")
            row_count = int(worker_res.get("dataset_row_count", 0))
            env_info = worker_res.get("env_info", {})

            config_hash = hashlib.sha256(json.dumps(config, sort_keys=True).encode("utf-8")).hexdigest()
            repro_plan = config.get("reproduction_plan") or {}
            repro_status = repro_plan.get("fidelity_label") or "reproducible_cpu_deterministic"

            passport: Dict[str, Any] = {
                "dataset_source": os.path.basename(config["dataset_path"]),
                "dataset_full_path": config["dataset_path"],
                "dataset_version": dataset_hash[:16],
                "dataset_checksum": dataset_hash,
                "dataset_row_count": row_count,
                "experiment_name": run.name,
                "template_type": run.template_type,
                "configuration": config,
                "parameters": {
                    "model_type": config["model_type"],
                    "test_size": config["test_size"],
                    "n_estimators": config["n_estimators"],
                    "max_depth": config["max_depth"],
                    "learning_rate": config["learning_rate"],
                    "lag_hours": config["lag_hours"],
                    "rolling_windows": config["rolling_windows"],
                },
                "random_seed": config["random_state"],
                "code_version": "researchos-v0.2-worker-cpu",
                "configuration_hash": config_hash[:16],
                "environment": env_info,
                "runtime_seconds": total_runtime,
                "metrics": metrics,
                "analysis": metrics.get("analysis", {}),
                "logs": logs_txt,
                "error_information": None,
                "error_category": None,
                "parent_experiment_id": config.get("parent_experiment_id"),
                "reproduction_status": repro_status,
                "executed_at": datetime.now(timezone.utc).isoformat(),
            }

            if LocalExperimentRunner._is_terminal_in_db(run, db):
                db.refresh(run)
                return run

            run.status = "completed"
            run.metrics = metrics
            run.passport = passport
            run.predictions_summary = preds
            run.runtime_seconds = total_runtime
            run.logs = logs_txt
            run.error_message = None
            run.updated_at = datetime.now(timezone.utc)

            LocalExperimentRunner._materialize_result_node(run, db)

            db.commit()
            db.refresh(run)

            try:
                metric_note = (
                    f"Accuracy: {round(metrics['enhanced_accuracy'] * 100, 1)}%"
                    if metrics.get("task_type") == "classification"
                    else f"MAE: {metrics.get('enhanced_mae_mw', metrics.get('enhanced_mae'))}"
                )
                SnapshotService.capture_snapshot(
                    workspace_id=run.workspace_id,
                    event_type="experiment_completed",
                    title=f"Experiment Completed: {run.name}",
                    description=f"Isolated CPU worker finished in {total_runtime}s ({metric_note}).",
                    db=db,
                    extra_metadata={"run_id": run.id, "metrics": metrics},
                )
                SnapshotService.capture_snapshot(
                    workspace_id=run.workspace_id,
                    event_type="result_created",
                    title=f"Result Materialized: {metric_note}",
                    description=f"Generated result node connected to {run.name}.",
                    db=db,
                    extra_metadata={"run_id": run.id},
                )
            except Exception:
                pass

            try:
                from app.services.intelligence.research_memory import ResearchMemoryService
                from app.services.intelligence.next_best_experiment import NextBestExperimentEngine
                ResearchMemoryService.record_experiment_memory(run, db)
                NextBestExperimentEngine.generate_recommendations_for_run(run, db)
            except Exception:
                pass

            return run

        except Exception as e:
            total_runtime = round(time.perf_counter() - start_time, 2)
            err_msg = str(e)
            if isinstance(e, TimeoutError):
                err_cat = "timeout_error"
            elif err_msg.startswith("[") and "]" in err_msg:
                err_cat = err_msg[1 : err_msg.index("]")]
            elif any(k in err_msg.lower() for k in ("dataset", "file not found", "column", "rows", "csv")):
                err_cat = "dataset_error"
            elif any(k in err_msg.lower() for k in ("test_size", "n_estimators", "max_depth", "learning_rate", "split")):
                err_cat = "parameter_error"
            else:
                err_cat = "model_error"

            ts = datetime.now(timezone.utc).strftime("%H:%M:%S")
            prior_logs = LocalExperimentRunner.get_live_log_text(run.id) or (run.logs or "")
            full_logs = f"{prior_logs}\n[{ts}] [ERROR:{err_cat}] {err_msg}".strip()

            if LocalExperimentRunner._is_terminal_in_db(run, db):
                db.refresh(run)
                return run

            run.status = "failed"
            run.error_message = err_msg
            run.runtime_seconds = total_runtime
            run.logs = full_logs
            run.updated_at = datetime.now(timezone.utc)
            run.passport = {
                "experiment_name": run.name,
                "template_type": run.template_type,
                "configuration": run.configuration,
                "runtime_seconds": total_runtime,
                "metrics": {},
                "logs": full_logs,
                "error_information": err_msg,
                "error_category": err_cat,
                "reproduction_status": "execution_failed",
                "executed_at": datetime.now(timezone.utc).isoformat(),
            }

            # Automatically persist a Failure canvas node for failure traceability
            fail_node_id = f"node-failure-{run.id[-8:]}"
            if not db.query(CanvasNode).filter_by(workspace_id=run.workspace_id, id=fail_node_id).first():
                exp_node = db.query(CanvasNode).filter(
                    CanvasNode.workspace_id == run.workspace_id,
                    CanvasNode.node_type == "experiment",
                    CanvasNode.node_metadata["run_id"].as_string() == run.id,
                ).first()
                db.add(CanvasNode(
                    id=fail_node_id,
                    workspace_id=run.workspace_id,
                    node_type="failure",
                    title=f"Failure: {run.name[:45]}",
                    summary=f"[{err_cat}] {err_msg[:220]}",
                    status="failed",
                    source=run.id,
                    position_x=(exp_node.position_x if exp_node else 680.0),
                    position_y=(exp_node.position_y + 160.0 if exp_node else 320.0),
                    node_metadata={"run_id": run.id, "category": err_cat},
                ))
                if exp_node:
                    db.add(CanvasEdge(
                        id=f"edge-exp-fail-{run.id[-6:]}",
                        workspace_id=run.workspace_id,
                        source=exp_node.id,
                        target=fail_node_id,
                        label="produces",
                        edge_type="smoothstep",
                    ))

            db.commit()
            db.refresh(run)

            try:
                from app.services.intelligence.research_memory import ResearchMemoryService
                ResearchMemoryService.record_experiment_memory(run, db)
            except Exception:
                pass

            return run

    @staticmethod
    def _materialize_result_node(run: ExperimentRun, db: Session):
        """Create or update a Result node linked to the Experiment node (handles both regression & classification)."""
        exp_node = db.query(CanvasNode).filter(
            CanvasNode.workspace_id == run.workspace_id,
            CanvasNode.node_type == "experiment",
            CanvasNode.node_metadata["run_id"].as_string() == run.id,
        ).first()

        base_x = exp_node.position_x if exp_node else 760.0
        base_y = exp_node.position_y if exp_node else 300.0

        m = run.metrics or {}
        res_node_id = f"node-result-{run.id[-6:]}"
        existing_result = db.query(CanvasNode).filter(CanvasNode.id == res_node_id).first()

        if m.get("task_type") == "classification":
            summary_text = (
                f"Accuracy: {round(float(m.get('enhanced_accuracy', 0)) * 100, 1)}% "
                f"(F1={m.get('enhanced_f1', 0):.3f}) vs baseline {round(float(m.get('baseline_accuracy', 0)) * 100, 1)}%."
            )
        else:
            unit = m.get("unit", "MW")
            unit_suffix = f" {unit}" if unit == "MW" else ""
            summary_text = (
                f"Mean absolute error (MAE): {m.get('enhanced_mae_mw', m.get('enhanced_mae', 'N/A'))}{unit_suffix} "
                f"vs. {m.get('baseline_mae_mw', m.get('baseline_mae', 'N/A'))}{unit_suffix} for the baseline."
            )

        if not existing_result:
            result_node = CanvasNode(
                id=res_node_id,
                workspace_id=run.workspace_id,
                node_type="result",
                title=f"Result: {run.name[:50]}",
                summary=summary_text,
                status="confirmed",
                position_x=base_x,
                position_y=base_y + 180.0,
                node_metadata={
                    "run_id": run.id,
                    "metrics": run.metrics,
                    "runtime_sec": run.runtime_seconds,
                },
            )
            db.add(result_node)

            if exp_node:
                db.add(CanvasEdge(
                    id=f"edge-exp-res-{run.id[-6:]}",
                    workspace_id=run.workspace_id,
                    source=exp_node.id,
                    target=res_node_id,
                    label="produces",
                    edge_type="smoothstep",
                ))
        else:
            existing_result.summary = summary_text
            existing_result.node_metadata = {
                "run_id": run.id,
                "metrics": run.metrics,
                "runtime_sec": run.runtime_seconds,
            }
            existing_result.updated_at = datetime.now(timezone.utc)

    @staticmethod
    def compare_runs(baseline: ExperimentRun, candidate: ExperimentRun) -> Dict[str, Any]:
        """Feature 27: Check dataset & split compatibility and compare measured metrics across two runs."""
        bp = baseline.passport or {}
        cp = candidate.passport or {}
        bc = baseline.configuration or {}
        cc = candidate.configuration or {}
        bm = baseline.metrics or {}
        cm = candidate.metrics or {}

        warnings: List[str] = []
        compatible = True

        if bp.get("dataset_version") and cp.get("dataset_version") and bp["dataset_version"] != cp["dataset_version"]:
            compatible = False
            warnings.append(
                f"Dataset checksum mismatch ({bp['dataset_version']} vs {cp['dataset_version']}); direct comparison may be invalid."
            )
        if bc.get("test_size") != cc.get("test_size"):
            warnings.append(
                f"Evaluation split differs ({bc.get('test_size')} vs {cc.get('test_size')})."
            )
        if (bm.get("task_type") == "classification") != (cm.get("task_type") == "classification"):
            compatible = False
            warnings.append("Runs belong to different task types (e.g., regression vs classification).")

        deltas: Dict[str, Any] = {}
        if bm.get("task_type") == "classification" and cm.get("task_type") == "classification":
            b_acc = float(bm.get("enhanced_accuracy", 0.0))
            c_acc = float(cm.get("enhanced_accuracy", 0.0))
            b_f1 = float(bm.get("enhanced_f1", 0.0))
            c_f1 = float(cm.get("enhanced_f1", 0.0))
            deltas = {
                "metric": "accuracy",
                "baseline_accuracy": b_acc,
                "candidate_accuracy": c_acc,
                "accuracy_delta_pct_pts": round((c_acc - b_acc) * 100.0, 2),
                "f1_delta": round(c_f1 - b_f1, 4),
            }
        else:
            b_mae = float(bm.get("enhanced_mae_mw", bm.get("enhanced_mae", 0.0)) or 0.0)
            c_mae = float(cm.get("enhanced_mae_mw", cm.get("enhanced_mae", 0.0)) or 0.0)
            b_r2 = float(bm.get("enhanced_r2", 0.0) or 0.0)
            c_r2 = float(cm.get("enhanced_r2", 0.0) or 0.0)
            pct = ((b_mae - c_mae) / max(1e-6, b_mae)) * 100.0 if b_mae > 0 else 0.0
            deltas = {
                "metric": "mae",
                "baseline_mae": round(b_mae, 3),
                "candidate_mae": round(c_mae, 3),
                "mae_delta": round(c_mae - b_mae, 3),
                "mae_improvement_pct": round(pct, 2),
                "r2_delta": round(c_r2 - b_r2, 4),
            }

        return {
            "baseline_run_id": baseline.id,
            "candidate_run_id": candidate.id,
            "compatible": compatible,
            "warnings": warnings,
            "deltas": deltas,
            "scientific_interpretation": (
                "Both runs share the same dataset version; observed metric changes reflect configuration differences under this evaluation split."
                if compatible
                else "Comparison flagged dataset or task differences; interpret metric differences with caution."
            ),
        }
