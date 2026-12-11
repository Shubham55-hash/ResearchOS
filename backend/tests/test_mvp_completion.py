import uuid
import json
import pytest
from fastapi.testclient import TestClient
from app.main import app
from app.database import SessionLocal
from app.models.workspace import Workspace
from app.models.canvas import CanvasNode, CanvasEdge
from app.models.paper import Paper
from app.models.experiment import ExperimentRun
from app.models.agent_task import AgentTask
from app.models.snapshot import WorkspaceSnapshot
from app.models.intelligence import EvidenceConflict, ResearchMemory, ExperimentRecommendation
from app.api.export_share import _SHARE_REGISTRY

client = TestClient(app)


def test_workspace_rename_and_crud():
    """Verify workspace rename PUT endpoint and state persistence."""
    ws_res = client.post("/api/v1/workspaces", json={
        "name": "Initial Name",
        "domain": "Systems Research",
        "description": "Initial description"
    })
    assert ws_res.status_code == 201
    ws_id = ws_res.json()["id"]

    try:
        # Rename workspace
        update_res = client.put(f"/api/v1/workspaces/{ws_id}", json={
            "name": "Renamed Neural Efficiency Lab",
            "domain": "Quantum Computing",
            "description": "Updated scientific description"
        })
        assert update_res.status_code == 200
        data = update_res.json()
        assert data["name"] == "Renamed Neural Efficiency Lab"
        assert data["domain"] == "Quantum Computing"
        assert data["description"] == "Updated scientific description"

        # Verify get workspace returns renamed values
        get_res = client.get(f"/api/v1/workspaces/{ws_id}")
        assert get_res.status_code == 200
        assert get_res.json()["name"] == "Renamed Neural Efficiency Lab"
    finally:
        client.delete(f"/api/v1/workspaces/{ws_id}")


def test_agent_trust_score_breakdown():
    """Verify agent trust score calculation with mathematical formula and breakdown."""
    db = SessionLocal()
    ws_id = f"ws-trust-{uuid.uuid4().hex[:8]}"
    try:
        ws = Workspace(id=ws_id, name="Trust Score Test Workspace")
        db.add(ws)

        # 1. Add agent tasks: 2 approved, 1 rejected
        t1 = AgentTask(
            id=f"task-t1-{uuid.uuid4().hex[:6]}",
            workspace_id=ws_id,
            agent_name="Paper Analyst",
            task_description="Extract methodology",
            status="approved",
            task_input={},
            proposed_action={"action_type": "create_node"},
            evidence_explanation="High confidence extraction",
            confidence_score=0.92,
            confidence_explanation="Supported by section 2",
        )
        t2 = AgentTask(
            id=f"task-t2-{uuid.uuid4().hex[:6]}",
            workspace_id=ws_id,
            agent_name="Experiment Engineer",
            task_description="Propose feature ablation",
            status="completed",
            task_input={},
            proposed_action={"action_type": "create_node"},
            evidence_explanation="Directly tests hypothesis",
            confidence_score=0.88,
            confidence_explanation="Ablation isolates lag effect",
        )
        t3 = AgentTask(
            id=f"task-t3-{uuid.uuid4().hex[:6]}",
            workspace_id=ws_id,
            agent_name="Librarian",
            task_description="Suggest speculative paper",
            status="rejected",
            task_input={},
            proposed_action={"action_type": "create_node"},
            evidence_explanation="Unverified preprint",
            confidence_score=0.60,
            confidence_explanation="Low confidence",
        )

        # 2. Add experiment runs: 1 completed, 0 failed
        exp1 = ExperimentRun(
            id=f"run-t1-{uuid.uuid4().hex[:6]}",
            workspace_id=ws_id,
            name="Baseline CPU Run",
            template_type="time_series_forecasting",
            status="completed",
            configuration={"dataset_path": "data.csv"},
            metrics={"mae": 12.4, "rmse": 18.2},
            runtime_seconds=0.15,
        )

        db.add_all([t1, t2, t3, exp1])
        db.commit()

        # Query trust score API
        res = client.get(f"/api/v1/workspaces/{ws_id}/agents/trust-score")
        assert res.status_code == 200
        data = res.json()

        assert data["workspace_id"] == ws_id
        assert data["total_tasks"] == 3
        assert data["accepted_tasks"] == 2
        assert data["rejected_tasks"] == 1
        assert data["validated_results"] == 1
        assert data["failed_results"] == 0
        assert data["compliance_rate"] == 100.0

        # Acceptance rate: 2 / 3 = 66.7%
        assert 66.0 <= data["acceptance_rate"] <= 67.0
        # Validation rate: 1 / 1 = 100.0%
        assert data["validation_rate"] == 100.0
        # Formula breakdown check
        assert "TrustScore" in data["formula"]
        assert "breakdown" in data
        assert data["breakdown"]["acceptance_component"]["weight"] == "50%"
        assert data["breakdown"]["validation_component"]["weight"] == "40%"
        assert data["breakdown"]["compliance_component"]["weight"] == "10%"
        assert data["trust_score"] > 80.0
        assert "Exemplary" in data["rating"] or "High" in data["rating"]
    finally:
        db.query(Workspace).filter(Workspace.id == ws_id).delete()
        db.commit()
        db.close()


