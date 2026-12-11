import uuid
from datetime import datetime, timezone
from typing import List
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.workspace import Workspace
from app.models.canvas import CanvasNode, CanvasEdge
from app.models.experiment import ExperimentRun
from app.models.paper import Paper
from app.schemas.canvas import (
    NodeCreate,
    NodeUpdate,
    NodePositionUpdate,
    NodeResponse,
    EdgeCreate,
    EdgeResponse,
    GraphStateResponse,
)

router = APIRouter(prefix="/workspaces/{workspace_id}/graph", tags=["Canvas Graph"])


def verify_workspace(workspace_id: str, db: Session) -> Workspace:
    ws = db.query(Workspace).filter(Workspace.id == workspace_id).first()
    if not ws:
        raise HTTPException(status_code=404, detail=f"Workspace {workspace_id} not found")
    return ws


@router.get("", response_model=GraphStateResponse)
def get_graph_state(workspace_id: str, db: Session = Depends(get_db)):
    """Retrieve full canvas graph state (nodes and connecting edges) for a workspace."""
    verify_workspace(workspace_id, db)
    nodes = db.query(CanvasNode).filter(CanvasNode.workspace_id == workspace_id).all()
    edges = db.query(CanvasEdge).filter(CanvasEdge.workspace_id == workspace_id).all()
    run_ids = {
        (node.node_metadata or {}).get("run_id")
        for node in nodes
        if node.node_type == "experiment"
        and isinstance((node.node_metadata or {}).get("run_id"), str)
    }
    runs_by_id = {}
    if run_ids:
        runs_by_id = {
            run.id: run for run in db.query(ExperimentRun).filter(
                ExperimentRun.workspace_id == workspace_id, ExperimentRun.id.in_(run_ids)
            )
        }

    live_nodes = []
    for node in nodes:
        response = NodeResponse.model_validate(node)
        run_id = (node.node_metadata or {}).get("run_id")
        if node.node_type == "experiment" and isinstance(run_id, str) and (run := runs_by_id.get(run_id)):
            response.status = run.status
            if node.summary == f"Template: {run.template_type} (Status: Proposed)":
                response.summary = None
        live_nodes.append(response)

    return GraphStateResponse(
        workspace_id=workspace_id,
        nodes=live_nodes,
        edges=edges,
    )


ALLOWED_NODE_TYPES = {
    "paper", "document", "webpage", "dataset", "code", "notebook",
    "question", "evidence", "hypothesis", "experiment", "result",
    "failure", "fix", "note", "topic", "agent_finding",
}


@router.post("/nodes", response_model=NodeResponse, status_code=status.HTTP_201_CREATED)
def create_node(workspace_id: str, payload: NodeCreate, db: Session = Depends(get_db)):
    """Create a new research canvas node."""
    ws = verify_workspace(workspace_id, db)
    node_id = payload.id or f"node-{payload.node_type}-{uuid.uuid4().hex[:8]}"
    if not payload.title.strip():
        raise HTTPException(422, "Title is required")
    if payload.node_type not in ALLOWED_NODE_TYPES:
        raise HTTPException(422, f"Unsupported node type '{payload.node_type}'")
    if db.get(CanvasNode, node_id):
        raise HTTPException(409, "Item ID already exists")

    node = CanvasNode(
        id=node_id,
        workspace_id=ws.id,
        node_type=payload.node_type,
        title=payload.title,
        summary=payload.summary,
        status=payload.status,
        source=payload.source,
        position_x=payload.position_x,
        position_y=payload.position_y,
        parent_id=payload.parent_id,
        node_metadata=payload.node_metadata,
    )
    ws.updated_at = datetime.now(timezone.utc)
    db.add(node)
    db.commit()
    db.refresh(node)
    from app.services.organization import suggest_organization
    if db.query(CanvasNode).filter_by(workspace_id=workspace_id).count() <= 500:
        suggest_organization(workspace_id, db)
    return node


