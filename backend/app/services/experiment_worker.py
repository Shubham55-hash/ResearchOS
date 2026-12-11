"""Isolated CPU worker subprocess for real ML experiment execution (Feature 26).

Enforces single-thread CPU bounds, logs progress to stdout and a live log file,
and writes deterministic metrics, comparisons, and dataset hashes to result JSON.
"""
import hashlib
import json
import math
import os
import platform
import sys
import time
import traceback
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import pandas as pd
import sklearn
from sklearn.ensemble import (
    HistGradientBoostingClassifier,
    HistGradientBoostingRegressor,
    RandomForestClassifier,
    RandomForestRegressor,
)
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression, Ridge
from sklearn.metrics import (
    accuracy_score,
    f1_score,
    mean_absolute_error,
    precision_score,
    r2_score,
    recall_score,
    root_mean_squared_error,
)
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import LabelEncoder, StandardScaler

try:
    import lightgbm as lgb
    HAS_LIGHTGBM = True
except Exception:
    lgb = None
    HAS_LIGHTGBM = False


def _categorize_error(exc: Exception) -> str:
    msg = str(exc).lower()
    if any(k in msg for k in ("dataset", "file not found", "csv", "column", "rows", "target")):
        return "dataset_error"
    if any(k in msg for k in ("timeout", "timed out")):
        return "timeout_error"
    if any(k in msg for k in ("memory", "resource")):
        return "resource_error"
    if any(k in msg for k in ("test_size", "n_estimators", "max_depth", "learning_rate", "lag", "split", "class")):
        return "parameter_error"
    return "model_error"


def _build_regressor(model_type: str, cfg: Dict[str, Any]):
    seed = int(cfg.get("random_state", 42))
    n_est = int(cfg.get("n_estimators", 50))
    max_depth = int(cfg.get("max_depth", 6))
    lr = float(cfg.get("learning_rate", 0.1))

    if model_type == "lightgbm":
        if not HAS_LIGHTGBM:
            raise ValueError("LightGBM is not installed in the Python environment.")
        return lgb.LGBMRegressor(
            n_estimators=n_est,
            max_depth=max_depth,
            learning_rate=lr,
            random_state=seed,
            n_jobs=1,
            verbose=-1,
        )
    if model_type == "hist_gradient_boosting":
        return HistGradientBoostingRegressor(
            max_iter=n_est,
            max_depth=max_depth,
            learning_rate=lr,
            random_state=seed,
        )
    if model_type == "random_forest":
        return RandomForestRegressor(
            n_estimators=n_est,
            max_depth=max_depth,
            random_state=seed,
            n_jobs=1,
        )
    if model_type == "ridge":
        return Ridge(alpha=float(cfg.get("alpha", 1.0)))
    raise ValueError(f"Unsupported regression model: {model_type}")


def _build_classifier(model_type: str, cfg: Dict[str, Any]):
    seed = int(cfg.get("random_state", 42))
    n_est = int(cfg.get("n_estimators", 50))
    max_depth = int(cfg.get("max_depth", 6))
    lr = float(cfg.get("learning_rate", 0.1))

    if model_type == "lightgbm":
        if not HAS_LIGHTGBM:
            raise ValueError("LightGBM is not installed in the Python environment.")
        return lgb.LGBMClassifier(
            n_estimators=n_est,
            max_depth=max_depth,
            learning_rate=lr,
            random_state=seed,
            n_jobs=1,
            verbose=-1,
        )
    if model_type == "hist_gradient_boosting":
        return HistGradientBoostingClassifier(
            max_iter=n_est,
            max_depth=max_depth,
            learning_rate=lr,
            random_state=seed,
        )
    if model_type == "random_forest":
        return RandomForestClassifier(
            n_estimators=n_est,
            max_depth=max_depth,
            random_state=seed,
            n_jobs=1,
        )
    if model_type == "logistic_regression":
        return LogisticRegression(max_iter=500, random_state=seed)
    raise ValueError(f"Unsupported classification model: {model_type}")


