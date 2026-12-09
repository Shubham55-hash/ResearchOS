from typing import Optional, Dict, Any, List
from datetime import datetime
from pydantic import BaseModel, Field, ConfigDict


class NodeBase(BaseModel):
    node_type: str = Field(..., max_length=50)  # paper, question, hypothesis, dataset, code, note, experiment, result, topic
    title: str = Field(..., max_length=255)
    summary: Optional[str] = None
    status: str = Field(default="active", max_length=50)
    source: Optional[str] = None
    position_x: float = 100.0
    position_y: float = 100.0
    parent_id: Optional[str] = None
    node_metadata: Dict[str, Any] = Field(default_factory=dict)


class NodeCreate(NodeBase):
    id: Optional[str] = None


class NodeUpdate(BaseModel):
    title: Optional[str] = None
    summary: Optional[str] = None
    status: Optional[str] = None
    source: Optional[str] = None
    position_x: Optional[float] = None
    position_y: Optional[float] = None
    parent_id: Optional[str] = None
    node_metadata: Optional[Dict[str, Any]] = None


class NodePositionUpdate(BaseModel):
    id: str
    position_x: float
    position_y: float


class NodeResponse(NodeBase):
    model_config = ConfigDict(from_attributes=True)

    id: str
    workspace_id: str
    created_at: datetime
    updated_at: datetime


class EdgeBase(BaseModel):
    source: str
    target: str
    source_handle: Optional[str] = None
    target_handle: Optional[str] = None
    label: Optional[str] = None
    edge_type: str = "smoothstep"
    rationale: Optional[str] = None
    supporting_evidence: List[str] = Field(default_factory=list)
    approval_status: str = "approved"


class EdgeCreate(EdgeBase):
    id: Optional[str] = None


class EdgeResponse(EdgeBase):
    model_config = ConfigDict(from_attributes=True)

    id: str
    workspace_id: str
    created_at: datetime
    updated_at: datetime


class GraphStateResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    workspace_id: str
    nodes: List[NodeResponse]
    edges: List[EdgeResponse]