def test_export_assets_synthesis_and_bibliography():
    """Verify export endpoints for Markdown synthesis, BibTeX, CSV experiments, and graph JSON."""
    db = SessionLocal()
    ws_id = f"ws-exp-{uuid.uuid4().hex[:8]}"
    try:
        ws = Workspace(id=ws_id, name="Export Test Workspace", domain="Energy Systems")
        db.add(ws)

        p = Paper(
            workspace_id=ws_id,
            title="Electric Demand Scaling Laws",
            authors=["Alice Smith", "Bob Jones"],
            abstract="Empirical analysis of demand predictability on microgrids.",
            publication_year=2024,
            arxiv_id=f"2401.{uuid.uuid4().hex[:6]}",
            metadata_info={"method": "GBDT", "dataset": "Public Electricity Feed"},
        )
        node_q = CanvasNode(
            id=f"node-q-{uuid.uuid4().hex[:6]}",
            workspace_id=ws_id,
            node_type="question",
            title="Can LightGBM beat linear baselines?",
            summary="Testing feature-augmented tree models against autoregressive baselines.",
            status="active",
            position_x=100.0,
            position_y=100.0,
        )
        exp = ExperimentRun(
            id=f"run-e-{uuid.uuid4().hex[:6]}",
            workspace_id=ws_id,
            name="Electricity Benchmark Exp 1",
            template_type="time_series_forecasting",
            status="completed",
            configuration={"test_size": 0.2, "random_seed": 42},
            metrics={"mae": 14.2, "rmse": 20.1, "baseline_comparison": {"mae_diff_percent": 15.4}},
            runtime_seconds=0.22,
        )
        db.add_all([p, node_q, exp])
        db.commit()

        # 1. Export Synthesis
        synth_res = client.get(f"/api/v1/workspaces/{ws_id}/export/synthesis")
        assert synth_res.status_code == 200
        text = synth_res.text
        assert "# Research Synthesis Report" in text
        assert "Electric Demand Scaling Laws" in text
        assert "Can LightGBM beat linear baselines?" in text
        assert "Electricity Benchmark Exp 1" in text

        # 2. Export Bibliography (BibTeX)
        bib_res = client.get(f"/api/v1/workspaces/{ws_id}/export/bibliography")
        assert bib_res.status_code == 200
        bib_text = bib_res.text
        assert "@article" in bib_text
        assert "Electric Demand Scaling Laws" in bib_text
        assert "Alice Smith and Bob Jones" in bib_text
        assert "2024" in bib_text

        # 3. Export Experiments CSV
        csv_res = client.get(f"/api/v1/workspaces/{ws_id}/export/experiments?format=csv")
        assert csv_res.status_code == 200
        csv_text = csv_res.text
        assert "Experiment ID,Name,Template Type" in csv_text
        assert "Electricity Benchmark Exp 1" in csv_text
        assert "14.2" in csv_text

        # 4. Export Graph Connections JSON
        graph_res = client.get(f"/api/v1/workspaces/{ws_id}/export/graph")
        assert graph_res.status_code == 200
        graph_data = graph_res.json()
        assert graph_data["nodes_count"] >= 1
        assert "adjacency_list" in graph_data
    finally:
        db.query(Workspace).filter(Workspace.id == ws_id).delete()
        db.commit()
        db.close()


