import uuid
from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)


def test_fact_extraction_preview_apply_and_deduplication():
    ws_id = client.post(
        "/api/v1/workspaces",
        json={"name": "Fact Extraction Test", "domain": "General"},
    ).json()["id"]

    doc_id = client.post(
        f"/api/v1/workspaces/{ws_id}/graph/nodes",
        json={
            "id": f"node-doc-{uuid.uuid4().hex[:6]}",
            "node_type": "paper",
            "title": "BASCH SPORTS TECHNOLOGIES PRIVATE LIMITED",
            "summary": "Company incorporated in 2024 under Companies Act. Quarterly revenue reached 12.5M INR. GST registration is active in Karnataka.",
            "node_metadata": {"document_category": "business_document"},
        },
    ).json()["id"]

    # 1. Preview (apply=False)
    prev = client.post(f"/api/v1/workspaces/{ws_id}/papers/{doc_id}/extract-facts", json={"apply": False})
    assert prev.status_code == 200
    facts = prev.json()["proposed_facts"]
    assert len(facts) >= 2
    assert all(f["already_exists"] is False for f in facts)

    # 2. Apply selected facts
    app1 = client.post(
        f"/api/v1/workspaces/{ws_id}/papers/{doc_id}/extract-facts",
        json={"apply": True, "selected_facts": facts},
    )
    assert app1.status_code == 200
    assert app1.json()["created_count"] == len(facts)

    # 3. Repeated apply 10 times must create 0 duplicates and reuse existing nodes
    for _ in range(10):
        app_rep = client.post(
            f"/api/v1/workspaces/{ws_id}/papers/{doc_id}/extract-facts",
            json={"apply": True, "selected_facts": facts},
        )
        assert app_rep.status_code == 200
        assert app_rep.json()["created_count"] == 0
        assert app_rep.json()["reused_count"] == len(facts)
        assert app_rep.json()["message"] == "All available facts have already been extracted."
