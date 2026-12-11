import pytest
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_search_filters_11_section_exports_db_share_and_mobile_summary():
    ws_id = client.post(
        "/api/v1/workspaces",
        json={
            "name": "Batch 6 Utilities WS",
            "domain": "Energy ML",
            "description": "Investigate solar + grid demand forecasting with full provenance export.",
        },
    ).json()["id"]

    try:
        # 1. Search across extracted_text + node_type + topic_id filters
        paper = client.post(
            f"/api/v1/workspaces/{ws_id}/graph/nodes",
            json={
                "node_type": "paper",
                "title": "Substation Load Modeling",
                "summary": "Overview of distribution feeders.",
                "node_metadata": {
                    "extracted_text": "Detailed appendix mentions transformer_overload_threshold under heatwave conditions."
                },
            },
        ).json()
        other = client.post(
            f"/api/v1/workspaces/{ws_id}/graph/nodes",
            json={
                "node_type": "note",
                "title": "Unrelated Note",
                "summary": "transformer_overload_threshold note outside topic",
            },
        ).json()
        topic = client.post(
            f"/api/v1/workspaces/{ws_id}/graph/nodes",
            json={"node_type": "topic", "title": "Grid Resilience", "summary": "Thermal stress studies"},
        ).json()
        client.post(
            f"/api/v1/workspaces/{ws_id}/graph/edges",
            json={"source": topic["id"], "target": paper["id"], "label": "contains"},
        )

        full_hits = client.get(
            f"/api/v1/workspaces/{ws_id}/organization/search",
            params={"q": "transformer_overload_threshold"},
        ).json()
        assert len(full_hits) == 2

        filtered_hits = client.get(
            f"/api/v1/workspaces/{ws_id}/organization/search",
            params={"q": "transformer_overload_threshold", "node_type": "paper", "topic_id": topic["id"]},
        ).json()
        assert len(filtered_hits) == 1
        assert filtered_hits[0]["node_id"] == paper["id"]
        assert other["id"] not in {h["node_id"] for h in filtered_hits}

        # 2. Seed experiment + pending task for exports & mobile summary
        exp = client.post(
            f"/api/v1/workspaces/{ws_id}/experiments/propose",
            json={
                "name": "Load Forecast Benchmark",
                "template_type": "electricity_forecasting_comparison",
                "configuration": {"model_type": "lightgbm", "n_estimators": 15},
            },
        ).json()
        client.post(
            f"/api/v1/workspaces/{ws_id}/agents/tasks",
            json={"agent_name": "Reviewer Agent", "task_description": "Audit provenance of Substation Load Modeling"},
        )

        # 3. Verify 11-section exports (Markdown, JSON, HTML)
        md_res = client.get(f"/api/v1/workspaces/{ws_id}/export/synthesis")
        assert md_res.status_code == 200
        for heading in ("## 01. Research Objective", "## 06. Experiment Results", "## 07. Experiment Passports", "## 11. References"):
            assert heading in md_res.text

        json_res = client.get(f"/api/v1/workspaces/{ws_id}/export/report.json")
        assert json_res.status_code == 200
        jdata = json_res.json()
        assert len(jdata["sections"]) == 11
        assert "01_research_objective" in jdata["sections"]
        assert "11_references" in jdata["sections"]

        html_res = client.get(f"/api/v1/workspaces/{ws_id}/export/report.html")
        assert html_res.status_code == 200
        assert "01. Research Objective" in html_res.text
        assert "11. References" in html_res.text

        # 4. DB-backed Share link, no unshared workspace_id bypass, and revocation
        assert client.get(f"/api/v1/workspaces/shared/{ws_id}").status_code == 404

        share = client.post(f"/api/v1/workspaces/{ws_id}/share/link", headers={"Authorization": "Bearer share-test-owner"}).json()
        token = share["share_token"]
        assert client.get(f"/api/v1/workspaces/shared/{token}").status_code == 200

        links = client.get(f"/api/v1/workspaces/{ws_id}/share/links", headers={"Authorization": "Bearer share-test-owner"}).json()
        assert any(l["share_token"] == token and not l["revoked"] for l in links)

        rev = client.post(f"/api/v1/workspaces/{ws_id}/share/links/{token}/revoke", headers={"Authorization": "Bearer share-test-owner"})
        assert rev.status_code == 200
        assert client.get(f"/api/v1/workspaces/shared/{token}").status_code == 403

        # 5. Mobile research monitoring summary
        mob = client.get(f"/api/v1/workspaces/{ws_id}/mobile-summary")
        assert mob.status_code == 200, mob.text
        mdata = mob.json()
        assert mdata["workspace"]["id"] == ws_id
        assert len(mdata["active_experiments"]) >= 1
        kinds = {p["kind"] for p in mdata["pending_approvals"]}
        assert "experiment" in kinds and "agent_task" in kinds
        assert len(mdata["recent_activity"]) >= 1
        assert exp["id"] in {e["id"] for e in mdata["active_experiments"]}
    finally:
        client.delete(f"/api/v1/workspaces/{ws_id}")


@pytest.fixture(autouse=True)
def share_owner_environment(monkeypatch):
    monkeypatch.setenv("RESEARCHOS_OWNER_TOKEN", "share-test-owner")