@router.put("/nodes/{node_id}", response_model=NodeResponse)
def update_node(workspace_id: str, node_id: str, payload: NodeUpdate, db: Session = Depends(get_db)):
    """Update node properties, title, summary, or coordinates."""
    verify_workspace(workspace_id, db)
    node = db.query(CanvasNode).filter(
        CanvasNode.workspace_id == workspace_id,
        CanvasNode.id == node_id
    ).first()
    if not node:
        raise HTTPException(status_code=404, detail=f"Node {node_id} not found")

    update_data = payload.model_dump(exclude_unset=True)
    for field, value in update_data.items():
        setattr(node, field, value)

    if "node_metadata" in update_data and isinstance(node.node_metadata, dict):
        doc_cat = node.node_metadata.get("document_category")
        paper_id = node.node_metadata.get("paper_id")
        if doc_cat and paper_id:
            paper = db.query(Paper).filter(Paper.id == paper_id, Paper.workspace_id == workspace_id).first()
            if paper:
                paper.document_classification = str(doc_cat)

    node.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(node)
    return node


@router.post("/nodes/batch-positions", status_code=status.HTTP_200_OK)
def batch_update_positions(
    workspace_id: str,
    positions: List[NodePositionUpdate],
    db: Session = Depends(get_db)
):
    """Batch update node positions after canvas dragging."""
    verify_workspace(workspace_id, db)
    for item in positions:
        node = db.query(CanvasNode).filter(
            CanvasNode.workspace_id == workspace_id,
            CanvasNode.id == item.id
        ).first()
        if node:
            node.position_x = item.position_x
            node.position_y = item.position_y
            node.updated_at = datetime.now(timezone.utc)

    db.commit()
    return {"status": "ok", "updated_count": len(positions)}


@router.delete("/nodes/{node_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_node(workspace_id: str, node_id: str, db: Session = Depends(get_db)):
    """Delete a node and cascade deletion of all connected edges."""
    verify_workspace(workspace_id, db)
    node = db.query(CanvasNode).filter(
        CanvasNode.workspace_id == workspace_id,
        CanvasNode.id == node_id
    ).first()
    if not node:
        raise HTTPException(status_code=404, detail=f"Node {node_id} not found")

    # Delete connected edges
    db.query(CanvasEdge).filter(
        CanvasEdge.workspace_id == workspace_id,
        (CanvasEdge.source == node_id) | (CanvasEdge.target == node_id)
    ).delete(synchronize_session=False)

    db.delete(node)
    db.commit()
    return None


@router.post("/edges", response_model=EdgeResponse, status_code=status.HTTP_201_CREATED)
def create_edge(workspace_id: str, payload: EdgeCreate, db: Session = Depends(get_db)):
    """Create a connecting edge between two nodes."""
    ws = verify_workspace(workspace_id, db)
    edge_id = payload.id or f"edge-{uuid.uuid4().hex[:8]}"

    # Check that source and target exist
    if payload.source == payload.target:
        raise HTTPException(status_code=422, detail="Self-loop relationships are not allowed")

    source_node = db.query(CanvasNode).filter(
        CanvasNode.workspace_id == workspace_id,
        CanvasNode.id == payload.source
    ).first()
    target_node = db.query(CanvasNode).filter(
        CanvasNode.workspace_id == workspace_id,
        CanvasNode.id == payload.target
    ).first()
    if not source_node or not target_node:
        raise HTTPException(status_code=400, detail="Source or Target node does not exist in workspace")

    existing_edge = db.query(CanvasEdge).filter(
        CanvasEdge.workspace_id == workspace_id,
        CanvasEdge.source == payload.source,
        CanvasEdge.target == payload.target,
        CanvasEdge.label == payload.label,
    ).first()
    if existing_edge:
        raise HTTPException(status_code=409, detail="An identical relationship already exists between these nodes")

    edge = CanvasEdge(
        id=edge_id,
        workspace_id=ws.id,
        source=payload.source,
        target=payload.target,
        source_handle=payload.source_handle,
        target_handle=payload.target_handle,
        label=payload.label,
        edge_type=payload.edge_type,
        rationale=payload.rationale,
        supporting_evidence=payload.supporting_evidence,
        approval_status=payload.approval_status,
    )
    ws.updated_at = datetime.now(timezone.utc)
    db.add(edge)
    db.commit()
    db.refresh(edge)
    return edge


@router.delete("/edges/{edge_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_edge(workspace_id: str, edge_id: str, db: Session = Depends(get_db)):
    """Delete an edge."""
    verify_workspace(workspace_id, db)
    edge = db.query(CanvasEdge).filter(
        CanvasEdge.workspace_id == workspace_id,
        CanvasEdge.id == edge_id
    ).first()
    if not edge:
        raise HTTPException(status_code=404, detail=f"Edge {edge_id} not found")

    db.delete(edge)
    db.commit()
    return None
