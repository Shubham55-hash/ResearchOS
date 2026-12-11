import uuid
from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)


def test_document_reader_and_grounded_qa():
    ws_id = client.post(
        "/api/v1/workspaces",
        json={"name": "Reader QA Test", "domain": "ML"},
    ).json()["id"]

    doc_id = client.post(
        f"/api/v1/workspaces/{ws_id}/graph/nodes",
        json={
            "id": f"node-read-{uuid.uuid4().hex[:6]}",
            "node_type": "paper",
            "title": "Grid Load Forecasting",
            "summary": "HistGradientBoosting reduced MAE to 38.97 MW on hourly electricity demand. Weather features improved peak-hour accuracy.",
        },
    ).json()["id"]

    # 1. Read document pages
    read_res = client.get(f"/api/v1/workspaces/{ws_id}/papers/{doc_id}/read")
    assert read_res.status_code == 200
    assert read_res.json()["page_count"] >= 1

    # 2. Supported question
    ask_ok = client.post(
        f"/api/v1/workspaces/{ws_id}/papers/{doc_id}/ask",
        json={"question": "What reduced MAE on hourly electricity demand?"},
    )
    assert ask_ok.status_code == 200
    assert ask_ok.json()["supported"] is True
    assert "38.97" in ask_ok.json()["answer"]

    # 3. Unsupported question
    ask_no = client.post(
        f"/api/v1/workspaces/{ws_id}/papers/{doc_id}/ask",
        json={"question": "What is the orbital velocity of Mars?"},
    )
    assert ask_no.status_code == 200
    assert ask_no.json()["supported"] is False
    assert "Not supported by the document" in ask_no.json()["answer"]
