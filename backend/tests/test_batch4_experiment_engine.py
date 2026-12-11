import io
from fastapi.testclient import TestClient

from app.database import SessionLocal
from app.main import app
from app.models.experiment import ExperimentRun

client = TestClient(app)


def _make_classification_csv_bytes() -> bytes:
    lines = ["x1,x2,x3,label"]
    for i in range(60):
        x1 = round((i % 10) * 1.1, 2)
        x2 = "" if i % 15 == 0 else str(round((i % 7) * 0.8, 2))
        x3 = round(i * 0.05, 2)
        label = 1 if (x1 + x3 > 6.0) else 0
        lines.append(f"{x1},{x2},{x3},{label}")
    return "\n".join(lines).encode("utf-8")


def test_dataset_upload_dedup_validation_and_classification_run():
    ws_id = client.post(
        "/api/v1/workspaces",
        json={
            "name": "Batch 4 Dataset & Classification WS",
            "domain": "Tabular ML",
            "description": "Upload CSV, validate schema, and run classification benchmark.",
        },
    ).json()["id"]

    try:
        csv_bytes = _make_classification_csv_bytes()
        up1 = client.post(
            f"/api/v1/workspaces/{ws_id}/datasets/upload",
            files={"file": ("churn_sample.csv", io.BytesIO(csv_bytes), "text/csv")},
        )
        assert up1.status_code == 201, up1.text
        ds = up1.json()
        assert ds["row_count"] == 60
        assert ds["column_count"] == 4
        assert ds["is_duplicate"] is False
        assert any(c["name"] == "x2" and c["missing_count"] == 4 for c in ds["columns"])

        # Duplicate upload detection
        up2 = client.post(
            f"/api/v1/workspaces/{ws_id}/datasets/upload",
            files={"file": ("churn_sample_copy.csv", io.BytesIO(csv_bytes), "text/csv")},
        )
        assert up2.status_code == 201
        assert up2.json()["is_duplicate"] is True

        # Incompatible schema check (classification dataset used for electricity forecasting template)
        compat_bad = client.post(
            f"/api/v1/workspaces/{ws_id}/datasets/{ds['id']}/validate",
            json={"template_type": "electricity_forecasting_comparison", "target_column": "label"},
        )
        assert compat_bad.status_code == 200
        assert compat_bad.json()["compatible"] is False

        # Valid classification run with LightGBM
        prop = client.post(
            f"/api/v1/workspaces/{ws_id}/experiments/propose",
            json={
                "name": "Tabular LightGBM Classifier",
                "template_type": "classification",
                "configuration": {
                    "dataset_id": ds["id"],
                    "target_column": "label",
                    "feature_columns": ["x1", "x2", "x3"],
                    "model_type": "lightgbm",
                    "n_estimators": 20,
                    "test_size": 0.25,
                },
            },
        )
        assert prop.status_code == 201, prop.text
        run_id = prop.json()["id"]
        assert client.post(f"/api/v1/workspaces/{ws_id}/experiments/{run_id}/approve").status_code == 200
        res = client.post(f"/api/v1/workspaces/{ws_id}/experiments/{run_id}/run")
        assert res.status_code == 200, res.text
        done = res.json()
        assert done["status"] == "completed", done.get("error_message")
        assert done["metrics"]["task_type"] == "classification"
        assert done["metrics"]["enhanced_accuracy"] >= 0.5
        assert "enhanced_f1" in done["metrics"]
    finally:
        client.delete(f"/api/v1/workspaces/{ws_id}")


