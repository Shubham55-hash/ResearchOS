from typing import Any, Dict, List
from sqlalchemy.orm import Session
from app.models.workspace import Workspace
from app.models.canvas import CanvasNode
from app.models.experiment import ExperimentRun
from app.models.agent_task import AgentTask
from app.models.organization import OrganizationSuggestion


def compute_workspace_workflow(workspace_id: str, db: Session) -> Dict[str, Any]:
    """Derive research progress, live workspace counts, and the single primary recommended next action."""
    ws = db.query(Workspace).filter(Workspace.id == workspace_id).first()
    if not ws:
        return {}

    nodes: List[CanvasNode] = db.query(CanvasNode).filter(CanvasNode.workspace_id == workspace_id).all()
    runs: List[ExperimentRun] = db.query(ExperimentRun).filter(ExperimentRun.workspace_id == workspace_id).all()
    pending_tasks = db.query(AgentTask).filter(AgentTask.workspace_id == workspace_id, AgentTask.status == "proposed").count()
    pending_org = db.query(OrganizationSuggestion).filter(
        OrganizationSuggestion.workspace_id == workspace_id,
        OrganizationSuggestion.status == "proposed",
    ).count()

    docs = [n for n in nodes if n.node_type in {"paper", "document", "webpage"}]
    datasets = [n for n in nodes if n.node_type == "dataset"]
    analyzed_docs = [n for n in docs if isinstance((n.node_metadata or {}).get("analysis"), dict)]
    unanalyzed_docs = [n for n in docs if not isinstance((n.node_metadata or {}).get("analysis"), dict)]
    business_only = len(docs) > 0 and all((n.node_metadata or {}).get("document_category") == "business_document" for n in docs)
    hypotheses = [n for n in nodes if n.node_type == "hypothesis"]
    evidence_nodes = [n for n in nodes if n.node_type == "evidence"]

    completed_runs = [r for r in runs if r.status == "completed"]
    failed_runs = [r for r in runs if r.status == "failed"]
    pending_runs = [r for r in runs if r.status in {"proposed", "approved"}]
    pending_approvals = pending_tasks + pending_org + len([r for r in runs if r.status == "proposed"])

    stages = {
        "collect": len(docs) > 0 or len(datasets) > 0,
        "understand": len(analyzed_docs) > 0 or len(evidence_nodes) > 0,
        "hypothesize": len(hypotheses) > 0,
        "experiment": len(completed_runs) > 0 or len(failed_runs) > 0,
        "evaluate": len(completed_runs) > 0 and any(bool(r.metrics) for r in completed_runs),
        "share": False,
    }

    counts = {
        "sources": len(docs) + len(datasets),
        "evidence": len(evidence_nodes),
        "hypotheses": len(hypotheses),
        "completed_experiments": len(completed_runs),
        "pending_approvals": pending_approvals,
        "total_nodes": len(nodes),
    }

    accomplished: List[str] = []
    missing: List[str] = []
    if stages["collect"]:
        accomplished.append(f"Collected {len(docs)} document(s) and {len(datasets)} dataset(s).")
    else:
        missing.append("Import a research paper, document, or dataset.")

    if stages["understand"]:
        accomplished.append(f"Analyzed {len(analyzed_docs)} document(s).")
    else:
        missing.append("Analyze an uploaded document or extract key evidence.")

    if stages["hypothesize"] and not business_only:
        accomplished.append(f"Formulated {len(hypotheses)} hypothesis(es).")
    elif not business_only:
        missing.append("Formulate a testable hypothesis.")

    if stages["experiment"]:
        accomplished.append(f"Executed {len(completed_runs) + len(failed_runs)} CPU experiment(s).")
    elif not business_only:
        missing.append("Approve and run a supported CPU experiment.")

    if stages["evaluate"]:
        accomplished.append("Recorded actual experimental metrics and Passport.")
    elif not business_only:
        missing.append("Evaluate completed experiment results.")

    # Single primary recommended next action
    if not docs and not datasets:
        next_action = {
            "key": "import_document",
            "label": "Import Research Material",
            "reason": "Start by uploading a paper, document, or dataset.",
            "target_id": None,
        }
    elif unanalyzed_docs:
        next_action = {
            "key": "analyze_document",
            "label": "Analyze Document with AI",
            "reason": f"'{unanalyzed_docs[0].title}' has not been analyzed yet.",
            "target_id": unanalyzed_docs[0].id,
        }
    elif business_only:
        next_action = {
            "key": "keep_as_reference",
            "label": "Keep as Reference Document",
            "reason": "This workspace contains only business/administrative documents; no scientific hypotheses are generated.",
            "target_id": docs[0].id if docs else None,
        }
    elif failed_runs and not completed_runs:
        next_action = {
            "key": "investigate_failure",
            "label": "Investigate Experiment Failure",
            "reason": f"Experiment '{failed_runs[0].name}' failed and needs recovery.",
            "target_id": failed_runs[0].id,
        }
    elif pending_runs:
        next_action = {
            "key": "review_and_run",
            "label": "Review & Run Experiment",
            "reason": f"Experiment '{pending_runs[0].name}' is ready for approval and CPU execution.",
            "target_id": pending_runs[0].id,
        }
    elif not hypotheses:
        next_action = {
            "key": "generate_hypothesis",
            "label": "Create Hypothesis",
            "reason": "Document analysis is complete. Formulate a testable hypothesis.",
            "target_id": None,
        }
    elif not completed_runs:
        next_action = {
            "key": "design_experiment",
            "label": "Design CPU Experiment",
            "reason": "Test your hypothesis with a supported local CPU experiment.",
            "target_id": None,
        }
    else:
        next_action = {
            "key": "understand_results",
            "label": "Inspect Experiment Passport",
            "reason": f"Review measured metrics and reproducibility passport for '{completed_runs[0].name}'.",
            "target_id": completed_runs[0].id,
        }

    return {
        "workspace_id": workspace_id,
        "objective": ws.description or "",
        "stages": stages,
        "counts": counts,
        "accomplished": accomplished,
        "missing": missing,
        "next_action": next_action,
    }
