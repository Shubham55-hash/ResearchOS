from typing import Optional, Dict, Any, List
from datetime import datetime
from pydantic import BaseModel, Field, ConfigDict


# --- Evidence Conflict Schemas ---

class ConditionComparison(BaseModel):
    dataset_a: Optional[str] = None
    dataset_b: Optional[str] = None
    method_a: Optional[str] = None
    method_b: Optional[str] = None
    differing_conditions: Optional[str] = None


class EvidenceConflictResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    workspace_id: str
    claim_a_id: str
    claim_b_id: str
    paper_a_id: Optional[str] = None
    paper_b_id: Optional[str] = None
    claim_a_text: str
    claim_b_text: str
    excerpt_a: str
    excerpt_b: str
    source_a: str
    source_b: str
    condition_comparison: Dict[str, Any]
    conflict_explanation: str
    severity: str  # direct_contradiction, methodological_divergence, conditional_discrepancy
    status: str  # detected, accepted, dismissed, edited
    researcher_notes: Optional[str] = None
    created_at: datetime
    updated_at: datetime


class EvidenceConflictUpdatePayload(BaseModel):
    status: str = Field(..., description="'accepted', 'dismissed', or 'edited'")
    researcher_notes: Optional[str] = None
    conflict_explanation: Optional[str] = None


# --- Research Memory Schemas ---

class ResearchMemoryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    workspace_id: str
    experiment_id: str
    experiment_name: str
    outcome: str  # success, failure, bugfix
    error_pattern: Optional[str] = None
    error_message: Optional[str] = None
    solution_summary: Optional[str] = None
    bugfix_notes: Optional[str] = None
    configuration_snapshot: Dict[str, Any]
    metrics_summary: Dict[str, Any]
    tags: List[str]
    created_at: datetime


class ErrorDiagnosisRequest(BaseModel):
    error_message: str = Field(..., description="Error string, exception trace or message to diagnose")


class ErrorDiagnosisResponse(BaseModel):
    matched: bool
    confidence: float
    matched_error_pattern: Optional[str] = None
    suggested_solution: Optional[str] = None
    bugfix_notes: Optional[str] = None
    source_experiment_id: Optional[str] = None
    source_experiment_name: Optional[str] = None
    explanation: str


# --- Next-Best-Experiment Schemas ---

class ExperimentRecommendationResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    workspace_id: str
    source_experiment_id: str
    title: str
    recommendation_type: str  # feature_expansion, architecture_ablation, hyperparameter_tuning
    research_question: str
    motivating_result: str
    what_will_change: str
    what_will_remain_fixed: str
    expected_value: str
    estimated_resources: str
    proposed_configuration: Dict[str, Any]
    status: str  # proposed, approved, rejected, executed
    researcher_feedback: Optional[str] = None
    created_at: datetime
    updated_at: datetime


class RecommendationActionPayload(BaseModel):
    status: str = Field(..., description="'approved', 'rejected', or 'edited'")
    researcher_feedback: Optional[str] = None
    proposed_configuration: Optional[Dict[str, Any]] = None