def test_reproduction_fidelity_multitemplate_whatif_compare_and_recovery():
    ws_id = client.post(
        "/api/v1/workspaces",
        json={
            "name": "Batch 4 Templates & Recovery WS",
            "domain": "Energy ML",
            "description": "Test LightGBM, comparison, ablation, hyperparam sweep, what-if, and recovery.",
        },
    ).json()["id"]

    try:
        # 1. Reproduction fidelity labels
        gpu_paper = client.post(
            f"/api/v1/workspaces/{ws_id}/graph/nodes",
            json={
                "node_type": "paper",
                "title": "70 Billion Parameter Multimodal Foundation Model",
                "summary": "Pretrain LLM across 64 A100 multi-GPU nodes on vision tokens.",
            },
        ).json()
        ml_paper = client.post(
            f"/api/v1/workspaces/{ws_id}/graph/nodes",
            json={
                "node_type": "paper",
                "title": "LightGBM Load Forecasting Study",
                "summary": "Evaluates gradient boosting on hourly electricity demand with weather features.",
            },
        ).json()

        repro_unsup = client.post(
            f"/api/v1/workspaces/{ws_id}/experiments/reproduce",
            json={"paper_id": gpu_paper["id"]},
        )
        assert repro_unsup.status_code == 200
        assert repro_unsup.json()["plan"]["fidelity_label"] == "unsupported_reproduction"

        repro_approx = client.post(
            f"/api/v1/workspaces/{ws_id}/experiments/reproduce",
            json={"paper_id": ml_paper["id"], "model_override": "LightGBM"},
        )
        assert repro_approx.status_code == 200
        assert repro_approx.json()["plan"]["fidelity_label"] == "approximate_reproduction"

        # 2. Run Model Comparison, Feature Ablation & Hyperparameter Comparison
        runs = {}
        for tmpl, model in [
            ("model_comparison", "lightgbm"),
            ("feature_ablation", "hist_gradient_boosting"),
            ("hyperparameter_comparison", "lightgbm"),
        ]:
            prop = client.post(
                f"/api/v1/workspaces/{ws_id}/experiments/propose",
                json={
                    "name": f"Run {tmpl}",
                    "template_type": tmpl,
                    "configuration": {"model_type": model, "n_estimators": 20, "test_size": 0.2},
                },
            )
            assert prop.status_code == 201, prop.text
            rid = prop.json()["id"]
            assert client.post(f"/api/v1/workspaces/{ws_id}/experiments/{rid}/approve").status_code == 200
            done = client.post(f"/api/v1/workspaces/{ws_id}/experiments/{rid}/run").json()
            assert done["status"] == "completed", done.get("error_message")
            assert len(done["metrics"]["comparison_items"]) >= 3
            runs[tmpl] = done

        # 3. Compare two runs on compatible dataset
        comp = client.get(
            f"/api/v1/workspaces/{ws_id}/experiments/compare",
            params={
                "baseline_run_id": runs["feature_ablation"]["id"],
                "candidate_run_id": runs["model_comparison"]["id"],
            },
        )
        assert comp.status_code == 200, comp.text
        assert comp.json()["compatible"] is True
        assert "mae_delta" in comp.json()["deltas"]

        # 4. NL What-If variation parsing + linked child canvas node
        wif = client.post(
            f"/api/v1/workspaces/{ws_id}/experiments/{runs['model_comparison']['id']}/what-if",
            json={"question": "What if we use LightGBM with 80 trees, depth 4, and without temperature?"},
        )
        assert wif.status_code == 200, wif.text
        wif_cfg = wif.json()["proposed_config"]
        assert wif_cfg["model_type"] == "lightgbm"
        assert wif_cfg["n_estimators"] == 80
        assert wif_cfg["max_depth"] == 4
        assert wif_cfg["use_temperature_feature"] is False

        # 5. Failure categorization & Fix recovery
        db = SessionLocal()
        try:
            bad_run = ExperimentRun(
                id=f"exp-fail-{ws_id[:6]}",
                workspace_id=ws_id,
                name="Timed Out Sweep",
                template_type="electricity_forecasting_comparison",
                configuration={"model_type": "lightgbm", "n_estimators": 200, "test_size": 0.2},
                status="failed",
                error_message="Experiment timed out after 5s CPU limit.",
                passport={"error_category": "timeout_error"},
            )
            db.add(bad_run)
            db.commit()
            bad_id = bad_run.id
        finally:
            db.close()

        rec = client.post(f"/api/v1/workspaces/{ws_id}/experiments/{bad_id}/recover?apply_fix=true")
        assert rec.status_code == 200, rec.text
        rdata = rec.json()
        assert rdata["category"] == "timeout_error"
        assert rdata["applied"] is True
        assert rdata["fix_node_id"]
        assert rdata["retry_run_id"]
        assert rdata["proposed_configuration"]["n_estimators"] <= 30
    finally:
        client.delete(f"/api/v1/workspaces/{ws_id}")