def test_portable_bundle_export_and_import():
    """Verify portable .researchos.json bundle export and seamless local import."""
    db = SessionLocal()
    ws_id = f"ws-bundle-{uuid.uuid4().hex[:8]}"
    imported_ws_id = None
    try:
        ws = Workspace(id=ws_id, name="Bundle Export Lab", domain="AI Research")
        db.add(ws)

        node = CanvasNode(
            id=f"node-b-{uuid.uuid4().hex[:6]}",
            workspace_id=ws_id,
            node_type="hypothesis",
            title="Portable Reproducibility Hypothesis",
            summary="Complete state can be exported and imported offline.",
            status="testable",
            position_x=150.0,
            position_y=200.0,
        )
        db.add(node)
        db.commit()

        # 1. Export bundle
        bundle_res = client.get(f"/api/v1/workspaces/{ws_id}/share/bundle")
        assert bundle_res.status_code == 200
        bundle = bundle_res.json()
        assert bundle["format"] == "ResearchOS Portable Bundle"
        assert bundle["workspace"]["name"] == "Bundle Export Lab"
        assert len(bundle["canvas_nodes"]) >= 1

        # 2. Import bundle as a new workspace
        import_res = client.post("/api/v1/workspaces/import", json=bundle)
        assert import_res.status_code == 201
        import_data = import_res.json()
        assert "Successfully imported" in import_data["message"]
        imported_ws_id = import_data["workspace_id"]
        assert imported_ws_id != ws_id  # Unique new workspace created

        # 3. Verify imported workspace exists in database with restored nodes
        get_res = client.get(f"/api/v1/workspaces/{imported_ws_id}")
        assert get_res.status_code == 200
        assert get_res.json()["domain"] == "AI Research"

        graph_res = client.get(f"/api/v1/workspaces/{imported_ws_id}/graph")
        assert graph_res.status_code == 200
        restored_nodes = graph_res.json()["nodes"]
        assert len(restored_nodes) >= 1
        assert any(n["title"] == "Portable Reproducibility Hypothesis" for n in restored_nodes)
    finally:
        db.query(Workspace).filter(Workspace.id == ws_id).delete()
        if imported_ws_id:
            db.query(Workspace).filter(Workspace.id == imported_ws_id).delete()
        db.commit()
        db.close()


def test_read_only_share_link():
    """Verify generation and access of read-only share token."""
    db = SessionLocal()
    ws_id = f"ws-share-{uuid.uuid4().hex[:8]}"
    try:
        ws = Workspace(id=ws_id, name="Read Only Share Test")
        db.add(ws)
        db.commit()

        # 1. Generate share link
        share_res = client.post(f"/api/v1/workspaces/{ws_id}/share/link", headers={"Authorization": "Bearer share-test-owner"})
        assert share_res.status_code == 200
        data = share_res.json()
        assert "share_token" in data
        assert "read_only" in data["sharing_type"]
        share_token = data["share_token"]

        # 2. Access shared workspace by token
        view_res = client.get(f"/api/v1/workspaces/shared/{share_token}")
        assert view_res.status_code == 200
        view_data = view_res.json()
        assert view_data["mode"] == "read_only"
        assert view_data["read_only"] is True
        assert view_data["workspace"]["name"] == "Read Only Share Test"
        assert "graph" in view_data
    finally:
        db.query(Workspace).filter(Workspace.id == ws_id).delete()
        db.commit()
        db.close()


