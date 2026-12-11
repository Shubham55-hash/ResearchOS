from fastapi.testclient import TestClient

from app.database import SessionLocal
from app.main import app
from app.models.experiment import ExperimentRun

client = TestClient(app)


def test_specialists_produce_distinct_grounded_outputs():
    ws_id = client.post(
        "/api/v1/workspaces",
        json={
            "name": "Batch 3 Specialists WS",
            "domain": "Applied ML",
            "description": "Compare forecasting baselines and verify provenance.",
        },
    ).json()["id"]

    try:
        # Add source paper + hypothesis
        paper = client.post(
            f"/api/v1/workspaces/{ws_id}/graph/nodes",
            json={
                "node_type": "paper",
                "title": "Gradient Boosting for Grid Load Forecasting",
                "summary": "Evaluates HistGradientBoosting against Ridge on hourly electricity demand.",
                "source": "GridLoadPaper2025.pdf",
            },
        ).json()
        hyp = client.post(
            f"/api/v1/workspaces/{ws_id}/graph/nodes",
            json={
                "node_type": "hypothesis",
                "title": "HistGradientBoosting lowers MAE vs Ridge",
                "summary": "Non-linear trees reduce forecasting error under non-linear temperature curves.",
                "source": paper["title"],
            },
        ).json()

        expected = {
            "Librarian Agent": "topic",
            "Paper Analyst Agent": "evidence",
            "Experiment Engineer Agent": "experiment",
            "Reviewer Agent": "agent_finding",
            "Research Strategist Agent": "agent_finding",
        }
        summaries = {}
        eng_task_id = None

        for agent_name, expected_node_type in expected.items():
            res = client.post(
                f"/api/v1/workspaces/{ws_id}/agents/tasks",
                json={
                    "agent_name": agent_name,
                    "task_description": f"Execute {agent_name} check on workspace materials",
                    "node_id": hyp["id"] if agent_name != "Paper Analyst Agent" else paper["id"],
                },
            )
            assert res.status_code == 201, res.text
            data = res.json()
            assert data["is_simulated"] is False
            nd = data["proposed_action"]["node_data"]
            assert nd["node_type"] == expected_node_type, f"{agent_name} gave {nd['node_type']}"
            summaries[agent_name] = data["proposed_action"]["proposal_summary"]
            if agent_name == "Experiment Engineer Agent":
                assert "configuration" in nd
                assert nd["configuration"]["model_type"] in {
                    "hist_gradient_boosting",
                    "random_forest",
                    "ridge",
                }
                eng_task_id = data["id"]

        # Ensure outputs are genuinely distinct
        assert len(set(summaries.values())) == len(expected)

        # Approve Experiment Engineer proposal -> creates experiment node on canvas
        approve_res = client.post(f"/api/v1/workspaces/{ws_id}/agents/tasks/{eng_task_id}/approve")
        assert approve_res.status_code == 200, approve_res.text
        node_id = approve_res.json()["materialized_node_id"]
        assert node_id
        nodes = client.get(f"/api/v1/workspaces/{ws_id}/graph").json()["nodes"]
        created = next((n for n in nodes if n["id"] == node_id), None)
        assert created is not None
        assert created["node_type"] == "experiment"
        run_id = created["node_metadata"].get("run_id")
        assert run_id
        run_res = client.get(f"/api/v1/workspaces/{ws_id}/experiments/{run_id}")
        assert run_res.status_code == 200, run_res.text
        assert run_res.json()["configuration"]["model_type"] in {
            "hist_gradient_boosting",
            "random_forest",
            "ridge",
        }
    finally:
        client.delete(f"/api/v1/workspaces/{ws_id}")


def test_orchestration_redirection_and_activity_events():
    ws_id = client.post(
        "/api/v1/workspaces",
        json={
            "name": "Batch 3 Orchestration WS",
            "domain": "Energy",
            "description": "Coordinate agents to audit evidence and design a benchmark.",
        },
    ).json()["id"]

    try:
        client.post(
            f"/api/v1/workspaces/{ws_id}/graph/nodes",
            json={
                "node_type": "paper",
                "title": "Hourly Demand Benchmark",
                "summary": "Temperature spikes drive peak evening load.",
                "source": "HourlyDemand.pdf",
            },
        )

        orch = client.post(
            f"/api/v1/workspaces/{ws_id}/agents/orchestrate",
            json={"objective": "Extract findings, prepare an experiment, review provenance, and plan next steps"},
        )
        assert orch.status_code == 200, orch.text
        body = orch.json()
        assert body["tasks_created"] == 4
        assert len(body["tasks"]) == 4
        assert "combined_summary" in body

        first_task = body["tasks"][0]
        target_agent = "Reviewer Agent" if first_task["agent_name"] != "Reviewer Agent" else "Librarian Agent"

        # Pause -> Resume -> Redirect lifecycle
        pause_res = client.post(f"/api/v1/workspaces/{ws_id}/agents/tasks/{first_task['id']}/pause")
        assert pause_res.status_code == 200
        assert pause_res.json()["status"] == "paused"

        redirect_res = client.post(
            f"/api/v1/workspaces/{ws_id}/agents/tasks/{first_task['id']}/redirect",
            json={"target_agent": target_agent, "reason": "Need stricter provenance check first"},
        )
        assert redirect_res.status_code == 200, redirect_res.text
        redirected = redirect_res.json()
        assert redirected["agent_name"] == target_agent
        assert redirected["status"] == "proposed"

        activity = client.get(f"/api/v1/workspaces/{ws_id}/agents/activity")
        assert activity.status_code == 200, activity.text
        events = activity.json()
        event_types = {e["event_type"] for e in events}
        assert "workflow_orchestrated" in event_types
        assert "task_paused" in event_types
        assert "task_redirected" in event_types
    finally:
        client.delete(f"/api/v1/workspaces/{ws_id}")