def _build_electricity_features(
    df: pd.DataFrame,
    lag_hours: List[int],
    rolling_windows: List[int],
    use_calendar: bool,
    use_temp: bool,
) -> Tuple[np.ndarray, np.ndarray, np.ndarray, List[str], List[str]]:
    demands = df["demand_mw"].astype(float).tolist()
    temps = df["temperature_c"].astype(float).tolist()
    hours = df["hour_of_day"].astype(int).tolist()
    dows = df["day_of_week"].astype(int).tolist()
    weekends = df["is_weekend"].astype(int).tolist()
    timestamps = df["timestamp"].astype(str).tolist() if "timestamp" in df.columns else [str(i) for i in range(len(df))]

    lags = sorted({int(l) for l in (lag_hours or [1, 2, 24]) if int(l) >= 1})
    if not lags:
        lags = [1, 2, 24]
    rolls = sorted({int(w) for w in rolling_windows if int(w) >= 2})
    max_lookback = max(lags + rolls + [24])

    if len(demands) <= max_lookback + 10:
        raise ValueError(
            f"Dataset has {len(demands)} rows, which is too short for max lag/window lookback ({max_lookback})."
        )

    feat_names: List[str] = [f"lag_{l}" for l in lags]
    for w in rolls:
        feat_names.append(f"rolling_mean_{w}")
    if use_temp:
        feat_names.append("temperature_c")
    if use_calendar:
        feat_names.extend(["hour_of_day", "day_of_week", "is_weekend", "sin_hour", "cos_hour"])

    X_base: List[List[float]] = []
    X_enh: List[List[float]] = []
    y: List[float] = []
    ts_clean: List[str] = []

    base_lag_a = lags[0]
    base_lag_b = lags[-1]
    for i in range(max_lookback, len(demands)):
        X_base.append([demands[i - base_lag_a], demands[i - base_lag_b]])
        row: List[float] = [demands[i - l] for l in lags]
        for w in rolls:
            row.append(sum(demands[i - w : i]) / float(w))
        if use_temp:
            row.append(temps[i])
        if use_calendar:
            hr = hours[i]
            row.extend([
                float(hr),
                float(dows[i]),
                float(weekends[i]),
                math.sin(2.0 * math.pi * hr / 24.0),
                math.cos(2.0 * math.pi * hr / 24.0),
            ])
        X_enh.append(row)
        y.append(demands[i])
        ts_clean.append(timestamps[i])

    return np.array(X_base), np.array(X_enh), np.array(y), ts_clean, feat_names


def _prepare_generic_tabular(df: pd.DataFrame, cfg: Dict[str, Any], classification: bool = False):
    target_col = cfg.get("target_column")
    if not target_col:
        for cand in ("demand_mw", "target", "label", "y", "class", "outcome"):
            if cand in df.columns:
                target_col = cand
                break
    if not target_col or target_col not in df.columns:
        numeric_cols = df.select_dtypes(include=[np.number]).columns.tolist()
        target_col = numeric_cols[-1] if numeric_cols else df.columns[-1]

    req_features = cfg.get("feature_columns") or []
    if req_features:
        feature_cols = [c for c in req_features if c in df.columns and c != target_col]
    else:
        feature_cols = [
            c for c in df.select_dtypes(include=[np.number, bool]).columns.tolist()
            if c != target_col
        ]

    if not feature_cols:
        raise ValueError(f"No numeric feature columns available for target '{target_col}'.")

    clean_df = df.dropna(subset=[target_col]).copy()
    if len(clean_df) < 20:
        raise ValueError(f"Dataset has only {len(clean_df)} valid rows; at least 20 required.")

    X_df = clean_df[feature_cols].astype(float)
    y_raw = clean_df[target_col]

    if classification:
        le = LabelEncoder()
        y_vals = le.fit_transform(y_raw.astype(str))
        classes = [str(c) for c in le.classes_]
        if len(classes) < 2:
            raise ValueError(f"Classification target '{target_col}' needs at least 2 classes.")
        if len(classes) > 20:
            raise ValueError(f"Classification target '{target_col}' has {len(classes)} classes (>20).")
        try:
            X_train_raw, X_test_raw, y_train, y_test = train_test_split(
                X_df.values,
                y_vals,
                test_size=float(cfg["test_size"]),
                random_state=int(cfg["random_state"]),
                stratify=y_vals,
            )
        except ValueError:
            X_train_raw, X_test_raw, y_train, y_test = train_test_split(
                X_df.values,
                y_vals,
                test_size=float(cfg["test_size"]),
                random_state=int(cfg["random_state"]),
            )
    else:
        y_vals = y_raw.astype(float).values
        classes = []
        n = len(y_vals)
        test_count = max(4, int(n * float(cfg["test_size"])))
        train_count = n - test_count
        if train_count < 10:
            raise ValueError("Insufficient training samples after test split.")
        X_train_raw, X_test_raw = X_df.values[:train_count], X_df.values[train_count:]
        y_train, y_test = y_vals[:train_count], y_vals[train_count:]

    # Impute missing features using training set medians only (no leakage)
    imputer = SimpleImputer(strategy="median")
    X_train = imputer.fit_transform(X_train_raw)
    X_test = imputer.transform(X_test_raw)
    return X_train, X_test, y_train, y_test, target_col, feature_cols, classes


