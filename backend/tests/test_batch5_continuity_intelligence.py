from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_passport_rerun_lineage_evidence_and_non_destructive_restore():
    ws_id = client.post(
        "/api/v1/workspaces",
        json={
            "name": "Batch 5 Continuity WS",
            "domain": "Energy ML",
            "description": "Verify Passport rerun, Evidence lineage preference, and pre-restore backup.",
        },
    ).json()["id"]

    try:
        # 1. Experiment + Passport Rerun
        prop = client.post(
            f"/api/v1/workspaces/{ws_id}/experiments/propose",
            json={
                "name": "Baseline Electricity GBDT",
                "template_type": "electricity_forecasting_comparison",
                "configuration": {"model_type": "lightgbm", "n_estimators": 20, "test_size": 0.2},
            },
        ).json()
        run_id = prop["id"]
        assert client.post(f"/api/v1/workspaces/{ws_id}/experiments/{run_id}/approve").status_code == 200
        done = client.post(f"/api/v1/workspaces/{ws_id}/experiments/{run_id}/run").json()
        assert done["status"] == "completed"

        rerun = client.post(f"/api/v1/workspaces/{ws_id}/experiments/{run_id}/rerun")
        assert rerun.status_code == 201, rerun.text
        rdata = rerun.json()
        assert rdata["status"] == "proposed"
        assert rdata["configuration"]["parent_experiment_id"] == run_id
        assert rdata["configuration"]["model_type"] == "lightgbm"

        # 2. Evidence node preferred over paper node in Research DNA lineage
        paper = client.post(
            f"/api/v1/workspaces/{ws_id}/graph/nodes",
            json={"node_type": "paper", "title": "Paper Source", "summary": "Source paper"},
        ).json()
        ev = client.post(
            f"/api/v1/workspaces/{ws_id}/graph/nodes",
            json={"node_type": "evidence", "title": "Weather Feature Evidence", "summary": "Temperature improves accuracy"},
        ).json()
        lineage = client.get(f"/api/v1/workspaces/{ws_id}/lineage").json()
        ev_step = next(s for s in lineage["chain"] if s["stage"] == "evidence")
        assert ev_step["node_id"] == ev["id"]
        assert ev_step["node_id"] != paper["id"]

        # 3. Time Machine restore preserves pre_restore history
        snap1 = client.post(
            f"/api/v1/workspaces/{ws_id}/snapshots",
            json={"event_type": "checkpoint", "title": "Before Extra Note", "description": "Milestone 1"},
        ).json()
        extra = client.post(
            f"/api/v1/workspaces/{ws_id}/graph/nodes",
            json={"node_type": "note", "title": "Temporary Note", "summary": "Added after checkpoint"},
        ).json()
        res = client.post(f"/api/v1/workspaces/{ws_id}/snapshots/{snap1['id']}/restore")
        assert res.status_code == 200

        snaps = client.get(f"/api/v1/workspaces/{ws_id}/snapshots").json()
        assert any(s["event_type"] == "pre_restore" for s in snaps)

        graph = client.get(f"/api/v1/workspaces/{ws_id}/graph").json()
        assert not any(n["id"] == extra["id"] for n in graph["nodes"])
    finally:
        client.delete(f"/api/v1/workspaces/{ws_id}")


def test_memory_categories_no_false_conflicts_and_honest_recommendations():
    ws_id = client.post(
        "/api/v1/workspaces",
        json={
            "name": "Batch 5 Intelligence WS",
            "domain": "Energy ML",
            "description": "Compare forecasting approaches without fabricated estimates.",
        },
    ).json()["id"]

    try:
        # 1. Two agreeing papers on different datasets -> legitimate no-conflict result
        client.post(
            f"/api/v1/workspaces/{ws_id}/graph/nodes",
            json={
                "node_type": "paper",
                "title": "ERCOT Demand Study",
                "summary": "Gradient boosting improves hourly electricity demand prediction with weather lags.",
                "node_metadata": {"dataset": "ERCOT Grid Dataset"},
            },
        )
        client.post(
            f"/api/v1/workspaces/{ws_id}/graph/nodes",
            json={
                "node_type": "paper",
                "title": "PJM Demand Study",
                "summary": "Gradient boosting improves hourly electricity demand forecasting using temperature lags.",
                "node_metadata": {"dataset": "PJM ISO Dataset"},
            },
        )
        conflicts = client.post(f"/api/v1/workspaces/{ws_id}/intelligence/conflicts/scan")
        assert conflicts.status_code == 200
        assert conflicts.json() == []

        # 2. Run experiment -> verify 6-type memory summary, check-attempt, and non-fabricated recommendations
        prop = client.post(
            f"/api/v1/workspaces/{ws_id}/experiments/propose",
            json={
                "name": "LightGBM Memory Test",
                "template_type": "electricity_forecasting_comparison",
                "configuration": {"model_type": "lightgbm", "n_estimators": 20, "max_depth": 6, "test_size": 0.2},
            },
        ).json()
        run_id = prop["id"]
        client.post(f"/api/v1/workspaces/{ws_id}/experiments/{run_id}/approve")
        done = client.post(f"/api/v1/workspaces/{ws_id}/experiments/{run_id}/run").json()
        assert done["status"] == "completed"

        mem_sum = client.get(f"/api/v1/workspaces/{ws_id}/intelligence/memory/summary")
        assert mem_sum.status_code == 200, mem_sum.text
        ms = mem_sum.json()
        for key in (
            "knowledge_memory",
            "experiment_memory",
            "failure_memory",
            "fix_memory",
            "decision_memory",
            "agent_memory",
        ):
            assert key in ms
        assert len(ms["knowledge_memory"]) >= 2
        assert len(ms["experiment_memory"]) >= 1

        check = client.post(
            f"/api/v1/workspaces/{ws_id}/intelligence/memories/check-attempt",
            json={"model_type": "lightgbm", "n_estimators": 20, "max_depth": 6, "test_size": 0.2},
        )
        assert check.status_code == 200
        assert check.json()["already_attempted"] is True
        assert check.json()["previous_outcome"] == "success"

        recs = client.post(f"/api/v1/workspaces/{ws_id}/intelligence/recommendations/generate")
        assert recs.status_code == 200
        rec_list = recs.json()
        assert len(rec_list) == 3
        for rec in rec_list:
            assert "MB RAM" not in rec["estimated_resources"]
            assert "model_type" in rec["proposed_configuration"]
    finally:
        client.delete(f"/api/v1/workspaces/{ws_id}")
