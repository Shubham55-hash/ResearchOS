import hashlib
import math
import os
import re
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

import pandas as pd
from sqlalchemy.orm import Session

from app.models.canvas import CanvasNode
from app.models.dataset import Dataset
from app.services.file_storage import is_blob_reference, materialize_file, remove_upload, save_upload


DATASET_STORAGE_ROOT = os.path.abspath(os.path.join("uploads", "datasets"))
BUILTIN_ELECTRICITY_REFERENCE = "experiments/datasets/electricity_demand.csv"
BUILTIN_ELECTRICITY_PATH = str(Path(__file__).resolve().parents[1] / "data" / "electricity_demand.csv")


def normalize_dataset_reference(value: str) -> str:
    if is_blob_reference(value):
        return value
    path = Path(value).resolve()
    legacy = Path(BUILTIN_ELECTRICITY_REFERENCE)
    repo = Path(__file__).resolve().parents[3]
    if path in {legacy.resolve(), (repo / legacy).resolve(), Path(BUILTIN_ELECTRICITY_PATH)}:
        return BUILTIN_ELECTRICITY_REFERENCE
    return str(path)


@contextmanager
def materialize_dataset(reference: str):
    if reference == BUILTIN_ELECTRICITY_REFERENCE:
        reference = BUILTIN_ELECTRICITY_PATH
    with materialize_file(reference) as path:
        yield path


