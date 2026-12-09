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
  FileSpreadsheet,
  Upload,
  Database,
  GitBranch,
  Wrench,
  Sparkles,
  Scale
} from 'lucide-react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  BarChart,
  Bar,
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
import {
  ExperimentRunResponse,
  ExperimentProposePayload,
  DatasetResponse,
  DatasetValidationResponse,
  ExperimentComparisonResponse,
} from '../../types/api';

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
  const [viewMode, setViewMode] = useState<'details' | 'propose' | 'datasets'>('details');

  // Datasets state (Feature 24)
  const [datasets, setDatasets] = useState<DatasetResponse[]>([]);
  const [selectedDataset, setSelectedDataset] = useState<DatasetResponse | null>(null);
  const [uploadingDataset, setUploadingDataset] = useState(false);
  const [datasetValidation, setDatasetValidation] = useState<DatasetValidationResponse | null>(null);

  // What-If, Compare & Recovery state (Features 27-28)
  const [whatIfQuestion, setWhatIfQuestion] = useState('');
  const [whatIfLoading, setWhatIfLoading] = useState(false);
  const [compareBaselineId, setCompareBaselineId] = useState<string>('');
  const [comparisonResult, setComparisonResult] = useState<ExperimentComparisonResponse | null>(null);
  const [recovering, setRecovering] = useState(false);

  // New experiment form state
  const [formName, setFormName] = useState('Electricity Demand Baseline vs. GBDT');
  const [formTemplate, setFormTemplate] = useState('electricity_forecasting_comparison');
  const [formEnhancedModel, setFormEnhancedModel] = useState<string>('LightGBM');
  const [formDatasetId, setFormDatasetId] = useState<string>('');
  const [formSplitRatio, setFormSplitRatio] = useState<number>(0.8);
  const [formEstimators, setFormEstimators] = useState<number>(50);
  const [formMaxDepth, setFormMaxDepth] = useState<number>(6);
  const [formLags, setFormLags] = useState<string>('1, 2, 24');
  const [formRollingWindows, setFormRollingWindows] = useState<string>('6, 24');
  const [formUseCalendar, setFormUseCalendar] = useState<boolean>(true);
  const [formUseTemperature, setFormUseTemperature] = useState<boolean>(true);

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

  const fetchDatasets = async () => {
    if (!activeWorkspaceId) return;
    try {
      const dsList = await apiClient.listDatasets(activeWorkspaceId);
      setDatasets(dsList);
      if (dsList.length > 0 && !selectedDataset) {
        setSelectedDataset(dsList[0]);
      }
    } catch (err) {
      console.error('Failed to load datasets:', err);
    }
  };

  useEffect(() => {
    if (isExperimentDialogOpen && activeWorkspaceId) {
      fetchExperiments(activeExperimentRunId);
      fetchDatasets();
    }
  }, [isExperimentDialogOpen, activeWorkspaceId, activeExperimentRunId]);

  useEffect(() => {
    if (!activeWorkspaceId || !formDatasetId) {
      setDatasetValidation(null);
      return;
    }
    const ds = datasets.find((d) => d.id === formDatasetId);
    if (!ds) return;
    apiClient
      .validateDataset(activeWorkspaceId, ds.id, {
        template_type: formTemplate,
        target_column: ds.default_target || undefined,
        feature_columns: ds.default_features,
      })
      .then(setDatasetValidation)
      .catch(() => setDatasetValidation(null));
  }, [activeWorkspaceId, formDatasetId, formTemplate, datasets]);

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
        dataset_id: formDatasetId || undefined,
        enhanced_model: formEnhancedModel,
        train_split_ratio: formSplitRatio,
        n_estimators: formEstimators,
        max_depth: formMaxDepth,
        lag_hours: parsedLags.length > 0 ? parsedLags : [1, 2, 24],
        rolling_windows: parsedRolling.length > 0 ? parsedRolling : [6, 24],
        use_calendar_features: formUseCalendar,
        use_temperature_feature: formUseTemperature,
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
    const runId = selectedRun.id;
    try {
      addTimelineEvent({
        agent: 'Local Experiment Runner',
        action: `Executing ${selectedRun.name} on isolated CPU worker`,
        status: 'running',
        details: 'Spawning single-thread CPU worker, validating dataset, fitting baseline & enhanced models...',
      });

      const started = await apiClient.runExperimentAsync(activeWorkspaceId, runId);
      setSelectedRun(started);
      setExperiments((prev) => prev.map((exp) => (exp.id === started.id ? started : exp)));

      await new Promise<void>((resolve) => {
        const es = new EventSource(apiClient.getExperimentStreamUrl(activeWorkspaceId, runId));
        es.onmessage = async (ev) => {
          try {
            const evt = JSON.parse(ev.data);
            setSelectedRun((prev) =>
              prev && prev.id === runId
                ? {
                    ...prev,
                    status: evt.status || prev.status,
                    logs: evt.logs || prev.logs,
                    runtime_seconds: evt.runtime_seconds ?? prev.runtime_seconds,
                    metrics: evt.metrics || prev.metrics,
                    error_message: evt.error_message ?? prev.error_message,
                  }
                : prev
            );
            if (evt.status === 'completed' || evt.status === 'failed' || evt.status === 'cancelled') {
              es.close();
              const finalRun = await apiClient.getExperiment(activeWorkspaceId, runId);
              setSelectedRun(finalRun);
              setExperiments((prev) => prev.map((exp) => (exp.id === finalRun.id ? finalRun : exp)));
              const metricSummary =
                finalRun.metrics?.task_type === 'classification'
                  ? `Accuracy: ${((finalRun.metrics?.enhanced_accuracy || 0) * 100).toFixed(1)}%`
                  : `MAE delta: ${finalRun.metrics?.mae_improvement_pct?.toFixed(1) ?? '0'}%`;
              addTimelineEvent({
                agent: 'Local Experiment Runner',
                action: `Finished ${finalRun.name} (${metricSummary})`,
                status: finalRun.status === 'completed' ? 'completed' : 'warning',
                details: `Worker finished in ${finalRun.runtime_seconds.toFixed(2)}s.`,
              });
              triggerGraphRefresh();
              resolve();
            }
          } catch {
            es.close();
            resolve();
          }
        };
        es.onerror = async () => {
          es.close();
          await fetchExperiments(runId);
          resolve();
        };
      });
    } catch (err: any) {
      console.error('Execution failed:', err);
      setError(err?.message || 'Experiment execution failed.');
      fetchExperiments(selectedRun.id);
    } finally {
      setExecuting(false);
    }
  };

  const handleUploadDataset = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeWorkspaceId) return;
    setUploadingDataset(true);
    setError(null);
    try {
      const ds = await apiClient.uploadDataset(activeWorkspaceId, file);
      setDatasets((prev) => (prev.some((x) => x.id === ds.id) ? prev : [ds, ...prev]));
      setSelectedDataset(ds);
      setFormDatasetId(ds.id);
      triggerGraphRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to upload dataset.');
    } finally {
      setUploadingDataset(false);
      e.target.value = '';
    }
  };

  const handleRegisterBuiltinDataset = async () => {
    if (!activeWorkspaceId) return;
    setUploadingDataset(true);
    setError(null);
    try {
      const ds = await apiClient.registerDefaultDataset(activeWorkspaceId);
      setDatasets((prev) => (prev.some((x) => x.id === ds.id) ? prev : [ds, ...prev]));
      setSelectedDataset(ds);
      setFormDatasetId(ds.id);
      triggerGraphRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to register built-in dataset.');
    } finally {
      setUploadingDataset(false);
    }
  };

  const handleSaveDatasetTarget = async (datasetId: string, target: string, features: string[]) => {
    if (!activeWorkspaceId) return;
    try {
      const updated = await apiClient.updateDatasetSchema(activeWorkspaceId, datasetId, {
        default_target: target,
        default_features: features.filter((f) => f !== target),
      });
      setSelectedDataset(updated);
      setDatasets((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
    } catch (err: any) {
      setError(err?.message || 'Failed to update dataset schema.');
    }
  };

  const handleWhatIfSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspaceId || !selectedRun || !whatIfQuestion.trim()) return;
    setWhatIfLoading(true);
    setError(null);
    try {
      const res = await apiClient.proposeWhatIf(activeWorkspaceId, selectedRun.id, whatIfQuestion.trim());
      setExperiments((prev) => [res.run, ...prev]);
      setSelectedRun(res.run);
      setActiveExperimentRunId(res.run.id);
      setWhatIfQuestion('');
      triggerGraphRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to create What-If variation.');
    } finally {
      setWhatIfLoading(false);
    }
  };

  const handleCompareRun = async (baselineId: string) => {
    setCompareBaselineId(baselineId);
    if (!activeWorkspaceId || !selectedRun || !baselineId) {
      setComparisonResult(null);
      return;
    }
    try {
      const res = await apiClient.compareExperiments(activeWorkspaceId, baselineId, selectedRun.id);
      setComparisonResult(res);
    } catch (err: any) {
      setError(err?.message || 'Comparison failed.');
    }
  };

  const handleRecover = async () => {
    if (!activeWorkspaceId || !selectedRun) return;
    setRecovering(true);
    setError(null);
    try {
      const res = await apiClient.recoverExperiment(activeWorkspaceId, selectedRun.id, true);
      await fetchExperiments(res.retry_run_id || selectedRun.id);
      triggerGraphRefresh();
    } catch (err: any) {
      setError(err?.message || 'Recovery failed.');
    } finally {
      setRecovering(false);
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
            <Button
              size="xs"
              variant={viewMode === 'datasets' ? 'primary' : 'outline'}
              icon={<Database className="h-3.5 w-3.5" />}
              onClick={() => {
                setViewMode('datasets');
                setError(null);
              }}
            >
              Datasets ({datasets.length})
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

        {/* DATASETS MANAGEMENT VIEW (FEATURE 24) */}
        {viewMode === 'datasets' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-xl p-3.5">
              <div>
                <h4 className="text-sm font-semibold text-slate-800 flex items-center gap-1.5">
                  <Database className="h-4 w-4 text-teal-600" />
                  Workspace Datasets
                </h4>
                <p className="text-xs text-slate-500">
                  Upload CSV files for schema detection, missing-value auditing, and experiment validation.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="xs"
                  variant="outline"
                  loading={uploadingDataset}
                  onClick={handleRegisterBuiltinDataset}
                  icon={<FileSpreadsheet className="h-3.5 w-3.5" />}
                >
                  Load Electricity Benchmark CSV
                </Button>
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-medium cursor-pointer transition-colors">
                  <Upload className="h-3.5 w-3.5" />
                  Upload CSV
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    className="hidden"
                    onChange={handleUploadDataset}
                  />
                </label>
              </div>
            </div>

            {datasets.length === 0 ? (
              <div className="p-6 text-center rounded-xl border border-dashed border-slate-200 text-xs text-slate-500">
                No datasets registered yet. Upload a CSV or load the built-in electricity demand benchmark CSV above.
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-2">
                  {datasets.map((ds) => (
                    <button
                      key={ds.id}
                      onClick={() => setSelectedDataset(ds)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                        selectedDataset?.id === ds.id
                          ? 'bg-teal-50 border-teal-400 text-teal-800'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {ds.name} ({ds.row_count}×{ds.column_count})
                    </button>
                  ))}
                </div>

                {selectedDataset && (
                  <div className="space-y-3 border border-slate-200 rounded-xl p-4 bg-white">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div>
                        <span className="font-semibold text-slate-900">{selectedDataset.name}</span>
                        <span className="text-slate-400 ml-2 font-mono">
                          v{selectedDataset.version} · sha256:{selectedDataset.checksum.slice(0, 12)}
                        </span>
                      </div>
                      <Button
                        size="xs"
                        variant="primary"
                        onClick={() => {
                          setFormDatasetId(selectedDataset.id);
                          setViewMode('propose');
                        }}
                      >
                        Use in New Experiment
                      </Button>
                    </div>

                    <div className="overflow-x-auto border border-slate-100 rounded-lg">
                      <table className="w-full text-left text-[11px]">
                        <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-100">
                          <tr>
                            <th className="px-2.5 py-1.5">Column</th>
                            <th className="px-2.5 py-1.5">Type</th>
                            <th className="px-2.5 py-1.5">Missing</th>
                            <th className="px-2.5 py-1.5">Unique</th>
                            <th className="px-2.5 py-1.5">Role</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {selectedDataset.columns.map((col) => {
                            const isTarget = selectedDataset.default_target === col.name;
                            const isFeature = selectedDataset.default_features.includes(col.name);
                            return (
                              <tr key={col.name}>
                                <td className="px-2.5 py-1.5 font-mono font-medium text-slate-800">{col.name}</td>
                                <td className="px-2.5 py-1.5 text-slate-600">{col.dtype}</td>
                                <td className="px-2.5 py-1.5 text-slate-600">
                                  {col.missing_count} ({col.missing_pct}%)
                                </td>
                                <td className="px-2.5 py-1.5 text-slate-600">{col.unique_count}</td>
                                <td className="px-2.5 py-1.5 flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleSaveDatasetTarget(
                                        selectedDataset.id,
                                        col.name,
                                        selectedDataset.default_features
                                      )
                                    }
                                    className={`px-1.5 py-0.5 rounded text-[10px] border ${
                                      isTarget
                                        ? 'bg-teal-600 text-white border-teal-600'
                                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                                    }`}
                                  >
                                    {isTarget ? 'Target' : 'Set Target'}
                                  </button>
                                  {!isTarget && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const nextFeats = isFeature
                                          ? selectedDataset.default_features.filter((f) => f !== col.name)
                                          : [...selectedDataset.default_features, col.name];
                                        handleSaveDatasetTarget(
                                          selectedDataset.id,
                                          selectedDataset.default_target || '',
                                          nextFeats
                                        );
                                      }}
                                      className={`px-1.5 py-0.5 rounded text-[10px] border ${
                                        isFeature
                                          ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                                          : 'bg-white text-slate-400 border-slate-200'
                                      }`}
                                    >
                                      {isFeature ? 'Feature ✓' : 'Ignored'}
                                    </button>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {selectedDataset.preview_rows.length > 0 && (
                      <div>
                        <div className="text-[11px] font-semibold text-slate-600 mb-1">
                          Preview (First {selectedDataset.preview_rows.length} rows)
                        </div>
                        <div className="overflow-x-auto max-h-36 border border-slate-100 rounded-lg">
                          <table className="w-full text-left text-[10px] font-mono">
                            <thead className="bg-slate-50 text-slate-600 border-b border-slate-100">
                              <tr>
                                {Object.keys(selectedDataset.preview_rows[0]).map((k) => (
                                  <th key={k} className="px-2 py-1">{k}</th>
                                ))}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {selectedDataset.preview_rows.slice(0, 5).map((r, idx) => (
                                <tr key={idx}>
                                  {Object.values(r).map((v, ci) => (
                                    <td key={ci} className="px-2 py-1 text-slate-700 whitespace-nowrap">
                                      {v === null || v === undefined ? 'null' : String(v)}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* PROPOSE EXPERIMENT VIEW */}
        {viewMode === 'propose' && (
          <form onSubmit={handlePropose} className="space-y-4">
            <div className="bg-slate-50/70 border border-slate-200/80 rounded-xl p-4">
              <div className="flex items-center gap-2 mb-1.5">
                <FileSpreadsheet className="h-4 w-4 text-teal-600" />
                <h4 className="text-sm font-semibold text-slate-800">Configure Local CPU Experiment Plan</h4>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Design a validated experiment (Forecasting, Regression, Classification, Model Comparison, Feature Ablation, or Hyperparameter Sweep) executed inside an isolated Python worker.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Experiment Name</label>
                <input
                  type="text"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="e.g. Electricity Demand Baseline vs LightGBM"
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
                  <option value="electricity_forecasting_comparison">Time-Series Demand Forecasting (CPU)</option>
                  <option value="regression">Tabular Regression Benchmark</option>
                  <option value="classification">Tabular Classification Benchmark</option>
                  <option value="model_comparison">Multi-Model Comparison (Ridge / RF / HistGB / LightGBM)</option>
                  <option value="feature_ablation">Feature Ablation Study</option>
                  <option value="hyperparameter_comparison">Hyperparameter Capacity Sweep</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Dataset Source</label>
                <select
                  value={formDatasetId}
                  onChange={(e) => setFormDatasetId(e.target.value)}
                  className="w-full text-xs rounded-lg border border-slate-200 px-3 py-2 text-slate-800 focus:outline-hidden focus:border-teal-500 focus:ring-1 focus:ring-teal-500 bg-white"
                >
                  <option value="">Built-in Electricity Demand CSV (Default)</option>
                  {datasets.map((ds) => (
                    <option key={ds.id} value={ds.id}>
                      {ds.name} ({ds.row_count} rows · target: {ds.default_target || 'auto'})
                    </option>
                  ))}
                </select>
                {datasetValidation && (
                  <p className={`text-[10px] mt-1 ${datasetValidation.compatible ? 'text-emerald-700' : 'text-rose-600 font-semibold'}`}>
                    {datasetValidation.compatible
                      ? `Compatible (target: ${datasetValidation.resolved_target}, ${datasetValidation.resolved_features.length} features)`
                      : datasetValidation.issues.join(' ')}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Enhanced Model Architecture</label>
                <select
                  value={formEnhancedModel}
                  onChange={(e) => setFormEnhancedModel(e.target.value)}
                  className="w-full text-xs rounded-lg border border-slate-200 px-3 py-2 text-slate-800 focus:outline-hidden focus:border-teal-500 focus:ring-1 focus:ring-teal-500 bg-white"
                >
                  <option value="LightGBM">LightGBM (Fast Gradient Boosted Trees)</option>
                  <option value="HistGradientBoosting">HistGradientBoosting (Scikit-Learn GBDT)</option>
                  <option value="RandomForest">RandomForest (Ensemble Trees)</option>
                  <option value="Ridge">Ridge Regressor (L2 Linear)</option>
                  <option value="LogisticRegression">LogisticRegression (Classification)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Train/Test Split Ratio</label>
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
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Trees / Estimators</label>
                  <input
                    type="number"
                    min={5}
                    max={300}
                    value={formEstimators}
                    onChange={(e) => setFormEstimators(parseInt(e.target.value, 10) || 50)}
                    className="w-full text-xs rounded-lg border border-slate-200 px-3 py-2 text-slate-800 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Max Depth</label>
                  <input
                    type="number"
                    min={2}
                    max={20}
                    value={formMaxDepth}
                    onChange={(e) => setFormMaxDepth(parseInt(e.target.value, 10) || 6)}
                    className="w-full text-xs rounded-lg border border-slate-200 px-3 py-2 text-slate-800 font-mono"
                  />
                </div>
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
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Rolling Windows (Hours)</label>
                <input
                  type="text"
                  value={formRollingWindows}
                  onChange={(e) => setFormRollingWindows(e.target.value)}
                  placeholder="6, 24"
                  className="w-full text-xs rounded-lg border border-slate-200 px-3 py-2 text-slate-800 font-mono focus:outline-hidden focus:border-teal-500 focus:ring-1 focus:ring-teal-500"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700 pt-1">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={formUseTemperature}
                  onChange={(e) => setFormUseTemperature(e.target.checked)}
                  className="accent-teal-600"
                />
                Include Weather / Temperature Feature
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={formUseCalendar}
                  onChange={(e) => setFormUseCalendar(e.target.checked)}
                  className="accent-teal-600"
                />
                Include Calendar Cyclical Features
              </label>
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
                  <span>Configured Model: <strong>{selectedRun.configuration?.model_type || selectedRun.configuration?.enhanced_model || 'HistGradientBoosting'}</strong></span>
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

                {selectedRun.status === 'running' && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleCancel}
                    icon={<XCircle className="h-4 w-4 text-rose-600" />}
                  >
                    Cancel Execution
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

            {/* FAILED EXPERIMENT RECOVERY PANEL (FEATURE 28) */}
            {selectedRun.status === 'failed' && (
              <div className="p-4 rounded-xl bg-rose-50/90 border border-rose-200 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-rose-900">
                    <AlertCircle className="h-4 w-4 text-rose-600" />
                    <span>Failure Category: {(selectedRun.passport as any)?.error_category || 'execution_error'}</span>
                  </div>
                  <Button
                    size="xs"
                    variant="primary"
                    loading={recovering}
                    onClick={handleRecover}
                    icon={<Wrench className="h-3.5 w-3.5" />}
                  >
                    Create Failure + Fix &amp; Retry Plan
                  </Button>
                </div>
                <p className="text-xs text-rose-800">{selectedRun.error_message || 'Experiment worker failed.'}</p>
              </div>
            )}

            {/* METRICS DASHBOARD (When Completed) */}
            {selectedRun.status === 'completed' && selectedRun.metrics && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                    <BarChart3 className="h-3.5 w-3.5 text-teal-600" />
                    Validation Benchmark Results ({selectedRun.metrics.task_type === 'classification' ? 'Stratified Holdout' : 'Out-of-Time Test Set'})
                  </h4>
                  <span className="text-[11px] text-slate-500">
                    Test Samples: <strong>{selectedRun.metrics.test_samples}</strong> | Train Samples: <strong>{selectedRun.metrics.train_samples}</strong>
                  </span>
                </div>

                {selectedRun.metrics.task_type === 'classification' ? (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="bg-white border border-slate-200/90 rounded-xl p-3.5">
                      <div className="text-[11px] font-medium text-slate-500">Accuracy</div>
                      <div className="flex items-baseline gap-2 mt-1">
                        <span className="text-lg font-bold text-slate-900">
                          {((selectedRun.metrics.enhanced_accuracy || 0) * 100).toFixed(1)}%
                        </span>
                        <span className="text-xs text-slate-400 line-through">
                          {((selectedRun.metrics.baseline_accuracy || 0) * 100).toFixed(1)}%
                        </span>
                      </div>
                    </div>
                    <div className="bg-white border border-slate-200/90 rounded-xl p-3.5">
                      <div className="text-[11px] font-medium text-slate-500">Weighted F1</div>
                      <div className="text-lg font-bold text-teal-700 mt-1">
                        {(selectedRun.metrics.enhanced_f1 || 0).toFixed(3)}
                      </div>
                    </div>
                    <div className="bg-white border border-slate-200/90 rounded-xl p-3.5">
                      <div className="text-[11px] font-medium text-slate-500">Precision</div>
                      <div className="text-lg font-bold text-slate-900 mt-1">
                        {(selectedRun.metrics.enhanced_precision || 0).toFixed(3)}
                      </div>
                    </div>
                    <div className="bg-white border border-slate-200/90 rounded-xl p-3.5">
                      <div className="text-[11px] font-medium text-slate-500">Recall</div>
                      <div className="text-lg font-bold text-slate-900 mt-1">
                        {(selectedRun.metrics.enhanced_recall || 0).toFixed(3)}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {/* MAE Metric */}
                    <div className="bg-white border border-slate-200/90 rounded-xl p-3.5 shadow-2xs">
                      <div className="text-[11px] font-medium text-slate-500">Mean Absolute Error (MAE)</div>
                      <div className="flex items-baseline gap-2 mt-1">
                        <span className="text-lg font-bold text-slate-900">
                          {selectedRun.metrics.enhanced_mae_mw?.toFixed(2)}{' '}
                          <span className="text-xs font-normal text-slate-500">{selectedRun.metrics.unit || 'MW'}</span>
                        </span>
                        <span className="text-xs text-slate-400 line-through">
                          {selectedRun.metrics.baseline_mae_mw?.toFixed(2)}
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
                          {selectedRun.metrics.enhanced_rmse_mw?.toFixed(2)}{' '}
                          <span className="text-xs font-normal text-slate-500">{selectedRun.metrics.unit || 'MW'}</span>
                        </span>
                        <span className="text-xs text-slate-400 line-through">
                          {selectedRun.metrics.baseline_rmse_mw?.toFixed(2)}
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
                )}

                {/* Scientific Analysis & Limitations */}
                {selectedRun.metrics.analysis && (
                  <div className="p-3 rounded-xl bg-teal-50/50 border border-teal-200/70 text-xs space-y-1">
                    <div className="font-semibold text-teal-900 flex items-center gap-1.5">
                      <Sparkles className="h-3.5 w-3.5 text-teal-600" />
                      Measured Result Interpretation
                    </div>
                    <p className="text-slate-700">{selectedRun.metrics.analysis.conclusion}</p>
                    <p className="text-[11px] text-slate-500">
                      Limitations: {selectedRun.metrics.analysis.limitations?.join(' ')}
                    </p>
                  </div>
                )}

                {/* Template Comparison Chart (Model Comparison / Ablation / Hyperparam Sweep) */}
                {selectedRun.metrics.comparison_items && selectedRun.metrics.comparison_items.length > 0 && (
                  <div className="bg-white border border-slate-200/90 rounded-xl p-4 shadow-2xs space-y-2">
                    <div className="text-xs font-semibold text-slate-800">
                      Structured Candidate / Ablation / Sweep Comparison
                    </div>
                    <div className="h-44 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={selectedRun.metrics.comparison_items} margin={{ top: 5, right: 15, left: -10, bottom: 5 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                          <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#475569' }} />
                          <YAxis tick={{ fontSize: 10, fill: '#475569' }} />
                          <Tooltip />
                          <Bar
                            dataKey={selectedRun.metrics.task_type === 'classification' ? 'accuracy' : 'mae'}
                            fill="#0d9488"
                            radius={[4, 4, 0, 0]}
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}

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

                {/* FEATURE 27 & 28: WHAT-IF BRANCHING & RUN COMPARISON */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                  <form
                    onSubmit={handleWhatIfSubmit}
                    className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2"
                  >
                    <div className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                      <GitBranch className="h-3.5 w-3.5 text-teal-600" />
                      What-If Experiment Variation
                    </div>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={whatIfQuestion}
                        onChange={(e) => setWhatIfQuestion(e.target.value)}
                        placeholder="e.g., What if we use LightGBM with 100 trees?"
                        className="flex-1 text-xs rounded-lg border border-slate-200 px-2.5 py-1.5 bg-white text-slate-800"
                      />
                      <Button type="submit" size="xs" variant="primary" loading={whatIfLoading}>
                        Branch
                      </Button>
                    </div>
                  </form>

                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
                    <div className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                      <Scale className="h-3.5 w-3.5 text-indigo-600" />
                      Compare Against Baseline Run
                    </div>
                    <select
                      value={compareBaselineId}
                      onChange={(e) => handleCompareRun(e.target.value)}
                      className="w-full text-xs rounded-lg border border-slate-200 px-2.5 py-1.5 bg-white text-slate-800"
                    >
                      <option value="">Select another completed run...</option>
                      {experiments
                        .filter((e) => e.status === 'completed' && e.id !== selectedRun.id)
                        .map((e) => (
                          <option key={e.id} value={e.id}>
                            {e.name}
                          </option>
                        ))}
                    </select>
                    {comparisonResult && (
                      <div className="text-[11px] space-y-1">
                        <div className={comparisonResult.compatible ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
                          {comparisonResult.compatible ? 'Compatible comparison' : 'Compatibility warning'}
                        </div>
                        {comparisonResult.warnings.map((w, i) => (
                          <div key={i} className="text-amber-700">{w}</div>
                        ))}
                        <div className="text-slate-700">
                          {comparisonResult.deltas.metric === 'accuracy'
                            ? `Accuracy delta: ${comparisonResult.deltas.accuracy_delta_pct_pts}% pts (F1 delta: ${comparisonResult.deltas.f1_delta})`
                            : `MAE delta: ${comparisonResult.deltas.mae_delta} (${comparisonResult.deltas.mae_improvement_pct}% vs baseline)`}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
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