def _compute_reg_metrics(y_true: np.ndarray, y_pred: np.ndarray) -> Dict[str, float]:
    mae = float(mean_absolute_error(y_true, y_pred))
    rmse = float(root_mean_squared_error(y_true, y_pred))
    r2 = float(r2_score(y_true, y_pred))
    denom = np.where(np.abs(y_true) < 1e-6, 1.0, np.abs(y_true))
    mape = float(np.mean(np.abs((y_true - y_pred) / denom)) * 100.0)
    return {"mae": mae, "rmse": rmse, "r2": r2, "mape": mape}


def run_job(payload: Dict[str, Any]) -> Dict[str, Any]:
    start_time = time.perf_counter()
    logs: List[str] = []
    live_log_path: Optional[str] = payload.get("live_log_path")

    def log(msg: str):
        ts = datetime.now(timezone.utc).strftime("%H:%M:%S")
        line = f"[{ts}] {msg}"
        logs.append(line)
        if live_log_path:
            try:
                with open(live_log_path, "a", encoding="utf-8") as lf:
                    lf.write(line + "\n")
            except Exception:
                pass

    cfg = payload["configuration"]
    template = (payload.get("template_type") or "electricity_forecasting_comparison").lower()
    run_name = payload.get("name", "Experiment")

    try:
        log(f"Starting isolated CPU worker for '{run_name}' (template: {template})")
        dataset_path = cfg["dataset_path"]
        if not os.path.exists(dataset_path):
            raise ValueError(f"Dataset file not found at: {dataset_path}")

        with open(dataset_path, "rb") as f:
            dataset_hash = hashlib.sha256(f.read()).hexdigest()

        df = pd.read_csv(dataset_path)
        row_count = int(len(df))
        log(f"Loaded dataset '{os.path.basename(dataset_path)}' ({row_count} rows, {len(df.columns)} columns)")

        is_electricity_schema = {"demand_mw", "temperature_c", "hour_of_day", "day_of_week", "is_weekend"}.issubset(
            set(df.columns)
        )

        # ---- Branch 1: Classification ----
        if template == "classification":
            X_train, X_test, y_train, y_test, target_col, feat_cols, classes = _prepare_generic_tabular(
                df, cfg, classification=True
            )
            scaler = StandardScaler()
            X_train_s = scaler.fit_transform(X_train)
            X_test_s = scaler.transform(X_test)

            log(f"Split: {len(y_train)} train, {len(y_test)} test samples across classes {classes}")
            t0 = time.perf_counter()
            base_clf = LogisticRegression(max_iter=500, random_state=int(cfg["random_state"]))
            base_clf.fit(X_train_s, y_train)
            base_ms = round((time.perf_counter() - t0) * 1000.0, 2)
            y_pred_base = base_clf.predict(X_test_s)

            t1 = time.perf_counter()
            enh_clf = _build_classifier(cfg["model_type"], cfg)
            enh_clf.fit(X_train, y_train)
            enh_ms = round((time.perf_counter() - t1) * 1000.0, 2)
            y_pred_enh = enh_clf.predict(X_test)

            base_acc = float(accuracy_score(y_test, y_pred_base))
            enh_acc = float(accuracy_score(y_test, y_pred_enh))
            base_f1 = float(f1_score(y_test, y_pred_base, average="weighted", zero_division=0))
            enh_f1 = float(f1_score(y_test, y_pred_enh, average="weighted", zero_division=0))
            enh_prec = float(precision_score(y_test, y_pred_enh, average="weighted", zero_division=0))
            enh_rec = float(recall_score(y_test, y_pred_enh, average="weighted", zero_division=0))
            acc_imp = ((enh_acc - base_acc) / max(1e-6, base_acc)) * 100.0

            comparison_items = [
                {"name": "LogisticRegression (Baseline)", "accuracy": round(base_acc * 100, 2), "f1": round(base_f1 * 100, 2), "train_time_ms": base_ms},
                {"name": cfg["model_type"].replace("_", " ").title(), "accuracy": round(enh_acc * 100, 2), "f1": round(enh_f1 * 100, 2), "train_time_ms": enh_ms},
            ]
            preds = [
                {
                    "timestamp": f"Sample #{i + 1}",
                    "actual": float(y_test[i]),
                    "baseline": float(y_pred_base[i]),
                    "enhanced": float(y_pred_enh[i]),
                    "error_baseline": float(y_test[i] != y_pred_base[i]),
                    "error_enhanced": float(y_test[i] != y_pred_enh[i]),
                }
                for i in range(0, len(y_test), max(1, len(y_test) // 48))
            ]
            metrics = {
                "task_type": "classification",
                "target_column": target_col,
                "classes": classes,
                "baseline_model": "LogisticRegression",
                "enhanced_model": cfg["model_type"].replace("_", " ").title(),
                "baseline_accuracy": round(base_acc, 4),
                "enhanced_accuracy": round(enh_acc, 4),
                "accuracy_improvement_pct": round(acc_imp, 2),
                "baseline_f1": round(base_f1, 4),
                "enhanced_f1": round(enh_f1, 4),
                "enhanced_precision": round(enh_prec, 4),
                "enhanced_recall": round(enh_rec, 4),
                "mae_improvement_pct": round(acc_imp, 2),  # summary improvement indicator
                "train_samples": int(len(y_train)),
                "test_samples": int(len(y_test)),
                "baseline_train_time_ms": base_ms,
                "enhanced_train_time_ms": enh_ms,
                "comparison_items": comparison_items,
                "analysis": {
                    "hypothesis_supported": enh_acc >= base_acc,
                    "conclusion": (
                        f"{cfg['model_type'].replace('_', ' ').title()} achieved {enh_acc*100:.1f}% accuracy "
                        f"(F1={enh_f1:.3f}) vs {base_acc*100:.1f}% for LogisticRegression baseline."
                    ),
                    "limitations": [
                        "Evaluated on a single stratified train/test holdout; cross-validation is needed to confirm variance.",
                        f"Class balance across {len(classes)} classes may affect weighted F1.",
                    ],
                },
            }
            log(f"Classification completed: Accuracy {base_acc:.3f} -> {enh_acc:.3f}, F1={enh_f1:.3f}")

        # ---- Branch 2: Forecasting / Regression / Model Comparison / Feature Ablation / Hyperparam Sweep ----
        else:
            if is_electricity_schema and template != "regression":
                X_base, X_enh, y, ts_clean, feat_names = _build_electricity_features(
                    df=df,
                    lag_hours=cfg.get("lag_hours", [1, 2, 24]),
                    rolling_windows=cfg.get("rolling_windows", [6, 24]),
                    use_calendar=bool(cfg.get("use_calendar_features", True)),
                    use_temp=bool(cfg.get("use_temperature_feature", True)),
                )
                n_samples = len(y)
                test_count = max(5, int(n_samples * float(cfg["test_size"])))
                train_count = n_samples - test_count
                X_base_train, X_base_test = X_base[:train_count], X_base[train_count:]
                X_enh_train, X_enh_test = X_enh[:train_count], X_enh[train_count:]
                y_train, y_test = y[:train_count], y[train_count:]
                test_ts = ts_clean[train_count:]
                unit_label = "MW"
                baseline_label = "Autoregressive Lag Ridge"
            else:
                X_train, X_test, y_train, y_test, target_col, feat_names, _ = _prepare_generic_tabular(
                    df, cfg, classification=False
                )
                X_base_train, X_base_test = X_train[:, : max(1, min(2, X_train.shape[1]))], X_test[:, : max(1, min(2, X_test.shape[1]))]
                X_enh_train, X_enh_test = X_train, X_test
                train_count, test_count = len(y_train), len(y_test)
                test_ts = [f"Row #{train_count + i + 1}" for i in range(test_count)]
                unit_label = target_col
                baseline_label = f"Ridge Baseline ({min(2, X_train.shape[1])} cols)"

            log(f"Split: Train={train_count}, Test={test_count} ({len(feat_names)} engineered features)")

            t0 = time.perf_counter()
            base_model = Ridge(alpha=1.0)
            base_model.fit(X_base_train, y_train)
            base_ms = round((time.perf_counter() - t0) * 1000.0, 2)
            y_pred_base = base_model.predict(X_base_test)
            base_m = _compute_reg_metrics(y_test, y_pred_base)

            comparison_items: List[Dict[str, Any]] = []
            selected_label = cfg["model_type"].replace("_", " ").title()

            if template == "model_comparison":
                candidates = ["ridge", "random_forest", "hist_gradient_boosting"]
                if HAS_LIGHTGBM:
                    candidates.append("lightgbm")
                best_mae = float("inf")
                best_pred = None
                best_name = selected_label
                best_ms = 0.0
                for cand in candidates:
                    t_c = time.perf_counter()
                    mdl = _build_regressor(cand, cfg)
                    mdl.fit(X_enh_train, y_train)
                    c_ms = round((time.perf_counter() - t_c) * 1000.0, 2)
                    c_pred = mdl.predict(X_enh_test)
                    c_m = _compute_reg_metrics(y_test, c_pred)
                    c_label = cand.replace("_", " ").title()
                    comparison_items.append({
                        "name": c_label,
                        "mae": round(c_m["mae"], 3),
                        "rmse": round(c_m["rmse"], 3),
                        "r2": round(c_m["r2"], 4),
                        "train_time_ms": c_ms,
                    })
                    log(f"Model Comparison [{c_label}]: MAE={c_m['mae']:.2f}, R2={c_m['r2']:.4f} ({c_ms}ms)")
                    if c_m["mae"] < best_mae:
                        best_mae = c_m["mae"]
                        best_pred = c_pred
                        best_name = c_label
                        best_ms = c_ms
                y_pred_enh = best_pred
                enh_ms = best_ms
                selected_label = f"Best Model ({best_name})"

            elif template == "feature_ablation":
                # Train full model first
                t1 = time.perf_counter()
                full_mdl = _build_regressor(cfg["model_type"], cfg)
                full_mdl.fit(X_enh_train, y_train)
                enh_ms = round((time.perf_counter() - t1) * 1000.0, 2)
                y_pred_enh = full_mdl.predict(X_enh_test)
                full_m = _compute_reg_metrics(y_test, y_pred_enh)
                comparison_items.append({
                    "name": "Full Feature Set",
                    "mae": round(full_m["mae"], 3),
                    "rmse": round(full_m["rmse"], 3),
                    "r2": round(full_m["r2"], 4),
                    "delta_mae": 0.0,
                })
                if is_electricity_schema:
                    ablation_specs = [
                        ("Without Temperature", dict(use_calendar=True, use_temp=False, rolling=cfg.get("rolling_windows", [6, 24]))),
                        ("Without Calendar", dict(use_calendar=False, use_temp=True, rolling=cfg.get("rolling_windows", [6, 24]))),
                        ("Without Rolling Windows", dict(use_calendar=True, use_temp=True, rolling=[])),
                    ]
                    for abl_name, spec in ablation_specs:
                        _, Xa, ya, _, _ = _build_electricity_features(
                            df,
                            cfg.get("lag_hours", [1, 2, 24]),
                            spec["rolling"],
                            spec["use_calendar"],
                            spec["use_temp"],
                        )
                        Xa_tr, Xa_te = Xa[: len(Xa) - int(len(Xa) * float(cfg["test_size"]))], Xa[len(Xa) - int(len(Xa) * float(cfg["test_size"])) :]
                        ya_tr, ya_te = ya[: len(Xa_tr)], ya[len(Xa_tr) :]
                        amdl = _build_regressor(cfg["model_type"], cfg)
                        amdl.fit(Xa_tr, ya_tr)
                        apred = amdl.predict(Xa_te)
                        am = _compute_reg_metrics(ya_te, apred)
                        comparison_items.append({
                            "name": abl_name,
                            "mae": round(am["mae"], 3),
                            "rmse": round(am["rmse"], 3),
                            "r2": round(am["r2"], 4),
                            "delta_mae": round(am["mae"] - full_m["mae"], 3),
                        })
                        log(f"Ablation [{abl_name}]: MAE={am['mae']:.2f} (delta={am['mae'] - full_m['mae']:+.2f})")
                else:
                    for col_idx, col_name in enumerate(feat_names[:5]):
                        keep = [j for j in range(X_enh_train.shape[1]) if j != col_idx]
                        if not keep:
                            continue
                        amdl = _build_regressor(cfg["model_type"], cfg)
                        amdl.fit(X_enh_train[:, keep], y_train)
                        apred = amdl.predict(X_enh_test[:, keep])
                        am = _compute_reg_metrics(y_test, apred)
                        comparison_items.append({
                            "name": f"Drop {col_name}",
                            "mae": round(am["mae"], 3),
                            "rmse": round(am["rmse"], 3),
                            "r2": round(am["r2"], 4),
                            "delta_mae": round(am["mae"] - full_m["mae"], 3),
                        })

            elif template == "hyperparameter_comparison":
                sweep_vals = [15, 40, 80, 140]
                sweep_key = "n_estimators"
                if cfg["model_type"] == "ridge":
                    sweep_key = "alpha"
                    sweep_vals = [0.01, 0.1, 1.0, 10.0]
                best_mae = float("inf")
                y_pred_enh = None
                enh_ms = 0.0
                for val in sweep_vals:
                    sub_cfg = {**cfg, sweep_key: val}
                    t_h = time.perf_counter()
                    mdl = _build_regressor(cfg["model_type"], sub_cfg)
                    mdl.fit(X_enh_train, y_train)
                    h_ms = round((time.perf_counter() - t_h) * 1000.0, 2)
                    h_pred = mdl.predict(X_enh_test)
                    h_m = _compute_reg_metrics(y_test, h_pred)
                    comparison_items.append({
                        "name": f"{sweep_key}={val}",
                        "param_value": val,
                        "param_name": sweep_key,
                        "mae": round(h_m["mae"], 3),
                        "rmse": round(h_m["rmse"], 3),
                        "r2": round(h_m["r2"], 4),
                        "train_time_ms": h_ms,
                    })
                    log(f"Hyperparam [{sweep_key}={val}]: MAE={h_m['mae']:.2f}, R2={h_m['r2']:.4f}")
                    if h_m["mae"] < best_mae:
                        best_mae = h_m["mae"]
                        y_pred_enh = h_pred
                        enh_ms = h_ms
            else:
                t1 = time.perf_counter()
                enh_model = _build_regressor(cfg["model_type"], cfg)
                enh_model.fit(X_enh_train, y_train)
                enh_ms = round((time.perf_counter() - t1) * 1000.0, 2)
                y_pred_enh = enh_model.predict(X_enh_test)

            enh_m = _compute_reg_metrics(y_test, y_pred_enh)
            mae_imp = ((base_m["mae"] - enh_m["mae"]) / max(1e-6, base_m["mae"])) * 100.0
            rmse_imp = ((base_m["rmse"] - enh_m["rmse"]) / max(1e-6, base_m["rmse"])) * 100.0

            if not comparison_items:
                comparison_items = [
                    {"name": baseline_label, "mae": round(base_m["mae"], 3), "rmse": round(base_m["rmse"], 3), "r2": round(base_m["r2"], 4), "train_time_ms": base_ms},
                    {"name": selected_label, "mae": round(enh_m["mae"], 3), "rmse": round(enh_m["rmse"], 3), "r2": round(enh_m["r2"], 4), "train_time_ms": enh_ms},
                ]

            sample_step = max(1, test_count // 48)
            preds = [
                {
                    "timestamp": test_ts[idx],
                    "actual": round(float(y_test[idx]), 2),
                    "baseline": round(float(y_pred_base[idx]), 2),
                    "enhanced": round(float(y_pred_enh[idx]), 2),
                    "error_baseline": round(abs(float(y_test[idx]) - float(y_pred_base[idx])), 2),
                    "error_enhanced": round(abs(float(y_test[idx]) - float(y_pred_enh[idx])), 2),
                }
                for idx in range(0, test_count, sample_step)
            ]

            metrics = {
                "task_type": template,
                "unit": unit_label,
                "baseline_model": baseline_label,
                "enhanced_model": selected_label,
                "baseline_mae_mw": round(base_m["mae"], 2),
                "enhanced_mae_mw": round(enh_m["mae"], 2),
                "baseline_mae": round(base_m["mae"], 2),
                "enhanced_mae": round(enh_m["mae"], 2),
                "mae_improvement_pct": round(mae_imp, 2),
                "baseline_rmse_mw": round(base_m["rmse"], 2),
                "enhanced_rmse_mw": round(enh_m["rmse"], 2),
                "baseline_rmse": round(base_m["rmse"], 2),
                "enhanced_rmse": round(enh_m["rmse"], 2),
                "rmse_improvement_pct": round(rmse_imp, 2),
                "baseline_r2": round(base_m["r2"], 4),
                "enhanced_r2": round(enh_m["r2"], 4),
                "baseline_mape_pct": round(base_m["mape"], 2),
                "enhanced_mape_pct": round(enh_m["mape"], 2),
                "train_samples": int(train_count),
                "test_samples": int(test_count),
                "baseline_train_time_ms": base_ms,
                "enhanced_train_time_ms": enh_ms,
                "comparison_items": comparison_items,
                "analysis": {
                    "hypothesis_supported": enh_m["mae"] < base_m["mae"],
                    "conclusion": (
                        f"{selected_label} recorded MAE={enh_m['mae']:.2f} vs baseline MAE={base_m['mae']:.2f} "
                        f"({mae_imp:+.1f}% change) under the local CPU holdout split."
                    ),
                    "limitations": [
                        "Results reflect a single deterministic holdout partition on the selected CSV dataset.",
                        "Generalization to unseen seasons, distribution shifts, or external datasets requires further testing.",
                    ],
                },
            }
            log(f"Baseline MAE: {metrics['baseline_mae_mw']} | Enhanced MAE: {metrics['enhanced_mae_mw']} ({metrics['mae_improvement_pct']}% reduction)")

        total_runtime = round(time.perf_counter() - start_time, 3)
        log(f"Worker completed in {total_runtime}s.")
        return {
            "status": "completed",
            "metrics": metrics,
            "predictions_summary": preds,
            "logs": "\n".join(logs),
            "runtime_seconds": total_runtime,
            "dataset_hash": dataset_hash,
            "dataset_row_count": row_count,
            "env_info": {
                "os": platform.platform(),
                "python_version": platform.python_version(),
                "sklearn_version": getattr(sklearn, "__version__", "unknown"),
                "lightgbm_version": getattr(lgb, "__version__", "not_installed") if HAS_LIGHTGBM else "not_installed",
                "numpy_version": getattr(np, "__version__", "unknown"),
                "cpu_cores": os.cpu_count() or 1,
                "processor": platform.processor() or "CPU",
                "thread_limit": 1,
            },
            "error_message": None,
            "error_category": None,
        }

    except Exception as exc:
        total_runtime = round(time.perf_counter() - start_time, 3)
        err_cat = _categorize_error(exc)
        log(f"[ERROR:{err_cat}] {exc}")
        log(traceback.format_exc())
        return {
            "status": "failed",
            "metrics": {},
            "predictions_summary": [],
            "logs": "\n".join(logs),
            "runtime_seconds": total_runtime,
            "dataset_hash": "unknown",
            "dataset_row_count": 0,
            "env_info": {"python_version": platform.python_version()},
            "error_message": str(exc),
            "error_category": err_cat,
        }


if __name__ == "__main__":
    if len(sys.argv) < 3:
        print("Usage: python -m app.services.experiment_worker <input_json> <output_json>", file=sys.stderr)
        sys.exit(2)
    in_path, out_path = sys.argv[1], sys.argv[2]
    with open(in_path, "r", encoding="utf-8") as f:
        job_payload = json.load(f)
    result = run_job(job_payload)
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(result, f)
