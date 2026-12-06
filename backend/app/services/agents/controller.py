import uuid
from datetime import datetime, timezone
from typing import Dict, Any, Optional
from sqlalchemy.orm import Session

from app.models.agent_task import AgentTask
from app.models.canvas import CanvasNode, CanvasEdge
from app.services.agents.specialists import (
    LibrarianAgent,
    PaperAnalystAgent,
    ExperimentEngineerAgent,
    ReviewerAgent,
    ResearchStrategistAgent,
    AgentProposal,
)


class AgentController:
    """Orchestrates specialist agents, selects appropriate roles, and enforces researcher governance."""

    def __init__(self):
        self.specialists = {
            "Librarian Agent": LibrarianAgent(),
            "Paper Analyst Agent": PaperAnalystAgent(),
            "Experiment Engineer Agent": ExperimentEngineerAgent(),
            "Reviewer Agent": ReviewerAgent(),
            "Research Strategist Agent": ResearchStrategistAgent(),
        }

    def select_specialist(self, description: str, requested_name: Optional[str] = None):
        """Intelligently routes the task to the most qualified specialist agent."""
        if requested_name and requested_name in self.specialists:
            return self.specialists[requested_name]

        desc_lower = description.lower()
        if any(k in desc_lower for k in ["next", "strategy", "strategic", "roadmap", "plan", "direction", "future"]):
            return self.specialists["Research Strategist Agent"]
        elif any(k in desc_lower for k in ["source", "literature", "cluster", "topic", "citation", "biblio"]):
            return self.specialists["Librarian Agent"]
        elif any(k in desc_lower for k in ["claim", "paper", "extract", "evidence", "abstract"]):
            return self.specialists["Paper Analyst Agent"]
        elif any(k in desc_lower for k in ["experiment", "benchmark", "template", "runner", "cv", "latency"]):
            return self.specialists["Experiment Engineer Agent"]
        elif any(k in desc_lower for k in ["review", "valid", "check", "audit", "sanity", "verify"]):
            return self.specialists["Reviewer Agent"]
        else:
            return self.specialists["Research Strategist Agent"]

    def submit_task(
        self,
        workspace_id: str,
        task_description: str,
        task_input: Dict[str, Any],
        requested_agent: Optional[str],
        db: Session,
    ) -> AgentTask:
        """Executes specialist proposal generation and records audit log in SQLite."""
        # Enforce security guideline: No arbitrary shell commands
        task_input.pop("shell_command", None)
        task_input.pop("exec", None)

        from app.services.agents.registry import select, grounded_proposal
        from app.models.paper import Paper
        from app.models.experiment import ExperimentRun
        agent, reason = select(workspace_id, task_description, requested_agent, db)
        task_input = {**task_input, 'agent_id': agent.id, 'configuration_version': agent.configuration.get('version'), 'selection_reason': reason}
        
        # Workspace context
        existing_nodes = db.query(CanvasNode).filter(CanvasNode.workspace_id == workspace_id).all()
        context = {
            "nodes_count": len(existing_nodes),
            "node_types": [n.node_type for n in existing_nodes],
        }

        # Generate proposal
        if task_input.get('node_id') and not any(n.id == task_input['node_id'] for n in existing_nodes):
            raise ValueError('Selected item is not in this workspace')
        tools = set(agent.configuration.get('allowed_tools', []))
        if 'propose_node' not in tools:
            raise ValueError('This agent is not allowed to propose findings')
        proposal = grounded_proposal(agent, task_description, task_input,
            existing_nodes if 'read_workspace' in tools else [],
            db.query(Paper).filter_by(workspace_id=workspace_id).all() if 'read_papers' in tools else [],
            db.query(ExperimentRun).filter_by(workspace_id=workspace_id).all() if 'read_memory' in tools else [])

        task = AgentTask(
            id=f"task-{uuid.uuid4().hex[:10]}",
            workspace_id=workspace_id,
            agent_name=proposal.agent_name,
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
        db.commit()
        db.refresh(task)
        return task

    def approve_task(self, task: AgentTask, db: Session) -> Dict[str, Any]:
        """Researcher Control: Approve proposal and materialize proposed node/edge directly on canvas."""
        if task.status != 'proposed':
            raise ValueError(f"Task cannot be approved from '{task.status}' state.")

        action = task.proposed_action or {}
        action_type = action.get("action_type")
        materialized_node_id = None
        materialized_edge_id = None

        if action_type == "create_node" and "node_data" in action:
            nd = action["node_data"]
            # Position new node relative to existing nodes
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
                from app.models.experiment import ExperimentRun
                exp_run_id = f"exp-{uuid.uuid4().hex[:10]}"
                exp_run = ExperimentRun(
                    id=exp_run_id,
                    workspace_id=task.workspace_id,
                    name=nd.get("title", task.task_description[:50]),
                    template_type=nd.get("template_type", "time_series_forecasting"),
                    status="proposed",
                    configuration={
                        "enhanced_model": "HistGradientBoosting",
                        "train_split_ratio": 0.8,
                        "lag_hours": [1, 2, 24],
                        "rolling_windows": [6, 24],
                        "use_calendar_features": True,
                        "use_temperature_feature": True,
                        "random_state": 42,
                    },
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

            # If workspace has a paper or primary question, connect it
            source_ids = [s.get('node_id') for s in node_metadata.get('sources', [])]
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
        db.commit()

        from app.services.agents.registry import evaluate
        evaluate(task, db)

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
        db.commit()
        from app.services.agents.registry import evaluate
        evaluate(task, db)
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
        db.commit()
        db.refresh(task)
        return task

    def pause_task(self, task: AgentTask, db: Session) -> Dict[str, Any]:
        """Researcher Control: Pause task."""
        if task.status != "proposed" and task.status != "pending" and task.status != "running":
            raise ValueError(f"Task in status '{task.status}' cannot be paused.")
        task.status = "paused"
        task.updated_at = datetime.now(timezone.utc)
        db.commit()
        return {"status": "paused", "task_id": task.id}

    def resume_task(self, task: AgentTask, db: Session) -> Dict[str, Any]:
        """Researcher Control: Resume task."""
        if task.status != "paused":
            raise ValueError(f"Only paused tasks can be resumed. Current status: '{task.status}'.")
        task.status = "proposed"
        task.updated_at = datetime.now(timezone.utc)
        db.commit()
        return {"status": "proposed", "task_id": task.id}

    def cancel_task(self, task: AgentTask, db: Session) -> Dict[str, Any]:
        """Researcher Control: Cancel task."""
        if task.status in ["approved", "completed"]:
            raise ValueError(f"Cannot cancel a completed/approved task.")
        task.status = "cancelled"
        task.updated_at = datetime.now(timezone.utc)
        db.commit()
        return {"status": "cancelled", "task_id": task.id}


agent_controller = AgentController()
