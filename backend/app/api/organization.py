import uuid
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session
from app.database import get_db
from app.api.canvas import verify_workspace
from app.models.canvas import CanvasNode, CanvasEdge
from app.models.organization import OrganizationSuggestion
from app.models.paper import Paper
from app.models.experiment import ExperimentRun
from app.schemas.canvas import NodeResponse
from app.services.organization import suggest_organization, searchable_text
from app.services.snapshot_service import SnapshotService

router = APIRouter(prefix="/workspaces/{workspace_id}/organization", tags=["Research organization"])


def snapshot(workspace_id, title, db):
    SnapshotService.capture_snapshot(workspace_id=workspace_id, event_type="organization_changed", title=title, description=title, db=db)


def node_or_404(workspace_id, node_id, db):
    node = db.query(CanvasNode).filter_by(workspace_id=workspace_id, id=node_id).first()
    if not node:
        raise HTTPException(404, "Item not found in this workspace")
    return node


@router.get("/suggestions")
def list_suggestions(workspace_id: str, db: Session = Depends(get_db), offset: int = Query(0, ge=0), limit: int = Query(100, ge=1, le=500)):
    verify_workspace(workspace_id, db)
    return db.query(OrganizationSuggestion).filter_by(workspace_id=workspace_id).order_by(OrganizationSuggestion.created_at.desc()).offset(offset).limit(limit).all()


@router.post("/suggestions")
def generate(workspace_id: str, db: Session = Depends(get_db)):
    verify_workspace(workspace_id, db)
    try:
        return {"created": len(suggest_organization(workspace_id, db))}
    except ValueError as error:
        raise HTTPException(422, str(error))


class Decision(BaseModel):
    decision: Literal["accept", "reject"]


@router.post("/suggestions/{suggestion_id}/decide")
def decide(workspace_id: str, suggestion_id: str, payload: Decision, db: Session = Depends(get_db)):
    verify_workspace(workspace_id, db)
    item = db.query(OrganizationSuggestion).filter_by(workspace_id=workspace_id, id=suggestion_id).first()
    if not item:
        raise HTTPException(404, "Suggestion not found")
    if item.status != "proposed":
        raise HTTPException(409, "This suggestion has already been reviewed")
    data = item.payload
    if payload.decision == "accept":
        members = [node_or_404(workspace_id, nid, db) for nid in data["node_ids"]]
        if item.kind == "relationship":
            source, target = data["source"], data["target"]
            existing = db.query(CanvasEdge).filter_by(workspace_id=workspace_id, source=source, target=target, label=data["relationship"]).first()
            if not existing:
                db.add(CanvasEdge(id=f"edge-{uuid.uuid4().hex}", workspace_id=workspace_id, source=source, target=target, label=data["relationship"]))
        else:
            topic = CanvasNode(id=f"topic-{uuid.uuid4().hex}", workspace_id=workspace_id, node_type="topic",
                title=data["title"], summary=data["explanation"], node_metadata={**data, "suggestion_id": item.id},
                position_x=0, position_y=min(n.position_y for n in members) - 240)
            db.add(topic)
            for node in members:
                db.add(CanvasEdge(id=f"edge-{uuid.uuid4().hex}", workspace_id=workspace_id, source=topic.id, target=node.id, label="contains"))
        item.status = "accepted"
    else:
        item.status = "rejected"
    db.commit()
    snapshot(workspace_id, f"{item.kind.title()} suggestion {item.status}", db)
    return item


