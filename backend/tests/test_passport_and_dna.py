import os
import csv
import uuid
import pytest
from fastapi.testclient import TestClient
from app.main import app
from app.database import SessionLocal
from app.models.workspace import Workspace
from app.models.canvas import CanvasNode, CanvasEdge
from app.models.experiment import ExperimentRun
from app.services.experiment_runner import LocalExperimentRunner
from app.services.snapshot_service import SnapshotService
from app.services.lineage_service import LineageService

client = TestClient(app)

TEST_DATASET_PATH = "experiments/datasets/test_passport_demand.csv"


@pytest.fixture(scope="module", autouse=True)
def setup_passport_dataset():
    os.makedirs("experiments/datasets", exist_ok=True)
    with open(TEST_DATASET_PATH, "w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(["timestamp", "demand_mw", "temperature_c", "hour_of_day", "day_of_week", "is_weekend"])
        for i in range(80):
            hr = i % 24
            dow = (i // 24) % 7
            is_wk = 1 if dow >= 5 else 0
            temp = 18.0 + (hr - 12) * 0.5
            demand = 2800.0 + (hr * 25.0) - (is_wk * 150.0)
            writer.writerow([f"2025-01-01T{hr:02d}:00:00", demand, temp, hr, dow, is_wk])
    yield
    if os.path.exists(TEST_DATASET_PATH):
        try:
            os.remove(TEST_DATASET_PATH)
        except OSError:
            pass


def test_experiment_passport_generation():
    """Test that experiment execution automatically produces a complete, deterministic passport."""
    db = SessionLocal()
    ws_id = f"ws-passport-{uuid.uuid4().hex[:8]}"
    run_id = f"run-passport-{uuid.uuid4().hex[:8]}"
    try:
        ws = Workspace(id=ws_id, name="Passport Workspace")
        db.add(ws)
        db.commit()

        from app.services.dataset_service import DatasetService
        DatasetService.register_dataset_from_path(workspace_id=ws_id, name='Passport test demand', file_path=os.path.abspath(TEST_DATASET_PATH), db=db)

        run = ExperimentRun(
            id=run_id,
            workspace_id=ws.id,
            name="Passport Verification Benchmark",
            template_type="time_series_forecasting",
            status="approved",
            configuration={
                "dataset_path": TEST_DATASET_PATH,
                "model_type": "hist_gradient_boosting",
                "test_size": 0.2,
                "n_estimators": 10,
                "random_state": 42,
            },
        )
        db.add(run)
        db.commit()

        # Execute
        executed = LocalExperimentRunner.run_experiment(run, db)
        assert executed.status == "completed", f"Execution failed: {executed.error_message}"
        assert executed.passport is not None

        passport = executed.passport
        assert "dataset_source" in passport
        assert "dataset_version" in passport
        assert "dataset_row_count" in passport
        assert passport["dataset_row_count"] == 80
        assert "configuration_hash" in passport
        assert "environment" in passport
        assert "os" in passport["environment"]
        assert "python_version" in passport["environment"]
        assert "sklearn_version" in passport["environment"]
        assert "parameters" in passport
        assert passport["random_seed"] == 42
        assert passport["reproduction_status"] == "reproducible_cpu_deterministic"
        assert "metrics" in passport
        assert "enhanced_mae_mw" in passport["metrics"]
        assert "logs" in passport
        assert passport["runtime_seconds"] > 0
    finally:
        db.query(Workspace).filter(Workspace.id == ws_id).delete()
        db.commit()
        db.close()


def test_research_dna_lineage_and_auto_connect():
    """Test Research DNA lineage stage extraction and automatic graph connection."""
    db = SessionLocal()
    ws_id = f"ws-dna-{uuid.uuid4().hex[:8]}"
    try:
        ws = Workspace(id=ws_id, name="DNA Workspace")
        db.add(ws)

        # 1. Question
        q_node = CanvasNode(
            id=f"node-q-{uuid.uuid4().hex[:6]}",
            workspace_id=ws.id,
            node_type="question",
            title="Can short-term load forecast error be halved?",
            summary="Investigating whether lag features reduce MAE.",
            position_x=100.0,
            position_y=100.0,
        )
        # 2. Evidence (Paper)
        ev_node = CanvasNode(
            id=f"node-p-{uuid.uuid4().hex[:6]}",
            workspace_id=ws.id,
            node_type="paper",
            title="Electricity Forecasting Advances 2024",
            summary="Empirical benchmarks across regional grids.",
            position_x=300.0,
            position_y=100.0,
        )
        # 3. Hypothesis
        hyp_node = CanvasNode(
            id=f"node-h-{uuid.uuid4().hex[:6]}",
            workspace_id=ws.id,
            node_type="hypothesis",
            title="HistGBDT + Lags outperforms linear baseline by >30%",
            summary="Autoregressive lags capture diurnal cycles.",
            position_x=500.0,
            position_y=100.0,
        )
        # 4. Experiment
        exp_node = CanvasNode(
            id=f"node-e-{uuid.uuid4().hex[:6]}",
            workspace_id=ws.id,
            node_type="experiment",
            title="CPU Benchmark: Baseline vs GBDT",
            summary="Local Scikit-learn execution.",
            position_x=700.0,
            position_y=100.0,
        )
        # 5. Result
        res_node = CanvasNode(
            id=f"node-r-{uuid.uuid4().hex[:6]}",
            workspace_id=ws.id,
            node_type="result",
            title="Result: 58.8% Error Reduction",
            summary="Enhanced MAE: 38.97 MW vs Baseline 94.76 MW.",
            position_x=900.0,
            position_y=100.0,
        )

        db.add_all([q_node, ev_node, hyp_node, exp_node, res_node])
        db.commit()

        # Query initial lineage without connecting edges
        lineage = LineageService.get_lineage(ws.id, db)
        assert len(lineage.chain) == 6
        # 5 out of 6 stages are populated
        assert lineage.completeness_score == 0.83
        assert lineage.missing_stages == ["next_direction"]

        # Auto-connect sequential lineage stages
        connect_res = LineageService.auto_connect_lineage(ws.id, db)
        assert connect_res["created_edges_count"] == 4  # q->ev, ev->hyp, hyp->exp, exp->res

        # Check edges in database
        edges = db.query(CanvasEdge).filter(CanvasEdge.workspace_id == ws.id).all()
        assert len(edges) == 4
        edge_pairs = {(e.source, e.target) for e in edges}
        assert (q_node.id, ev_node.id) in edge_pairs
        assert (ev_node.id, hyp_node.id) in edge_pairs
        assert (hyp_node.id, exp_node.id) in edge_pairs
        assert (exp_node.id, res_node.id) in edge_pairs
    finally:
        db.query(Workspace).filter(Workspace.id == ws_id).delete()
        db.commit()
        db.close()


def test_snapshots_chronology_and_safe_restoration():
    """Test saving immutable snapshots, chronological retrieval, and restoration safeguards."""
    db = SessionLocal()
    ws_id = f"ws-snap-{uuid.uuid4().hex[:8]}"
    try:
        ws = Workspace(id=ws_id, name="Snapshot Workspace")
        db.add(ws)
        db.commit()

        # Step 1: Initial state with 1 node
        n1_id = f"node-s1-{uuid.uuid4().hex[:6]}"
        n1 = CanvasNode(
            id=n1_id,
            workspace_id=ws.id,
            node_type="question",
            title="Initial Question",
            position_x=100.0,
            position_y=100.0,
        )
        db.add(n1)
        db.commit()

        snap1 = SnapshotService.capture_snapshot(
            workspace_id=ws.id,
            event_type="question_created",
            title="Initial Question Formulated",
            description="First stage of research inquiry.",
            db=db,
        )
        assert snap1.node_count == 1
        assert snap1.edge_count == 0

        # Step 2: Add second node & edge
        n2_id = f"node-s2-{uuid.uuid4().hex[:6]}"
        n2 = CanvasNode(
            id=n2_id,
            workspace_id=ws.id,
            node_type="paper",
            title="Literature Anchor",
            position_x=300.0,
            position_y=100.0,
        )
        e1 = CanvasEdge(
            id=f"edge-s-{uuid.uuid4().hex[:6]}",
            workspace_id=ws.id,
            source=n1_id,
            target=n2_id,
            label="motivates",
        )
        db.add_all([n2, e1])
        db.commit()

        snap2 = SnapshotService.capture_snapshot(
            workspace_id=ws.id,
            event_type="paper_added",
            title="Paper Ingested",
            description="Connected literature to question.",
            db=db,
        )
        assert snap2.node_count == 2
        assert snap2.edge_count == 1

        # Check chronological list
        snaps = SnapshotService.list_snapshots(ws.id, db)
        assert len(snaps) == 2
        assert snaps[0].id == snap1.id
        assert snaps[1].id == snap2.id

        # Restore to snap1 explicitly
        restored = SnapshotService.restore_snapshot(ws.id, snap1.id, db)
        assert restored is not None

        # Check that live nodes in database now match snap1 (1 node, 0 edges)
        current_nodes = db.query(CanvasNode).filter(CanvasNode.workspace_id == ws.id).all()
        current_edges = db.query(CanvasEdge).filter(CanvasEdge.workspace_id == ws.id).all()
        assert len(current_nodes) == 1
        assert current_nodes[0].id == n1_id
        assert len(current_edges) == 0
    finally:
        db.query(Workspace).filter(Workspace.id == ws_id).delete()
        db.commit()
        db.close()


def test_api_snapshots_and_passport_endpoints():
    """Test REST API endpoints for snapshots, lineage, and experiment passport."""
    db = SessionLocal()
    ws_id = f"ws-api-{uuid.uuid4().hex[:8]}"
    run_id = f"run-api-{uuid.uuid4().hex[:8]}"
    try:
        ws = Workspace(id=ws_id, name="API Test Workspace")
        db.add(ws)

        run = ExperimentRun(
            id=run_id,
            workspace_id=ws.id,
            name="API Passport Benchmark",
            template_type="time_series_forecasting",
            status="completed",
            configuration={"dataset_path": "experiments/datasets/electricity_demand.csv"},
            metrics={"enhanced_mae_mw": 38.97, "mae_improvement_pct": 58.87},
            passport={
                "reproduction_status": "reproducible_cpu_deterministic",
                "random_seed": 42,
                "configuration_hash": "c0ffee1234567890",
                "environment": {"python_version": "3.13.0"},
            },
            runtime_seconds=0.29,
            logs="Step 1... Step 6... Success",
        )
        db.add(run)
        db.commit()

        # 1. GET Passport
        res = client.get(f"/api/v1/workspaces/{ws.id}/experiments/{run.id}/passport")
        assert res.status_code == 200
        p_data = res.json()
        assert p_data["id"] == run.id
        assert p_data["passport"]["reproduction_status"] == "reproducible_cpu_deterministic"
        assert p_data["passport"]["random_seed"] == 42

        # 2. GET Snapshots (should auto-create baseline if none exist)
        snap_res = client.get(f"/api/v1/workspaces/{ws.id}/snapshots")
        assert snap_res.status_code == 200
        snaps = snap_res.json()
        assert len(snaps) >= 1
        assert snaps[0]["event_type"] == "checkpoint"

        # 3. POST Manual Snapshot
        post_res = client.post(
            f"/api/v1/workspaces/{ws.id}/snapshots",
            json={
                "event_type": "checkpoint",
                "title": "Manual Milestone",
                "description": "Researcher checkpoint before ablation study.",
            },
        )
        assert post_res.status_code == 201
        created_snap = post_res.json()
        assert created_snap["title"] == "Manual Milestone"

        # 4. GET Research DNA Lineage
        lineage_res = client.get(f"/api/v1/workspaces/{ws.id}/lineage")
        assert lineage_res.status_code == 200
        lineage = lineage_res.json()
        assert "chain" in lineage
        assert len(lineage["chain"]) == 6
        assert "completeness_score" in lineage
    finally:
        db.query(Workspace).filter(Workspace.id == ws_id).delete()
        db.commit()
        db.close()


def test_proposal_node_passport_and_node_lookup_regression():
    """Regression test: querying passport on an agent proposal or canvas node id must not 404."""
    from app.models.agent_task import AgentTask
    db = SessionLocal()
    ws_id = f"ws-reg-{uuid.uuid4().hex[:8]}"
    task_id = f"task-{uuid.uuid4().hex[:8]}"
    run_id = f"exp-{uuid.uuid4().hex[:8]}"
    node_id = f"node-exp-{uuid.uuid4().hex[:8]}"

    try:
        ws = Workspace(id=ws_id, name="Regression Workspace")
        db.add(ws)

        # 1. Create an agent task proposal for an experiment
        task = AgentTask(
            id=task_id,
            workspace_id=ws_id,
            agent_name="Experiment Engineer Agent",
            task_description="Design GBDT benchmark",
            status="proposed",
            task_input={"trigger": "manual"},
            proposed_action={
                "type": "create_node",
                "proposal_summary": "Propose experiment node",
                "node_data": {
                    "node_type": "experiment",
                    "title": "Proposed GBDT Benchmark",
                    "summary": "GBDT vs baseline",
                },
            },
            evidence_explanation="Test explanation",
            confidence_score=0.92,
            confidence_explanation="High confidence",
            is_simulated=True,
        )
        db.add(task)

        # 2. Create an executed experiment run with a canvas node linking to it
        run = ExperimentRun(
            id=run_id,
            workspace_id=ws_id,
            name="Executed Test Run",
            template_type="time_series_forecasting",
            status="completed",
            configuration={},
            metrics={"mae": 15.2},
            runtime_seconds=1.2,
            logs="Execution done.",
            predictions_summary=[],
        )
        run.passport = {
            "reproduction_status": "reproducible_cpu_deterministic",
            "random_seed": 42,
            "dataset_source": "electricity_demand",
            "dataset_version": "testhash123",
            "metrics": {"enhanced_mae_mw": 15.2},
        }
        db.add(run)

        node = CanvasNode(
            id=node_id,
            workspace_id=ws_id,
            node_type="experiment",
            title="Executed Test Run Node",
            summary="Canvas card for executed run",
            status="completed",
            source="Experiment Runner",
            position_x=100.0,
            position_y=100.0,
            node_metadata={"run_id": run_id},
        )
        db.add(node)
        db.commit()

        # Check 1: Query passport using proposal task id prefix `proposal-task-...` -> 200 OK, status="proposed"
        res_prop = client.get(f"/api/v1/workspaces/{ws_id}/experiments/proposal-{task_id}/passport")
        assert res_prop.status_code == 200
        prop_data = res_prop.json()
        assert prop_data["status"] == "proposed"
        assert prop_data["passport"] == {}

        # Check 2: Query passport using direct task id `task-...` -> 200 OK, status="proposed"
        res_task = client.get(f"/api/v1/workspaces/{ws_id}/experiments/{task_id}/passport")
        assert res_task.status_code == 200
        assert res_task.json()["status"] == "proposed"

        # Check 3: Query passport using canvas node ID `node-exp-...` -> resolves via metadata['run_id'] -> 200 OK
        res_node = client.get(f"/api/v1/workspaces/{ws_id}/experiments/{node_id}/passport")
        assert res_node.status_code == 200
        node_passport = res_node.json()
        assert node_passport["id"] == run_id
        assert node_passport["status"] == "completed"
        assert node_passport["passport"]["reproduction_status"] == "reproducible_cpu_deterministic"

    finally:
        db.query(Workspace).filter(Workspace.id == ws_id).delete()
        db.commit()
        db.close()
