from typing import Optional, Dict, Any, List
from datetime import datetime
from pydantic import BaseModel, Field, ConfigDict


class ProposedNodeData(BaseModel):
    node_type: str = "hypothesis"
    title: str
    summary: str
    status: str = "active"
    source: Optional[str] = None
    node_metadata: Dict[str, Any] = Field(default_factory=dict)


class ProposedEdgeData(BaseModel):
    source: str
    target: str
    label: str = "supports"
    edge_type: str = "smoothstep"


class ProposedAction(BaseModel):
    action_type: str = "create_node"  # create_node, create_edge, create_node_and_edge, recommendation
    proposal_summary: str
    node_data: Optional[Dict[str, Any]] = None
    edge_data: Optional[Dict[str, Any]] = None
    details: Dict[str, Any] = Field(default_factory=dict)


class AgentTaskCreate(BaseModel):
    agent_name: Optional[str] = None  # If omitted, Controller picks appropriate specialist
    task_description: str
    task_input: Dict[str, Any] = Field(default_factory=dict)


class AgentTaskEditPayload(BaseModel):
    task_description: Optional[str] = None
    proposed_action: Optional[Dict[str, Any]] = None
    evidence_explanation: Optional[str] = None


class AgentTaskResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    workspace_id: str
    agent_name: str
    task_description: str
    status: str  # pending, running, proposed, approved, rejected, paused, cancelled, completed
    task_input: Dict[str, Any]
    proposed_action: Dict[str, Any]
    evidence_explanation: str
    confidence_score: float
    confidence_explanation: str
    is_simulated: bool
    created_at: datetime
    updated_at: datetime


class AgentTrustScoreResponse(BaseModel):
    workspace_id: str
    trust_score: float  # 0 to 100
    rating: str  # Exemplary, High, Moderate, Needs Review
    total_tasks: int
    accepted_tasks: int
    rejected_tasks: int
    pending_tasks: int
    validated_results: int
    failed_results: int
    acceptance_rate: float
    validation_rate: float
    compliance_rate: float
    formula: str
    breakdown: Dict[str, Any]
    explanation: str

