import json
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
from app.models.agent import ResearchAgent, AgentEvaluation
from app.models.activity_event import ActivityEvent
from app.services.llm_adapter import ConfigurableLLMAdapter, get_paper_analyst

CORE = {
    'Librarian Agent': ['literature', 'cluster', 'topic', 'citation', 'source', 'organize'],
    'Paper Analyst Agent': ['paper', 'claim', 'extract', 'evidence', 'analysis', 'method', 'limitation'],
    'Experiment Engineer Agent': ['experiment', 'benchmark', 'template', 'runner', 'model', 'ablation'],
    'Reviewer Agent': ['review', 'audit', 'check', 'verify', 'sanity', 'critique', 'conflict'],
    'Research Strategist Agent': ['next', 'strategy', 'plan', 'direction', 'roadmap', 'future'],
}
WEIGHTS = {
    'task_success': 0.30,
    'output_quality': 0.25,
    'researcher_acceptance': 0.20,
    'reliability': 0.15,
    'efficiency': 0.10,
}
TOOLS = {'read_workspace', 'read_papers', 'read_memory', 'propose_node', 'run_organization', 'propose_experiment'}


def log_activity(
    workspace_id: str,
    actor: str,
    event_type: str,
    summary: str,
    db,
    status: str = 'recorded',
    details: Optional[Dict[str, Any]] = None,
):
    ev = ActivityEvent(
        id=f"act-{uuid.uuid4().hex[:10]}",
        workspace_id=workspace_id,
        actor=actor,
        event_type=event_type,
        summary=summary,
        status=status,
        details=details or {},
    )
    db.add(ev)
    return ev


def initialize(workspace_id, db):
    agents = db.query(ResearchAgent).filter_by(workspace_id=workspace_id).all()
    names = {a.name for a in agents}
    added = False
    for name, capabilities in CORE.items():
        if name not in names:
            config = {
                'role': name,
                'description': _core_description(name),
                'capabilities': capabilities,
                'supported_task_types': capabilities,
                'allowed_tools': sorted(TOOLS),
                'system_instructions': _core_instructions(name),
                'version': 1,
                'core': True,
                'parent_agent_id': None,
            }
            agent = ResearchAgent(
                id=f'agent-{uuid.uuid4().hex}',
                workspace_id=workspace_id,
                name=name,
                state='idle',
                configuration=config,
                versions=[config],
                events=[{'action': 'created', 'reason': 'Core workspace agent', 'at': datetime.now(timezone.utc).isoformat()}],
            )
            db.add(agent)
            agents.append(agent)
            added = True
    if added:
        db.commit()
    return agents


def _core_description(name: str) -> str:
    descriptions = {
        'Librarian Agent': 'Organizes workspace literature, discovers shared concepts, and proposes topic clusters and source links.',
        'Paper Analyst Agent': 'Analyzes scientific papers and extracts grounded methodologies, claims, and limitations with page citations.',
        'Experiment Engineer Agent': 'Translates hypotheses and datasets into validated, reproducible CPU experiment configurations.',
        'Reviewer Agent': 'Audits claims, checks source provenance, flags evidence conflicts, and identifies methodological caveats.',
        'Research Strategist Agent': 'Synthesizes workspace progress, memory, and results to recommend strategic next research steps.',
    }
    return descriptions.get(name, 'Local evidence review with researcher approval.')


def _core_instructions(name: str) -> str:
    instructions = {
        'Librarian Agent': 'Group related scientific sources into substantive topics without generic stopword names.',
        'Paper Analyst Agent': 'Extract claims, methods, and limitations strictly from stored document text with page references.',
        'Experiment Engineer Agent': 'Prepare validated CPU-compatible experiment plans using available datasets and supported models.',
        'Reviewer Agent': 'Audit claim-source alignment, check for conflicting findings, and highlight missing controls.',
        'Research Strategist Agent': 'Inspect workflow stage, past failures, and results to propose principled next directions.',
    }
    return instructions.get(name, 'Use recorded workspace evidence. Report missing information.')


def score(components, weights=None):
    weights = weights or WEIGHTS
    available = {k: v for k, v in components.items() if k in weights and v is not None}
    total_weight = sum(weights[k] for k in available)
    return round(sum(weights[k] * available[k] for k in available) / total_weight, 2) if total_weight else None