def test_transparent_evaluation_trust_score_and_evolution():
    ws_id = client.post(
        "/api/v1/workspaces",
        json={
            "name": "Batch 3 Evolution WS",
            "domain": "Statistics & ML",
            "description": "Evaluate agent calibration and evolve a Statistics Specialist.",
        },
    ).json()["id"]

    try:
        # 1. Empty workspace must not return fabricated 95% default trust score
        empty_score = client.get(f"/api/v1/workspaces/{ws_id}/agents/trust-score")
        assert empty_score.status_code == 200
        assert empty_score.json()["trust_score"] == 0.0
        assert empty_score.json()["rating"] == "Not Yet Evaluated"

        # 2. Team listing explicitly separates available vs unavailable metrics
        team_res = client.get(f"/api/v1/workspaces/{ws_id}/team")
        assert team_res.status_code == 200, team_res.text
        team = team_res.json()
        assert len(team) >= 5
        assert "available_metrics" in team[0]
        assert "unavailable_metrics" in team[0]

        # 3. Execute & approve a task, then submit explicit researcher quality feedback
        paper = client.post(
            f"/api/v1/workspaces/{ws_id}/graph/nodes",
            json={
                "node_type": "paper",
                "title": "Demand Variability Study",
                "summary": "Reports cross-validation variance across winter and summer subsets.",
                "source": "Variability.pdf",
            },
        ).json()
        task = client.post(
            f"/api/v1/workspaces/{ws_id}/agents/tasks",
            json={
                "agent_name": "Paper Analyst Agent",
                "task_description": "Summarize methodology and findings",
                "node_id": paper["id"],
            },
        ).json()
        client.post(f"/api/v1/workspaces/{ws_id}/agents/tasks/{task['id']}/approve")

        fb = client.post(
            f"/api/v1/workspaces/{ws_id}/team/tasks/{task['id']}/feedback",
            json={"quality": 90.0, "text": "Accurate source citation", "corrections": 0},
        )
        assert fb.status_code == 200, fb.text
        assert fb.json()["components"]["output_quality"] == 90.0
        assert fb.json()["score"] > 0

        # 4. Seed a completed experiment run so evolution detects need for Statistics Specialist
        db = SessionLocal()
        try:
            run = ExperimentRun(
                id=f"run-batch3-{ws_id[:6]}",
                workspace_id=ws_id,
                name="Benchmark Run",
                template_type="electricity_forecasting_comparison",
                configuration={"model_type": "hist_gradient_boosting"},
                status="completed",
                metrics={"baseline": {"mae": 90.0}, "enhanced": {"mae": 42.0}},
            )
            db.add(run)
            db.commit()
        finally:
            db.close()

        evo = client.post(f"/api/v1/workspaces/{ws_id}/team/evolve/propose")
        assert evo.status_code == 200, evo.text
        evo_data = evo.json()
        assert evo_data["proposal_type"] == "create_specialist"
        assert evo_data["name"] == "Statistics Specialist"
        assert evo_data["state"] == "proposed"
        assert "not retrained" in evo_data["disclaimer"].lower()

        spec_id = evo_data["agent_id"]

        # Edit proposed specialist configuration before approval
        edit_res = client.put(
            f"/api/v1/workspaces/{ws_id}/team/{spec_id}/edit",
            json={
                "role": "Lead Variance & Effect Size Auditor",
                "instructions": "Evaluate confidence intervals and dispersion across completed experiment runs.",
            },
        )
        assert edit_res.status_code == 200, edit_res.text
        assert edit_res.json()["configuration"]["role"] == "Lead Variance & Effect Size Auditor"

        # Approve specialist -> becomes idle (active)
        act_res = client.post(
            f"/api/v1/workspaces/{ws_id}/team/{spec_id}/action",
            json={"action": "approve"},
        )
        assert act_res.status_code == 200, act_res.text
        assert act_res.json()["state"] == "idle"

        # Assign a task to the evolved Statistics Specialist
        spec_task = client.post(
            f"/api/v1/workspaces/{ws_id}/agents/tasks",
            json={
                "agent_name": "Statistics Specialist",
                "task_description": "Check dispersion across completed benchmark metrics",
            },
        )
        assert spec_task.status_code == 201, spec_task.text
        assert spec_task.json()["agent_name"] == "Statistics Specialist"
        assert spec_task.json()["is_simulated"] is False
    finally:
        client.delete(f"/api/v1/workspaces/{ws_id}")
