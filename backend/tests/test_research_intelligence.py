import uuid
import pytest
from fastapi.testclient import TestClient
from app.main import app
from app.database import SessionLocal
from app.models.workspace import Workspace
from app.models.paper import Paper
from app.models.experiment import ExperimentRun
from app.models.intelligence import EvidenceConflict, ResearchMemory, ExperimentRecommendation
from app.services.intelligence.conflict_detector import ConflictDetectorService
from app.services.intelligence.research_memory import ResearchMemoryService
from app.services.intelligence.next_best_experiment import NextBestExperimentEngine

client = TestClient(app)


def test_evidence_conflict_detector_and_condition_differentiation():
    """Test that claim contradictions are detected, and that differing conditions
    are NOT erroneously labeled as direct contradictions.
    """
    db = SessionLocal()
    ws_id = f"ws-conflict-{uuid.uuid4().hex[:8]}"
    try:
        ws = Workspace(id=ws_id, name="Conflict Detection Workspace")
        db.add(ws)

        # Paper 1: Claim evaluated on ERCOT Grid dataset
        p1 = Paper(
            workspace_id=ws.id,
            title="Transformer Scaling for Power Grid Dispatch",
            authors=["Alice et al."],
            abstract="Evaluates deep transformers against gradient boosting.",
            publication_year=2024,
            metadata_info={
                "method": "Autoregressive Transformer Attention",
                "dataset": "ERCOT Hourly Grid Dispatch",
                "key_claims": [
                    {
                        "id": "claim-p1-1",
                        "claim": "Deep neural transformers outperform gradient boosting trees on short-term demand forecasting.",
                        "source_reference": "Section 4.2, Page 6",
                        "excerpt": "Empirical testing reveals transformers outperform gradient boosting by 12% MAE.",
                    }
                ],
            },
        )

        # Paper 2: Claim evaluated on CAISO Microgrid dataset (DIFFERENT DATASET!)
        p2 = Paper(
            workspace_id=ws.id,
            title="Lightweight Tree Ensembles for Microgrids",
            authors=["Bob et al."],
            abstract="Evaluates gradient boosting on microgrid time-series.",
            publication_year=2024,
            metadata_info={
                "method": "LightGBM & HistGBDT Ensembles",
                "dataset": "CAISO Microgrid High-Frequency Feed",
                "key_claims": [
                    {
                        "id": "claim-p2-1",
                        "claim": "Deep neural transformers underperform gradient boosting trees on short-term demand forecasting under noisy conditions.",
                        "source_reference": "Section 5.1, Page 9",
                        "excerpt": "Under high volatility, transformers underperform gradient boosting due to sample scarcity.",
                    }
                ],
            },
        )

        # Paper 3: Claim evaluated on MATCHING DATASET (Direct contradiction!)
        p3 = Paper(
            workspace_id=ws.id,
            title="ERCOT Grid Dispatch Replication Benchmark",
            authors=["Charlie et al."],
            abstract="Replication of ERCOT grid forecasting.",
            publication_year=2024,
            metadata_info={
                "method": "Autoregressive Transformer Attention",
                "dataset": "ERCOT Hourly Grid Dispatch",
                "key_claims": [
                    {
                        "id": "claim-p3-1",
                        "claim": "Deep neural transformers underperform gradient boosting trees on short-term demand forecasting when lags are present.",
                        "source_reference": "Section 3.3, Page 5",
                        "excerpt": "On identical ERCOT hourly data, transformers underperform gradient boosting when simple 24h lags are provided.",
                    }
                ],
            },
        )

        db.add_all([p1, p2, p3])
        db.commit()

        # Run conflict detector
        conflicts = ConflictDetectorService.analyze_workspace_claims(ws.id, db)
        assert len(conflicts) >= 2

        # Verify condition rule: P1 vs P2 has differing datasets -> MUST be 'conditional_discrepancy'
        p1_p2_conflict = next(
            (c for c in conflicts if (c.claim_a_id == "claim-p1-1" and c.claim_b_id == "claim-p2-1") or
                                     (c.claim_a_id == "claim-p2-1" and c.claim_b_id == "claim-p1-1")),
            None
        )
        assert p1_p2_conflict is not None
        assert p1_p2_conflict.severity in ["conditional_discrepancy", "methodological_divergence"]
        assert "different datasets" in p1_p2_conflict.condition_comparison["differing_conditions"].lower()

        # Verify direct contradiction rule: P1 vs P3 has matching ERCOT dataset -> 'direct_contradiction'
        p1_p3_conflict = next(
            (c for c in conflicts if (c.claim_a_id == "claim-p1-1" and c.claim_b_id == "claim-p3-1") or
                                     (c.claim_a_id == "claim-p3-1" and c.claim_b_id == "claim-p1-1")),
            None
        )
        assert p1_p3_conflict is not None
        assert p1_p3_conflict.severity == "direct_contradiction"

        # Test researcher acceptance / update
        updated = ConflictDetectorService.update_conflict_status(
            workspace_id=ws.id,
            conflict_id=p1_p3_conflict.id,
            status="accepted",
            notes="Confirmed discrepancy: feature engineering accounts for the performance reversal.",
            explanation=None,
            db=db,
        )
        assert updated.status == "accepted"
        assert updated.researcher_notes is not None
    finally:
        db.query(Workspace).filter(Workspace.id == ws_id).delete()
        db.commit()
        db.close()


