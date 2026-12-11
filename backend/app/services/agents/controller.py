import time
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
from sqlalchemy.orm import Session

from app.models.agent_task import AgentTask
from app.models.canvas import CanvasEdge, CanvasNode
from app.models.experiment import ExperimentRun
from app.models.paper import Paper
from app.services.agents.registry import evaluate, grounded_proposal, log_activity, select


class AgentController:
    """Orchestrates specialist agents, routes & delegates multi-step tasks, and enforces researcher governance."""

    def submit_task(
        self,
        workspace_id: str,
        task_description: str,
        task_input: Dict[str, Any],
        requested_agent: Optional[str],
        db: Session,
    ) -> AgentTask:
        """Executes specialist proposal generation and records audit log & performance metrics in SQLite."""
        t0 = time.perf_counter()
        task_input = dict(task_input or {})
        task_input.pop("shell_command", None)
        task_input.pop("exec", None)

        agent, reason = select(workspace_id, task_description, requested_agent, db)
        task_input = {
            **task_input,
            'agent_id': agent.id,
            'configuration_version': agent.configuration.get('version'),
            'selection_reason': reason,
        }

        existing_nodes = db.query(CanvasNode).filter(CanvasNode.workspace_id == workspace_id).all()
        if task_input.get('node_id') and not any(n.id == task_input['node_id'] for n in existing_nodes):
            raise ValueError('Selected item is not in this workspace')

        tools = set(agent.configuration.get('allowed_tools', []))
        if 'propose_node' not in tools:
            raise ValueError('This agent is not allowed to propose findings')

        proposal = grounded_proposal(
            agent,
            task_description,
            task_input,
            existing_nodes if 'read_workspace' in tools else [],
            db.query(Paper).filter_by(workspace_id=workspace_id).all() if 'read_papers' in tools else [],
            db.query(ExperimentRun).filter_by(workspace_id=workspace_id).all() if 'read_memory' in tools else [],
            db=db,
        )

        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        task = AgentTask(
            id=f"task-{uuid.uuid4().hex[:10]}",
            workspace_id=workspace_id,
            agent_name=agent.name,
            task_description=proposal.task_description,
            status="proposed",
            task_input=task_input,
            proposed_action=proposal.proposed_action,
            evidence_explanation=proposal.evidence_explanation,
            confidence_score=proposal.confidence_score,
            confidence_explanation=proposal.confidence_explanation,
            is_simulated=proposal.is_simulated,
        )
        db.add(task)
        log_activity(
            workspace_id=workspace_id,
            actor=agent.name,
            event_type="task_proposed",
            summary=f"{agent.name} prepared proposal: {proposal.proposed_action.get('proposal_summary', task_description)[:120]}",
            db=db,
            status="proposed",
            details={"task_id": task.id, "selection_reason": reason},
        )
        db.commit()
        db.refresh(task)
        evaluate(task, db, execution_ms=elapsed_ms, tool_success=True)
        return task

    def orchestrate_workflow(
        self,
        workspace_id: str,
        objective: str,
        node_id: Optional[str],
        db: Session,
    ) -> Dict[str, Any]:
        """Coordinate a multi-agent pipeline (Paper Analyst -> Reviewer -> Experiment Engineer -> Strategist)."""
        pipeline = [
            ("Paper Analyst Agent", f"Extract claims and methodology context for: {objective}"),
            ("Reviewer Agent", f"Audit evidence provenance and potential conflicts for: {objective}"),
            ("Experiment Engineer Agent", f"Prepare a validated CPU experiment configuration for: {objective}"),
            ("Research Strategist Agent", f"Recommend next research direction for: {objective}"),
        ]
        created_tasks: List[AgentTask] = []
        prev_task_id: Optional[str] = None
        for agent_name, desc in pipeline:
            t_in: Dict[str, Any] = {"orchestrated": True, "objective": objective}
            if node_id:
                t_in["node_id"] = node_id
            if prev_task_id:
                t_in["depends_on_task_id"] = prev_task_id
            try:
                t = self.submit_task(workspace_id, desc, t_in, agent_name, db)
                created_tasks.append(t)
                prev_task_id = t.id
            except ValueError:
                continue

        log_activity(
            workspace_id=workspace_id,
            actor="Agent Controller",
            event_type="workflow_orchestrated",
            summary=f"Coordinated {len(created_tasks)} specialist agent(s) for '{objective[:80]}'. Awaiting researcher approval.",
            db=db,
            status="proposed",
            details={"task_ids": [t.id for t in created_tasks]},
        )
        db.commit()
        return {
            "objective": objective,
            "tasks_created": len(created_tasks),
            "tasks": created_tasks,
            "combined_summary": " | ".join(
                f"{t.agent_name}: {(t.proposed_action or {}).get('proposal_summary', t.task_description)}"
                for t in created_tasks
            ),
        }

    def redirect_task(
        self,
        task: AgentTask,
        target_agent: str,
        reason: Optional[str],
        db: Session,
    ) -> AgentTask:
        """Researcher Control: Redirect a pending or paused task to another active specialist."""
        if task.status not in {"proposed", "paused"}:
            raise ValueError(f"Only proposed or paused tasks can be redirected. Current status: '{task.status}'.")
        t0 = time.perf_counter()
        agent, sel_reason = select(task.workspace_id, task.task_description, target_agent, db)
        if 'propose_node' not in set(agent.configuration.get('allowed_tools', [])):
            raise ValueError('This agent is not allowed to propose findings')
        existing_nodes = db.query(CanvasNode).filter(CanvasNode.workspace_id == task.workspace_id).all()
        tools = set(agent.configuration.get('allowed_tools', []))

        new_input = {
            **(task.task_input or {}),
            'agent_id': agent.id,
            'configuration_version': agent.configuration.get('version'),
            'redirected_from': task.agent_name,
            'redirect_reason': reason or 'Researcher redirected task',
            'selection_reason': sel_reason,
        }
        proposal = grounded_proposal(
            agent,
            task.task_description,
            new_input,
            existing_nodes if 'read_workspace' in tools else [],
            db.query(Paper).filter_by(workspace_id=task.workspace_id).all() if 'read_papers' in tools else [],
            db.query(ExperimentRun).filter_by(workspace_id=task.workspace_id).all() if 'read_memory' in tools else [],
            db=db,
        )
        task.agent_name = agent.name
        task.status = "proposed"
        task.task_input = new_input
        task.proposed_action = proposal.proposed_action
        task.evidence_explanation = proposal.evidence_explanation
        task.confidence_score = proposal.confidence_score
        task.confidence_explanation = proposal.confidence_explanation
        task.updated_at = datetime.now(timezone.utc)

        log_activity(
            workspace_id=task.workspace_id,
            actor="Researcher",
            event_type="task_redirected",
            summary=f"Redirected task '{task.task_description[:60]}' to {agent.name}",
            db=db,
            status="proposed",
            details={"task_id": task.id, "target_agent": agent.name, "reason": reason},
        )
        db.commit()
        db.refresh(task)
        evaluate(task, db, execution_ms=(time.perf_counter() - t0) * 1000.0, tool_success=True)
        return task

    def approve_task(self, task: AgentTask, db: Session) -> Dict[str, Any]:
        """Researcher Control: Approve proposal and materialize proposed node/edge directly on canvas."""
        if task.status != 'proposed':
            raise ValueError(f"Task cannot be approved from '{task.status}' state.")

        action = task.proposed_action or {}
        action_type = action.get("action_type")
        materialized_node_id = None
        materialized_edge_id = None
        nd: Dict[str, Any] = {}

        if action_type == "create_node" and "node_data" in action:
            nd = action["node_data"]
            existing_count = db.query(CanvasNode).filter(CanvasNode.workspace_id == task.workspace_id).count()
            pos_x = 200.0 + (existing_count * 35) % 400
            pos_y = 180.0 + (existing_count * 25) % 300

            node_id = f"node-{nd.get('node_type', 'hypo')}-{uuid.uuid4().hex[:8]}"
            node_metadata = {
                **(nd.get("node_metadata") or {}),
                "approved_from_task": task.id,
                "agent": task.agent_name,
            }

            if nd.get("node_type") == "experiment":
                exp_run_id = f"exp-{uuid.uuid4().hex[:10]}"
                exp_cfg = nd.get("configuration") or {
                    "enhanced_model": "HistGradientBoosting",
                    "train_split_ratio": 0.8,
                    "lag_hours": [1, 2, 24],
                    "rolling_windows": [6, 24],
                    "use_calendar_features": True,
                    "use_temperature_feature": True,
                    "random_state": 42,
                }
                exp_run = ExperimentRun(
                    id=exp_run_id,
                    workspace_id=task.workspace_id,
                    name=nd.get("title", task.task_description[:50]),
                    template_type=nd.get("template_type", "time_series_forecasting"),
                    status="proposed",
                    configuration=exp_cfg,
                    metrics={},
                    runtime_seconds=0.0,
                    logs=f"[SYSTEM] Approved from {task.agent_name} proposal. Awaiting researcher execution.\n",
                    predictions_summary=[],
                )
                db.add(exp_run)
                node_metadata["run_id"] = exp_run_id

            new_node = CanvasNode(
                id=node_id,
                workspace_id=task.workspace_id,
                node_type=nd.get("node_type", "hypothesis"),
                title=nd.get("title", "Proposed Node"),
                summary=nd.get("summary", ""),
                status=nd.get("status", "active"),
                source=nd.get("source", f"Proposed by {task.agent_name}"),
                position_x=pos_x,
                position_y=pos_y,
                node_metadata=node_metadata,
            )
            db.add(new_node)
            materialized_node_id = node_id

            source_ids = [s.get('node_id') for s in node_metadata.get('sources', []) if isinstance(s, dict)]
            primary_paper = db.query(CanvasNode).filter(
                CanvasNode.workspace_id == task.workspace_id,
                CanvasNode.id.in_(source_ids)
            ).first() if source_ids else None

            if primary_paper:
                edge_id = f"edge-{uuid.uuid4().hex[:8]}"
                new_edge = CanvasEdge(
                    id=edge_id,
                    workspace_id=task.workspace_id,
                    source=primary_paper.id,
                    target=node_id,
                    label="suggests",
                    edge_type="smoothstep",
                )
                db.add(new_edge)
                materialized_edge_id = edge_id

        task.status = "approved"
        task.updated_at = datetime.now(timezone.utc)
        log_activity(
            workspace_id=task.workspace_id,
            actor="Researcher",
            event_type="task_approved",
            summary=f"Approved {task.agent_name} proposal: {task.task_description[:100]}",
            db=db,
            status="approved",
            details={"task_id": task.id, "materialized_node_id": materialized_node_id},
        )
        db.commit()

        evaluate(task, db, tool_success=True)

        try:
            from app.services.snapshot_service import SnapshotService
            nd_type = nd.get("node_type", "") if action_type == "create_node" else ""
            if nd_type == "hypothesis":
                event_type = "hypothesis_created"
            elif nd_type == "experiment":
                event_type = "experiment_approved"
            else:
                event_type = "checkpoint"

            SnapshotService.capture_snapshot(
                workspace_id=task.workspace_id,
                event_type=event_type,
                title=f"Approved: {task.agent_name} Proposal",
                description=task.task_description[:200],
                db=db,
                extra_metadata={"task_id": task.id, "node_id": materialized_node_id},
            )
        except Exception:
            pass

        return {
            "status": "approved",
            "task_id": task.id,
            "materialized_node_id": materialized_node_id,
            "materialized_edge_id": materialized_edge_id,
        }

    def reject_task(self, task: AgentTask, db: Session) -> Dict[str, Any]:
        """Researcher Control: Reject proposal."""
        if task.status in ["approved", "cancelled"]:
            raise ValueError(f"Task cannot be rejected from '{task.status}' state.")

        task.status = "rejected"
        task.updated_at = datetime.now(timezone.utc)
        log_activity(
            workspace_id=task.workspace_id,
            actor="Researcher",
            event_type="task_rejected",
            summary=f"Rejected {task.agent_name} proposal: {task.task_description[:100]}",
            db=db,
            status="rejected",
            details={"task_id": task.id},
        )
        db.commit()
        evaluate(task, db, tool_success=True)
        return {"status": "rejected", "task_id": task.id}

    def edit_proposal(
        self,
        task: AgentTask,
        updates: Optional[Dict[str, Any]] = None,
        db: Optional[Session] = None,
        new_description: Optional[str] = None,
        new_action: Optional[Dict[str, Any]] = None,
        new_explanation: Optional[str] = None,
    ) -> AgentTask:
        """Researcher Control: Edit proposal before approval."""
        if task.status in ["approved", "completed"]:
            raise ValueError(f"Cannot edit task in '{task.status}' state.")

        if updates is None:
            updates = {}
        if new_description is not None:
            updates["task_description"] = new_description
        if new_explanation is not None:
            updates["evidence_explanation"] = new_explanation
        if new_action is not None:
            updates["proposed_action"] = new_action

        if "task_description" in updates and updates["task_description"]:
            task.task_description = updates["task_description"]
        if "evidence_explanation" in updates and updates["evidence_explanation"]:
            task.evidence_explanation = updates["evidence_explanation"]
        if "proposed_action" in updates and updates["proposed_action"]:
            task.proposed_action = {**(task.proposed_action or {}), **updates["proposed_action"]}

        task.updated_at = datetime.now(timezone.utc)
        if db is not None:
            db.commit()
            db.refresh(task)
        return task

    def pause_task(self, task: AgentTask, db: Session) -> Dict[str, Any]:
        """Researcher Control: Pause task."""
        if task.status not in {"proposed", "pending", "running"}:
            raise ValueError(f"Task in status '{task.status}' cannot be paused.")
        task.status = "paused"
        task.updated_at = datetime.now(timezone.utc)
        log_activity(
            workspace_id=task.workspace_id,
            actor="Researcher",
            event_type="task_paused",
            summary=f"Paused task assigned to {task.agent_name}",
            db=db,
            status="paused",
            details={"task_id": task.id},
        )
        db.commit()
        return {"status": "paused", "task_id": task.id}

    def resume_task(self, task: AgentTask, db: Session) -> Dict[str, Any]:
        """Researcher Control: Resume task."""
        if task.status != "paused":
            raise ValueError(f"Only paused tasks can be resumed. Current status: '{task.status}'.")
        task.status = "proposed"
        task.updated_at = datetime.now(timezone.utc)
        log_activity(
            workspace_id=task.workspace_id,
            actor="Researcher",
            event_type="task_resumed",
            summary=f"Resumed task assigned to {task.agent_name}",
            db=db,
            status="proposed",
            details={"task_id": task.id},
        )
        db.commit()
        return {"status": "proposed", "task_id": task.id}

    def cancel_task(self, task: AgentTask, db: Session) -> Dict[str, Any]:
        """Researcher Control: Cancel task."""
        if task.status in ["approved", "completed"]:
            raise ValueError("Cannot cancel a completed/approved task.")
        task.status = "cancelled"
        task.updated_at = datetime.now(timezone.utc)
        log_activity(
            workspace_id=task.workspace_id,
            actor="Researcher",
            event_type="task_cancelled",
            summary=f"Cancelled task: {task.task_description[:100]}",
            db=db,
            status="cancelled",
            details={"task_id": task.id},
        )
        db.commit()
        evaluate(task, db, tool_success=True)
        return {"status": "cancelled", "task_id": task.id}


agent_controller = AgentController()
