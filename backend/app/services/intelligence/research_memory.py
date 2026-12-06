import uuid
import re
from typing import List, Dict, Any, Optional
from sqlalchemy.orm import Session
from app.models.intelligence import ResearchMemory
from app.models.experiment import ExperimentRun
from app.schemas.intelligence import ErrorDiagnosisResponse


class ResearchMemoryService:
    """Manages empirical research memory, tracking successes, failure modes,
    and automatic error diagnosis with verified historical solutions.
    """

    KNOWN_ERROR_PATTERNS = [
        {
            "pattern": r"contains only \d+ rows|minimum 50 required",
            "name": "DatasetSampleTooSmall",
            "solution": "Augment dataset with additional historical records. The time-series pipeline requires at least 50 hourly records for chronological train/test split and 24-hour lag computation.",
            "bugfix": "Ensure minimum temporal range of 72 hours (3+ days of hourly observations) before running temporal models.",
        },
        {
            "pattern": r"test_size must be between 0\.05 and 0\.5",
            "name": "InvalidTemporalSplitBounds",
            "solution": "Adjust train_split_ratio or test_size within [0.05, 0.50]. Recommended split: 0.80 train / 0.20 test.",
            "bugfix": "Clamp split ratio parameters in experiment configuration to [0.5, 0.9] range.",
        },
        {
            "pattern": r"KeyError: ['\"](temperature_c|hour_of_day|day_of_week)['\"]",
            "name": "MissingEngineeredFeatures",
            "solution": "Verify input CSV schema contains expected columns: timestamp, demand_mw, temperature_c, hour_of_day, day_of_week, is_weekend.",
            "bugfix": "Run preprocessing step to automatically impute calendar and ambient features from ISO timestamps.",
        },
        {
            "pattern": r"must be approved by the researcher before execution",
            "name": "GovernanceApprovalRequired",
            "solution": "Experiments are held in 'proposed' state until approved. Call POST /api/v1/workspaces/{id}/experiments/{run_id}/approve.",
            "bugfix": "Authorize execution via Experiment Runner UI or click 'Approve Experiment'.",
        },
        {
            "pattern": r"n_estimators must be between",
            "name": "InvalidEstimatorCount",
            "solution": "Configure n_estimators between 5 and 300 to balance CPU training latency and ensemble convergence.",
            "bugfix": "Set n_estimators to 50 for quick verification or 100 for high-accuracy benchmark.",
        },
    ]

    @classmethod
    def record_experiment_memory(cls, run: ExperimentRun, db: Session) -> ResearchMemory:
        """Records an immutable empirical memory when an experiment run concludes."""
        outcome = "success" if run.status == "completed" else "failure"
        error_pattern = None
        solution_summary = None
        bugfix_notes = None

        if outcome == "failure" and run.error_message:
            # Diagnose against known patterns
            for kp in cls.KNOWN_ERROR_PATTERNS:
                if re.search(kp["pattern"], run.error_message, re.IGNORECASE):
                    error_pattern = kp["name"]
                    solution_summary = kp["solution"]
                    bugfix_notes = kp["bugfix"]
                    break

            if not error_pattern:
                error_pattern = "UnclassifiedExecutionError"
                solution_summary = "Review runner stdout logs and inspect dataset schema constraints."
                bugfix_notes = run.error_message[:300]
        else:
            m = run.metrics or {}
            solution_summary = (
                f"Feature-enhanced model achieved {m.get('enhanced_mae_mw')} MW MAE "
                f"({m.get('mae_improvement_pct')}% improvement over baseline {m.get('baseline_mae_mw')} MW)."
            )
            bugfix_notes = "Deterministic CPU execution completed successfully without hardware drift."

        tags = [run.template_type, run.configuration.get("model_type", "hist_gradient_boosting")]
        if outcome == "failure":
            tags.append("error_recovery")
        else:
            tags.append("verified_result")

        memory_id = f"mem-{uuid.uuid4().hex[:10]}"
        memory = ResearchMemory(
            id=memory_id,
            workspace_id=run.workspace_id,
            experiment_id=run.id,
            experiment_name=run.name,
            outcome=outcome,
            error_pattern=error_pattern,
            error_message=run.error_message,
            solution_summary=solution_summary,
            bugfix_notes=bugfix_notes,
            configuration_snapshot=run.configuration or {},
            metrics_summary=run.metrics or {},
            tags=tags,
        )
        db.add(memory)
        db.commit()
        db.refresh(memory)
        return memory

    @classmethod
    def diagnose_error(cls, workspace_id: str, error_message: str, db: Session) -> ErrorDiagnosisResponse:
        """Matches a provided error traceback or message against past research memories and pattern rules."""
        # 1. First search historical workspace memories
        memories = db.query(ResearchMemory).filter(
            ResearchMemory.workspace_id == workspace_id,
            ResearchMemory.outcome == "failure",
        ).all()

        for mem in memories:
            if mem.error_message and mem.error_message.lower() in error_message.lower():
                return ErrorDiagnosisResponse(
                    matched=True,
                    confidence=0.95,
                    matched_error_pattern=mem.error_pattern,
                    suggested_solution=mem.solution_summary,
                    bugfix_notes=mem.bugfix_notes,
                    source_experiment_id=mem.experiment_id,
                    source_experiment_name=mem.experiment_name,
                    explanation=f"Identified matching historical failure in experiment '{mem.experiment_name}'.",
                )

        # 2. Check known pattern rules
        for kp in cls.KNOWN_ERROR_PATTERNS:
            if re.search(kp["pattern"], error_message, re.IGNORECASE):
                # Look for any experiment that previously experienced this
                matched_exp = db.query(ResearchMemory).filter(
                    ResearchMemory.workspace_id == workspace_id,
                    ResearchMemory.error_pattern == kp["name"],
                ).first()

                return ErrorDiagnosisResponse(
                    matched=True,
                    confidence=0.88,
                    matched_error_pattern=kp["name"],
                    suggested_solution=kp["solution"],
                    bugfix_notes=kp["bugfix"],
                    source_experiment_id=matched_exp.experiment_id if matched_exp else None,
                    source_experiment_name=matched_exp.experiment_name if matched_exp else "Benchmark Knowledge Base",
                    explanation=f"Matched known failure mode [{kp['name']}]. Suggested fix derived from ResearchOS experiment guidelines.",
                )

        return ErrorDiagnosisResponse(
            matched=False,
            confidence=0.20,
            matched_error_pattern="UnrecognizedError",
            suggested_solution="Verify experiment parameters and consult local runner execution logs for raw traceback.",
            bugfix_notes=None,
            source_experiment_id=None,
            source_experiment_name=None,
            explanation="No exact match found in current workspace research memory.",
        )

    @staticmethod
    def list_memories(workspace_id: str, db: Session) -> List[ResearchMemory]:
        return (
            db.query(ResearchMemory)
            .filter(ResearchMemory.workspace_id == workspace_id)
            .order_by(ResearchMemory.created_at.desc())
            .all()
        )
