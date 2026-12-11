import os
import csv
import pytest
from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)

TEST_DATASET_PATH = "experiments/datasets/test_sample_demand.csv"


@pytest.fixture(scope="module", autouse=True)
def setup_test_dataset():
    """Create a lightweight 80-row dataset for quick sub-second automated test execution."""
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


def test_experiment_proposal_approval_and_execution_lifecycle():
    # 1. Setup workspace
    ws_res = client.post("/api/v1/workspaces", json={"name": "Experiment Execution Suite"})
    assert ws_res.status_code == 201
    ws_id = ws_res.json()["id"]
    from app.database import SessionLocal
    from app.services.dataset_service import DatasetService
    with SessionLocal() as db:
        DatasetService.register_dataset_from_path(workspace_id=ws_id, name='Test demand', file_path=os.path.abspath(TEST_DATASET_PATH), db=db)

    # 2. Propose experiment
    propose_payload = {
        "name": "Quick CPU Test: Autoregressive Baseline vs Gradient Boosting",
        "template_type": "electricity_forecasting_comparison",
        "configuration": {
            "dataset_path": TEST_DATASET_PATH,
            "test_size": 0.25,
            "n_estimators": 15,
            "max_depth": 3,
            "random_state": 42,
        }
    }
    prop_res = client.post(f"/api/v1/workspaces/{ws_id}/experiments/propose", json=propose_payload)
    assert prop_res.status_code == 201
    run = prop_res.json()
    run_id = run["id"]
    assert run["status"] == "proposed"
    second = client.post(f"/api/v1/workspaces/{ws_id}/experiments/propose", json={
        **propose_payload, "name": "Second run",
    })
    assert second.status_code == 201

    # 3. Enforce Approval: Attempting to run unapproved experiment MUST fail
    run_attempt = client.post(f"/api/v1/workspaces/{ws_id}/experiments/{run_id}/run")
    assert run_attempt.status_code == 400
    assert "approved" in run_attempt.json()["detail"].lower()

    # 4. Approve experiment
    app_res = client.post(f"/api/v1/workspaces/{ws_id}/experiments/{run_id}/approve")
    assert app_res.status_code == 200
    assert app_res.json()["status"] == "approved"

    # 5. Execute experiment on CPU runner
    exec_res = client.post(f"/api/v1/workspaces/{ws_id}/experiments/{run_id}/run")
    assert exec_res.status_code == 200
    completed = exec_res.json()
    assert completed["status"] == "completed"
    assert completed["runtime_seconds"] > 0
    assert len(completed["logs"]) > 50

    # 6. Verify real calculated metrics
    metrics = completed["metrics"]
    assert "baseline_mae_mw" in metrics
    assert "enhanced_mae_mw" in metrics
    assert "mae_improvement_pct" in metrics
    assert "baseline_rmse_mw" in metrics
    assert "enhanced_rmse_mw" in metrics
    assert "enhanced_r2" in metrics
    assert metrics["train_samples"] > 0
    assert metrics["test_samples"] > 0

    # 7. Verify Predictions Summary
    preds = completed["predictions_summary"]
    assert len(preds) > 0
    assert "actual" in preds[0]
    assert "baseline" in preds[0]
    assert "enhanced" in preds[0]

    # 8. Verify Result Node materialized on Canvas
    graph_res = client.get(f"/api/v1/workspaces/{ws_id}/graph")
    assert graph_res.status_code == 200
    graph = graph_res.json()
    result_node = next(n for n in graph["nodes"] if n["node_type"] == "result")
    assert "Result:" in result_node["title"]
    assert "MAE" in result_node["summary"]
    run_nodes = {n["node_metadata"]["run_id"]: n for n in graph["nodes"] if n["node_type"] == "experiment"}
    assert run_nodes[run_id]["status"] == "completed"
    assert run_nodes[second.json()["id"]]["status"] == "proposed"
    assert any(
        edge["source"] == run_nodes[run_id]["id"] and edge["target"] == result_node["id"]
        for edge in graph["edges"]
    )
    assert client.get(f"/api/v1/workspaces/{ws_id}").json()["experiments_count"] == 2

    # 9. Verify Logs streaming endpoint
    logs_res = client.get(f"/api/v1/workspaces/{ws_id}/experiments/{run_id}/logs")
    assert logs_res.status_code == 200
    assert logs_res.json()["status"] == "completed"
    assert len(logs_res.json()["logs"]) > 0

    # Clean up workspace
    client.delete(f"/api/v1/workspaces/{ws_id}")