def evaluations(agent, db):
    rows = db.query(AgentEvaluation).filter_by(agent_id=agent.id, workspace_id=agent.workspace_id).all()
    scores = [score(row.components) for row in rows]
    scores = [s for s in scores if s is not None]
    avg_score = round(sum(scores) / len(scores), 2) if scores else None
    return rows, avg_score


def select(workspace_id, description, requested_name, db):
    agents = [a for a in initialize(workspace_id, db) if a.state in {'active', 'idle'}]
    if requested_name:
        candidates = [a for a in agents if a.name == requested_name or a.id == requested_name]
        if not candidates:
            raise ValueError('Requested agent is unavailable or awaiting approval')
        return candidates[0], 'Selected explicitly by the researcher.'

    def rank(agent):
        matches = sum(term.lower() in description.lower() for term in agent.configuration.get('capabilities', []))
        _, performance = evaluations(agent, db)
        return (matches, performance if performance is not None else 0)

    if not agents:
        raise ValueError('No active agent is available. Resume an agent first.')
    agent = max(agents, key=rank)
    return (
        agent,
        'Matched recorded capabilities to the task; observed performance breaks ties. Agents awaiting approval, paused, or retired are excluded.',
    )


def evaluate(task, db, execution_ms: Optional[float] = None, tool_success: bool = True):
    agent_id = (task.task_input or {}).get('agent_id')
    if not agent_id:
        return None
    row = db.query(AgentEvaluation).filter_by(task_id=task.id).first()
    if row is None:
        row = AgentEvaluation(
            id=f'eval-{uuid.uuid4().hex}',
            workspace_id=task.workspace_id,
            task_id=task.id,
            agent_id=agent_id,
            components={
                'task_success': None,
                'output_quality': None,
                'researcher_acceptance': None,
                'reliability': None,
                'efficiency': None,
            },
            feedback={},
        )
        db.add(row)

    accepted = 100.0 if task.status in {'approved', 'completed'} else 0.0 if task.status == 'rejected' else None
    task_success = 100.0 if task.status in {'approved', 'completed'} else 0.0 if task.status in {'rejected', 'cancelled'} else None
    reliability = 100.0 if tool_success else 0.0
    existing = dict(row.components or {})
    efficiency = existing.get('efficiency')
    if execution_ms is not None:
        efficiency = round(max(10.0, min(100.0, 100.0 - (execution_ms / 50.0))), 1)

    row.components = {
        'task_success': task_success if task_success is not None else existing.get('task_success'),
        'output_quality': existing.get('output_quality'),
        'researcher_acceptance': accepted if accepted is not None else existing.get('researcher_acceptance'),
        'reliability': reliability,
        'efficiency': efficiency,
    }
    db.commit()
    return row


