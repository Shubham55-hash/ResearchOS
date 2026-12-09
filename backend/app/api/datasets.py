from typing import List, Optional
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.dataset import Dataset
from app.models.workspace import Workspace
from app.services.dataset_service import BUILTIN_ELECTRICITY_PATH, DatasetService


router = APIRouter(prefix="/workspaces/{workspace_id}/datasets", tags=["Datasets"])


def verify_workspace(workspace_id: str, db: Session) -> Workspace:
    ws = db.query(Workspace).filter(Workspace.id == workspace_id).first()
    if not ws:
        raise HTTPException(status_code=404, detail=f"Workspace {workspace_id} not found")
    return ws


def _serialize_dataset(ds: Dataset) -> dict:
    return {
        "id": ds.id,
        "workspace_id": ds.workspace_id,
        "name": ds.name,
        "file_path": ds.file_path,
        "checksum": ds.checksum,
        "version": ds.version,
        "row_count": ds.row_count,
        "column_count": ds.column_count,
        "columns": ds.columns or [],
        "default_target": ds.default_target,
        "default_features": ds.default_features or [],
        "preview_rows": ds.preview_rows or [],
        "is_builtin": bool(ds.is_builtin),
        "created_at": ds.created_at.isoformat() if ds.created_at else None,
    }


@router.get("")
def list_datasets(workspace_id: str, db: Session = Depends(get_db)):
    verify_workspace(workspace_id, db)
    items = (
        db.query(Dataset)
        .filter(Dataset.workspace_id == workspace_id)
        .order_by(Dataset.created_at.desc())
        .all()
    )
    return [_serialize_dataset(d) for d in items]


@router.post("/register-default", status_code=status.HTTP_201_CREATED)
def register_default_dataset(workspace_id: str, db: Session = Depends(get_db)):
    """Register the built-in electricity demand benchmark CSV in the active workspace."""
    verify_workspace(workspace_id, db)
    try:
        res = DatasetService.register_dataset_from_path(
            workspace_id=workspace_id,
            name="Electricity Demand Benchmark (Hourly)",
            file_path=BUILTIN_ELECTRICITY_PATH,
            db=db,
            is_builtin=True,
            create_canvas_node=True,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    payload = _serialize_dataset(res["dataset"])
    payload["is_duplicate"] = res["is_duplicate"]
    return payload


@router.post("/upload", status_code=status.HTTP_201_CREATED)
async def upload_dataset(
    workspace_id: str,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    """Feature 24: Upload a CSV dataset, extract schema/missing stats, and create a Dataset node."""
    verify_workspace(workspace_id, db)
    content = await file.read()
    try:
        res = DatasetService.save_uploaded_csv(
            workspace_id=workspace_id,
            filename=file.filename or "dataset.csv",
            content_bytes=content,
            db=db,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    payload = _serialize_dataset(res["dataset"])
    payload["is_duplicate"] = res["is_duplicate"]
    return payload


@router.get("/{dataset_id}")
def get_dataset(workspace_id: str, dataset_id: str, db: Session = Depends(get_db)):
    verify_workspace(workspace_id, db)
    ds = db.query(Dataset).filter_by(workspace_id=workspace_id, id=dataset_id).first()
    if not ds:
        raise HTTPException(status_code=404, detail="Dataset not found")
    return _serialize_dataset(ds)


class DatasetSchemaUpdate(BaseModel):
    default_target: Optional[str] = None
    default_features: Optional[List[str]] = None


@router.put("/{dataset_id}/schema")
def update_dataset_schema(
    workspace_id: str,
    dataset_id: str,
    payload: DatasetSchemaUpdate,
    db: Session = Depends(get_db),
):
    verify_workspace(workspace_id, db)
    ds = db.query(Dataset).filter_by(workspace_id=workspace_id, id=dataset_id).first()
    if not ds:
        raise HTTPException(status_code=404, detail="Dataset not found")

    valid_cols = {c["name"] for c in (ds.columns or [])}
    if payload.default_target is not None:
        if payload.default_target not in valid_cols:
            raise HTTPException(status_code=422, detail=f"Unknown target column '{payload.default_target}'")
        ds.default_target = payload.default_target
    if payload.default_features is not None:
        unknown = [f for f in payload.default_features if f not in valid_cols]
        if unknown:
            raise HTTPException(status_code=422, detail=f"Unknown feature column(s): {unknown}")
        ds.default_features = [f for f in payload.default_features if f != ds.default_target]

    ds.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(ds)
    return _serialize_dataset(ds)


class DatasetValidatePayload(BaseModel):
    template_type: str = Field(default="regression")
    target_column: Optional[str] = None
    feature_columns: Optional[List[str]] = None


@router.post("/{dataset_id}/validate")
def validate_dataset_compatibility(
    workspace_id: str,
    dataset_id: str,
    payload: DatasetValidatePayload,
    db: Session = Depends(get_db),
):
    verify_workspace(workspace_id, db)
    ds = db.query(Dataset).filter_by(workspace_id=workspace_id, id=dataset_id).first()
    if not ds:
        raise HTTPException(status_code=404, detail="Dataset not found")
    return DatasetService.validate_compatibility(
        dataset_path=ds.file_path,
        template_type=payload.template_type,
        target_column=payload.target_column or ds.default_target,
        feature_columns=payload.feature_columns or ds.default_features,
    )
