import uuid
from typing import Dict, Any, List, Optional
from sqlalchemy.orm import Session
from app.models.canvas import CanvasNode, CanvasEdge
from app.schemas.snapshot import ResearchDNALineageResponse, LineageChainStep


class LineageService:
    """Computes, validates, and connects the Research DNA lineage chain:
    Question → Evidence → Hypothesis → Experiment → Result → Next Experiment
    """

    STAGES = ["question", "evidence", "hypothesis", "experiment", "result", "next_direction"]

    @staticmethod
    def get_lineage(workspace_id: str, db: Session) -> ResearchDNALineageResponse:
        """Extracts the research lineage chain and evaluates completeness across the workspace graph."""
        nodes = db.query(CanvasNode).filter(CanvasNode.workspace_id == workspace_id).all()
        edges = db.query(CanvasEdge).filter(CanvasEdge.workspace_id == workspace_id).all()

        nodes_by_type: Dict[str, List[CanvasNode]] = {
            "question": [],
            "evidence": [],
            "paper": [],
            "hypothesis": [],
            "experiment": [],
            "result": [],
            "topic": [],
        }

        for n in nodes:
            t = (n.node_type or "").lower()
            if t in nodes_by_type:
                nodes_by_type[t].append(n)

        # Map to 6 canonical lineage stages:
        # 1. Question
        q_node = nodes_by_type["question"][0] if nodes_by_type["question"] else None
        # 2. Evidence (Prefer dedicated evidence node; fall back to paper/document when absent)
        ev_node = (
            nodes_by_type["evidence"][0]
            if nodes_by_type["evidence"]
            else (nodes_by_type["paper"][0] if nodes_by_type["paper"] else None)
        )
        # 3. Hypothesis
        hyp_node = nodes_by_type["hypothesis"][0] if nodes_by_type["hypothesis"] else None
        # 4. Experiment
        exp_node = nodes_by_type["experiment"][0] if nodes_by_type["experiment"] else None
        # 5. Result
        res_node = nodes_by_type["result"][0] if nodes_by_type["result"] else None
        # 6. Next Direction / Next Experiment
        # Look for topic or second question/experiment linked from result
        next_node = None
        if res_node:
            # Check edges originating from res_node
            outgoing_from_res = [e.target for e in edges if e.source == res_node.id]
            for n in nodes:
                if n.id in outgoing_from_res and n.id != res_node.id:
                    next_node = n
                    break
        if not next_node and len(nodes_by_type["topic"]) > 0:
            next_node = nodes_by_type["topic"][0]
        elif not next_node and len(nodes_by_type["question"]) > 1:
            next_node = nodes_by_type["question"][1]

        stage_nodes = [
            ("question", q_node),
            ("evidence", ev_node),
            ("hypothesis", hyp_node),
            ("experiment", exp_node),
            ("result", res_node),
            ("next_direction", next_node),
        ]

        chain: List[LineageChainStep] = []
        missing_stages: List[str] = []
        populated_count = 0

        for stage_name, node in stage_nodes:
            if node:
                populated_count += 1
                chain.append(
                    LineageChainStep(
                        stage=stage_name,
                        node_id=node.id,
                        title=node.title,
                        summary=node.summary,
                        status=node.status,
                        created_at=node.created_at.isoformat() if node.created_at else None,
                    )
                )
            else:
                missing_stages.append(stage_name)
                chain.append(
                    LineageChainStep(
                        stage=stage_name,
                        node_id=None,
                        title=f"Missing {stage_name.replace('_', ' ').title()}",
                        summary=None,
                        status="pending",
                        created_at=None,
                    )
                )

        completeness_score = round(populated_count / len(LineageService.STAGES), 2)

        # Collect relevant connecting lineage edges
        active_node_ids = {n.id for _, n in stage_nodes if n}
        lineage_edges = []
        for e in edges:
            if e.source in active_node_ids and e.target in active_node_ids:
                lineage_edges.append({
                    "id": e.id,
                    "source": e.source,
                    "target": e.target,
                    "label": e.label,
                    "edge_type": e.edge_type,
                })

        return ResearchDNALineageResponse(
            workspace_id=workspace_id,
            chain=chain,
            completeness_score=completeness_score,
            missing_stages=missing_stages,
            total_nodes=len(nodes),
            total_edges=len(edges),
            lineage_edges=lineage_edges,
        )

    @staticmethod
    def auto_connect_lineage(workspace_id: str, db: Session) -> Dict[str, Any]:
        """Automatically creates missing canonical edges between sequential stages in the research lineage."""
        lineage = LineageService.get_lineage(workspace_id, db)
        step_dict = {step.stage: step for step in lineage.chain if step.node_id}

        pairs = [
            ("question", "evidence", "investigates"),
            ("evidence", "hypothesis", "supports"),
            ("hypothesis", "experiment", "tested_by"),
            ("experiment", "result", "produces"),
            ("result", "next_direction", "informs"),
        ]

        edges = db.query(CanvasEdge).filter(CanvasEdge.workspace_id == workspace_id).all()
        existing_pairs = {(e.source, e.target) for e in edges}
        created_edges_count = 0

        for src_stage, tgt_stage, label in pairs:
            src_step = step_dict.get(src_stage)
            tgt_step = step_dict.get(tgt_stage)
            if src_step and tgt_step and src_step.node_id and tgt_step.node_id:
                pair = (src_step.node_id, tgt_step.node_id)
                # Check if edge or reverse edge exists
                if pair not in existing_pairs and (pair[1], pair[0]) not in existing_pairs:
                    edge_id = f"edge-lineage-{uuid.uuid4().hex[:8]}"
                    new_edge = CanvasEdge(
                        id=edge_id,
                        workspace_id=workspace_id,
                        source=src_step.node_id,
                        target=tgt_step.node_id,
                        label=label,
                        edge_type="smoothstep",
                    )
                    db.add(new_edge)
                    existing_pairs.add(pair)
                    created_edges_count += 1

        if created_edges_count > 0:
            db.commit()

        return {
            "workspace_id": workspace_id,
            "created_edges_count": created_edges_count,
            "lineage": LineageService.get_lineage(workspace_id, db).model_dump(),
        }
