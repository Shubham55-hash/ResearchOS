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
from app.services.agents.registry import (
    initialize,
    evaluations,
    evaluate,
    score,
    propose_dynamic_evolution,
    log_activity,
    TOOLS,
    WEIGHTS,
)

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
        measured_keys = set()
        for ev in history:
            for k, v in (ev.components or {}).items():
                if v is not None:
                    measured_keys.add(k)
        unavailable_metrics = sorted(set(WEIGHTS.keys()) - measured_keys)
        result.append({
            'id': agent.id,
            'name': agent.name,
            'state': agent.state,
            'configuration': agent.configuration,
            'versions': agent.versions,
            'events': agent.events,
            'score': performance,
            'weights': WEIGHTS,
            'available_metrics': sorted(measured_keys),
            'unavailable_metrics': unavailable_metrics,
            'evaluations': [{'id': e.id, 'task_id': e.task_id, 'components': e.components, 'feedback': e.feedback, 'score': score(e.components), 'created_at': e.created_at} for e in history],
            'tasks': [{'id': t.id, 'description': t.task_description, 'status': t.status, 'selection_reason': (t.task_input or {}).get('selection_reason')} for t in tasks],
        })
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
    log_activity(
        workspace_id=workspace_id,
        actor='Researcher',
        event_type=f'agent_{payload.action}',
        summary=f'{payload.action.replace("_", " ").title()} applied to {agent.name} (state: {agent.state})',
        db=db,
        status=agent.state,
        details={'agent_id': agent.id},
    )
    db.commit()
    return {'id': agent.id, 'state': agent.state}


class AgentEditPayload(BaseModel):
    role: str | None = Field(default=None, max_length=100)
    instructions: str | None = Field(default=None, max_length=10000)
    capabilities: list[str] | None = None
    allowed_tools: list[str] | None = None


@router.put('/{agent_id}/edit')
def edit_agent_configuration(workspace_id: str, agent_id: str, payload: AgentEditPayload, db: Session = Depends(get_db)):
    """Feature 22: Edit a specialist's role, instructions, capabilities, or tools."""
    agent = get_agent(workspace_id, agent_id, db)
    if payload.allowed_tools is not None and not set(payload.allowed_tools) <= TOOLS:
        raise HTTPException(422, 'Unsupported tool in allowed_tools')
    cfg = dict(agent.configuration or {})
    if payload.role is not None and payload.role.strip():
        cfg['role'] = payload.role.strip()
    if payload.instructions is not None and len(payload.instructions.strip()) >= 10:
        cfg['system_instructions'] = payload.instructions.strip()
        cfg['description'] = payload.instructions.strip()
    if payload.capabilities is not None and len(payload.capabilities) > 0:
        cfg['capabilities'] = payload.capabilities
        cfg['supported_task_types'] = payload.capabilities
    if payload.allowed_tools is not None:
        cfg['allowed_tools'] = payload.allowed_tools

    if agent.state in {'idle', 'active', 'paused'}:
        cfg['version'] = len(agent.versions) + 1
        agent.versions = [*agent.versions, cfg]
    agent.configuration = cfg
    agent.events = [*agent.events, {'action': 'edited', 'at': datetime.now(timezone.utc).isoformat(), 'version': cfg.get('version')}]
    log_activity(
        workspace_id=workspace_id,
        actor='Researcher',
        event_type='agent_edited',
        summary=f'Updated configuration for {agent.name} (v{cfg.get("version", 1)})',
        db=db,
        status=agent.state,
        details={'agent_id': agent.id},
    )
    db.commit()
    return {'id': agent.id, 'state': agent.state, 'configuration': agent.configuration}


@router.post('/evolve/propose')
def evolve_team(workspace_id: str, db: Session = Depends(get_db)):
    """Feature 22: Analyze workspace needs & agent outcomes to propose dynamic specialist evolution."""
    verify_workspace(workspace_id, db)
    return propose_dynamic_evolution(workspace_id, db)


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
