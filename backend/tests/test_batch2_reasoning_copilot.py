from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)


def test_gap_identification_hypothesis_generation_and_copilot():
    ws_id = client.post(
        "/api/v1/workspaces",
        json={
            "name": "Batch 2 Reasoning WS",
            "domain": "Energy ML",
            "description": "Investigate whether gradient boosting improves electricity demand forecasting over linear regression.",
        },
    ).json()["id"]

    try:
        # 1. Add scientific paper + evidence
        paper_node = client.post(
            f"/api/v1/workspaces/{ws_id}/graph/nodes",
            json={
                "node_type": "paper",
                "title": "Electricity Load Forecasting with GBDT",
                "summary": "Evaluates HistGradientBoosting with temperature and calendar features. Limitation: evaluated only on summer months.",
                "node_metadata": {
                    "document_category": "research_paper",
                    "analysis": {
                        "limitations": ["Evaluated only on summer months; winter demand generalization remains untested."],
                        "important_findings": ["HistGradientBoosting reduced MAE compared with Ridge baseline."],
                    },
                },
            },
        ).json()

        ev_node = client.post(
            f"/api/v1/workspaces/{ws_id}/graph/nodes",
            json={
                "node_type": "evidence",
                "title": "Weather features reduce peak error",
                "summary": "Adding temperature and lag_24 reduces electricity demand forecasting MAE.",
            },
        ).json()

        # 2. Identify research gaps (Feature 16)
        gaps_res = client.post(f"/api/v1/workspaces/{ws_id}/research/gaps")
        assert gaps_res.status_code == 200
        proposals = gaps_res.json()["proposals"]
        assert len(proposals) >= 1
        first_gap = proposals[0]
        assert first_gap["question"].endswith("?")
        assert "identified_gap" in first_gap
        assert "caveat" in first_gap

        # 3. Approve research question (deduplication check included)
        q_app = client.post(
            f"/api/v1/workspaces/{ws_id}/research/questions/approve",
            json={
                "question": first_gap["question"],
                "identified_gap": first_gap["identified_gap"],
                "suggested_investigation": first_gap["suggested_investigation"],
                "source_ids": [paper_node["id"]],
            },
        )
        assert q_app.status_code == 200
        assert q_app.json()["reused"] is False
        q_id = q_app.json()["node"]["id"]

        q_dup = client.post(
            f"/api/v1/workspaces/{ws_id}/research/questions/approve",
            json={"question": first_gap["question"]},
        )
        assert q_dup.status_code == 200
        assert q_dup.json()["reused"] is True

        # 4. Propose structured hypotheses (Feature 17)
        hyp_prop = client.post(
            f"/api/v1/workspaces/{ws_id}/research/hypotheses/propose",
            json={"question_id": q_id, "evidence_ids": [ev_node["id"]]},
        )
        assert hyp_prop.status_code == 200
        hyps = hyp_prop.json()["proposals"]
        assert len(hyps) >= 1
        h0 = hyps[0]
        assert h0["is_verified_finding"] is False
        assert h0["independent_variable"]
        assert h0["dependent_variable"]
        assert h0["controlled_conditions"]
        assert h0["validation_method"]

        # 5. Approve hypothesis & verify semantic edges
        h_app = client.post(
            f"/api/v1/workspaces/{ws_id}/research/hypotheses/approve",
            json={
                "title": h0["title"],
                "statement": h0["statement"],
                "independent_variable": h0["independent_variable"],
                "dependent_variable": h0["dependent_variable"],
                "controlled_conditions": h0["controlled_conditions"],
                "validation_method": h0["validation_method"],
                "rationale": h0["rationale"],
                "question_id": q_id,
                "evidence_ids": [ev_node["id"]],
            },
        )
        assert h_app.status_code == 200
        h_node = h_app.json()["node"]
        assert h_node["node_type"] == "hypothesis"
        assert h_node["node_metadata"]["is_verified_finding"] is False

        graph = client.get(f"/api/v1/workspaces/{ws_id}/graph").json()
        edge_pairs = {(e["source"], e["target"], e["label"]) for e in graph["edges"]}
        assert (q_id, h_node["id"], "motivates") in edge_pairs
        assert (ev_node["id"], h_node["id"], "supports") in edge_pairs

        # 6. Research Copilot context & chat (Feature 18)
        ctx_res = client.get(f"/api/v1/workspaces/{ws_id}/copilot/context?selected_node_id={h_node['id']}")
        assert ctx_res.status_code == 200
        ctx = ctx_res.json()
        assert ctx["selected_node"]["id"] == h_node["id"]
        assert "workflow" in ctx

        chat_res = client.post(
            f"/api/v1/workspaces/{ws_id}/copilot/chat",
            json={"message": "What experiment should we run to test this hypothesis?", "selected_node_id": h_node["id"]},
        )
        assert chat_res.status_code == 200
        cdata = chat_res.json()
        assert cdata["reply"]
        assert len(cdata["grounded_sources"]) >= 1
        assert any(a["key"] in {"open_experiments", "design_experiment"} for a in cdata["proposed_actions"])
    finally:
        client.delete(f"/api/v1/workspaces/{ws_id}")


def test_business_only_workspace_does_not_invent_scientific_gaps():
    ws_id = client.post(
        "/api/v1/workspaces",
        json={"name": "Business Docs Only", "domain": "Corporate"},
    ).json()["id"]
    try:
        client.post(
            f"/api/v1/workspaces/{ws_id}/graph/nodes",
            json={
                "node_type": "paper",
                "title": "Vendor Tax Invoice Pvt Ltd",
                "summary": "Quarterly GST invoice summary.",
                "node_metadata": {"document_category": "business_document"},
            },
        )
        gaps_res = client.post(f"/api/v1/workspaces/{ws_id}/research/gaps")
        assert gaps_res.status_code == 200
        assert gaps_res.json()["proposals"] == []
    finally:
        client.delete(f"/api/v1/workspaces/{ws_id}")
