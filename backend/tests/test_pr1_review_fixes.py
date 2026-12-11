import os
import tempfile
import time
import pytest
from fastapi.testclient import TestClient

from app.database import SessionLocal
from app.main import app
from app.models.canvas import CanvasNode
from app.models.snapshot import WorkspaceSnapshot
from app.services.experiment_runner import LocalExperimentRunner
from app.services.experiment_worker import _build_regressor
from app.services.paper_analyst import PaperAnalystService
from app.services.snapshot_service import SnapshotService

client = TestClient(app)


def test_async_experiment_claims_and_completes_without_getting_stuck():
    ws_id = client.post(
        "/api/v1/workspaces",
        json={"name": "Async Claim Test WS", "domain": "Energy", "description": "Async runner race test"},
    ).json()["id"]
    try:
        prop = client.post(
            f"/api/v1/workspaces/{ws_id}/experiments/propose",
            json={
                "name": "Async Forecasting Run",
                "template_type": "electricity_forecasting_comparison",
                "configuration": {"model_type": "ridge", "test_size": 0.2},
            },
        )
        assert prop.status_code == 201, prop.text
        run_id = prop.json()["id"]

        approve = client.post(f"/api/v1/workspaces/{ws_id}/experiments/{run_id}/approve")
        assert approve.status_code == 200

        # Start async execution
        start_resp = client.post(f"/api/v1/workspaces/{ws_id}/experiments/{run_id}/run-async")
        assert start_resp.status_code == 200, start_resp.text
        assert start_resp.json()["status"] == "running"

        # Second concurrent run-async must be rejected because the run was already claimed
        dup_resp = client.post(f"/api/v1/workspaces/{ws_id}/experiments/{run_id}/run-async")
        assert dup_resp.status_code == 400

        # Poll until worker finishes (must NOT stay stuck in 'running')
        final_status = "running"
        for _ in range(100):
            r = client.get(f"/api/v1/workspaces/{ws_id}/experiments/{run_id}")
            assert r.status_code == 200
            final_status = r.json()["status"]
            if final_status in {"completed", "failed", "cancelled"}:
                break
            time.sleep(0.1)

        assert final_status == "completed"
    finally:
        client.delete(f"/api/v1/workspaces/{ws_id}")


def test_async_experiment_dispatch_failure_reverts_claim(monkeypatch):
    ws_id = client.post(
        "/api/v1/workspaces",
        json={"name": "Async Dispatch Failure WS", "domain": "Energy", "description": "Dispatch error test"},
    ).json()["id"]
    try:
        run_id = client.post(
            f"/api/v1/workspaces/{ws_id}/experiments/propose",
            json={
                "name": "Dispatch Fail Run",
                "template_type": "electricity_forecasting_comparison",
                "configuration": {"model_type": "ridge", "test_size": 0.2},
            },
        ).json()["id"]
        assert client.post(f"/api/v1/workspaces/{ws_id}/experiments/{run_id}/approve").status_code == 200

        def _boom(*args, **kwargs):
            raise RuntimeError("thread pool exhausted")

        monkeypatch.setattr(LocalExperimentRunner, "run_experiment_async", staticmethod(_boom))
        resp = client.post(f"/api/v1/workspaces/{ws_id}/experiments/{run_id}/run-async")
        assert resp.status_code == 503

        # Must revert back to approved rather than staying stuck in running
        current = client.get(f"/api/v1/workspaces/{ws_id}/experiments/{run_id}").json()
        assert current["status"] == "approved"
    finally:
        client.delete(f"/api/v1/workspaces/{ws_id}")


