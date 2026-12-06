from fastapi.testclient import TestClient
from app.main import app
import uuid

client = TestClient(app)


def test_unrelated_business_doc_not_connected_and_generic_terms_excluded():
    ws_res = client.post(
        "/api/v1/workspaces",
        json={"name": "Semantic Connectivity Test", "domain": "ML"},
    )
    assert ws_res.status_code == 201
    ws_id = ws_res.json()["id"]

    # Create a business document node
    client.post(
        f"/api/v1/workspaces/{ws_id}/graph/nodes",
        json={
            "id": f"node-biz-{uuid.uuid4().hex[:6]}",
            "node_type": "paper",
            "title": "BASCH SPORTS TECHNOLOGIES PRIVATE LIMITED",
            "summary": "Private limited company incorporation and balance sheet.",
            "node_metadata": {"document_category": "business_document"},
        },
    )

    # Create a scientific hypothesis node
    client.post(
        f"/api/v1/workspaces/{ws_id}/graph/nodes",
        json={
            "id": f"node-hyp-{uuid.uuid4().hex[:6]}",
            "node_type": "hypothesis",
            "title": "Gradient Boosting reduces electricity forecasting MAE",
            "summary": "Hypothesis on time-series forecasting models.",
        },
    )

    org_res = client.post(f"/api/v1/workspaces/{ws_id}/organization/suggestions", json={})
    assert org_res.status_code == 200
    assert org_res.json()["created"] == 0
