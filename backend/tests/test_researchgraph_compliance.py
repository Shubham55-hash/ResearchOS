from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)


def test_reproduce_whatif_recover_duplicate_and_html_report():
    # 1. Create workspace
    ws_res = client.post("/api/v1/workspaces", json={"name": "Compliance Test WS", "domain": "ML"})
    assert ws_res.status_code == 201
    ws_id = ws_res.json()["id"]

    # 2. Propose reproduction
    repro_res = client.post(
        f"/api/v1/workspaces/{ws_id}/experiments/reproduce",
        json={"paper_id": "paper-demo-1", "model_override": "Ridge"},
    )
    assert repro_res.status_code == 200
    repro_data = repro_res.json()
    assert repro_data["plan"]["fidelity_label"] == "method_demonstration"
    run_id = repro_data["run"]["id"]

    # 3. Propose What-If variation
    whatif_res = client.post(
        f"/api/v1/workspaces/{ws_id}/experiments/{run_id}/what-if",
        json={"question": "What if we use RandomForest and 0.7 split?"},
    )
    assert whatif_res.status_code == 200
    whatif_data = whatif_res.json()
    assert whatif_data["proposed_config"]["enhanced_model"] == "RandomForest"
    assert whatif_data["proposed_config"]["train_split_ratio"] == 0.7
    assert whatif_data["run"]["id"] != run_id

    # 4. Duplicate workspace
    dup_res = client.post(f"/api/v1/workspaces/{ws_id}/duplicate")
    assert dup_res.status_code == 201
    assert "(Copy)" in dup_res.json()["name"]

    # 5. Export HTML report
    html_res = client.get(f"/api/v1/workspaces/{ws_id}/export/report.html")
    assert html_res.status_code == 200
    assert "Compliance Test WS" in html_res.text
    assert "<!doctype html>" in html_res.text.lower()
