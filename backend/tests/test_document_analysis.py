import uuid
from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)


def test_document_analysis_all_cases():
    ws_res = client.post(
        "/api/v1/workspaces",
        json={"name": "Doc Analysis Test", "domain": "ML", "description": "Electricity demand forecasting"},
    )
    assert ws_res.status_code == 201
    ws_id = ws_res.json()["id"]

    # 1. Scientific research paper
    res1 = client.post(
        f"/api/v1/workspaces/{ws_id}/graph/nodes",
        json={
            "id": f"node-doc-1-{uuid.uuid4().hex[:6]}",
            "node_type": "paper",
            "title": "Electricity Demand Forecasting with GBDT",
            "summary": "Abstract: We evaluate gradient boosting on electricity demand forecasting. Our experiments demonstrate a 58% MAE reduction over Ridge baseline.",
        },
    )
    assert res1.status_code in (200, 201), res1.text
    n1 = res1.json()["id"]
    r1 = client.post(f"/api/v1/workspaces/{ws_id}/papers/{n1}/analyze")
    assert r1.status_code == 200
    a1 = r1.json()["analysis"]
    assert a1["document_classification"] == "research_paper"
    assert len(a1["important_findings"]) >= 1
    assert "forecasting" in a1["suggested_tags"] or "electricity" in a1["suggested_tags"]

    # 2. Business / company document (must NOT invent scientific hypotheses/findings)
    n2 = client.post(
        f"/api/v1/workspaces/{ws_id}/graph/nodes",
        json={
            "id": f"node-doc-2-{uuid.uuid4().hex[:6]}",
            "node_type": "paper",
            "title": "BASCH SPORTS TECHNOLOGIES PRIVATE LIMITED",
            "summary": "Company incorporation and quarterly revenue balance sheet for BASCH SPORTS TECHNOLOGIES PRIVATE LIMITED. Tax and GST filing details.",
        },
    ).json()["id"]
    r2 = client.post(f"/api/v1/workspaces/{ws_id}/papers/{n2}/analyze")
    assert r2.status_code == 200
    a2 = r2.json()["analysis"]
    assert a2["document_classification"] == "business_document"
    assert a2["important_findings"] == []

    # 3. Document without abstract
    n3 = client.post(
        f"/api/v1/workspaces/{ws_id}/graph/nodes",
        json={
            "id": f"node-doc-3-{uuid.uuid4().hex[:6]}",
            "node_type": "paper",
            "title": "Internal Engineering Memo",
            "summary": "This memo describes the system architecture and benchmark latency numbers for local CPU execution.",
        },
    ).json()["id"]
    r3 = client.post(f"/api/v1/workspaces/{ws_id}/papers/{n3}/analyze")
    assert r3.status_code == 200
    assert len(r3.json()["analysis"]["summary"]) > 20

    # 4. Empty / unextracted text
    n4 = client.post(
        f"/api/v1/workspaces/{ws_id}/graph/nodes",
        json={
            "id": f"node-doc-4-{uuid.uuid4().hex[:6]}",
            "node_type": "paper",
            "title": "Scanned PDF",
            "summary": "No abstract text detected in document.",
        },
    ).json()["id"]
    r4 = client.post(f"/api/v1/workspaces/{ws_id}/papers/{n4}/analyze")
    assert r4.status_code == 422

    # 5. Missing document node
    r5 = client.post(f"/api/v1/workspaces/{ws_id}/papers/nonexistent-node/analyze")
    assert r5.status_code == 404
