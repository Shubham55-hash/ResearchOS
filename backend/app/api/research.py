from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.canvas import verify_workspace
from app.database import get_db
from app.services.research_reasoning import (
    approve_hypothesis,
    approve_research_question,
    copilot_chat,
    get_copilot_context,
    identify_research_gaps,
    propose_hypotheses,
)

router = APIRouter(prefix="/workspaces/{workspace_id}", tags=["Research Reasoning & Copilot"])


@router.post("/research/gaps")
def generate_research_gaps(workspace_id: str, db: Session = Depends(get_db)):
    """Feature 16: Identify unresolved research questions & gaps grounded in workspace literature."""
    verify_workspace(workspace_id, db)
    return identify_research_gaps(workspace_id, db)


class ApproveQuestionPayload(BaseModel):
    question: str = Field(..., min_length=3, max_length=500)
    identified_gap: str = Field(default="", max_length=2000)
    suggested_investigation: str = Field(default="", max_length=1000)
    source_ids: List[str] = Field(default_factory=list)


@router.post("/research/questions/approve")
def approve_question_proposal(
    workspace_id: str,
    payload: ApproveQuestionPayload,
    db: Session = Depends(get_db),
):
    """Approve a proposed research question and materialize it on the canvas."""
    verify_workspace(workspace_id, db)
    return approve_research_question(
        workspace_id=workspace_id,
        question=payload.question,
        identified_gap=payload.identified_gap,
        suggested_investigation=payload.suggested_investigation,
        source_ids=payload.source_ids,
        db=db,
    )


class ProposeHypothesisPayload(BaseModel):
    question_id: Optional[str] = None
    evidence_ids: List[str] = Field(default_factory=list)


@router.post("/research/hypotheses/propose")
def propose_research_hypotheses(
    workspace_id: str,
    payload: ProposeHypothesisPayload,
    db: Session = Depends(get_db),
):
    """Feature 17: Convert research questions and evidence into testable hypothesis proposals."""
    verify_workspace(workspace_id, db)
    return propose_hypotheses(
        workspace_id=workspace_id,
        question_id=payload.question_id,
        evidence_ids=payload.evidence_ids,
        db=db,
    )


class ApproveHypothesisPayload(BaseModel):
    title: str = Field(..., min_length=2, max_length=255)
    statement: str = Field(..., min_length=3, max_length=3000)
    independent_variable: str = Field(default="", max_length=500)
    dependent_variable: str = Field(default="", max_length=500)
    controlled_conditions: str = Field(default="", max_length=1000)
    validation_method: str = Field(default="", max_length=500)
    rationale: str = Field(default="", max_length=2000)
    question_id: Optional[str] = None
    evidence_ids: List[str] = Field(default_factory=list)


@router.post("/research/hypotheses/approve")
def approve_hypothesis_proposal(
    workspace_id: str,
    payload: ApproveHypothesisPayload,
    db: Session = Depends(get_db),
):
    """Approve a reviewed hypothesis and materialize it on the canvas with semantic links."""
    verify_workspace(workspace_id, db)
    return approve_hypothesis(
        workspace_id=workspace_id,
        title=payload.title,
        statement=payload.statement,
        independent_variable=payload.independent_variable,
        dependent_variable=payload.dependent_variable,
        controlled_conditions=payload.controlled_conditions,
        validation_method=payload.validation_method,
        rationale=payload.rationale,
        question_id=payload.question_id,
        evidence_ids=payload.evidence_ids,
        db=db,
    )


@router.get("/copilot/context")
def copilot_workspace_context(
    workspace_id: str,
    selected_node_id: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
):
    """Feature 18: Retrieve persistent Copilot state (objective, selected node, memory, approvals, next action)."""
    verify_workspace(workspace_id, db)
    return get_copilot_context(workspace_id, selected_node_id, db)


class CopilotChatPayload(BaseModel):
    message: str = Field(..., min_length=1, max_length=2000)
    selected_node_id: Optional[str] = None


@router.post("/copilot/chat")
def copilot_chat_endpoint(
    workspace_id: str,
    payload: CopilotChatPayload,
    db: Session = Depends(get_db),
):
    """Feature 18: Natural-language Copilot Q&A returning grounded sources and clickable app actions."""
    verify_workspace(workspace_id, db)
    try:
        return copilot_chat(workspace_id, payload.message, payload.selected_node_id, db)
    except ValueError as err:
        raise HTTPException(status_code=404, detail=str(err))