def _compute_sha256(file_path: str) -> str:
    h = hashlib.sha256()
    with open(file_path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def _infer_dtype(series: pd.Series, col_name: str) -> str:
    if pd.api.types.is_bool_dtype(series):
        return "boolean"
    if pd.api.types.is_numeric_dtype(series):
        uniq = int(series.dropna().nunique())
        if uniq <= 2 and set(series.dropna().unique()).issubset({0, 1, 0.0, 1.0}):
            return "binary"
        return "numeric"
    if any(k in col_name.lower() for k in ("time", "date", "timestamp")):
        parsed = pd.to_datetime(series.dropna().head(20), errors="coerce")
        if parsed.notna().mean() > 0.7:
            return "datetime"
    return "categorical"


class DatasetService:
    """Feature 24: Dataset upload, schema/missing-value inspection, versioning, and validation."""

    @staticmethod
    def inspect_csv(file_path: str) -> Dict[str, Any]:
        with materialize_dataset(normalize_dataset_reference(file_path)) as path:
            if not path.is_file():
                raise ValueError("Dataset file not found.")
            try:
                df = pd.read_csv(path)
            except (ValueError, OSError) as exc:
                raise ValueError(f"Failed to parse CSV dataset: {exc}") from exc
            checksum = _compute_sha256(path)

        if df.empty or len(df.columns) == 0:
            raise ValueError("Dataset CSV is empty or contains no columns.")

        columns_info: List[Dict[str, Any]] = []
        numeric_cols: List[str] = []
        datetime_cols: List[str] = []

        for col in df.columns:
            col_name = str(col)
            series = df[col]
            dtype = _infer_dtype(series, col_name)
            missing_count = int(series.isna().sum())
            missing_pct = round((missing_count / max(1, len(df))) * 100.0, 2)
            unique_count = int(series.dropna().nunique())
            samples = [
                None if pd.isna(v) else (v.item() if hasattr(v, "item") else v)
                for v in series.dropna().head(4).tolist()
            ]
            if dtype in {"numeric", "binary"}:
                numeric_cols.append(col_name)
            elif dtype == "datetime":
                datetime_cols.append(col_name)

            columns_info.append(
                {
                    "name": col_name,
                    "dtype": dtype,
                    "missing_count": missing_count,
                    "missing_pct": missing_pct,
                    "unique_count": unique_count,
                    "sample_values": samples,
                }
            )

        # Infer sensible default target & feature columns
        default_target: Optional[str] = None
        for candidate in ("demand_mw", "target", "label", "y", "class", "outcome"):
            for c in df.columns:
                if str(c).lower() == candidate:
                    default_target = str(c)
                    break
            if default_target:
                break
        if not default_target:
            default_target = numeric_cols[-1] if numeric_cols else str(df.columns[-1])

        default_features = [
            c["name"]
            for c in columns_info
            if c["name"] != default_target and c["dtype"] in {"numeric", "binary"}
        ]
        if not default_features:
            default_features = [c["name"] for c in columns_info if c["name"] != default_target]

        preview_df = df.head(10).astype(object)
        preview_raw = preview_df.where(pd.notna(preview_df), None).to_dict(orient="records")
        preview_rows = []
        for row in preview_raw:
            clean_row = {}
            for k, v in row.items():
                val = v.item() if hasattr(v, "item") else v
                if isinstance(val, float) and (math.isnan(val) or math.isinf(val)):
                    val = None
                clean_row[str(k)] = val
            preview_rows.append(clean_row)

        return {
            "row_count": int(len(df)),
            "column_count": int(len(df.columns)),
            "columns": columns_info,
            "default_target": default_target,
            "default_features": default_features,
            "preview_rows": preview_rows,
            "checksum": checksum,
        }

    @staticmethod
    def register_dataset_from_path(
        workspace_id: str,
        name: str,
        file_path: str,
        db: Session,
        is_builtin: bool = False,
        create_canvas_node: bool = True,
    ) -> Dict[str, Any]:
        reference = normalize_dataset_reference(file_path)
        meta = DatasetService.inspect_csv(reference)

        existing = (
            db.query(Dataset)
            .filter(Dataset.workspace_id == workspace_id, Dataset.checksum == meta["checksum"])
            .first()
        )
        if existing:
            return {"dataset": existing, "is_duplicate": True}

        prior_same_name = (
            db.query(Dataset)
            .filter(Dataset.workspace_id == workspace_id, Dataset.name == name)
            .count()
        )
        ds = Dataset(
            id=f"ds-{uuid.uuid4().hex[:10]}",
            workspace_id=workspace_id,
            name=name,
            file_path=reference,
            checksum=meta["checksum"],
            version=prior_same_name + 1,
            row_count=meta["row_count"],
            column_count=meta["column_count"],
            columns=meta["columns"],
            default_target=meta["default_target"],
            default_features=meta["default_features"],
            preview_rows=meta["preview_rows"],
            is_builtin=1 if is_builtin else 0,
        )
        db.add(ds)

        if create_canvas_node:
            existing_node = (
                db.query(CanvasNode)
                .filter(
                    CanvasNode.workspace_id == workspace_id,
                    CanvasNode.node_type == "dataset",
                    CanvasNode.title == name[:255],
                )
                .first()
            )
            if not existing_node:
                col_names = ", ".join(c["name"] for c in meta["columns"][:6])
                if len(meta["columns"]) > 6:
                    col_names += ", ..."
                db.add(
                    CanvasNode(
                        id=f"node-dataset-{uuid.uuid4().hex[:8]}",
                        workspace_id=workspace_id,
                        node_type="dataset",
                        title=name[:255],
                        summary=(
                            f"CSV dataset ({meta['row_count']} rows, {meta['column_count']} cols). "
                            f"Target: {meta['default_target']}. Columns: {col_names}"
                        ),
                        status="active",
                        source=os.path.basename(reference),
                        position_x=160.0,
                        position_y=260.0,
                        node_metadata={
                            "dataset_id": ds.id,
                            "checksum": ds.checksum[:16],
                            "version": ds.version,
                            "row_count": ds.row_count,
                            "column_count": ds.column_count,
                            "default_target": ds.default_target,
                        },
                    )
                )

        db.commit()
        db.refresh(ds)
        return {"dataset": ds, "is_duplicate": False}

    @staticmethod
    def save_uploaded_csv(
        workspace_id: str,
        filename: str,
        content_bytes: bytes,
        db: Session,
    ) -> Dict[str, Any]:
        safe_name = re.sub(r"[^A-Za-z0-9._-]+", "_", os.path.basename(filename or "dataset.csv"))
        if not safe_name.lower().endswith(".csv"):
            raise ValueError("Only CSV dataset files (.csv) are currently supported.")
        if not content_bytes or len(content_bytes) < 5:
            raise ValueError("Uploaded dataset file is empty.")

        checksum = hashlib.sha256(content_bytes).hexdigest()
        existing = (
            db.query(Dataset)
            .filter(Dataset.workspace_id == workspace_id, Dataset.checksum == checksum)
            .first()
        )
        if existing:
            return {"dataset": existing, "is_duplicate": True}

        dest_path = Path(DATASET_STORAGE_ROOT) / workspace_id / f"{uuid.uuid4().hex}_{Path(safe_name).stem[:150]}.csv"
        reference = save_upload(content_bytes, dest_path, "datasets", "text/csv")

        try:
            display_name = os.path.splitext(os.path.basename(filename))[0] or safe_name
            result = DatasetService.register_dataset_from_path(
                workspace_id=workspace_id,
                name=display_name,
                file_path=reference,
                db=db,
                is_builtin=False,
                create_canvas_node=True,
            )
        except Exception:
            remove_upload(reference)
            raise
        if result["is_duplicate"]:
            remove_upload(reference)
        return result

    @staticmethod
    def validate_compatibility(
        dataset_path: str,
        template_type: str,
        target_column: Optional[str] = None,
        feature_columns: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        issues: List[str] = []
        warnings: List[str] = []

        meta = DatasetService.inspect_csv(dataset_path)
        col_map = {c["name"]: c for c in meta["columns"]}

        resolved_target = target_column or meta["default_target"]
        if not resolved_target or resolved_target not in col_map:
            issues.append(f"Target column '{resolved_target}' not found in dataset columns: {list(col_map.keys())}")
            return {
                "compatible": False,
                "issues": issues,
                "warnings": warnings,
                "resolved_target": resolved_target,
                "resolved_features": feature_columns or [],
                "row_count": meta["row_count"],
                "checksum": meta["checksum"],
            }

        target_info = col_map[resolved_target]
        t_norm = (template_type or "electricity_forecasting_comparison").lower()

        min_rows = 50 if t_norm in {"electricity_forecasting_comparison", "time_series_forecasting"} else 20
        if meta["row_count"] < min_rows:
            issues.append(f"Dataset has {meta['row_count']} rows; template '{template_type}' requires at least {min_rows} rows.")

        if t_norm in {"electricity_forecasting_comparison", "time_series_forecasting"}:
            required_ts = {"demand_mw", "temperature_c", "hour_of_day", "day_of_week", "is_weekend"}
            missing_ts = sorted(required_ts - set(col_map.keys()))
            if missing_ts:
                issues.append(
                    f"Time-series electricity template requires columns {missing_ts}. "
                    "Use the generic 'regression' or 'classification' template for arbitrary CSV schemas."
                )

        if t_norm == "classification":
            if target_info["unique_count"] < 2:
                issues.append(f"Classification target '{resolved_target}' must have at least 2 distinct classes.")
            elif target_info["unique_count"] > 20:
                issues.append(
                    f"Target '{resolved_target}' has {target_info['unique_count']} distinct values (>20); "
                    "looks continuous—use 'regression' instead of 'classification'."
                )
        elif t_norm in {"regression", "model_comparison", "feature_ablation", "hyperparameter_comparison", "electricity_forecasting_comparison", "time_series_forecasting"}:
            if target_info["dtype"] not in {"numeric", "binary"}:
                issues.append(
                    f"Regression target '{resolved_target}' has dtype '{target_info['dtype']}'; must be numeric."
                )

        resolved_features = feature_columns if feature_columns else [
            c["name"]
            for c in meta["columns"]
            if c["name"] != resolved_target and c["dtype"] in {"numeric", "binary"}
        ]
        resolved_features = [f for f in resolved_features if f != resolved_target]

        missing_feats = [f for f in resolved_features if f not in col_map]
        if missing_feats:
            issues.append(f"Selected feature columns not found in dataset: {missing_feats}")
        elif not resolved_features:
            issues.append("At least 1 valid numeric/binary feature column is required besides the target.")
        else:
            non_numeric = [f for f in resolved_features if col_map[f]["dtype"] not in {"numeric", "binary"}]
            if non_numeric:
                issues.append(f"Unsupported non-numeric feature columns selected: {non_numeric}")

        missing_cells = sum(
            col_map[c]["missing_count"]
            for c in [resolved_target, *resolved_features]
            if c in col_map
        )
        if missing_cells > 0:
            warnings.append(
                f"Detected {missing_cells} missing cell(s) across target/features; median imputation will be applied on training fold only."
            )

        return {
            "compatible": len(issues) == 0,
            "issues": issues,
            "warnings": warnings,
            "resolved_target": resolved_target,
            "resolved_features": resolved_features,
            "row_count": meta["row_count"],
            "checksum": meta["checksum"],
        }