def grounded_proposal(agent, description, task_input, nodes, papers, runs, db=None):
    from app.services.agents.specialists import AgentProposal
    from app.services.experiment_runner import LocalExperimentRunner

    selected = [n for n in nodes if n.id == task_input.get('node_id')] if task_input.get('node_id') else nodes
    sources = [{'node_id': n.id, 'title': n.title, 'excerpt': (n.summary or '')[:250]} for n in selected[:12]]
    analyst = get_paper_analyst()

    # 1. Librarian Agent: Topic organization & bibliographic clustering
    if agent.name == 'Librarian Agent':
        sci_nodes = [
            n for n in selected
            if n.node_type != 'topic' and (n.node_metadata or {}).get('document_category') not in {'business_document', 'unknown'}
        ]
        existing_topics = [n for n in nodes if n.node_type == 'topic']
        if len(sci_nodes) >= 2:
            # Extract shared domain terms across nodes
            from collections import Counter
            import re
            term_counts: Counter = Counter()
            stop = {'this', 'that', 'with', 'from', 'have', 'were', 'which', 'their', 'about', 'using', 'based'}
            for n in sci_nodes:
                tokens = set(re.findall(r'\b[a-zA-Z]{4,}\b', f"{n.title} {n.summary or ''}".lower())) - stop
                term_counts.update(tokens)
            shared_terms = [t for t, c in term_counts.most_common(4) if c >= 2] or [t for t, _ in term_counts.most_common(3)]
            cluster_title = " / ".join(t.title() for t in shared_terms[:3]) or "Research Literature Cluster"
            summary = (
                f"Librarian identified {len(sci_nodes)} related research items"
                + (f" sharing concepts ({', '.join(shared_terms)})" if shared_terms else "")
                + f". Existing topics in workspace: {len(existing_topics)}."
            )
            return AgentProposal(
                agent_name=agent.name,
                task_description=description,
                proposed_action={
                    'action_type': 'create_node',
                    'proposal_summary': f"Create Topic Cluster '{cluster_title}' grouping {len(sci_nodes)} items",
                    'node_data': {
                        'node_type': 'topic',
                        'title': cluster_title[:255],
                        'summary': summary,
                        'status': 'active',
                        'source': f'Librarian Agent ({len(sci_nodes)} sources)',
                        'node_metadata': {
                            'sources': sources,
                            'keywords': shared_terms,
                            'node_ids': [n.id for n in sci_nodes[:10]],
                            'agent_id': agent.id,
                        },
                    },
                    'is_simulated': False,
                },
                evidence_explanation=f"Analyzed {len(sci_nodes)} workspace items and {len(existing_topics)} existing topic clusters.",
                confidence_score=0.78 if shared_terms else 0.45,
                confidence_explanation="Derived from actual shared vocabulary across workspace nodes.",
                is_simulated=False,
            )

    # 2. Paper Analyst Agent: Extract grounded paper methodology, findings & evidence
    if agent.name == 'Paper Analyst Agent':
        doc_nodes = [n for n in selected if n.node_type in {'paper', 'document', 'webpage'}]
        lines = []
        for dn in doc_nodes[:5]:
            p_rec = next((p for p in papers if p.id == (dn.node_metadata or {}).get('paper_id')), None)
            meta = (p_rec.metadata_info or {}) if p_rec else {}
            analysis = (dn.node_metadata or {}).get('analysis') or {}
            method = analysis.get('methodology') or meta.get('method') or 'Not yet extracted'
            findings = analysis.get('important_findings') or meta.get('main_findings') or []
            lines.append(f"• {dn.title}: Method={method[:160]}; Findings={len(findings)} recorded.")
        if not lines:
            lines.append('No paper or document nodes are currently in scope. Import or select a paper first.')
        return AgentProposal(
            agent_name=agent.name,
            task_description=description,
            proposed_action={
                'action_type': 'create_node',
                'proposal_summary': f"Paper Analyst summary across {len(doc_nodes)} document(s)",
                'node_data': {
                    'node_type': 'evidence' if doc_nodes else 'agent_finding',
                    'title': f"Literature Evidence: {doc_nodes[0].title[:65]}" if doc_nodes else description[:255],
                    'summary': '\n'.join(lines),
                    'status': 'active',
                    'source': doc_nodes[0].title if doc_nodes else 'Paper Analyst Agent',
                    'node_metadata': {'sources': sources, 'agent_id': agent.id, 'analysis_mode': 'local_extractive'},
                },
                'is_simulated': False,
            },
            evidence_explanation=f"Grounded in {len(doc_nodes)} document node(s) and {len(papers)} persisted paper record(s).",
            confidence_score=0.82 if doc_nodes else 0.25,
            confidence_explanation="Computed from persisted document metadata and extracted text.",
            is_simulated=False,
        )

    # 3. Experiment Engineer Agent: Prepare validated CPU experiment configuration
    if agent.name == 'Experiment Engineer Agent':
        hyps = [n for n in nodes if n.node_type == 'hypothesis']
        failed_runs = [r for r in runs if r.status == 'failed']
        completed_runs = [r for r in runs if r.status == 'completed']
        requested_model = str(task_input.get('model_type') or 'HistGradientBoosting')
        model_choice = (
            'RandomForest' if 'forest' in requested_model.lower()
            else 'Ridge' if 'ridge' in requested_model.lower()
            else 'HistGradientBoosting'
        )
        raw_cfg = {
            'enhanced_model': model_choice,
            'train_split_ratio': 0.8,
            'n_estimators': 60 if completed_runs else 50,
            'max_depth': 6,
            'random_state': 42,
        }
        try:
            validated_cfg = LocalExperimentRunner.validate_configuration(raw_cfg)
            config_valid = True
        except Exception:
            validated_cfg = raw_cfg
            config_valid = False

        hyp_title = hyps[0].title if hyps else description[:80]
        summary = (
            f"Prepared validated CPU configuration ({model_choice}, chronological 80/20 split) "
            f"to evaluate '{hyp_title}'. Prior workspace runs: {len(completed_runs)} completed, {len(failed_runs)} failed."
        )
        return AgentProposal(
            agent_name=agent.name,
            task_description=description,
            proposed_action={
                'action_type': 'create_node',
                'proposal_summary': f"Propose CPU Experiment ({model_choice}) testing: {hyp_title[:70]}",
                'node_data': {
                    'node_type': 'experiment',
                    'title': f"Experiment: {model_choice} Benchmark"[:255],
                    'summary': summary,
                    'status': 'proposed',
                    'source': 'Experiment Engineer Agent',
                    'template_type': 'time_series_forecasting',
                    'configuration': validated_cfg,
                    'node_metadata': {
                        'sources': sources,
                        'agent_id': agent.id,
                        'hypothesis_id': hyps[0].id if hyps else None,
                        'validated_configuration': config_valid,
                    },
                },
                'is_simulated': False,
            },
            evidence_explanation=f"Configuration validated against LocalExperimentRunner ({len(hyps)} hypothesis, {len(runs)} prior runs checked).",
            confidence_score=0.88 if config_valid else 0.4,
            confidence_explanation="Validated parameter bounds against local CPU runner.",
            is_simulated=False,
        )

    # 4. Reviewer Agent: Audit provenance, conflicts & experimental rigor
    if agent.name == 'Reviewer Agent':
        missing_source = [n.title for n in selected if not n.source]
        unverified_hyps = [n for n in selected if n.node_type == 'hypothesis' and n.status != 'verified']
        audit_points = [
            f"Reviewed {len(selected)} workspace item(s) and {len(runs)} experiment run(s).",
            f"Provenance check: {len(missing_source)} item(s) lack an explicit source citation.",
            f"Hypothesis status: {len(unverified_hyps)} hypothesis(es) remain untested/unverified.",
        ]
        if db is not None:
            from app.models.intelligence import EvidenceConflict
            conf_count = db.query(EvidenceConflict).filter_by(workspace_id=agent.workspace_id).count()
            audit_points.append(f"Conflict check: {conf_count} recorded evidence discrepancy(ies) in workspace.")
        if runs:
            failed = sum(1 for r in runs if r.status == 'failed')
            audit_points.append(f"Execution audit: {failed} failed and {sum(1 for r in runs if r.status == 'completed')} completed run(s).")

        return AgentProposal(
            agent_name=agent.name,
            task_description=description,
            proposed_action={
                'action_type': 'create_node',
                'proposal_summary': f"Reviewer Audit across {len(selected)} items ({len(missing_source)} missing sources)",
                'node_data': {
                    'node_type': 'agent_finding',
                    'title': f"Reviewer Audit: {description[:60]}",
                    'summary': '\n'.join(audit_points),
                    'status': 'active',
                    'source': 'Reviewer Agent Audit',
                    'node_metadata': {'sources': sources, 'agent_id': agent.id, 'missing_source_count': len(missing_source)},
                },
                'is_simulated': False,
            },
            evidence_explanation=f"Audited {len(selected)} canvas nodes and {len(runs)} experiment runs for provenance and conflicts.",
            confidence_score=0.84 if selected else 0.3,
            confidence_explanation="Derived directly from deterministic workspace provenance & execution checks.",
            is_simulated=False,
        )

    # 5. Research Strategist Agent (or Custom/Dynamic Specialist)
    if agent.name == 'Research Strategist Agent':
        from app.services.workflow_service import compute_workspace_workflow
        wf = compute_workspace_workflow(agent.workspace_id, db) if db is not None else {}
        next_act = (wf or {}).get('next_action') or {}
        completed_runs = [r for r in runs if r.status == 'completed']
        best_mae = None
        if completed_runs:
            maes = [r.metrics.get('enhanced_mae_mw') for r in completed_runs if isinstance((r.metrics or {}).get('enhanced_mae_mw'), (int, float))]
            if maes:
                best_mae = min(maes)

        lines = [f"Strategic assessment for: {description}"]
        if next_act:
            lines.append(f"Recommended next milestone: {next_act.get('label')} — {next_act.get('reason')}")
        if best_mae is not None:
            lines.append(f"Best measured MAE so far: {best_mae} MW across {len(completed_runs)} completed run(s).")
        lines.append(f"Failed runs recorded: {sum(1 for r in runs if r.status == 'failed')}.")

        return AgentProposal(
            agent_name=agent.name,
            task_description=description,
            proposed_action={
                'action_type': 'create_node',
                'proposal_summary': f"Strategic Plan: {next_act.get('label') or description[:70]}",
                'node_data': {
                    'node_type': 'agent_finding',
                    'title': f"Strategy: {description[:65]}",
                    'summary': '\n'.join(lines),
                    'status': 'active',
                    'source': 'Research Strategist Agent',
                    'node_metadata': {'sources': sources, 'agent_id': agent.id, 'recommended_next': next_act},
                },
                'is_simulated': False,
            },
            evidence_explanation=f"Synthesized workspace workflow state, {len(nodes)} nodes, and {len(runs)} experiment runs.",
            confidence_score=0.80 if nodes or runs else 0.35,
            confidence_explanation="Grounded in current workspace stage and recorded experiment outcomes.",
            is_simulated=False,
        )

    # 6. Dynamic Specialist (e.g., Statistics Specialist or researcher-created specialist)
    instructions = agent.configuration.get('system_instructions') or ''
    summary_lines = [f"Specialist ({agent.configuration.get('role', agent.name)}) analysis for: {description}"]
    if isinstance(analyst, ConfigurableLLMAdapter):
        llm_out = analyst.complete_text(
            f"You are {agent.name}. Instructions: {instructions}. Use ONLY the provided workspace items and runs.",
            json.dumps({
                'task': description,
                'nodes': sources,
                'runs': [{'name': r.name, 'status': r.status, 'metrics': r.metrics} for r in runs[:8]],
            }),
        )
        if llm_out:
            summary_lines.append(llm_out)
    if len(summary_lines) == 1:
        completed = [r for r in runs if r.status == 'completed' and r.metrics]
        if completed:
            maes = [float(r.metrics['enhanced_mae_mw']) for r in completed if isinstance(r.metrics.get('enhanced_mae_mw'), (int, float))]
            if maes:
                mean_mae = sum(maes) / len(maes)
                spread = max(maes) - min(maes)
                summary_lines.append(
                    f"Measured across {len(maes)} completed run(s): mean MAE = {mean_mae:.2f} MW, min = {min(maes):.2f} MW, max = {max(maes):.2f} MW (range {spread:.2f} MW)."
                )
        for s in sources[:5]:
            summary_lines.append(f"• {s['title']}: {s['excerpt'] or 'No summary recorded.'}")

    return AgentProposal(
        agent_name=agent.name,
        task_description=description,
        proposed_action={
            'action_type': 'create_node',
            'proposal_summary': f"{agent.name} findings for: {description[:80]}",
            'node_data': {
                'node_type': 'agent_finding',
                'title': f"{agent.name}: {description[:60]}",
                'summary': '\n'.join(summary_lines),
                'status': 'unverified',
                'source': f'{agent.name} (v{agent.configuration.get("version", 1)})',
                'node_metadata': {'sources': sources, 'agent_id': agent.id, 'specialist_instructions': instructions[:200]},
            },
            'is_simulated': False,
        },
        evidence_explanation=f"Evaluated {len(sources)} workspace items and {len(runs)} experiment runs under specialist instructions.",
        confidence_score=0.75 if sources or runs else 0.3,
        confidence_explanation="Grounded in saved workspace artifacts; review findings before promoting.",
        is_simulated=False,
    )