def test_research_memory_storage_and_error_diagnosis():
    """Test storing experiment failure/success memories and diagnosing matching errors."""
    db = SessionLocal()
    ws_id = f"ws-memory-{uuid.uuid4().hex[:8]}"
    try:
        ws = Workspace(id=ws_id, name="Memory Workspace")
        db.add(ws)
        db.commit()

        # 1. Record a failed experiment memory
        failed_run = ExperimentRun(
            id=f"run-fail-{uuid.uuid4().hex[:6]}",
            workspace_id=ws.id,
            name="Electricity Demand Benchmark (Small Sample Failure)",
            template_type="time_series_forecasting",
            status="failed",
            configuration={"dataset_path": "test.csv", "test_size": 0.2},
            metrics={},
            runtime_seconds=0.08,
            error_message="ValueError: Dataset contains only 20 rows; minimum 50 required.",
        )
        db.add(failed_run)
        db.commit()

        mem = ResearchMemoryService.record_experiment_memory(failed_run, db)
        assert mem.outcome == "failure"
        assert mem.error_pattern == "DatasetSampleTooSmall"
        assert "Augment dataset" in mem.solution_summary

        # 2. Test diagnosing a similar error
        diagnosis = ResearchMemoryService.diagnose_error(
            workspace_id=ws.id,
            error_message="ValueError: Dataset contains only 35 rows; minimum 50 required.",
            db=db,
        )
        assert diagnosis.matched is True
        assert diagnosis.matched_error_pattern == "DatasetSampleTooSmall"
        assert diagnosis.suggested_solution is not None
        assert diagnosis.source_experiment_id == failed_run.id

        # 3. Test API endpoint for diagnosis
        res = client.post(
            f"/api/v1/workspaces/{ws.id}/intelligence/memories/diagnose",
            json={"error_message": "ValueError: test_size must be between 0.05 and 0.5 for valid temporal evaluation."},
        )
        assert res.status_code == 200
        diag_data = res.json()
        assert diag_data["matched"] is True
        assert diag_data["matched_error_pattern"] == "InvalidTemporalSplitBounds"
    finally:
        db.query(Workspace).filter(Workspace.id == ws_id).delete()
        db.commit()
        db.close()


def test_next_best_experiment_engine_and_materialization():
    """Test generating rule-based recommendations from completed experiments and materializing them."""
    db = SessionLocal()
    ws_id = f"ws-nextbest-{uuid.uuid4().hex[:8]}"
    try:
        ws = Workspace(id=ws_id, name="Next Best Experiment Workspace")
        db.add(ws)
        db.commit()

        completed_run = ExperimentRun(
            id=f"run-comp-{uuid.uuid4().hex[:6]}",
            workspace_id=ws.id,
            name="Baseline vs HistGBDT Demand Run",
            template_type="time_series_forecasting",
            status="completed",
            configuration={
                "model_type": "hist_gradient_boosting",
                "test_size": 0.2,
                "dataset_path": "experiments/datasets/electricity_demand.csv",
                "random_state": 42,
            },
            metrics={
                "enhanced_mae_mw": 38.97,
                "baseline_mae_mw": 94.76,
                "mae_improvement_pct": 58.87,
                "enhanced_r2": 0.9814,
            },
            runtime_seconds=0.29,
        )
        db.add(completed_run)
        db.commit()

        # Generate rule-based recommendations
        recs = NextBestExperimentEngine.generate_recommendations_for_run(completed_run, db)
        assert len(recs) == 3

        # Verify mandatory specification fields
        for r in recs:
            assert r.research_question is not None and len(r.research_question) > 10
            assert r.motivating_result is not None
            assert r.what_will_change is not None
            assert r.what_will_remain_fixed is not None
            assert r.expected_value is not None
            assert r.estimated_resources is not None
            assert r.status == "proposed"

        rec_to_approve = recs[0]

        # Test approving recommendation via API
        put_res = client.put(
            f"/api/v1/workspaces/{ws.id}/intelligence/recommendations/{rec_to_approve.id}",
            json={
                "status": "approved",
                "researcher_feedback": "Approved for execution on local CPU.",
            },
        )
        assert put_res.status_code == 200
        assert put_res.json()["status"] == "approved"

        # Test materializing recommendation into actual proposed ExperimentRun & Canvas node
        mat_res = client.post(
            f"/api/v1/workspaces/{ws.id}/intelligence/recommendations/{rec_to_approve.id}/materialize"
        )
        assert mat_res.status_code == 201
        mat_data = mat_res.json()
        assert mat_data["status"] == "materialized"
        assert "experiment_id" in mat_data
        assert "experiment_node_id" in mat_data

        # Verify newly created proposed ExperimentRun exists in database
        new_exp = db.query(ExperimentRun).filter(ExperimentRun.id == mat_data["experiment_id"]).first()
        assert new_exp is not None
        assert new_exp.status == "proposed"
        assert new_exp.name == rec_to_approve.title
    finally:
        db.query(Workspace).filter(Workspace.id == ws_id).delete()
        db.commit()
        db.close()
