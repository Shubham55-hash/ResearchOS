import os
import csv
import time
import math
import hashlib
import json
import platform
import traceback
from datetime import datetime, timezone
from typing import Dict, Any, List, Tuple
import numpy as np
import sklearn
from sqlalchemy.orm import Session

from sklearn.linear_model import Ridge
from sklearn.ensemble import HistGradientBoostingRegressor, RandomForestRegressor
from sklearn.metrics import mean_absolute_error, root_mean_squared_error, r2_score

from app.models.experiment import ExperimentRun
from app.models.canvas import CanvasNode, CanvasEdge
from app.services.snapshot_service import SnapshotService


class LocalExperimentRunner:
    """Executes deterministic, CPU-only ML experiments on local datasets without cloud dependencies."""

    @staticmethod
    def validate_configuration(config: Dict[str, Any]) -> Dict[str, Any]:
        """Validates all experiment parameters and returns normalized configuration."""
        dataset_path = config.get("dataset_path") or "experiments/datasets/electricity_demand.csv"
        # Resolve path relative to workspace root
        if not os.path.isabs(dataset_path):
            dataset_path = os.path.abspath(dataset_path)

        if not os.path.exists(dataset_path):
            raise ValueError(f"Dataset file not found at: {dataset_path}")

        test_size = 0.2
        if "test_size" in config:
            test_size = float(config["test_size"])
        elif "train_split_ratio" in config:
            test_size = round(1.0 - float(config["train_split_ratio"]), 2)

        if test_size < 0.05 or test_size > 0.5:
            raise ValueError("test_size must be between 0.05 and 0.5 for valid temporal evaluation.")

        n_estimators = int(config.get("n_estimators", 50))
        if n_estimators < 5 or n_estimators > 300:
            raise ValueError("n_estimators must be between 5 and 300.")

        raw_model = config.get("model_type") or config.get("enhanced_model", "hist_gradient_boosting")
        if isinstance(raw_model, str):
            raw_model_lower = raw_model.lower()
            if "hist" in raw_model_lower:
                model_type = "hist_gradient_boosting"
            elif "forest" in raw_model_lower:
                model_type = "random_forest"
            elif "ridge" in raw_model_lower:
                model_type = "ridge"
            else:
                model_type = raw_model_lower
        else:
            model_type = "hist_gradient_boosting"

        if model_type not in ["hist_gradient_boosting", "random_forest", "ridge"]:
            raise ValueError("model_type must be one of: 'hist_gradient_boosting', 'random_forest', 'ridge'.")

        return {
            "dataset_path": dataset_path,
            "test_size": test_size,
            "n_estimators": n_estimators,
            "max_depth": int(config.get("max_depth", 6)),
            "random_state": int(config.get("random_state", 42)),
            "model_type": model_type,
            "lag_hours": [1, 2, 24],
        }

    @staticmethod
    def run_experiment(run: ExperimentRun, db: Session) -> ExperimentRun:
        """Executes the full local CPU experiment pipeline."""
        start_time = time.perf_counter()
        logs_list: List[str] = []

        def log(msg: str):
            ts = datetime.now(timezone.utc).strftime("%H:%M:%S")
            line = f"[{ts}] {msg}"
            logs_list.append(line)

        try:
            log(f"Starting local CPU experiment: {run.name}")
            log(f"Runner architecture: Local CPU (Thread pool: Single machine)")

            # Validate parameters
            config = LocalExperimentRunner.validate_configuration(run.configuration)
            run.configuration = config
            run.status = "running"
            db.commit()

            # Step 1: Load and validate dataset
            log(f"Step 1: Loading dataset from {os.path.basename(config['dataset_path'])}...")
            records: List[Dict[str, Any]] = []
            with open(config["dataset_path"], "r", encoding="utf-8") as f:
                reader = csv.DictReader(f)
                for row in reader:
                    records.append({
                        "timestamp": row["timestamp"],
                        "demand_mw": float(row["demand_mw"]),
                        "temperature_c": float(row["temperature_c"]),
                        "hour_of_day": int(row["hour_of_day"]),
                        "day_of_week": int(row["day_of_week"]),
                        "is_weekend": int(row["is_weekend"]),
                    })

            if len(records) < 50:
                raise ValueError(f"Dataset contains only {len(records)} rows; minimum 50 required.")

            log(f"Successfully loaded and validated {len(records)} hourly time-series records.")

            # Step 2: Feature Engineering & Temporal Split
            log("Step 2: Constructing autoregressive lags and calendar features...")
            demands = [r["demand_mw"] for r in records]
            temps = [r["temperature_c"] for r in records]
            hours = [r["hour_of_day"] for r in records]
            dows = [r["day_of_week"] for r in records]
            weekends = [r["is_weekend"] for r in records]

            max_lag = 24
            features_baseline = []
            features_enhanced = []
            targets = []
            timestamps_clean = []

            for i in range(max_lag, len(records)):
                target = demands[i]
                lag_1 = demands[i - 1]
                lag_2 = demands[i - 2]
                lag_24 = demands[i - 24]
                rolling_24 = sum(demands[i - 24:i]) / 24.0

                temp = temps[i]
                hr = hours[i]
                dow = dows[i]
                is_wk = weekends[i]

                # Cyclical hour encoding
                sin_hr = math.sin(2 * math.pi * hr / 24)
                cos_hr = math.cos(2 * math.pi * hr / 24)

                # Baseline: Simple autoregressive lags only
                features_baseline.append([lag_1, lag_24])

                # Enhanced: Autoregressive lags + rolling average + weather + calendar
                features_enhanced.append([
                    lag_1, lag_2, lag_24, rolling_24,
                    temp, hr, dow, is_wk, sin_hr, cos_hr
                ])
                targets.append(target)
                timestamps_clean.append(records[i]["timestamp"])

            X_base = np.array(features_baseline)
            X_enh = np.array(features_enhanced)
            y = np.array(targets)

            # Strict chronological train-test split (no lookahead leakage!)
            n_samples = len(y)
            test_count = int(n_samples * config["test_size"])
            train_count = n_samples - test_count

            X_base_train, X_base_test = X_base[:train_count], X_base[train_count:]
            X_enh_train, X_enh_test = X_enh[:train_count], X_enh[train_count:]
            y_train, y_test = y[:train_count], y[train_count:]
            test_ts = timestamps_clean[train_count:]

            log(f"Chronological split: Train = {train_count} hours, Out-of-time Test = {test_count} hours.")

            # Step 3: Train Baseline Model
            log("Step 3: Training Baseline Model (Autoregressive Ridge Persistence)...")
            t_base_start = time.perf_counter()
            baseline_model = Ridge(alpha=1.0)
            baseline_model.fit(X_base_train, y_train)
            base_train_ms = round((time.perf_counter() - t_base_start) * 1000, 2)
            y_pred_base = baseline_model.predict(X_base_test)
            log(f"Baseline model trained in {base_train_ms} ms.")

            # Step 4: Train Feature-Enhanced Model
            log(f"Step 4: Training Feature-Enhanced Model ({config['model_type']})...")
            t_enh_start = time.perf_counter()
            if config["model_type"] == "hist_gradient_boosting":
                enh_model = HistGradientBoostingRegressor(
                    max_iter=config["n_estimators"],
                    max_depth=config["max_depth"],
                    random_state=config["random_state"],
                )
            elif config["model_type"] == "random_forest":
                enh_model = RandomForestRegressor(
                    n_estimators=config["n_estimators"],
                    max_depth=config["max_depth"],
                    random_state=config["random_state"],
                    n_jobs=1,
                )
            else:
                enh_model = Ridge(alpha=0.5)

            enh_model.fit(X_enh_train, y_train)
            enh_train_ms = round((time.perf_counter() - t_enh_start) * 1000, 2)
            y_pred_enh = enh_model.predict(X_enh_test)
            log(f"Feature-Enhanced model trained on local CPU in {enh_train_ms} ms.")

            # Step 5: Calculate Real Metrics
            log("Step 5: Evaluating test metrics and baseline comparison...")
            base_mae = float(mean_absolute_error(y_test, y_pred_base))
            enh_mae = float(mean_absolute_error(y_test, y_pred_enh))
            mae_improvement = float(((base_mae - enh_mae) / base_mae) * 100.0)

            base_rmse = float(root_mean_squared_error(y_test, y_pred_base))
            enh_rmse = float(root_mean_squared_error(y_test, y_pred_enh))
            rmse_improvement = float(((base_rmse - enh_rmse) / base_rmse) * 100.0)

            base_r2 = float(r2_score(y_test, y_pred_base))
            enh_r2 = float(r2_score(y_test, y_pred_enh))

            # Mean Absolute Percentage Error (MAPE)
            base_mape = float(np.mean(np.abs((y_test - y_pred_base) / y_test)) * 100.0)
            enh_mape = float(np.mean(np.abs((y_test - y_pred_enh) / y_test)) * 100.0)

            metrics = {
                "baseline_model": "Autoregressive Lag-1/Lag-24 Ridge",
                "enhanced_model": f"{config['model_type'].replace('_', ' ').title()} (Engineered Lags + Weather)",
                "baseline_mae_mw": round(base_mae, 2),
                "enhanced_mae_mw": round(enh_mae, 2),
                "mae_improvement_pct": round(mae_improvement, 2),
                "baseline_rmse_mw": round(base_rmse, 2),
                "enhanced_rmse_mw": round(enh_rmse, 2),
                "rmse_improvement_pct": round(rmse_improvement, 2),
                "baseline_r2": round(base_r2, 4),
                "enhanced_r2": round(enh_r2, 4),
                "baseline_mape_pct": round(base_mape, 2),
                "enhanced_mape_pct": round(enh_mape, 2),
                "train_samples": train_count,
                "test_samples": test_count,
                "baseline_train_time_ms": base_train_ms,
                "enhanced_train_time_ms": enh_train_ms,
            }

            log(f"Baseline MAE: {metrics['baseline_mae_mw']} MW | Enhanced MAE: {metrics['enhanced_mae_mw']} MW")
            log(f"Real Error Reduction: {metrics['mae_improvement_pct']}% MAE improvement over baseline.")
            log(f"R² Score: Baseline {metrics['baseline_r2']} -> Enhanced {metrics['enhanced_r2']}")

            # Step 6: Sample Predictions Summary for Visual Charting
            log("Step 6: Generating actual vs predicted comparison summary...")
            sample_step = max(1, test_count // 48)  # Sample ~48 points across test interval
            predictions_summary = []
            for idx in range(0, test_count, sample_step):
                predictions_summary.append({
                    "timestamp": test_ts[idx],
                    "actual": round(float(y_test[idx]), 1),
                    "baseline": round(float(y_pred_base[idx]), 1),
                    "enhanced": round(float(y_pred_enh[idx]), 1),
                    "error_baseline": round(abs(float(y_test[idx]) - float(y_pred_base[idx])), 1),
                    "error_enhanced": round(abs(float(y_test[idx]) - float(y_pred_enh[idx])), 1),
                })

            total_runtime = round(time.perf_counter() - start_time, 2)
            log(f"Experiment completed successfully in {total_runtime} seconds.")

            # Compute Dataset and Configuration Fingerprints for Experiment Passport
            dataset_hash = "unknown"
            try:
                with open(config["dataset_path"], "rb") as f:
                    dataset_hash = hashlib.sha256(f.read()).hexdigest()
            except Exception:
                pass

            config_str = json.dumps(config, sort_keys=True)
            config_hash = hashlib.sha256(config_str.encode("utf-8")).hexdigest()

            env_info = {
                "os": platform.platform(),
                "python_version": platform.python_version(),
                "sklearn_version": getattr(sklearn, "__version__", "unknown"),
                "numpy_version": getattr(np, "__version__", "unknown"),
                "cpu_cores": os.cpu_count() or 1,
                "processor": platform.processor() or "CPU",
            }

            passport: Dict[str, Any] = {
                "dataset_source": os.path.basename(config["dataset_path"]),
                "dataset_full_path": config["dataset_path"],
                "dataset_version": dataset_hash[:16],
                "dataset_row_count": len(records),
                "experiment_name": run.name,
                "template_type": run.template_type,
                "configuration": config,
                "parameters": {
                    "model_type": config["model_type"],
                    "test_size": config["test_size"],
                    "n_estimators": config["n_estimators"],
                    "max_depth": config["max_depth"],
                    "lag_hours": config["lag_hours"],
                },
                "random_seed": config["random_state"],
                "code_version": "researchos-v0.1-cpu-runner",
                "configuration_hash": config_hash[:16],
                "environment": env_info,
                "runtime_seconds": total_runtime,
                "metrics": metrics,
                "logs": "\n".join(logs_list),
                "error_information": None,
                "reproduction_status": "reproducible_cpu_deterministic",
                "executed_at": datetime.now(timezone.utc).isoformat(),
            }

            # Update ExperimentRun in SQLite
            run.status = "completed"
            run.metrics = metrics
            run.passport = passport
            run.predictions_summary = predictions_summary
            run.runtime_seconds = total_runtime
            run.logs = "\n".join(logs_list)
            run.error_message = None
            run.updated_at = datetime.now(timezone.utc)

            # Materialize a Result node on the research canvas!
            LocalExperimentRunner._materialize_result_node(run, db)

            db.commit()
            db.refresh(run)

            # Record Research DNA Snapshots
            try:
                SnapshotService.capture_snapshot(
                    workspace_id=run.workspace_id,
                    event_type="experiment_completed",
                    title=f"Experiment Completed: {run.name}",
                    description=f"Local CPU training finished in {total_runtime}s. MAE: {metrics['enhanced_mae_mw']} MW ({metrics['mae_improvement_pct']}% error reduction).",
                    db=db,
                    extra_metadata={"run_id": run.id, "metrics": metrics},
                )
                SnapshotService.capture_snapshot(
                    workspace_id=run.workspace_id,
                    event_type="result_created",
                    title=f"Result Materialized: {metrics['enhanced_mae_mw']} MW MAE",
                    description=f"Generated result node connected to {run.name}.",
                    db=db,
                    extra_metadata={"run_id": run.id},
                )
            except Exception as snap_err:
                log(f"[WARN] Failed to record snapshot: {snap_err}")

            # Record Research Memory & Generate Next-Best-Experiment Recommendations
            try:
                from app.services.intelligence.research_memory import ResearchMemoryService
                from app.services.intelligence.next_best_experiment import NextBestExperimentEngine
                ResearchMemoryService.record_experiment_memory(run, db)
                NextBestExperimentEngine.generate_recommendations_for_run(run, db)
            except Exception as intell_err:
                log(f"[WARN] Failed to record research memory or recommendations: {intell_err}")

            return run

        except Exception as e:
            total_runtime = round(time.perf_counter() - start_time, 2)
            err_msg = str(e)
            log(f"[ERROR] Execution failed: {err_msg}")
            log(traceback.format_exc())

            run.status = "failed"
            run.error_message = err_msg
            run.runtime_seconds = total_runtime
            run.logs = "\n".join(logs_list)
            run.updated_at = datetime.now(timezone.utc)
            run.passport = {
                "experiment_name": run.name,
                "template_type": run.template_type,
                "configuration": run.configuration,
                "runtime_seconds": total_runtime,
                "metrics": {},
                "logs": run.logs,
                "error_information": err_msg,
                "reproduction_status": "execution_failed",
                "executed_at": datetime.now(timezone.utc).isoformat(),
            }
            db.commit()
            db.refresh(run)

            # Record failure in Research Memory for future diagnosis
            try:
                from app.services.intelligence.research_memory import ResearchMemoryService
                ResearchMemoryService.record_experiment_memory(run, db)
            except Exception:
                pass

            return run

    @staticmethod
    def _materialize_result_node(run: ExperimentRun, db: Session):
        """Creates or updates a Result node and connecting edge on the research canvas upon run completion."""
        # Check if an existing experiment node exists
        exp_node = db.query(CanvasNode).filter(
            CanvasNode.workspace_id == run.workspace_id,
            CanvasNode.node_type == "experiment",
            CanvasNode.node_metadata["run_id"].as_string() == run.id,
        ).first()

        base_x = exp_node.position_x if exp_node else 760.0
        base_y = exp_node.position_y if exp_node else 300.0

        m = run.metrics
        res_node_id = f"node-result-{run.id[-6:]}"
        existing_result = db.query(CanvasNode).filter(CanvasNode.id == res_node_id).first()

        summary_text = (
            f"Mean absolute error (MAE): {m['enhanced_mae_mw']} MW vs. {m['baseline_mae_mw']} MW for the baseline."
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
                edge = CanvasEdge(
                    id=f"edge-exp-res-{run.id[-6:]}",
                    workspace_id=run.workspace_id,
                    source=exp_node.id,
                    target=res_node_id,
                    label="produces",
                    edge_type="smoothstep",
                )
                db.add(edge)
        else:
            existing_result.summary = summary_text
            existing_result.node_metadata = {
                "run_id": run.id,
                "metrics": run.metrics,
                "runtime_sec": run.runtime_seconds,
            }
            existing_result.updated_at = datetime.now(timezone.utc)
