import pytest
from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)


def test_agent_specialist_routing_and_task_attributes():
    # 1. Setup workspace
    ws_res = client.post("/api/v1/workspaces", json={"name": "Agent Orchestration Suite"})
    assert ws_res.status_code == 201
    ws_id = ws_res.json()["id"]

    # 2. Test routing to all 5 specialist agents
    test_cases = [
        ("Suggest literature and related topic cluster for scaling laws", "Librarian Agent"),
        ("Extract claims and evidence from recent benchmark paper", "Paper Analyst Agent"),
        ("Design CPU experiment benchmark template for scikit-learn", "Experiment Engineer Agent"),
        ("Audit and review validity of thread allocation results", "Reviewer Agent"),
        ("Recommend next strategic experiment direction", "Research Strategist Agent"),
    ]

    for desc, expected_agent in test_cases:
        res = client.post(
            f"/api/v1/workspaces/{ws_id}/agents/tasks",
            json={"task_description": desc, "task_input": {"focus": "CPU throughput"}}
        )
        assert res.status_code == 201
        data = res.json()
        assert data["agent_name"] == expected_agent
        assert data["status"] == "proposed"
        assert "confidence_score" in data and 0.0 <= data["confidence_score"] <= 1.0
        assert len(data["confidence_explanation"]) > 10
        assert len(data["evidence_explanation"]) > 10
        assert data["is_simulated"] is False  # Real local extraction, not canned scientific claims
        assert "proposal_summary" in data["proposed_action"]

    # Clean up workspace
    client.delete(f"/api/v1/workspaces/{ws_id}")


def test_researcher_controls_and_approval_materialization():
    # 1. Setup workspace
    ws_res = client.post("/api/v1/workspaces", json={"name": "Governance Test WS"})
    assert ws_res.status_code == 201
    ws_id = ws_res.json()["id"]

    # 2. Submit Experiment Engineer task
    task_res = client.post(
        f"/api/v1/workspaces/{ws_id}/agents/tasks",
        json={
            "agent_name": "Experiment Engineer Agent",
            "task_description": "Formulate Scikit-Learn 5-Fold Benchmark",
            "task_input": {"threads": 8, "model_type": "LightGBM Regression"}
        }
    )
    assert task_res.status_code == 201
    task = task_res.json()
    task_id = task["id"]
    assert task["status"] == "proposed"

    # 3. Test Pause Control
    pause_res = client.post(f"/api/v1/workspaces/{ws_id}/agents/tasks/{task_id}/pause")
    assert pause_res.status_code == 200
    assert pause_res.json()["status"] == "paused"

    # 4. Test Resume Control
    resume_res = client.post(f"/api/v1/workspaces/{ws_id}/agents/tasks/{task_id}/resume")
    assert resume_res.status_code == 200
    assert resume_res.json()["status"] == "proposed"

    # 5. Test Edit Proposal
    edit_payload = {
        "task_description": "Formulate Scikit-Learn 5-Fold Benchmark (Researcher Customized)",
        "evidence_explanation": "Researcher amended hardware target to 16 threads.",
        "proposed_action": {
            "proposal_summary": "Customized 16-thread benchmark run",
            "node_data": {
                "node_type": "experiment",
                "title": "Custom 16-Thread CPU Benchmark",
                "summary": "Customized researcher parameters.",
                "status": "pending"
            }
        }
    }
    edit_res = client.put(f"/api/v1/workspaces/{ws_id}/agents/tasks/{task_id}/edit", json=edit_payload)
    assert edit_res.status_code == 200
    updated_task = edit_res.json()
    assert "Customized" in updated_task["task_description"]
    assert updated_task["proposed_action"]["node_data"]["title"] == "Custom 16-Thread CPU Benchmark"

    # 6. Test Approve Control -> Materialize to Canvas
    approve_res = client.post(f"/api/v1/workspaces/{ws_id}/agents/tasks/{task_id}/approve")
    assert approve_res.status_code == 200
    app_data = approve_res.json()
    assert app_data["status"] == "approved"
    node_id = app_data["materialized_node_id"]
    assert node_id is not None

    # Verify node exists in SQLite canvas graph
    graph_res = client.get(f"/api/v1/workspaces/{ws_id}/graph")
    assert graph_res.status_code == 200
    graph = graph_res.json()
    created_node = next(n for n in graph["nodes"] if n["id"] == node_id)
    assert created_node["title"] == "Custom 16-Thread CPU Benchmark"
    assert created_node["node_type"] == "experiment"

    # Clean up workspace
    client.delete(f"/api/v1/workspaces/{ws_id}")


def test_researcher_reject_and_cancel_transitions():
    ws_res = client.post("/api/v1/workspaces", json={"name": "Rejection Test WS"})
    assert ws_res.status_code == 201
    ws_id = ws_res.json()["id"]

    # 1. Test Rejection
    t1_res = client.post(
        f"/api/v1/workspaces/{ws_id}/agents/tasks",
        json={"task_description": "Propose topic cluster on quantum annealing"}
    )
    t1 = t1_res.json()
    rej_res = client.post(f"/api/v1/workspaces/{ws_id}/agents/tasks/{t1['id']}/reject")
    assert rej_res.status_code == 200
    assert rej_res.json()["status"] == "rejected"

    # Verify cannot re-approve rejected task
    re_app = client.post(f"/api/v1/workspaces/{ws_id}/agents/tasks/{t1['id']}/approve")
    assert re_app.status_code == 400

    # 2. Test Cancellation
    t2_res = client.post(
        f"/api/v1/workspaces/{ws_id}/agents/tasks",
        json={"task_description": "Audit hypothesis consistency"}
    )
    t2 = t2_res.json()
    can_res = client.post(f"/api/v1/workspaces/{ws_id}/agents/tasks/{t2['id']}/cancel")
    assert can_res.status_code == 200
    assert can_res.json()["status"] == "cancelled"

    client.delete(f"/api/v1/workspaces/{ws_id}")
