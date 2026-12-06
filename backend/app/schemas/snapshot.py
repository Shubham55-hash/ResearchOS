from typing import Optional, Dict, Any, List
from datetime import datetime
from pydantic import BaseModel, Field, ConfigDict


class WorkspaceSnapshotResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    workspace_id: str
    event_type: str
    title: str
    description: str
    node_count: int
    edge_count: int
    snapshot_data: Dict[str, Any]
    created_at: datetime


class WorkspaceSnapshotCreatePayload(BaseModel):
    event_type: str = Field(default="checkpoint", description="Snapshot event type identifier")
    title: str = Field(..., max_length=255, description="Short human-readable snapshot summary")
    description: Optional[str] = Field(default="", description="Detailed context of the snapshot")
    extra_metadata: Optional[Dict[str, Any]] = None


class LineageChainStep(BaseModel):
    stage: str  # question, evidence, hypothesis, experiment, result, next_direction
    node_id: Optional[str] = None
    title: Optional[str] = None
    summary: Optional[str] = None
    status: Optional[str] = None
    created_at: Optional[str] = None


class ResearchDNALineageResponse(BaseModel):
    workspace_id: str
    chain: List[LineageChainStep]
    completeness_score: float  # 0.0 to 1.0 (e.g. 6/6 stages = 1.0)
    missing_stages: List[str]
    total_nodes: int
    total_edges: int
    lineage_edges: List[Dict[str, Any]]