def test_duplicate_workspace_snapshot_restore_remaps_ids_and_preserves_canvas():
    ws_id = client.post(
        "/api/v1/workspaces",
        json={"name": "Snapshot Dup Original", "domain": "ML", "description": "Checkpoint remap test"},
    ).json()["id"]
    dup_id = None
    try:
        # Create two nodes and an edge, capture checkpoint, then delete one node (historical-only)
        n1 = client.post(
            f"/api/v1/workspaces/{ws_id}/graph/nodes",
            json={"node_type": "paper", "title": "Paper A", "summary": "Original paper", "position_x": 100, "position_y": 100},
        ).json()
        n2 = client.post(
            f"/api/v1/workspaces/{ws_id}/graph/nodes",
            json={"node_type": "hypothesis", "title": "Hyp B", "summary": "Historical hyp", "position_x": 300, "position_y": 100},
        ).json()
        client.post(
            f"/api/v1/workspaces/{ws_id}/graph/edges",
            json={"source": n1["id"], "target": n2["id"], "label": "supports"},
        )

        db = SessionLocal()
        try:
            snap = SnapshotService.capture_snapshot(
                workspace_id=ws_id,
                event_type="checkpoint",
                title="Two-node checkpoint",
                description="Contains both nodes",
                db=db,
            )
            snap_title = snap.title
        finally:
            db.close()

        # Delete n2 so it is historical-only when duplicating
        client.delete(f"/api/v1/workspaces/{ws_id}/graph/nodes/{n2['id']}")

        # Duplicate workspace while n1 still exists in original workspace
        dup_resp = client.post(f"/api/v1/workspaces/{ws_id}/duplicate")
        assert dup_resp.status_code == 201, dup_resp.text
        dup_id = dup_resp.json()["id"]

        snaps = client.get(f"/api/v1/workspaces/{dup_id}/snapshots").json()
        target_snap = next(s for s in snaps if s["title"] == snap_title)

        # Restoring copied checkpoint must succeed even though original workspace still holds original node IDs
        restore_resp = client.post(f"/api/v1/workspaces/{dup_id}/snapshots/{target_snap['id']}/restore")
        assert restore_resp.status_code == 200, restore_resp.text

        dup_graph = client.get(f"/api/v1/workspaces/{dup_id}/graph").json()
        assert len(dup_graph["nodes"]) == 2
        assert len(dup_graph["edges"]) == 1
        dup_node_ids = {n["id"] for n in dup_graph["nodes"]}
        assert n1["id"] not in dup_node_ids
        assert n2["id"] not in dup_node_ids

        # Original workspace must remain intact
        orig_graph = client.get(f"/api/v1/workspaces/{ws_id}/graph").json()
        assert len(orig_graph["nodes"]) == 1
        assert orig_graph["nodes"][0]["id"] == n1["id"]
    finally:
        client.delete(f"/api/v1/workspaces/{ws_id}")
        if dup_id:
            client.delete(f"/api/v1/workspaces/{dup_id}")


def test_restore_snapshot_rolls_back_on_insert_failure():
    ws_id = client.post(
        "/api/v1/workspaces",
        json={"name": "Atomic Restore WS", "domain": "ML", "description": "Rollback test"},
    ).json()["id"]
    other_ws_id = client.post(
        "/api/v1/workspaces",
        json={"name": "Other WS", "domain": "ML", "description": "Conflict holder"},
    ).json()["id"]
    try:
        live_node = client.post(
            f"/api/v1/workspaces/{ws_id}/graph/nodes",
            json={"node_type": "note", "title": "Keep Me", "summary": "Should survive rollback", "position_x": 10, "position_y": 10},
        ).json()
        other_node = client.post(
            f"/api/v1/workspaces/{other_ws_id}/graph/nodes",
            json={"node_type": "note", "title": "Collision Node", "summary": "Occupied PK", "position_x": 10, "position_y": 10},
        ).json()

        db = SessionLocal()
        try:
            bad_snap = WorkspaceSnapshot(
                id="snap-bad-collision",
                workspace_id=ws_id,
                event_type="checkpoint",
                title="Bad Snapshot",
                description="Collides with another workspace PK",
                node_count=1,
                edge_count=0,
                snapshot_data={
                    "nodes": [{"id": other_node["id"], "workspace_id": ws_id, "title": "Dup", "node_type": "note"}],
                    "edges": [],
                    "metadata": {},
                },
            )
            db.add(bad_snap)
            db.commit()

            with pytest.raises(Exception):
                SnapshotService.restore_snapshot(ws_id, "snap-bad-collision", db)

            remaining = db.query(CanvasNode).filter(CanvasNode.workspace_id == ws_id).all()
            assert len(remaining) == 1
            assert remaining[0].id == live_node["id"]
        finally:
            db.close()
    finally:
        client.delete(f"/api/v1/workspaces/{ws_id}")
        client.delete(f"/api/v1/workspaces/{other_ws_id}")


