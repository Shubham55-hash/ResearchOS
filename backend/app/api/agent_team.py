import uuid
from datetime import datetime, timezone
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session
from app.database import get_db
from app.api.canvas import verify_workspace
from app.models.agent import ResearchAgent, AgentEvaluation
from app.models.agent_task import AgentTask
from app.services.agents.registry import initialize, evaluations, evaluate, score, TOOLS, WEIGHTS

router = APIRouter(prefix='/workspaces/{workspace_id}/team', tags=['Agent team'])


def get_agent(workspace_id, agent_id, db):
    verify_workspace(workspace_id, db)
    agent = db.query(ResearchAgent).filter_by(workspace_id=workspace_id, id=agent_id).first()
    if not agent:
        raise HTTPException(404, 'Agent not found')
    return agent


@router.get('')
def team(workspace_id: str, db: Session = Depends(get_db)):
    verify_workspace(workspace_id, db)
    result = []
    for agent in initialize(workspace_id, db):
        history, performance = evaluations(agent, db)
        tasks = db.query(AgentTask).filter_by(workspace_id=workspace_id, agent_name=agent.name).order_by(AgentTask.created_at.desc()).limit(50).all()
        result.append({'id': agent.id, 'name': agent.name, 'state': agent.state, 'configuration': agent.configuration,
            'versions': agent.versions, 'events': agent.events, 'score': performance, 'weights': WEIGHTS,
            'evaluations': [{'id': e.id, 'task_id': e.task_id, 'components': e.components, 'feedback': e.feedback, 'score': score(e.components), 'created_at': e.created_at} for e in history],
            'tasks': [{'id': t.id, 'description': t.task_description, 'status': t.status, 'selection_reason': (t.task_input or {}).get('selection_reason')} for t in tasks]})
    return result


class AgentProposal(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    role: str = Field(min_length=1, max_length=100)
    instructions: str = Field(min_length=10, max_length=10000)
    capabilities: list[str] = Field(min_length=1, max_length=20)
    allowed_tools: list[str] = Field(default_factory=lambda: sorted(TOOLS))


@router.post('')
def propose(workspace_id: str, payload: AgentProposal, db: Session = Depends(get_db)):
    verify_workspace(workspace_id, db)
    if not payload.name.strip() or not set(payload.allowed_tools) <= TOOLS:
        raise HTTPException(422, 'Use a name and supported read/proposal tools only')
    if db.query(ResearchAgent).filter_by(workspace_id=workspace_id, name=payload.name).first():
        raise HTTPException(409, 'Agent name already exists')
    config = {'role': payload.role, 'description': payload.instructions, 'system_instructions': payload.instructions,
        'capabilities': payload.capabilities, 'supported_task_types': payload.capabilities, 'allowed_tools': payload.allowed_tools,
        'version': 1, 'core': False, 'parent_agent_id': None}
    agent = ResearchAgent(id=f'agent-{uuid.uuid4().hex}', workspace_id=workspace_id, name=payload.name,
        state='proposed', configuration=config, versions=[], events=[{'action': 'proposed', 'at': datetime.now(timezone.utc).isoformat(), 'reason': 'Researcher requested specialist configuration'}])
    db.add(agent); db.commit()
    return {'id': agent.id, 'state': agent.state}


class AgentAction(BaseModel):
    action: Literal['approve', 'reject', 'pause', 'resume', 'retire', 'propose_rollback']
    version: int | None = None


@router.post('/{agent_id}/action')
def action(workspace_id: str, agent_id: str, payload: AgentAction, db: Session = Depends(get_db)):
    agent = get_agent(workspace_id, agent_id, db)
    previous = dict(agent.configuration)
    transitions = {'approve': ({'proposed', 'awaiting_approval'}, 'idle'), 'reject': ({'proposed'}, 'retired'),
        'pause': ({'idle', 'active'}, 'paused'), 'resume': ({'paused'}, 'idle'), 'retire': ({'idle', 'paused', 'active'}, 'retired')}
    if payload.action == 'propose_rollback':
        version = next((v for v in agent.versions if v['version'] == payload.version), None)
        if not version or agent.state not in {'idle', 'paused', 'active'}:
            raise HTTPException(422, 'Select a saved configuration on an available agent')
        agent.configuration = {**agent.configuration, 'pending_configuration': version}
        agent.state = 'awaiting_approval'
    else:
        allowed, state = transitions[payload.action]
        if agent.state not in allowed:
            raise HTTPException(409, f'Cannot {payload.action} an agent in {agent.state}')
        if payload.action == 'approve':
            config = dict(agent.configuration.get('pending_configuration') or agent.configuration)
            config.pop('pending_configuration', None)
            config['version'] = len(agent.versions) + 1
            agent.configuration = config
            agent.versions = [*agent.versions, config]
        agent.state = state
    agent.events = [*agent.events, {'action': payload.action, 'previous_configuration': previous,
        'new_configuration': agent.configuration, 'approval_status': 'pending' if payload.action == 'propose_rollback' else 'researcher_decision',
        'at': datetime.now(timezone.utc).isoformat()}]
    db.commit()
    return {'id': agent.id, 'state': agent.state}


class Feedback(BaseModel):
    quality: float | None = Field(default=None, ge=0, le=100)
    text: str = Field(default='', max_length=4000)
    corrections: int = Field(default=0, ge=0)


@router.post('/tasks/{task_id}/feedback')
def feedback(workspace_id: str, task_id: str, payload: Feedback, db: Session = Depends(get_db)):
    verify_workspace(workspace_id, db)
    task = db.query(AgentTask).filter_by(workspace_id=workspace_id, id=task_id).first()
    if not task:
        raise HTTPException(404, 'Task not found')
    if task.status not in {'approved', 'completed', 'rejected'}:
        raise HTTPException(409, 'Review the task before evaluating it')
    row = evaluate(task, db)
    if row is None:
        raise HTTPException(409, 'Legacy task has no recorded agent configuration')
    row.feedback = payload.model_dump()
    row.components = {**row.components, 'output_quality': payload.quality}
    db.commit()
    return {'score': score(row.components), 'components': row.components}
