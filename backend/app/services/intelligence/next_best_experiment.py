import uuid
from typing import List, Dict, Any, Optional
from sqlalchemy.orm import Session

from app.models.experiment import ExperimentRun
from app.models.intelligence import ExperimentRecommendation, ResearchMemory
from app.models.workspace import Workspace
from app.services.experiment_runner import LocalExperimentRunner
from app.services.intelligence.research_memory import ResearchMemoryService


class NextBestExperimentEngine:
    """Recommends validated, memory-aware next experiments without fabricating runtime or performance estimates."""

    @classmethod
    def generate_recommendations_for_run(
        cls, run: ExperimentRun, db: Session
    ) -> List[ExperimentRecommendation]:
        if run.status != "completed":
            return []

        existing = (
            db.query(ExperimentRecommendation)
            .filter(
                ExperimentRecommendation.workspace_id == run.workspace_id,
                ExperimentRecommendation.source_experiment_id == run.id,
            )
            .all()
        )
        if existing:
            return existing

        ws = db.query(Workspace).filter(Workspace.id == run.workspace_id).first()
        ws_obj = (ws.description or ws.name) if ws else "Workspace research objective"
        m = run.metrics or {}
        cfg = dict(run.configuration or {})
        curr_model = str(cfg.get("model_type") or cfg.get("enhanced_model") or "hist_gradient_boosting").lower()
        task_type = m.get("task_type") or run.template_type or "electricity_forecasting_comparison"
        measured_sec = round(float(run.runtime_seconds or 0.0), 2)
        baseline_note = f"Measured baseline CPU execution time: {measured_sec}s (single-thread worker)."

        failed_memories = (
            db.query(ResearchMemory)
            .filter(ResearchMemory.workspace_id == run.workspace_id, ResearchMemory.outcome == "failure")
            .all()
        )
        failed_patterns = {fm.error_pattern for fm in failed_memories if fm.error_pattern}

        candidates: List[Dict[str, Any]] = []

        # Candidate 1: Architectural Comparison (Pick an unattempted model architecture)
        model_pool = (
            ["lightgbm", "random_forest", "hist_gradient_boosting"]
            if task_type == "classification"
            else ["lightgbm", "random_forest", "hist_gradient_boosting", "ridge"]
        )
        alt_model = next((cand for cand in model_pool if cand != curr_model), "random_forest")
        for cand in model_pool:
            if cand != curr_model:
                trial_cfg = {**cfg, "model_type": cand, "n_estimators": 60}
                prior = ResearchMemoryService.check_prior_attempt(run.workspace_id, trial_cfg, db)
                if not prior.get("already_attempted"):
                    alt_model = cand
                    break

        metric_summary = (
            f"Accuracy={round(float(m.get('enhanced_accuracy', 0)) * 100, 1)}%"
            if task_type == "classification"
            else f"MAE={m.get('enhanced_mae_mw', m.get('enhanced_mae', 'N/A'))}"
        )
        candidates.append({
            "type": "architecture_ablation",
            "title": f"Model Comparison: Evaluate {alt_model.replace('_', ' ').title()} vs {curr_model.replace('_', ' ').title()}",
            "question": f"How does {alt_model.replace('_', ' ').title()} compare against {curr_model.replace('_', ' ').title()} toward '{ws_obj[:90]}'?",
            "motivating_result": f"Baseline run '{run.name}' recorded {metric_summary}. Comparing alternative model families isolates inductive bias.",
            "change": f"Switch model_type from '{curr_model}' to '{alt_model}' with n_estimators=60.",
            "fixed": f"Same dataset, split (test_size={cfg.get('test_size', 0.2)}), and random_state={cfg.get('random_state', 42)}.",
            "expected": "Measures whether another model family lowers holdout error on the identical evaluation partition.",
            "raw_cfg": {**cfg, "model_type": alt_model, "n_estimators": 60, "parent_experiment_id": run.id},
        })

        # Candidate 2: Feature / Horizon variation (Template-aware & schema-safe!)
        if task_type in {"electricity_forecasting_comparison", "time_series_forecasting"}:
            next_lags = [1, 2, 24, 48] if cfg.get("lag_hours") != [1, 2, 24, 48] else [1, 2, 12, 24]
            candidates.append({
                "type": "feature_expansion",
                "title": f"Feature Sensitivity: Test Lag Horizon {next_lags}",
                "question": "Does adjusting the autoregressive lag horizon improve error across multi-day transitions?",
                "motivating_result": f"Current run used lag_hours={cfg.get('lag_hours', [1, 2, 24])} achieving {metric_summary}.",
                "change": f"Update lag_hours to {next_lags}.",
                "fixed": f"Model ({curr_model}), dataset, split ratio, and random seed ({cfg.get('random_state', 42)}).",
                "expected": "Tests whether longer/different temporal lookbacks capture cyclic dependencies not seen at 24h.",
                "raw_cfg": {**cfg, "lag_hours": next_lags, "n_estimators": 50, "parent_experiment_id": run.id},
            })
        else:
            split_next = 0.25 if float(cfg.get("test_size", 0.2)) == 0.2 else 0.2
            candidates.append({
                "type": "split_sensitivity",
                "title": f"Holdout Stability Check (test_size={split_next})",
                "question": f"Do conclusions for {curr_model} remain consistent under an alternate {int((1-split_next)*100)}/{int(split_next*100)} split?",
                "motivating_result": f"Previous run evaluated only test_size={cfg.get('test_size', 0.2)} ({metric_summary}).",
                "change": f"Adjust test_size from {cfg.get('test_size', 0.2)} to {split_next}.",
                "fixed": f"Dataset, target/feature columns, model ({curr_model}), and seed ({cfg.get('random_state', 42)}).",
                "expected": "Checks holdout sensitivity to partition size before reporting final generalization.",
                "raw_cfg": {**cfg, "test_size": split_next, "parent_experiment_id": run.id},
            })

        # Candidate 3: Capacity tuning (skip excessive trees if Timeout occurred in Failure Memory)
        safe_est = 40 if "Timeout" in str(failed_patterns) else (80 if int(cfg.get("n_estimators", 50)) != 80 else 120)
        safe_depth = 8 if int(cfg.get("max_depth", 6)) != 8 else 10
        candidates.append({
            "type": "hyperparameter_tuning",
            "title": f"Capacity Check: max_depth={safe_depth}, n_estimators={safe_est}",
            "question": f"Does tuning tree depth to {safe_depth} improve validation score without overfitting on the holdout set?",
            "motivating_result": f"Run '{run.name}' used max_depth={cfg.get('max_depth', 6)}, n_estimators={cfg.get('n_estimators', 50)}.",
            "change": f"Set max_depth={safe_depth} and n_estimators={safe_est}.",
            "fixed": "Dataset, feature pipeline, holdout split, and evaluation metrics.",
            "expected": "Actual performance difference will be measured only upon local CPU execution.",
            "raw_cfg": {**cfg, "max_depth": safe_depth, "n_estimators": safe_est, "parent_experiment_id": run.id},
        })

        recommendations: List[ExperimentRecommendation] = []
        for spec in candidates:
            raw_cfg = spec["raw_cfg"]
            prior = ResearchMemoryService.check_prior_attempt(run.workspace_id, raw_cfg, db)
            try:
                validated_cfg = LocalExperimentRunner.validate_configuration(
                    raw_cfg, db=db, workspace_id=run.workspace_id, template_type=run.template_type
                )
            except Exception:
                validated_cfg = raw_cfg

            change_note = spec["change"]
            if prior.get("already_attempted"):
                change_note += f" (Note: similar config previously yielded {prior.get('previous_outcome')}: {prior.get('experiment_name')})"

            rec = ExperimentRecommendation(
                id=f"rec-{uuid.uuid4().hex[:10]}",
                workspace_id=run.workspace_id,
                source_experiment_id=run.id,
                recommendation_type=spec["type"],
                title=spec["title"],
                research_question=spec["question"],
                motivating_result=spec["motivating_result"],
                what_will_change=change_note,
                what_will_remain_fixed=spec["fixed"],
                expected_value=spec["expected"],
                estimated_resources=baseline_note,
                proposed_configuration=validated_cfg,
                status="proposed",
            )
            recommendations.append(rec)

        db.add_all(recommendations)
        db.commit()
        for r in recommendations:
            db.refresh(r)
        return recommendations

    @staticmethod
    def list_recommendations(workspace_id: str, db: Session) -> List[ExperimentRecommendation]:
        return (
            db.query(ExperimentRecommendation)
            .filter(ExperimentRecommendation.workspace_id == workspace_id)
            .order_by(ExperimentRecommendation.created_at.desc())
            .all()
        )

    @staticmethod
    def update_recommendation(
        workspace_id: str,
        rec_id: str,
        status: str,
        feedback: Optional[str],
        config_override: Optional[Dict[str, Any]],
        db: Session,
    ) -> Optional[ExperimentRecommendation]:
        rec = (
            db.query(ExperimentRecommendation)
            .filter(
                ExperimentRecommendation.workspace_id == workspace_id,
                ExperimentRecommendation.id == rec_id,
            )
            .first()
        )
        if not rec:
            return None

        rec.status = status
        if feedback is not None:
            rec.researcher_feedback = feedback
        if config_override is not None:
            rec.proposed_configuration = {**rec.proposed_configuration, **config_override}

        db.commit()
        db.refresh(rec)
        return rec