def test_ridge_hyperparameter_sweep_varies_alpha():
    m1 = _build_regressor("ridge", {"alpha": 0.01})
    m2 = _build_regressor("ridge", {"alpha": 10.0})
    assert m1.alpha == 0.01
    assert m2.alpha == 10.0

    ws_id = client.post(
        "/api/v1/workspaces",
        json={"name": "Ridge Sweep WS", "domain": "Energy", "description": "Ridge alpha sweep test"},
    ).json()["id"]
    try:
        prop = client.post(
            f"/api/v1/workspaces/{ws_id}/experiments/propose",
            json={
                "name": "Ridge Alpha Sweep",
                "template_type": "hyperparameter_comparison",
                "configuration": {"model_type": "ridge", "test_size": 0.2},
            },
        )
        assert prop.status_code == 201, prop.text
        run_id = prop.json()["id"]
        assert client.post(f"/api/v1/workspaces/{ws_id}/experiments/{run_id}/approve").status_code == 200
        run_resp = client.post(f"/api/v1/workspaces/{ws_id}/experiments/{run_id}/run")
        assert run_resp.status_code == 200, run_resp.text
        body = run_resp.json()
        assert body["status"] == "completed"
        items = body["metrics"]["comparison_items"]
        assert len(items) == 4
        assert [it["name"] for it in items] == ["alpha=0.01", "alpha=0.1", "alpha=1.0", "alpha=10.0"]
    finally:
        client.delete(f"/api/v1/workspaces/{ws_id}")


def test_redirect_enforces_propose_node_permission():
    ws_id = client.post(
        "/api/v1/workspaces",
        json={"name": "Redirect Perms WS", "domain": "ML", "description": "Permission enforcement test"},
    ).json()["id"]
    try:
        # Initialize team and remove propose_node from Reviewer Agent
        team_resp = client.get(f"/api/v1/workspaces/{ws_id}/team")
        assert team_resp.status_code == 200
        from app.models.agent import ResearchAgent
        db = SessionLocal()
        try:
            reviewer = db.query(ResearchAgent).filter_by(workspace_id=ws_id, name="Reviewer Agent").first()
            assert reviewer is not None
            cfg = dict(reviewer.configuration or {})
            cfg["allowed_tools"] = [t for t in cfg.get("allowed_tools", []) if t != "propose_node"]
            reviewer.configuration = cfg
            db.commit()
        finally:
            db.close()

        # Submit a task with an allowed specialist
        task_resp = client.post(
            f"/api/v1/workspaces/{ws_id}/agents/tasks",
            json={
                "task_description": "Summarize workspace direction",
                "agent_name": "Research Strategist Agent",
                "task_input": {},
            },
        )
        assert task_resp.status_code == 201, task_resp.text
        task_id = task_resp.json()["id"]

        # Redirecting to Reviewer Agent (which lacks propose_node) must be rejected
        redir = client.post(
            f"/api/v1/workspaces/{ws_id}/agents/tasks/{task_id}/redirect",
            json={"target_agent": "Reviewer Agent", "reason": "Try bypassing permission"},
        )
        assert redir.status_code == 400
        assert "not allowed to propose" in redir.json()["detail"].lower()
    finally:
        client.delete(f"/api/v1/workspaces/{ws_id}")


def test_paper_url_import_blocks_private_and_local_addresses():
    for bad_url in (
        "http://127.0.0.1:8000/admin",
        "http://localhost:8000/secret",
        "http://169.254.169.254/latest/meta-data/",
        "file:///etc/passwd",
    ):
        with pytest.raises(ValueError):
            PaperAnalystService.analyze_paper_url(bad_url)


def test_validate_configuration_rejects_unregistered_external_csv():
    with tempfile.NamedTemporaryFile(mode="w", suffix=".csv", delete=False) as tmp:
        tmp.write("secret_col,val\n1,2\n3,4\n")
        tmp_path = tmp.name
    try:
        with pytest.raises(ValueError, match="registered workspace dataset|built-in dataset"):
            LocalExperimentRunner.validate_configuration(
                {"dataset_path": tmp_path, "model_type": "ridge"},
                template_type="regression",
            )
    finally:
        if os.path.exists(tmp_path):
            os.remove(tmp_path)
