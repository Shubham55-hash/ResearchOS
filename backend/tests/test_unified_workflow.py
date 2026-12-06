import uuid
from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)


def test_unified_research_workflow_end_to_end():
    ws_id = client.post(
        "/api/v1/workspaces",
        json={"name": "Unified Workflow WS", "domain": "ML", "description": "Electricity demand forecasting"},
    ).json()["id"]

    # 1. Empty workspace recommends import_document
    wf0 = client.get(f"/api/v1/workspaces/{ws_id}/workflow").json()
    assert wf0["next_action"]["key"] == "import_document"
    assert wf0["stages"]["collect"] is False

    # 2. Add paper -> recommends analyze_document
    p_id = client.post(
        f"/api/v1/workspaces/{ws_id}/graph/nodes",
        json={
            "id": f"node-p-{uuid.uuid4().hex[:6]}",
            "node_type": "paper",
            "title": "Electricity Demand Forecasting with GBDT",
            "summary": "Abstract: Gradient boosting improves electricity demand forecasting accuracy.",
        },
    ).json()["id"]
    wf1 = client.get(f"/api/v1/workspaces/{ws_id}/workflow").json()
    assert wf1["stages"]["collect"] is True
    assert wf1["stages"]["understand"] is False
    assert wf1["next_action"]["key"] == "analyze_document"

    # 3. Analyze paper -> understand becomes True, recommends generate_hypothesis
    assert client.post(f"/api/v1/workspaces/{ws_id}/papers/{p_id}/analyze").status_code == 200
    wf2 = client.get(f"/api/v1/workspaces/{ws_id}/workflow").json()
    assert wf2["stages"]["understand"] is True
    assert wf2["next_action"]["key"] == "generate_hypothesis"

    # 4. Add hypothesis -> hypothesize becomes True, recommends design_experiment
    client.post(
        f"/api/v1/workspaces/{ws_id}/graph/nodes",
        json={
            "id": f"node-h-{uuid.uuid4().hex[:6]}",
            "node_type": "hypothesis",
            "title": "GBDT outperforms Ridge on electricity demand",
            "summary": "Hypothesis on lag + calendar features.",
        },
    )
    wf3 = client.get(f"/api/v1/workspaces/{ws_id}/workflow").json()
    assert wf3["stages"]["hypothesize"] is True
    assert wf3["next_action"]["key"] == "design_experiment"

    # 5. Propose, approve, and run CPU experiment -> experiment & evaluate become True
    run_id = client.post(
        f"/api/v1/workspaces/{ws_id}/experiments/propose",
        json={"name": "GBDT vs Ridge", "template_type": "time_series_forecasting", "configuration": {"enhanced_model": "HistGradientBoosting"}},
    ).json()["id"]
    assert client.post(f"/api/v1/workspaces/{ws_id}/experiments/{run_id}/approve").status_code == 200
    assert client.post(f"/api/v1/workspaces/{ws_id}/experiments/{run_id}/run").status_code == 200

    wf4 = client.get(f"/api/v1/workspaces/{ws_id}/workflow").json()
    assert wf4["stages"]["experiment"] is True
    assert wf4["stages"]["evaluate"] is True
    assert wf4["next_action"]["key"] == "understand_results"


def test_unrelated_company_document_workflow():
    ws_id = client.post(
        "/api/v1/workspaces",
        json={"name": "Company Doc WS", "domain": "General"},
    ).json()["id"]

    b_id = client.post(
        f"/api/v1/workspaces/{ws_id}/graph/nodes",
        json={
            "id": f"node-b-{uuid.uuid4().hex[:6]}",
            "node_type": "paper",
            "title": "BASCH SPORTS TECHNOLOGIES PRIVATE LIMITED",
            "summary": "Company incorporation, balance sheet, and GST tax filing.",
        },
    ).json()["id"]
    assert client.post(f"/api/v1/workspaces/{ws_id}/papers/{b_id}/analyze").status_code == 200

    wf = client.get(f"/api/v1/workspaces/{ws_id}/workflow").json()
    assert wf["next_action"]["key"] == "keep_as_reference"
    assert wf["stages"]["hypothesize"] is False
    assert wf["stages"]["experiment"] is False
