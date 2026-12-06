import React, { useState, useEffect, useMemo } from 'react';
import {
  Play,
  CheckCircle2,
  AlertCircle,
  Clock,
  Terminal,
  Activity,
  BarChart3,
  RefreshCw,
  Plus,
  TrendingDown,
  ShieldAlert,
  XCircle,
  FileSpreadsheet
} from 'lucide-react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { Dialog } from '../ui/Dialog';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { apiClient } from '../../api/client';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { ExperimentRunResponse, ExperimentProposePayload } from '../../types/api';

export const ExperimentRunnerDialog: React.FC = () => {
  const {
    isExperimentDialogOpen,
    setExperimentDialogOpen,
    activeWorkspaceId,
    activeExperimentRunId,
    setActiveExperimentRunId,
    triggerGraphRefresh,
    addTimelineEvent,
  } = useWorkspaceStore();

  const [experiments, setExperiments] = useState<ExperimentRunResponse[]>([]);
  const [selectedRun, setSelectedRun] = useState<ExperimentRunResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [approving, setApproving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'details' | 'propose'>('details');

  // New experiment form state
  const [formName, setFormName] = useState('Electricity Demand Baseline vs. GBDT');
  const [formTemplate, setFormTemplate] = useState('time_series_forecasting');
  const [formEnhancedModel, setFormEnhancedModel] = useState<'HistGradientBoosting' | 'RandomForest' | 'Ridge'>('HistGradientBoosting');
  const [formSplitRatio, setFormSplitRatio] = useState<number>(0.8);
  const [formLags, setFormLags] = useState<string>('1, 2, 24');
  const [formRollingWindows, setFormRollingWindows] = useState<string>('6, 24');

  // Load experiments when dialog opens or workspace changes
  const fetchExperiments = async (preferRunId?: string | null) => {
    if (!activeWorkspaceId) return;
    setLoading(true);
    setError(null);
    try {
      const list = await apiClient.listExperiments(activeWorkspaceId);
      setExperiments(list);

      const targetId = preferRunId || activeExperimentRunId;
      if (targetId) {
        const found = list.find(
          (exp) =>
            exp.id === targetId ||
            exp.id.endsWith(targetId.replace('node-exp-', '').replace('node-result-', ''))
        );
        if (found) {
          setSelectedRun(found);
          setViewMode('details');
        } else if (list.length > 0) {
          setSelectedRun(list[0]);
          setViewMode('details');
        } else {
          setSelectedRun(null);
          setViewMode('propose');
        }
      } else if (list.length > 0) {
        setSelectedRun(list[0]);
        setViewMode('details');
      } else {
        setSelectedRun(null);
        setViewMode('propose');
      }
    } catch (err: any) {
      console.error('Failed to load experiments:', err);
      setError(err?.message || 'Failed to fetch experiments from backend.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isExperimentDialogOpen && activeWorkspaceId) {
      fetchExperiments(activeExperimentRunId);
    }
  }, [isExperimentDialogOpen, activeWorkspaceId, activeExperimentRunId]);

  const handlePropose = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedLags = formLags
      .split(',')
      .map((s) => parseInt(s.trim(), 10))
      .filter((n) => !isNaN(n) && n > 0);
    const parsedRolling = formRollingWindows
      .split(',')
      .map((s) => parseInt(s.trim(), 10))
      .filter((n) => !isNaN(n) && n > 0);

    await proposeRun({
      name: formName.trim() || 'Electricity Demand Benchmark',
      template_type: formTemplate,
      configuration: {
        enhanced_model: formEnhancedModel,
        train_split_ratio: formSplitRatio,
        lag_hours: parsedLags.length > 0 ? parsedLags : [1, 2, 24],
        rolling_windows: parsedRolling.length > 0 ? parsedRolling : [6, 24],
        use_calendar_features: true,
        use_temperature_feature: true,
        random_state: 42,
      },
    });
  };

  const proposeRun = async (payload: ExperimentProposePayload) => {
    if (!activeWorkspaceId) return;
    setError(null);
    setLoading(true);
    try {
      const proposed = await apiClient.proposeExperiment(activeWorkspaceId, payload);
      if (useWorkspaceStore.getState().activeWorkspaceId !== activeWorkspaceId) return;
      setExperiments((prev) => [proposed, ...prev]);
      setSelectedRun(proposed);
      setActiveExperimentRunId(proposed.id);
      setViewMode('details');

      addTimelineEvent({
        agent: 'Experiment Engineer',
        action: `Proposed CPU benchmark: ${proposed.name}`,
        status: 'queued',
        details: `Template: ${proposed.template_type}. Awaiting researcher approval.`,
      });
      triggerGraphRefresh();
    } catch (err: any) {
      console.error('Failed to propose experiment:', err);
      setError(err?.message || 'Failed to propose experiment.');
    } finally {
      setLoading(false);
    }
  };

  const handleApprove = async () => {
    if (!activeWorkspaceId || !selectedRun) return;
    setApproving(true);
    setError(null);
    try {
      const approved = await apiClient.approveExperiment(activeWorkspaceId, selectedRun.id);
      setSelectedRun(approved);
      setExperiments((prev) => prev.map((exp) => (exp.id === approved.id ? approved : exp)));
      triggerGraphRefresh();

      addTimelineEvent({
        agent: 'Researcher',
        action: `Approved CPU experiment: ${approved.name}`,
        status: 'completed',
        details: 'Mandatory approval verified. Ready for execution on local CPU runner.',
      });
    } catch (err: any) {
      console.error('Failed to approve experiment:', err);
      setError(err?.message || 'Failed to approve experiment.');
    } finally {
      setApproving(false);
    }
  };

  const handleRun = async () => {
    if (!activeWorkspaceId || !selectedRun) return;
    setExecuting(true);
    setError(null);
    try {
      addTimelineEvent({
        agent: 'Local Experiment Runner',
        action: `Executing ${selectedRun.name} on local CPU`,
        status: 'running',
        details: 'Loading dataset, training baseline & enhanced models, calculating validation metrics...',
      });

      const completed = await apiClient.runExperiment(activeWorkspaceId, selectedRun.id);
      setSelectedRun(completed);
      setExperiments((prev) => prev.map((exp) => (exp.id === completed.id ? completed : exp)));

      addTimelineEvent({
        agent: 'Local Experiment Runner',
        action: `Finished ${completed.name} (MAE Improvement: ${completed.metrics.mae_improvement_pct?.toFixed(1)}%)`,
        status: completed.status === 'completed' ? 'completed' : 'warning',
        details: `Trained on ${completed.metrics.train_samples} samples in ${completed.runtime_seconds.toFixed(2)}s. Result node added to canvas.`,
      });

      triggerGraphRefresh();
    } catch (err: any) {
      console.error('Execution failed:', err);
      setError(err?.message || 'Experiment execution failed.');
      // Refresh state to capture failed log
      fetchExperiments(selectedRun.id);
    } finally {
      setExecuting(false);
    }
  };

  const handleCancel = async () => {
    if (!activeWorkspaceId || !selectedRun) return;
    try {
      const cancelled = await apiClient.cancelExperiment(activeWorkspaceId, selectedRun.id);
      setSelectedRun(cancelled);
      setExperiments((prev) => prev.map((exp) => (exp.id === cancelled.id ? cancelled : exp)));
      triggerGraphRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to cancel experiment.');
    }
  };

  // Status badge styling
  const renderStatusBadge = (status: string) => {
    switch (status) {
      case 'proposed':
        return <Badge variant="amber" icon={<Clock className="h-3 w-3" />}>Proposed (Needs Approval)</Badge>;
      case 'approved':
        return <Badge variant="indigo" icon={<CheckCircle2 className="h-3 w-3" />}>Approved (Ready to Run)</Badge>;
      case 'running':
        return <Badge variant="teal" icon={<RefreshCw className="h-3 w-3 animate-spin" />}>Executing on CPU...</Badge>;
      case 'completed':
        return <Badge variant="emerald" icon={<CheckCircle2 className="h-3 w-3" />}>Completed</Badge>;
      case 'failed':
        return <Badge variant="rose" icon={<AlertCircle className="h-3 w-3" />}>Execution Failed</Badge>;
      case 'cancelled':
        return <Badge variant="slate" icon={<XCircle className="h-3 w-3" />}>Cancelled</Badge>;
      default:
        return <Badge variant="slate">{status}</Badge>;
    }
  };

  // Format prediction points for Recharts
  const chartData = useMemo(() => {
    if (!selectedRun?.predictions_summary) return [];
    return selectedRun.predictions_summary.map((pt, idx) => ({
      index: idx + 1,
      time: pt.timestamp.split('T')[1]?.slice(0, 5) || `#${idx + 1}`,
      fullTime: pt.timestamp,
      Actual: pt.actual,
      Baseline: pt.baseline,
      Enhanced: pt.enhanced,
      ErrorBaseline: pt.error_baseline,
      ErrorEnhanced: pt.error_enhanced,
    }));
  }, [selectedRun?.predictions_summary]);

  return (
    <Dialog
      isOpen={isExperimentDialogOpen}
      onClose={() => setExperimentDialogOpen(false)}
      title="Forecast experiments"
      description="Compare forecasting models on the built-in electricity demand dataset, then review the results."
      maxWidth="3xl"
    >
      <div className="flex flex-col gap-5">
        {/* Top Bar Navigation / Workspace Run Selector */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2 overflow-x-auto max-w-xl py-1">
            <Button
              size="xs"
              variant={viewMode === 'propose' ? 'primary' : 'outline'}
              icon={<Plus className="h-3.5 w-3.5" />}
              onClick={() => {
                setViewMode('propose');
                setSelectedRun(null);
                setError(null);
              }}
            >
              Propose New Run
            </Button>
            <div className="h-4 w-px bg-slate-200 mx-1 shrink-0" />
            {experiments.map((exp) => {
              const isSelected = selectedRun?.id === exp.id && viewMode === 'details';
              return (
                <button
                  key={exp.id}
                  onClick={() => {
                    setSelectedRun(exp);
                    setActiveExperimentRunId(exp.id);
                    setViewMode('details');
                    setError(null);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-all shrink-0 border ${
                    isSelected
                      ? 'bg-teal-50 border-teal-300 text-teal-800 shadow-2xs'
                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <span className="truncate max-w-[150px] inline-block align-bottom">{exp.name}</span>
                </button>
              );
            })}
          </div>

          {selectedRun && viewMode === 'details' && (
            <div className="shrink-0">{renderStatusBadge(selectedRun.status)}</div>
          )}
        </div>

        {/* Global Error Banner */}
        {error && (
          <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2.5">
            <AlertCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
            <div className="flex-1">
              <span className="font-semibold">Execution Error: </span>
              {error}
            </div>
          </div>
        )}

        {/* PROPOSE EXPERIMENT VIEW */}
        {viewMode === 'propose' && (
          <form onSubmit={handlePropose} className="space-y-4">
            <div className="bg-slate-50/70 border border-slate-200/80 rounded-xl p-4">
              <div className="flex items-center gap-2 mb-2">
                <FileSpreadsheet className="h-4 w-4 text-teal-600" />
                <h4 className="text-sm font-semibold text-slate-800">Experiment Template: Time-Series Demand Forecasting</h4>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Trains a <strong>Baseline Persistence/Ridge Model</strong> using standard lag features, versus a{' '}
                <strong>Feature-Enhanced CPU Model</strong> (Gradient Boosted Trees or Random Forest) with autoregressive lags,
                multi-scale rolling aggregations, calendar seasonality, and ambient temperature features on the public Electricity Demand dataset.
              </p>
              <div className="mt-3 flex items-center gap-2 text-[11px] text-slate-500 font-mono">
                <span className="bg-white px-2 py-0.5 rounded border border-slate-200">Dataset: experiments/datasets/electricity_demand.csv</span>
                <span className="bg-white px-2 py-0.5 rounded border border-slate-200">2,160 Hourly Rows (90 Days)</span>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Experiment Name</label>
                <input
                  type="text"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="e.g. Electricity Demand Baseline vs GBDT"
                  className="w-full text-xs rounded-lg border border-slate-200 px-3 py-2 text-slate-800 focus:outline-hidden focus:border-teal-500 focus:ring-1 focus:ring-teal-500"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Experiment Template</label>
                <select
                  value={formTemplate}
                  onChange={(e) => setFormTemplate(e.target.value)}
                  className="w-full text-xs rounded-lg border border-slate-200 px-3 py-2 text-slate-800 focus:outline-hidden focus:border-teal-500 focus:ring-1 focus:ring-teal-500 bg-white"
                >
                  <option value="time_series_forecasting">Time-Series Demand Forecasting (CPU)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Enhanced Model Architecture</label>
                <select
                  value={formEnhancedModel}
                  onChange={(e) => setFormEnhancedModel(e.target.value as any)}
                  className="w-full text-xs rounded-lg border border-slate-200 px-3 py-2 text-slate-800 focus:outline-hidden focus:border-teal-500 focus:ring-1 focus:ring-teal-500 bg-white"
                >
                  <option value="HistGradientBoosting">HistGradientBoostingRegressor (Fast Scikit-Learn GBDT)</option>
                  <option value="RandomForest">RandomForestRegressor (Ensemble Trees)</option>
                  <option value="Ridge">Ridge Regressor (L2 Regularized Linear)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Temporal Train/Test Split</label>
                <div className="flex items-center gap-2">
                  <input
                    type="range"
                    min="0.5"
                    max="0.9"
                    step="0.05"
                    value={formSplitRatio}
                    onChange={(e) => setFormSplitRatio(parseFloat(e.target.value))}
                    className="flex-1 accent-teal-600"
                  />
                  <span className="text-xs font-mono font-medium text-slate-700 w-16 text-right">
                    {(formSplitRatio * 100).toFixed(0)}% Train
                  </span>
                </div>
                <p className="text-[10px] text-slate-500 mt-1">Strict chronological split without lookahead leakage.</p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Lag Features (Hours)</label>
                <input
                  type="text"
                  value={formLags}
                  onChange={(e) => setFormLags(e.target.value)}
                  placeholder="1, 2, 24"
                  className="w-full text-xs rounded-lg border border-slate-200 px-3 py-2 text-slate-800 font-mono focus:outline-hidden focus:border-teal-500 focus:ring-1 focus:ring-teal-500"
                />
                <p className="text-[10px] text-slate-500 mt-1">Comma-separated historical lookback offsets in hours.</p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Rolling Aggregations (Hours)</label>
                <input
                  type="text"
                  value={formRollingWindows}
                  onChange={(e) => setFormRollingWindows(e.target.value)}
                  placeholder="6, 24"
                  className="w-full text-xs rounded-lg border border-slate-200 px-3 py-2 text-slate-800 font-mono focus:outline-hidden focus:border-teal-500 focus:ring-1 focus:ring-teal-500"
                />
                <p className="text-[10px] text-slate-500 mt-1">Rolling window averages computed over historical lookbacks.</p>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  if (experiments.length > 0) {
                    setSelectedRun(experiments[0]);
                    setViewMode('details');
                  }
                }}
              >
                Back to Runs
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                loading={loading}
                icon={<Plus className="h-4 w-4" />}
              >
                Propose Experiment (Submit for Approval)
              </Button>
            </div>
          </form>
        )}

        {/* EXPERIMENT RUN DETAIL VIEW */}
        {viewMode === 'details' && selectedRun && (
          <div className="space-y-4">
            {/* Action & Approval Bar */}
            <div className="bg-slate-50/80 rounded-xl border border-slate-200/90 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                  <span>{selectedRun.name}</span>
                  <span className="text-slate-400 font-normal text-xs">• Template: {selectedRun.template_type}</span>
                </div>
                <div className="text-xs text-slate-500 flex items-center gap-4">
                  <span>Configured Model: <strong>{selectedRun.configuration?.enhanced_model || 'HistGradientBoosting'}</strong></span>
                  <span>Split: <strong>{((selectedRun.configuration?.train_split_ratio || 0.8) * 100).toFixed(0)}% Train</strong></span>
                  <span>Runtime: <strong>{selectedRun.runtime_seconds.toFixed(2)}s</strong></span>
                </div>
              </div>

              {/* Workflow Action Buttons */}
              <div className="flex items-center gap-2 shrink-0">
                {selectedRun.status === 'proposed' && (
                  <>
                    <Button
                      variant="primary"
                      size="sm"
                      loading={approving}
                      onClick={handleApprove}
                      icon={<CheckCircle2 className="h-4 w-4" />}
                    >
                      Approve Experiment
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleCancel}
                      icon={<XCircle className="h-4 w-4" />}
                    >
                      Reject
                    </Button>
                  </>
                )}

                {selectedRun.status === 'approved' && (
                  <Button
                    variant="primary"
                    size="sm"
                    loading={executing}
                    onClick={handleRun}
                    icon={<Play className="h-4 w-4" />}
                  >
                    Run on CPU
                  </Button>
                )}

                {selectedRun.status === 'completed' && (
                  <Button
                    variant="outline"
                    size="sm"
                    loading={loading}
                    onClick={() => proposeRun({
                      name: `${selectedRun.name} (rerun)`,
                      template_type: selectedRun.template_type,
                      configuration: selectedRun.configuration,
                    })}
                    icon={<RefreshCw className="h-3.5 w-3.5" />}
                  >
                    Propose rerun
                  </Button>
                )}
              </div>
            </div>

            {/* Approval Governance Notice */}
            {selectedRun.status === 'proposed' && (
              <div className="flex items-start gap-3 p-3.5 rounded-xl bg-amber-50/80 border border-amber-200 text-xs text-amber-900">
                <ShieldAlert className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                <div className="leading-relaxed">
                  <span className="font-semibold">Researcher Governance Gate: </span>
                  Experiments are held in <code className="bg-amber-100/80 px-1 py-0.5 rounded text-[11px]">proposed</code> state.
                  You must explicitly approve this configuration before CPU resources are allocated to training.
                </div>
              </div>
            )}

            {/* METRICS DASHBOARD (When Completed) */}
            {selectedRun.status === 'completed' && selectedRun.metrics && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                    <BarChart3 className="h-3.5 w-3.5 text-teal-600" />
                    Validation Benchmark Results (Out-of-Time Test Set)
                  </h4>
                  <span className="text-[11px] text-slate-500">
                    Test Samples: <strong>{selectedRun.metrics.test_samples}</strong> | Train Samples: <strong>{selectedRun.metrics.train_samples}</strong>
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {/* MAE Metric */}
                  <div className="bg-white border border-slate-200/90 rounded-xl p-3.5 shadow-2xs">
                    <div className="text-[11px] font-medium text-slate-500">Mean Absolute Error (MAE)</div>
                    <div className="flex items-baseline gap-2 mt-1">
                      <span className="text-lg font-bold text-slate-900">
                        {selectedRun.metrics.enhanced_mae_mw?.toFixed(1)} <span className="text-xs font-normal text-slate-500">MW</span>
                      </span>
                      <span className="text-xs text-slate-400 line-through">
                        {selectedRun.metrics.baseline_mae_mw?.toFixed(1)}
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center gap-1 text-[11px] font-semibold text-emerald-600">
                      <TrendingDown className="h-3 w-3" />
                      <span>{selectedRun.metrics.mae_improvement_pct?.toFixed(1)}% error reduction</span>
                    </div>
                  </div>

                  {/* RMSE Metric */}
                  <div className="bg-white border border-slate-200/90 rounded-xl p-3.5 shadow-2xs">
                    <div className="text-[11px] font-medium text-slate-500">Root Mean Sq. Error (RMSE)</div>
                    <div className="flex items-baseline gap-2 mt-1">
                      <span className="text-lg font-bold text-slate-900">
                        {selectedRun.metrics.enhanced_rmse_mw?.toFixed(1)} <span className="text-xs font-normal text-slate-500">MW</span>
                      </span>
                      <span className="text-xs text-slate-400 line-through">
                        {selectedRun.metrics.baseline_rmse_mw?.toFixed(1)}
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center gap-1 text-[11px] font-semibold text-emerald-600">
                      <TrendingDown className="h-3 w-3" />
                      <span>{selectedRun.metrics.rmse_improvement_pct?.toFixed(1)}% improvement</span>
                    </div>
                  </div>

                  {/* R² Score Metric */}
                  <div className="bg-white border border-slate-200/90 rounded-xl p-3.5 shadow-2xs">
                    <div className="text-[11px] font-medium text-slate-500">Variance Explained (R²)</div>
                    <div className="flex items-baseline gap-2 mt-1">
                      <span className="text-lg font-bold text-teal-700">
                        {selectedRun.metrics.enhanced_r2?.toFixed(3)}
                      </span>
                      <span className="text-xs text-slate-400">
                        vs. {selectedRun.metrics.baseline_r2?.toFixed(3)}
                      </span>
                    </div>
                    <div className="mt-1.5 text-[11px] text-slate-500">
                      Baseline: {selectedRun.metrics.baseline_model}
                    </div>
                  </div>

                  {/* Mean Absolute % Error */}
                  <div className="bg-white border border-slate-200/90 rounded-xl p-3.5 shadow-2xs">
                    <div className="text-[11px] font-medium text-slate-500">Mean Abs % Error (MAPE)</div>
                    <div className="flex items-baseline gap-2 mt-1">
                      <span className="text-lg font-bold text-slate-900">
                        {selectedRun.metrics.enhanced_mape_pct?.toFixed(2)}%
                      </span>
                      <span className="text-xs text-slate-400 line-through">
                        {selectedRun.metrics.baseline_mape_pct?.toFixed(2)}%
                      </span>
                    </div>
                    <div className="mt-1.5 text-[11px] text-slate-500">
                      CPU Train Time: {selectedRun.metrics.enhanced_train_time_ms} ms
                    </div>
                  </div>
                </div>

                {/* VISUAL FORECAST COMPARISON (RECHARTS) */}
                {chartData.length > 0 && (
                  <div className="bg-white border border-slate-200/90 rounded-xl p-4 shadow-2xs space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <h5 className="text-xs font-semibold text-slate-800">
                          Holdout Forecast Trajectory (First 48 Out-of-Time Hours)
                        </h5>
                        <p className="text-[11px] text-slate-500">
                          Comparison between Actual Grid Demand (MW), Baseline Ridge Model, and Feature-Enhanced Model.
                        </p>
                      </div>
                      <div className="flex items-center gap-3 text-[11px]">
                        <span className="flex items-center gap-1 text-slate-700">
                          <span className="w-2.5 h-2.5 rounded-full bg-slate-800 inline-block" /> Actual
                        </span>
                        <span className="flex items-center gap-1 text-amber-600">
                          <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" /> Baseline
                        </span>
                        <span className="flex items-center gap-1 text-teal-600 font-semibold">
                          <span className="w-2.5 h-2.5 rounded-full bg-teal-600 inline-block" /> Enhanced GBDT
                        </span>
                      </div>
                    </div>

                    <div className="h-60 w-full pt-2">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={chartData} margin={{ top: 5, right: 15, left: -10, bottom: 5 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                          <XAxis
                            dataKey="time"
                            tick={{ fontSize: 10, fill: '#64748b' }}
                            interval={3}
                          />
                          <YAxis
                            tick={{ fontSize: 10, fill: '#64748b' }}
                            domain={['auto', 'auto']}
                          />
                          <Tooltip
                            content={({ active, payload }) => {
                              if (active && payload && payload.length) {
                                const data = payload[0].payload;
                                return (
                                  <div className="bg-slate-900 text-white rounded-lg p-2.5 shadow-xl text-xs space-y-1">
                                    <div className="font-mono text-[10px] text-slate-400">{data.fullTime}</div>
                                    <div className="font-semibold text-slate-200">
                                      Actual Demand: <span className="text-white">{data.Actual} MW</span>
                                    </div>
                                    <div className="text-teal-300">
                                      Enhanced: {data.Enhanced} MW (Err: {data.ErrorEnhanced} MW)
                                    </div>
                                    <div className="text-amber-300">
                                      Baseline: {data.Baseline} MW (Err: {data.ErrorBaseline} MW)
                                    </div>
                                  </div>
                                );
                              }
                              return null;
                            }}
                          />
                          <Line
                            type="monotone"
                            dataKey="Actual"
                            stroke="#1e293b"
                            strokeWidth={2}
                            dot={false}
                          />
                          <Line
                            type="monotone"
                            dataKey="Baseline"
                            stroke="#f59e0b"
                            strokeWidth={1.5}
                            strokeDasharray="4 4"
                            dot={false}
                          />
                          <Line
                            type="monotone"
                            dataKey="Enhanced"
                            stroke="#0d9488"
                            strokeWidth={2.2}
                            dot={{ r: 2, fill: '#0d9488' }}
                          />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* REAL EXECUTION LOGS TERMINAL */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
                <span className="flex items-center gap-1.5">
                  <Terminal className="h-3.5 w-3.5 text-slate-600" />
                  Local Runner Execution Logs
                </span>
                <span className="text-[10px] font-mono text-slate-400">Deterministic CPU Output</span>
              </div>
              <div className="bg-slate-950 text-slate-200 font-mono text-[11px] p-3.5 rounded-xl max-h-48 overflow-y-auto leading-relaxed border border-slate-800 shadow-inner">
                {selectedRun.logs ? (
                  <pre className="whitespace-pre-wrap">{selectedRun.logs}</pre>
                ) : (
                  <span className="text-slate-500 italic">No execution logs generated yet. Click 'Approve' and 'Run on CPU' to start pipeline.</span>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Empty State when no experiments exist */}
        {experiments.length === 0 && viewMode === 'details' && !loading && (
          <div className="p-8 text-center bg-slate-50/50 rounded-xl border border-dashed border-slate-200">
            <Activity className="h-8 w-8 text-slate-400 mx-auto mb-2" />
            <h4 className="text-sm font-semibold text-slate-700">No Experiments in Current Workspace</h4>
            <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
              Propose a new deterministic CPU experiment to test the electricity demand forecasting baseline.
            </p>
            <Button
              className="mt-4"
              size="sm"
              icon={<Plus className="h-4 w-4" />}
              onClick={() => setViewMode('propose')}
            >
              Propose New Experiment
            </Button>
          </div>
        )}
      </div>
    </Dialog>
  );
};
