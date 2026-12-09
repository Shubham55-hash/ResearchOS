from typing import Optional, Dict, Any, List
from datetime import datetime
from pydantic import BaseModel, Field, ConfigDict


class ExperimentConfig(BaseModel):
    dataset_path: str = Field(default="experiments/datasets/electricity_demand.csv", description="Relative path to CSV dataset")
    test_size: float = Field(default=0.2, ge=0.05, le=0.5, description="Fraction of latest time-series data for testing")
    model_type: str = Field(default="hist_gradient_boosting", description="Enhanced model: lightgbm, hist_gradient_boosting, random_forest, ridge, or logistic_regression")
    n_estimators: int = Field(default=50, ge=5, le=300, description="Number of boosting trees / estimators")
    max_depth: Optional[int] = Field(default=6, ge=2, le=20, description="Max tree depth")
    random_state: int = Field(default=42, description="Deterministic random seed")
    lag_hours: List[int] = Field(default=[1, 2, 24], description="Autoregressive lag features")


class ExperimentProposePayload(BaseModel):
    name: str = Field(
        default="Electricity Demand: Autoregressive Baseline vs Feature-Enhanced Gradient Boosting",
        max_length=255,
    )
    template_type: str = Field(default="electricity_forecasting_comparison", max_length=100)
    configuration: Optional[Dict[str, Any]] = None


class MetricSummary(BaseModel):
    baseline_mae: float
    enhanced_mae: float
    mae_improvement_pct: float
    baseline_rmse: float
    enhanced_rmse: float
    rmse_improvement_pct: float
    baseline_r2: float
    enhanced_r2: float
    samples_train: int
    samples_test: int


class ExperimentPassport(BaseModel):
    dataset_source: str
    dataset_full_path: str
    dataset_version: str
    dataset_row_count: int
    experiment_name: str
    template_type: str
    configuration: Dict[str, Any]
    parameters: Dict[str, Any]
    random_seed: int
    code_version: str
    configuration_hash: str
    environment: Dict[str, Any]
    runtime_seconds: float
    metrics: Dict[str, Any]
    error_information: Optional[str] = None
    reproduction_status: str
    executed_at: str


class ExperimentRunResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    workspace_id: str
    name: str
    template_type: str
    status: str  # proposed, approved, running, completed, failed, cancelled
    configuration: Dict[str, Any]
    metrics: Dict[str, Any]
    passport: Dict[str, Any] = Field(default_factory=dict)
    runtime_seconds: float
    logs: str
    predictions_summary: List[Dict[str, Any]]
    error_message: Optional[str] = None
    created_at: datetime
    updated_at: datetime