def test_real_runner_flat_metrics_export_regression():
    """Regression test: verify export formats correctly map ExperimentRunner flat metric keys."""
    db = SessionLocal()
    ws_id = f"ws-metrics-{uuid.uuid4().hex[:8]}"
    try:
        ws = Workspace(id=ws_id, name="Flat Metrics Verification Workspace", domain="Energy Systems")
        db.add(ws)

        exp = ExperimentRun(
            id=f"run-flat-{uuid.uuid4().hex[:6]}",
            workspace_id=ws_id,
            name="Electricity GBDT Benchmark",
            template_type="time_series_forecasting",
            status="completed",
            configuration={"model_type": "hist_gradient_boosting", "random_state": 42},
            metrics={
                "baseline_model": "Autoregressive Lag-1/Lag-24 Ridge",
                "enhanced_model": "Hist Gradient Boosting",
                "baseline_mae_mw": 94.76,
                "enhanced_mae_mw": 38.97,
                "mae_improvement_pct": 58.87,
                "baseline_rmse_mw": 120.44,
                "enhanced_rmse_mw": 49.61,
                "rmse_improvement_pct": 58.81,
                "baseline_r2": 0.8906,
                "enhanced_r2": 0.9814,
                "baseline_mape_pct": 12.35,
                "enhanced_mape_pct": 5.12,
            },
            runtime_seconds=0.55,
        )
        db.add(exp)
        db.commit()

        # 1. Check Synthesis Markdown contains real numbers (not N/A)
        synth_res = client.get(f"/api/v1/workspaces/{ws_id}/export/synthesis")
        assert synth_res.status_code == 200
        synth_text = synth_res.text
        assert "Electricity GBDT Benchmark" in synth_text
        assert "MAE: 38.97" in synth_text
        assert "RMSE: 49.61" in synth_text
        assert "Δ MAE: 58.87%" in synth_text

        # 2. Check CSV export contains real metrics (not empty strings)
        csv_res = client.get(f"/api/v1/workspaces/{ws_id}/export/experiments?format=csv")
        assert csv_res.status_code == 200
        csv_text = csv_res.text
        assert "38.97" in csv_text
        assert "49.61" in csv_text
        assert "0.9814" in csv_text
        assert "5.12" in csv_text
        assert "94.76" in csv_text
        assert "58.87" in csv_text
    finally:
        db.query(Workspace).filter(Workspace.id == ws_id).delete()
        db.commit()
        db.close()


