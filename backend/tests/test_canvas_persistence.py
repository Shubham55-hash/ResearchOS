import pytest
from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)


def test_workspaces_crud():
    res = client.get("/api/v1/workspaces")
    assert res.status_code == 200
    starting_ids = {workspace["id"] for workspace in res.json()}

    # 2. Create custom workspace
    new_ws_payload = {
        "name": "Quantum Algorithmic Efficiency",
        "description": "Exploratory canvas for quantum gate complexity",
        "domain": "Quantum Computing",
    }
    create_res = client.post("/api/v1/workspaces", json=new_ws_payload)
    assert create_res.status_code == 201
    created_ws = create_res.json()
    assert created_ws["name"] == new_ws_payload["name"]
    assert created_ws["nodes_count"] == 0
    ws_id = created_ws["id"]

    # 3. Get single workspace
    get_res = client.get(f"/api/v1/workspaces/{ws_id}")
    assert get_res.status_code == 200
    assert get_res.json()["domain"] == "Quantum Computing"

    # Clean up created workspace
    del_res = client.delete(f"/api/v1/workspaces/{ws_id}")
    assert del_res.status_code == 204
    assert {workspace["id"] for workspace in client.get("/api/v1/workspaces").json()} == starting_ids


def test_canvas_nodes_and_edges_persistence():
    # Create test workspace
    ws_payload = {
        "id": "ws-test-persistence",
        "name": "Persistence Verification Suite",
        "domain": "Systems Verification",
    }
    ws_res = client.post("/api/v1/workspaces", json=ws_payload)
    assert ws_res.status_code in (201, 200)
    ws_id = "ws-test-persistence"

    # 1. Create a Paper node
    paper_node = {
        "id": "node-paper-test",
        "node_type": "paper",
        "title": "Attention Is All You Need",
        "summary": "Transformer architecture introducing multi-head self-attention.",
        "status": "verified",
        "source": "arXiv:1706.03762",
        "position_x": 100.0,
        "position_y": 150.0,
        "node_metadata": {"year": 2017},
    }
    n1_res = client.post(f"/api/v1/workspaces/{ws_id}/graph/nodes", json=paper_node)
    assert n1_res.status_code == 201
    assert n1_res.json()["title"] == paper_node["title"]

    # 2. Create a Hypothesis node
    hypo_node = {
        "id": "node-hypo-test",
        "node_type": "hypothesis",
        "title": "KV-Cache CPU Bottlenecks",
        "summary": "Autoregressive generation on CPU is bounded by DRAM latency.",
        "status": "testable",
        "position_x": 400.0,
        "position_y": 150.0,
    }
    n2_res = client.post(f"/api/v1/workspaces/{ws_id}/graph/nodes", json=hypo_node)
    assert n2_res.status_code == 201

    # 3. Create a connecting edge
    edge_payload = {
        "id": "edge-p-h-test",
        "source": "node-paper-test",
        "target": "node-hypo-test",
        "label": "inspires",
        "edge_type": "smoothstep",
    }
    edge_res = client.post(f"/api/v1/workspaces/{ws_id}/graph/edges", json=edge_payload)
    assert edge_res.status_code == 201
    assert edge_res.json()["source"] == "node-paper-test"

    # 4. Update node title and summary
    update_payload = {
        "title": "Attention Is All You Need (Updated)",
        "summary": "Revised summary testing persistence mutations.",
        "position_x": 120.0,
    }
    upd_res = client.put(f"/api/v1/workspaces/{ws_id}/graph/nodes/node-paper-test", json=update_payload)
    assert upd_res.status_code == 200
    assert upd_res.json()["title"] == "Attention Is All You Need (Updated)"
    assert upd_res.json()["position_x"] == 120.0

    # 5. Batch position updates
    batch_pos = [
        {"id": "node-paper-test", "position_x": 130.0, "position_y": 160.0},
        {"id": "node-hypo-test", "position_x": 430.0, "position_y": 160.0},
    ]
    batch_res = client.post(f"/api/v1/workspaces/{ws_id}/graph/nodes/batch-positions", json=batch_pos)
    assert batch_res.status_code == 200
    assert batch_res.json()["updated_count"] == 2

    # 6. Retrieve full graph and verify restoration
    graph_res = client.get(f"/api/v1/workspaces/{ws_id}/graph")
    assert graph_res.status_code == 200
    graph_data = graph_res.json()
    assert len(graph_data["nodes"]) == 2
    assert len(graph_data["edges"]) == 1
    retrieved_node = next(n for n in graph_data["nodes"] if n["id"] == "node-paper-test")
    assert retrieved_node["position_x"] == 130.0
    assert retrieved_node["title"] == "Attention Is All You Need (Updated)"

    # 7. Delete node and ensure connected edges are cascaded
    del_node_res = client.delete(f"/api/v1/workspaces/{ws_id}/graph/nodes/node-paper-test")
    assert del_node_res.status_code == 204

    # Verify edge was removed
    graph_res2 = client.get(f"/api/v1/workspaces/{ws_id}/graph")
    assert graph_res2.status_code == 200
    assert len(graph_res2.json()["nodes"]) == 1
    assert len(graph_res2.json()["edges"]) == 0

    # Clean up workspace
    client.delete(f"/api/v1/workspaces/{ws_id}")