class TopicEdit(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    node_ids: list[str] = Field(max_length=500)
    collapsed: bool = False


@router.put("/topics/{topic_id}", response_model=NodeResponse)
def edit_topic(workspace_id: str, topic_id: str, payload: TopicEdit, db: Session = Depends(get_db)):
    topic = node_or_404(workspace_id, topic_id, db)
    if topic.node_type != "topic":
        raise HTTPException(422, "Select a topic item")
    for member in set(payload.node_ids):
        node = node_or_404(workspace_id, member, db)
        if node.node_type == "topic":
            raise HTTPException(422, "Topics cannot contain other topics")
    topic.title = payload.title.strip()
    if not topic.title:
        raise HTTPException(422, "Topic title is required")
    topic.node_metadata = {**(topic.node_metadata or {}), "node_ids": list(set(payload.node_ids)), "collapsed": payload.collapsed}
    # Membership edges are distinct from scientific/manual relationships.
    db.query(CanvasEdge).filter_by(workspace_id=workspace_id, source=topic_id, label="contains").delete()
    for member in set(payload.node_ids):
        db.add(CanvasEdge(id=f"edge-{uuid.uuid4().hex}", workspace_id=workspace_id, source=topic_id, target=member, label="contains"))
    db.commit()
    snapshot(workspace_id, f"Updated topic: {topic.title}", db)
    return topic


@router.get("/search")
def search(
    workspace_id: str,
    q: str = Query(min_length=1, max_length=200),
    node_type: str | None = Query(default=None),
    topic_id: str | None = Query(default=None),
    limit: int = Query(50, ge=1, le=200),
    db: Session = Depends(get_db),
):
    verify_workspace(workspace_id, db)
    papers = {p.id: p for p in db.query(Paper).filter_by(workspace_id=workspace_id)}
    runs = {r.id: r for r in db.query(ExperimentRun).filter_by(workspace_id=workspace_id)}
    nodes = db.query(CanvasNode).filter_by(workspace_id=workspace_id).all()
    topics = {n.id: n.title for n in nodes if n.node_type == "topic"}
    topic_text = {}
    topic_members: set[str] = set()
    for edge in db.query(CanvasEdge).filter_by(workspace_id=workspace_id, label="contains"):
        topic_text[edge.target] = topic_text.get(edge.target, "") + " " + topics.get(edge.source, "")
        if topic_id and edge.source == topic_id:
            topic_members.add(edge.target)

    results = []
    for node in nodes:
        if node_type and node.node_type != node_type:
            continue
        if topic_id and node.id != topic_id and node.id not in topic_members:
            continue
        meta = node.node_metadata or {}
        text = searchable_text(node, papers.get(meta.get("paper_id"))) + topic_text.get(node.id, "")
        if meta.get("extracted_text"):
            text += " " + str(meta["extracted_text"])
        run = runs.get(meta.get("run_id"))
        if run:
            text += " " + str(run.configuration) + " " + str(run.metrics) + " " + (run.error_message or "")
        at = text.casefold().find(q.strip().casefold())
        if at >= 0:
            results.append({
                "node_id": node.id,
                "title": node.title,
                "node_type": node.node_type,
                "excerpt": text[max(0, at - 70):at + 180],
            })
    return results[:limit]


class Annotation(BaseModel):
    kind: Literal["comments", "highlights", "notes"]
    text: str = Field(min_length=1, max_length=20000)
    reference: str | None = Field(default=None, max_length=500)


class MergeTopics(BaseModel):
    source_id: str


@router.post("/topics/{topic_id}/merge", response_model=NodeResponse)
def merge_topics(workspace_id: str, topic_id: str, payload: MergeTopics, db: Session = Depends(get_db)):
    destination = node_or_404(workspace_id, topic_id, db)
    source = node_or_404(workspace_id, payload.source_id, db)
    if source.id == destination.id or source.node_type != 'topic' or destination.node_type != 'topic':
        raise HTTPException(422, "Select two different topics")
    members = {e.target for e in db.query(CanvasEdge).filter(CanvasEdge.workspace_id == workspace_id, CanvasEdge.source.in_([source.id, destination.id]), CanvasEdge.label == 'contains')}
    source.node_metadata = {**(source.node_metadata or {}), "merged_into": destination.id, "node_ids": []}
    source.status = 'merged'
    db.query(CanvasEdge).filter_by(workspace_id=workspace_id, source=source.id, label='contains').delete()
    return edit_topic(workspace_id, topic_id, TopicEdit(title=destination.title, node_ids=list(members)), db)


@router.post("/nodes/{node_id}/annotations", response_model=NodeResponse)
def annotate(workspace_id: str, node_id: str, payload: Annotation, db: Session = Depends(get_db)):
    from datetime import datetime, timezone
    node = node_or_404(workspace_id, node_id, db)
    if not payload.text.strip():
        raise HTTPException(422, "Annotation text is required")
    metadata = dict(node.node_metadata or {})
    entries = metadata.get(payload.kind, [])
    if not isinstance(entries, list):
        entries = [{"text": str(entries)}]  # Preserve legacy notes.
    metadata[payload.kind] = [*entries, {"id": uuid.uuid4().hex, "text": payload.text.strip(),
        "reference": payload.reference, "created_at": datetime.now(timezone.utc).isoformat()}]
    node.node_metadata = metadata
    db.commit()
    snapshot(workspace_id, f"Added {payload.kind} to {node.title}", db)
    return node