def test_full_portable_bundle_entity_restoration_regression():
    """Regression test: verify portable bundle import restores all entities (conflicts, memories, recs, tasks)."""
    db = SessionLocal()
    ws_id = f"ws-fullbundle-{uuid.uuid4().hex[:8]}"
    imported_ws_id = None
    try:
        ws = Workspace(id=ws_id, name="Full Bundle Source Lab", domain="AI Safety")
        db.add(ws)

        # 1. Add node
        n = CanvasNode(
            id=f"node-fb-{uuid.uuid4().hex[:6]}",
            workspace_id=ws_id,
            node_type="hypothesis",
            title="Lossless Import Hypothesis",
            summary="All intelligence and task entities must be restored.",
            status="active",
            position_x=100.0,
            position_y=100.0,
        )
        # 2. Add conflict
        conf = EvidenceConflict(
            id=f"conf-fb-{uuid.uuid4().hex[:6]}",
            workspace_id=ws_id,
            claim_a_id="c1",
            claim_b_id="c2",
            claim_a_text="Claim A text",
            claim_b_text="Claim B text",
            source_a="Paper A",
            source_b="Paper B",
            conflict_explanation="Opposing conclusions under different benchmarks",
            severity="conditional_discrepancy",
            status="detected",
        )
        # 3. Add memory
        mem = ResearchMemory(
            id=f"mem-fb-{uuid.uuid4().hex[:6]}",
            workspace_id=ws_id,
            experiment_id="exp-sample-01",
            experiment_name="Historical Run 1",
            outcome="failure",
            error_pattern="ValueError: NaN in lag feature",
            solution_summary="Fill NaN with median before split",
            tags=["nan", "data-cleaning"],
        )
        # 4. Add recommendation
        rec = ExperimentRecommendation(
            id=f"rec-fb-{uuid.uuid4().hex[:6]}",
            workspace_id=ws_id,
            source_experiment_id="exp-sample-01",
            title="Next Step: Expand Lookback to 48 Hours",
            recommendation_type="feature_expansion",
            research_question="Does 48h lag reduce transition errors?",
            motivating_result="Weekend boundary spikes",
            what_will_change="Add lags 25 to 48",
            what_will_remain_fixed="Ridge baseline",
            expected_value="3-5% error reduction",
            estimated_resources="0.8s CPU",
            proposed_configuration={"max_lag": 48},
            status="proposed",
        )
        # 5. Add agent task
        task = AgentTask(
            id=f"task-fb-{uuid.uuid4().hex[:6]}",
            workspace_id=ws_id,
            agent_name="Experiment Engineer",
            task_description="Synthesized ablation design",
            status="approved",
            task_input={"target": "demand"},
            proposed_action={"action_type": "create_node"},
            evidence_explanation="Directly targets research question",
            confidence_score=0.95,
            confidence_explanation="Supported by empirical metrics",
        )
        db.add_all([n, conf, mem, rec, task])
        db.commit()

        # Export bundle
        bundle_res = client.get(f"/api/v1/workspaces/{ws_id}/share/bundle")
        assert bundle_res.status_code == 200
        bundle = bundle_res.json()
        assert len(bundle["evidence_conflicts"]) >= 1
        assert len(bundle["research_memories"]) >= 1
        assert len(bundle["recommendations"]) >= 1
        assert len(bundle["agent_tasks"]) >= 1

        # Import bundle
        import_res = client.post("/api/v1/workspaces/import", json=bundle)
        assert import_res.status_code == 201
        import_data = import_res.json()
        imported_ws_id = import_data["workspace_id"]
        counts = import_data["imported_counts"]
        assert counts["conflicts"] >= 1
        assert counts["memories"] >= 1
        assert counts["recommendations"] >= 1
        assert counts["tasks"] >= 1

        # Verify database entities in imported workspace
        db_conflicts = db.query(EvidenceConflict).filter(EvidenceConflict.workspace_id == imported_ws_id).all()
        assert len(db_conflicts) >= 1
        assert db_conflicts[0].severity == "conditional_discrepancy"

        db_memories = db.query(ResearchMemory).filter(ResearchMemory.workspace_id == imported_ws_id).all()
        assert len(db_memories) >= 1
        assert "median" in db_memories[0].solution_summary

        db_recs = db.query(ExperimentRecommendation).filter(ExperimentRecommendation.workspace_id == imported_ws_id).all()
        assert len(db_recs) >= 1
        assert "48 Hours" in db_recs[0].title

        db_tasks = db.query(AgentTask).filter(AgentTask.workspace_id == imported_ws_id).all()
        assert len(db_tasks) >= 1
        assert db_tasks[0].agent_name == "Experiment Engineer"
    finally:
        db.query(Workspace).filter(Workspace.id == ws_id).delete()
        if imported_ws_id:
            db.query(Workspace).filter(Workspace.id == imported_ws_id).delete()
        db.commit()
        db.close()


def test_share_token_persistence_across_cache_reload_regression():
    """Regression test: verify share token access persists even when in-memory registry is cleared."""
    db = SessionLocal()
    ws_id = f"ws-tokenpersist-{uuid.uuid4().hex[:8]}"
    try:
        ws = Workspace(id=ws_id, name="Share Token Persistence Lab")
        db.add(ws)
        db.commit()

        # Create share link
        share_res = client.post(f"/api/v1/workspaces/{ws_id}/share/link", headers={"Authorization": "Bearer share-test-owner"})
        assert share_res.status_code == 200
        share_token = share_res.json()["share_token"]

        # Simulate process reboot / memory cache flush
        _SHARE_REGISTRY.clear()

        # Access shared workspace: should reload from disk and succeed
        view_res = client.get(f"/api/v1/workspaces/shared/{share_token}")
        assert view_res.status_code == 200
        view_data = view_res.json()
        assert view_data["mode"] == "read_only"
        assert view_data["workspace"]["name"] == "Share Token Persistence Lab"
    finally:
        db.query(Workspace).filter(Workspace.id == ws_id).delete()
        db.commit()
        db.close()


@pytest.fixture(autouse=True)
def share_owner_environment(monkeypatch):
    monkeypatch.setenv("RESEARCHOS_OWNER_TOKEN", "share-test-owner")