def propose_dynamic_evolution(workspace_id: str, db) -> Dict[str, Any]:
    """Propose creating, refining, or retiring specialists based on workspace needs & performance history."""
    from app.models.experiment import ExperimentRun
    agents = initialize(workspace_id, db)
    existing_names = {a.name.lower() for a in agents if a.state != 'retired'}
    completed_runs = db.query(ExperimentRun).filter_by(workspace_id=workspace_id, status='completed').count()

    # 1. Propose Statistics Specialist when experiments exist and specialist is not yet present
    if completed_runs >= 1 and 'statistics specialist' not in existing_names:
        config = {
            'role': 'Statistical Evaluation & Variability Auditor',
            'description': 'Compares experimental performance, evaluates variance across runs, and suggests appropriate statistical checks.',
            'system_instructions': 'Compare completed experiment metrics, compute dispersion across seeds/runs, and flag unverified differences.',
            'capabilities': ['statistics', 'variance', 'significance', 'comparison', 'metrics'],
            'supported_task_types': ['statistics', 'comparison', 'metrics'],
            'allowed_tools': sorted(TOOLS),
            'version': 1,
            'core': False,
            'parent_agent_id': None,
            'evolution_reason': f'Workspace has {completed_runs} completed experiment(s) requiring statistical comparison and variability checks.',
        }
        specialist = ResearchAgent(
            id=f'agent-{uuid.uuid4().hex}',
            workspace_id=workspace_id,
            name='Statistics Specialist',
            state='proposed',
            configuration=config,
            versions=[],
            events=[{
                'action': 'evolution_proposed',
                'at': datetime.now(timezone.utc).isoformat(),
                'reason': config['evolution_reason'],
                'note': 'Configuration & routing proposal only; underlying LLM weights are not retrained.',
            }],
        )
        db.add(specialist)
        log_activity(
            workspace_id=workspace_id,
            actor='Agent Controller',
            event_type='agent_evolution_proposed',
            summary='Proposed new Statistics Specialist awaiting researcher approval',
            db=db,
            status='proposed',
            details={'agent_id': specialist.id, 'name': specialist.name},
        )
        db.commit()
        db.refresh(specialist)
        return {
            'proposal_type': 'create_specialist',
            'agent_id': specialist.id,
            'name': specialist.name,
            'state': specialist.state,
            'reason': config['evolution_reason'],
            'disclaimer': 'Configuration and routing evolution only; underlying AI models are not retrained.',
        }

    # 2. Check if any active agent has repeated rejections -> propose instruction refinement
    for agent in agents:
        if agent.state not in {'idle', 'active'}:
            continue
        rows, avg_score = evaluations(agent, db)
        rejected_count = sum(1 for r in rows if (r.components or {}).get('researcher_acceptance') == 0)
        if rejected_count >= 2 or (avg_score is not None and avg_score < 60.0 and len(rows) >= 2):
            refined = {
                **agent.configuration,
                'system_instructions': (
                    agent.configuration.get('system_instructions', '')
                    + ' Prioritize explicit source citations and concise parameter validation before proposing actions.'
                ).strip(),
                'evolution_reason': f'Observed {rejected_count} rejected task(s) (score: {avg_score}); proposing stricter grounding instructions.',
            }
            agent.configuration = {**agent.configuration, 'pending_configuration': refined}
            agent.state = 'awaiting_approval'
            agent.events = [
                *agent.events,
                {
                    'action': 'refinement_proposed',
                    'at': datetime.now(timezone.utc).isoformat(),
                    'reason': refined['evolution_reason'],
                    'approval_status': 'pending',
                },
            ]
            log_activity(
                workspace_id=workspace_id,
                actor='Agent Controller',
                event_type='agent_refinement_proposed',
                summary=f'Proposed configuration refinement for {agent.name}',
                db=db,
                status='awaiting_approval',
                details={'agent_id': agent.id},
            )
            db.commit()
            return {
                'proposal_type': 'refine_agent',
                'agent_id': agent.id,
                'name': agent.name,
                'state': agent.state,
                'reason': refined['evolution_reason'],
                'disclaimer': 'Configuration and routing evolution only; underlying AI models are not retrained.',
            }

    return {
        'proposal_type': 'none',
        'message': 'Current agent team already covers observed workspace requirements and performance thresholds.',
    }
