import uuid
from typing import List, Optional, Dict, Any
from sqlalchemy.orm import Session
from app.models.snapshot import WorkspaceSnapshot
from app.models.canvas import CanvasNode, CanvasEdge


class SnapshotService:
    """Manages immutable research graph snapshots for Research DNA and Time Machine replay."""

    @staticmethod
    def capture_snapshot(
        workspace_id: str,
        event_type: str,
        title: str,
        description: str,
        db: Session,
        extra_metadata: Optional[Dict[str, Any]] = None,
    ) -> WorkspaceSnapshot:
        """Captures the current state of the workspace canvas graph and stores it as an immutable snapshot."""
        nodes = db.query(CanvasNode).filter(CanvasNode.workspace_id == workspace_id).all()
        edges = db.query(CanvasEdge).filter(CanvasEdge.workspace_id == workspace_id).all()

        serialized_nodes = [
            {
                "id": n.id,
                "workspace_id": n.workspace_id,
                "title": n.title,
                "summary": n.summary,
                "node_type": n.node_type,
                "status": n.status,
                "source": n.source,
                "position_x": n.position_x,
                "position_y": n.position_y,
                "parent_id": n.parent_id,
                "node_metadata": n.node_metadata or {},
                "created_at": n.created_at.isoformat() if n.created_at else None,
                "updated_at": n.updated_at.isoformat() if n.updated_at else None,
            }
            for n in nodes
        ]

        serialized_edges = [
            {
                "id": e.id,
                "workspace_id": e.workspace_id,
                "source": e.source,
                "target": e.target,
                "source_handle": e.source_handle,
                "target_handle": e.target_handle,
                "label": e.label,
                "edge_type": e.edge_type,
                "rationale": e.rationale,
                "supporting_evidence": list(e.supporting_evidence or []),
                "approval_status": e.approval_status,
                "created_at": e.created_at.isoformat() if e.created_at else None,
                "updated_at": e.updated_at.isoformat() if e.updated_at else None,
            }
            for e in edges
        ]

        snapshot_data = {
            "nodes": serialized_nodes,
            "edges": serialized_edges,
            "metadata": extra_metadata or {},
        }

        snapshot_id = f"snap-{uuid.uuid4().hex[:12]}"
        snapshot = WorkspaceSnapshot(
            id=snapshot_id,
            workspace_id=workspace_id,
            event_type=event_type,
            title=title,
            description=description or "",
            node_count=len(serialized_nodes),
            edge_count=len(serialized_edges),
            snapshot_data=snapshot_data,
        )

        db.add(snapshot)
        db.commit()
        db.refresh(snapshot)
        return snapshot

    @staticmethod
    def list_snapshots(workspace_id: str, db: Session) -> List[WorkspaceSnapshot]:
        """Returns all snapshots for a workspace ordered chronologically for Time Machine replay."""
        return (
            db.query(WorkspaceSnapshot)
            .filter(WorkspaceSnapshot.workspace_id == workspace_id)
            .order_by(WorkspaceSnapshot.created_at.asc())
            .all()
        )

    @staticmethod
    def get_snapshot(workspace_id: str, snapshot_id: str, db: Session) -> Optional[WorkspaceSnapshot]:
        """Retrieves a single snapshot by ID."""
        return (
            db.query(WorkspaceSnapshot)
            .filter(
                WorkspaceSnapshot.workspace_id == workspace_id,
                WorkspaceSnapshot.id == snapshot_id,
            )
            .first()
        )

    @staticmethod
    def restore_snapshot(workspace_id: str, snapshot_id: str, db: Session) -> Optional[WorkspaceSnapshot]:
        """
        Explicitly restores the live canvas to match a historical snapshot state.
        This wipes and recreates live nodes/edges in SQLite matching the snapshot.
        """
        snapshot = SnapshotService.get_snapshot(workspace_id, snapshot_id, db)
        if not snapshot:
            return None

        # Preserve subsequent history: record a safety snapshot of live state prior to restoring
        SnapshotService.capture_snapshot(
            workspace_id=workspace_id,
            event_type="pre_restore",
            title=f"Pre-Restore State (before {snapshot.title[:40]})",
            description=f"Automatic preservation of live graph before restoring snapshot {snapshot.id}.",
            db=db,
            extra_metadata={"restoring_to_snapshot_id": snapshot.id},
        )

        # Clear existing live canvas and re-materialize snapshot atomically in one transaction
        try:
            db.query(CanvasEdge).filter(CanvasEdge.workspace_id == workspace_id).delete(synchronize_session=False)
            db.query(CanvasNode).filter(CanvasNode.workspace_id == workspace_id).delete(synchronize_session=False)
            db.flush()

            snap_nodes = snapshot.snapshot_data.get("nodes", [])
            for n in snap_nodes:
                new_node = CanvasNode(
                    id=n["id"],
                    workspace_id=workspace_id,
                    title=n.get("title", ""),
                    summary=n.get("summary", ""),
                    node_type=n.get("node_type", "note"),
                    status=n.get("status", "active"),
                    source=n.get("source"),
                    position_x=float(n.get("position_x", 0.0)),
                    position_y=float(n.get("position_y", 0.0)),
                    parent_id=n.get("parent_id"),
                    node_metadata=n.get("node_metadata", {}),
                )
                db.add(new_node)

            snap_edges = snapshot.snapshot_data.get("edges", [])
            for e in snap_edges:
                new_edge = CanvasEdge(
                    id=e["id"],
                    workspace_id=workspace_id,
                    source=e["source"],
                    target=e["target"],
                    source_handle=e.get("source_handle"),
                    target_handle=e.get("target_handle"),
                    label=e.get("label"),
                    edge_type=e.get("edge_type", "smoothstep"),
                    rationale=e.get("rationale"),
                    supporting_evidence=list(e.get("supporting_evidence") or []),
                    approval_status=e.get("approval_status", "approved"),
                )
                db.add(new_edge)

            db.commit()
        except Exception:
            db.rollback()
            raise

        # Record a snapshot of the restoration action
        restored_snap = SnapshotService.capture_snapshot(
            workspace_id=workspace_id,
            event_type="checkpoint",
            title=f"Restored to Snapshot: {snapshot.title}",
            description=f"Canvas graph restored to historical checkpoint {snapshot.id}.",
            db=db,
        )
        return restored_snap
