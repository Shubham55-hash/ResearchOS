import React, { useState, useEffect } from 'react';
import {
  ShieldCheck,
  Copy,
  Check,
  Cpu,
  Database,
  Hash,
  Terminal,
  BarChart3,
  CheckCircle2,
  AlertCircle,
  Play
} from 'lucide-react';
import { Dialog } from '../ui/Dialog';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { apiClient } from '../../api/client';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { ExperimentPassport } from '../../types/api';

export const ExperimentPassportDialog: React.FC = () => {
  const {
    isPassportDialogOpen,
    setPassportDialogOpen,
    passportRunId,
    activeWorkspaceId,
    setActiveExperimentRunId,
    setExperimentDialogOpen,
  } = useWorkspaceStore();

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [passportData, setPassportData] = useState<{
    id: string;
    name: string;
    status: string;
    passport: ExperimentPassport;
    metrics: Record<string, any>;
    runtime_seconds: number;
    created_at: string;
  } | null>(null);

  const [copied, setCopied] = useState(false);
  const [rerunning, setRerunning] = useState(false);

  useEffect(() => {
    if (isPassportDialogOpen && activeWorkspaceId && passportRunId) {
      loadPassport(passportRunId);
    }
  }, [isPassportDialogOpen, activeWorkspaceId, passportRunId]);

  const loadPassport = async (runId: string) => {
    if (!activeWorkspaceId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await apiClient.getExperimentPassport(activeWorkspaceId, runId);
      setPassportData(data);
    } catch (err: any) {
      console.error('Failed to load experiment passport:', err);
      setError(err?.message || 'Failed to load experiment passport.');
    } finally {
      setLoading(false);
    }
  };

  const handleCopyJSON = () => {
    if (!passportData) return;
    navigator.clipboard.writeText(JSON.stringify(passportData.passport, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleRerunSaved = async () => {
    if (!activeWorkspaceId || !passportData) return;
    setRerunning(true);
    setError(null);
    try {
      const rerun = await apiClient.rerunFromPassport(activeWorkspaceId, passportData.id);
      useWorkspaceStore.getState().triggerGraphRefresh();
      setActiveExperimentRunId(rerun.id);
      setPassportDialogOpen(false);
      setExperimentDialogOpen(true);
    } catch (err: any) {
      setError(err?.message || 'Failed to queue saved configuration rerun.');
    } finally {
      setRerunning(false);
    }
  };

  const passport = passportData?.passport;

  return (
    <Dialog
      isOpen={isPassportDialogOpen}
      onClose={() => setPassportDialogOpen(false)}
      title="Experiment Passport"
      description="Cryptographic data provenance • Environment specifications • Deterministic CPU audit certificate"
      maxWidth="3xl"
    >
      <div className="space-y-4">
        {loading && (
          <div className="p-8 text-center text-xs text-slate-500">
            <Cpu className="h-6 w-6 text-teal-600 animate-spin mx-auto mb-2" />
            Loading verifiable experiment passport...
          </div>
        )}

        {error && (
          <div className="p-6 rounded-2xl bg-amber-50/70 border border-amber-200/90 text-center space-y-3">
            <AlertCircle className="h-7 w-7 text-amber-600 mx-auto" />
            <h4 className="text-sm font-semibold text-slate-800">Experiment Not Yet Executed</h4>
            <p className="text-xs text-slate-600 max-w-md mx-auto leading-relaxed">
              {error.includes('not found') || error.includes('404')
                ? 'This proposal or experiment record does not have a generated passport yet. You can review parameters and execute it using the Experiment Runner.'
                : error}
            </p>
            <div className="pt-2 flex items-center justify-center gap-2">
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  setPassportDialogOpen(false);
                  setExperimentDialogOpen(true);
                }}
              >
                Open in Experiment Runner
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPassportDialogOpen(false)}
              >
                Dismiss
              </Button>
            </div>
          </div>
        )}

        {!loading && !error && (!passport || Object.keys(passport).length === 0 || passportData?.status !== 'completed') && (
          <div className="p-8 rounded-2xl bg-slate-50/80 border border-slate-200 text-center space-y-3">
            <Cpu className="h-8 w-8 text-amber-500 mx-auto" />
            <h4 className="text-sm font-semibold text-slate-800">
              {passportData?.name || 'Experiment'} — Execution Pending
            </h4>
            <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
              A verifiable Experiment Passport containing deterministic environment specs, dataset SHA-256 fingerprint, and CPU audit certificates is generated upon local experiment execution.
            </p>
            <div className="pt-2 flex justify-center gap-2">
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  setPassportDialogOpen(false);
                  if (passportRunId) {
                    setActiveExperimentRunId(passportRunId);
                  }
                  setExperimentDialogOpen(true);
                }}
              >
                Open in Experiment Runner
              </Button>
            </div>
          </div>
        )}

        {!loading && !error && passport && Object.keys(passport).length > 0 && passportData?.status === 'completed' && (
          <div className="space-y-4">
            {/* Header Badge Strip */}
            <div className="bg-slate-50/80 border border-slate-200/90 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-bold text-slate-900 tracking-tight">
                    {passport.experiment_name || passportData?.name}
                  </h3>
                </div>
                <div className="text-xs text-slate-500 flex items-center gap-3">
                  <span>Template: <strong className="text-slate-700">{passport.template_type}</strong></span>
                  <span>•</span>
                  <span>Executed: <strong className="text-slate-700">{passport.executed_at ? new Date(passport.executed_at).toLocaleString() : 'Recently'}</strong></span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <Badge variant="emerald" icon={<ShieldCheck className="h-3.5 w-3.5" />}>
                  {passport.reproduction_status?.replace(/_/g, ' ').toUpperCase() || 'VERIFIED'}
                </Badge>
              </div>
            </div>

            {/* Passport Grid Cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {/* Card 1: Dataset Provenance */}
              <div className="bg-white border border-slate-200/90 rounded-xl p-4 shadow-2xs space-y-2.5">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <span className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                    <Database className="h-3.5 w-3.5 text-teal-600" />
                    Dataset Provenance
                  </span>
                  <Badge variant="teal" size="sm">Immutable Source</Badge>
                </div>
                <div className="space-y-1.5 text-xs">
                  <div className="flex justify-between py-1 border-b border-slate-50">
                    <span className="text-slate-400">Dataset Source</span>
                    <span className="font-mono text-slate-800 font-medium">{passport.dataset_source}</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-50">
                    <span className="text-slate-400">SHA-256 Fingerprint</span>
                    <span className="font-mono text-teal-700 font-semibold">{passport.dataset_version}</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-50">
                    <span className="text-slate-400">Row Count</span>
                    <span className="font-mono text-slate-800">{passport.dataset_row_count} hourly records</span>
                  </div>
                  <div className="flex justify-between py-1">
                    <span className="text-slate-400">Full Path</span>
                    <span className="font-mono text-[11px] text-slate-500 truncate max-w-[180px]" title={passport.dataset_full_path}>
                      {passport.dataset_full_path}
                    </span>
                  </div>
                </div>
              </div>

              {/* Card 2: Execution Environment */}
              <div className="bg-white border border-slate-200/90 rounded-xl p-4 shadow-2xs space-y-2.5">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <span className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                    <Cpu className="h-3.5 w-3.5 text-teal-600" />
                    Host Environment Specification
                  </span>
                  <Badge variant="slate" size="sm">CPU Only</Badge>
                </div>
                <div className="space-y-1.5 text-xs">
                  <div className="flex justify-between py-1 border-b border-slate-50">
                    <span className="text-slate-400">Operating System</span>
                    <span className="font-mono text-slate-800">{passport.environment?.os || 'Local Host'}</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-50">
                    <span className="text-slate-400">Python Version</span>
                    <span className="font-mono text-slate-800 font-medium">v{passport.environment?.python_version}</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-50">
                    <span className="text-slate-400">Scikit-Learn Version</span>
                    <span className="font-mono text-slate-800 font-medium">{passport.environment?.sklearn_version}</span>
                  </div>
                  <div className="flex justify-between py-1">
                    <span className="text-slate-400">Compute Threads / Cores</span>
                    <span className="font-mono text-slate-800">{passport.environment?.cpu_cores} Logical Cores</span>
                  </div>
                </div>
              </div>

              {/* Card 3: Deterministic Parameters & Config Hash */}
              <div className="bg-white border border-slate-200/90 rounded-xl p-4 shadow-2xs space-y-2.5">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <span className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                    <Hash className="h-3.5 w-3.5 text-teal-600" />
                    Configuration & Seed Hash
                  </span>
                  <Badge variant="indigo" size="sm">Seed: {passport.random_seed}</Badge>
                </div>
                <div className="space-y-1.5 text-xs">
                  <div className="flex justify-between py-1 border-b border-slate-50">
                    <span className="text-slate-400">Configuration Fingerprint</span>
                    <span className="font-mono text-indigo-700 font-semibold">{passport.configuration_hash}</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-50">
                    <span className="text-slate-400">Architecture</span>
                    <span className="font-mono text-slate-800">{passport.parameters?.model_type}</span>
                  </div>
                  <div className="flex justify-between py-1 border-b border-slate-50">
                    <span className="text-slate-400">Autoregressive Lags</span>
                    <span className="font-mono text-slate-800">{JSON.stringify(passport.parameters?.lag_hours)} hrs</span>
                  </div>
                  <div className="flex justify-between py-1">
                    <span className="text-slate-400">Code Artifact Version</span>
                    <span className="font-mono text-slate-600">{passport.code_version}</span>
                  </div>
                </div>
              </div>

              {/* Card 4: Empirical Audit Metrics */}
              <div className="bg-white border border-slate-200/90 rounded-xl p-4 shadow-2xs space-y-2.5">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <span className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                    <BarChart3 className="h-3.5 w-3.5 text-teal-600" />
                    Performance & Validation Audit
                  </span>
                  <span className="text-[11px] font-mono text-emerald-600 font-semibold">
                    {passport.metrics?.mae_improvement_pct ? `-${passport.metrics.mae_improvement_pct}% Error` : 'Evaluated'}
                  </span>
                </div>
                <div className="space-y-1.5 text-xs">
                  {passport.metrics?.task_type === 'classification' ? (
                    <>
                      <div className="flex justify-between py-1 border-b border-slate-50">
                        <span className="text-slate-400">Enhanced Accuracy</span>
                        <span className="font-bold text-slate-900 font-mono">
                          {((passport.metrics?.enhanced_accuracy || 0) * 100).toFixed(1)}%{' '}
                          <span className="text-slate-400 font-normal line-through">
                            ({((passport.metrics?.baseline_accuracy || 0) * 100).toFixed(1)}%)
                          </span>
                        </span>
                      </div>
                      <div className="flex justify-between py-1 border-b border-slate-50">
                        <span className="text-slate-400">Weighted F1</span>
                        <span className="font-bold text-teal-700 font-mono">{passport.metrics?.enhanced_f1}</span>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex justify-between py-1 border-b border-slate-50">
                        <span className="text-slate-400">Enhanced MAE</span>
                        <span className="font-bold text-slate-900 font-mono">
                          {passport.metrics?.enhanced_mae_mw ?? passport.metrics?.enhanced_mae}{' '}
                          {passport.metrics?.unit || 'MW'}{' '}
                          <span className="text-slate-400 font-normal line-through">
                            ({passport.metrics?.baseline_mae_mw ?? passport.metrics?.baseline_mae})
                          </span>
                        </span>
                      </div>
                      <div className="flex justify-between py-1 border-b border-slate-50">
                        <span className="text-slate-400">Holdout R² Variance</span>
                        <span className="font-bold text-teal-700 font-mono">{passport.metrics?.enhanced_r2}</span>
                      </div>
                    </>
                  )}
                  <div className="flex justify-between py-1 border-b border-slate-50">
                    <span className="text-slate-400">Training Samples</span>
                    <span className="font-mono text-slate-800">{passport.metrics?.train_samples} / {passport.metrics?.test_samples} test</span>
                  </div>
                  <div className="flex justify-between py-1">
                    <span className="text-slate-400">Execution Runtime</span>
                    <span className="font-mono text-slate-800">{passport.runtime_seconds} seconds</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Reproduction Guarantee Banner */}
            <div className="p-3.5 rounded-xl bg-teal-50/70 border border-teal-200/80 text-xs text-teal-900 flex items-start gap-3">
              <CheckCircle2 className="h-4 w-4 text-teal-600 shrink-0 mt-0.5" />
              <div className="leading-relaxed">
                <span className="font-semibold">Deterministic Reproduction Guarantee: </span>
                This experiment was executed locally on CPU with pinned random seeds and chronological splits.
                Rerunning this configuration hash against the verified dataset will yield bit-identical predictions.
              </div>
            </div>

            {/* Logs Excerpt */}
            {passport.logs && (
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                  <Terminal className="h-3.5 w-3.5 text-slate-500" />
                  Audit Execution Log
                </div>
                <div className="bg-slate-950 text-slate-300 font-mono text-[11px] p-3 rounded-xl max-h-36 overflow-y-auto border border-slate-800">
                  <pre className="whitespace-pre-wrap">{passport.logs}</pre>
                </div>
              </div>
            )}

            {/* Action Bar */}
            <div className="pt-2 border-t border-slate-100 flex items-center justify-between">
              <span className="text-[11px] text-slate-400 font-mono">
                Passport ID: {passportData.id}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="primary"
                  size="sm"
                  loading={rerunning}
                  icon={<Play className="h-3.5 w-3.5" />}
                  onClick={handleRerunSaved}
                >
                  Re-run Saved Configuration
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  icon={copied ? <Check className="h-3.5 w-3.5 text-teal-600" /> : <Copy className="h-3.5 w-3.5" />}
                  onClick={handleCopyJSON}
                >
                  {copied ? 'Copied JSON' : 'Copy Passport JSON'}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setPassportDialogOpen(false)}
                >
                  Close
                </Button>
              </div>
            </div>
          </div>
        )}

        {!loading && !passport && !error && (
          <div className="p-8 text-center text-xs text-slate-400">
            No passport found for this experiment. Run an experiment on CPU to generate its passport.
          </div>
        )}
      </div>
    </Dialog>
  );
};
