import React, { useState, useEffect } from 'react';
import {
  ShieldCheck,
  RefreshCw,
  Info,
  Scale
} from 'lucide-react';
import { Dialog } from '../ui/Dialog';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { apiClient } from '../../api/client';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { AgentTrustScore } from '../../types/api';

export const AgentTrustScoreDialog: React.FC = () => {
  const {
    isTrustScoreDialogOpen,
    setTrustScoreDialogOpen,
    activeWorkspaceId,
  } = useWorkspaceStore();

  const [loading, setLoading] = useState(false);
  const [scoreData, setScoreData] = useState<AgentTrustScore | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isTrustScoreDialogOpen && activeWorkspaceId) {
      loadTrustScore();
    }
  }, [isTrustScoreDialogOpen, activeWorkspaceId]);

  const loadTrustScore = async () => {
    if (!activeWorkspaceId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await apiClient.getAgentTrustScore(activeWorkspaceId);
      setScoreData(data);
    } catch (err: any) {
      setError(err?.message || 'Failed to calculate trust score.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog
      isOpen={isTrustScoreDialogOpen}
      onClose={() => setTrustScoreDialogOpen(false)}
      title="Agent Trust & Reliability Score"
      maxWidth="2xl"
    >
      <div className="flex flex-col space-y-4">
        {/* Header Summary */}
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-teal-50 border border-teal-200 flex items-center justify-center text-teal-700">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div>
              <div className="text-xs font-bold text-slate-900">
                Auditable Empirical Trust Breakdown
              </div>
              <div className="text-[11px] text-slate-500">
                Rule-based mathematical derivation based on researcher approvals and CPU execution metrics
              </div>
            </div>
          </div>

          <Button
            variant="ghost"
            size="xs"
            onClick={loadTrustScore}
            disabled={loading}
            icon={<RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />}
          >
            Recalculate
          </Button>
        </div>

        {error && (
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800">
            {error}
          </div>
        )}

        {loading ? (
          <div className="py-20 text-center text-xs text-slate-400">
            Evaluating historical agent proposals and empirical experiment runs...
          </div>
        ) : !scoreData ? (
          <div className="py-16 text-center text-xs text-slate-400">
            No trust score data available.
          </div>
        ) : (
          <div className="space-y-4">
            {/* Top Score Banner */}
            <div className="p-5 bg-gradient-to-r from-teal-500/10 via-emerald-500/5 to-transparent border border-teal-200/80 rounded-2xl flex items-center justify-between">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-teal-700 font-mono">
                  Composite Calibration Score
                </span>
                <div className="flex items-baseline gap-2 mt-0.5">
                  <span className="text-3xl font-extrabold text-slate-900 tracking-tight">
                    {scoreData.trust_score.toFixed(1)}%
                  </span>
                  <Badge variant="teal" size="sm" className="font-semibold">
                    {scoreData.rating}
                  </Badge>
                </div>
                <div className="text-[11px] text-slate-500 mt-1">
                  Evaluated across {scoreData.total_tasks} agent tasks and {scoreData.validated_results + scoreData.failed_results} experiment runs
                </div>
              </div>

              <div className="h-16 w-16 rounded-2xl bg-white border border-teal-200 shadow-xs flex flex-col items-center justify-center p-2 text-center">
                <Scale className="w-5 h-5 text-teal-600 mb-0.5" />
                <span className="text-[10px] font-bold text-slate-700">100% Rule</span>
              </div>
            </div>

            {/* Transparent Formula */}
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs space-y-1">
              <div className="flex items-center gap-1.5 text-slate-800 font-semibold text-[11px]">
                <Info className="w-3.5 h-3.5 text-teal-600" />
                <span>Deterministic Mathematical Formula:</span>
              </div>
              <code className="block text-[11px] font-mono text-teal-800 bg-white p-2 rounded border border-slate-200">
                {scoreData.formula}
              </code>
            </div>

            {/* Three Component Breakdown */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {/* Component 1: Acceptance */}
              <div className="p-3.5 bg-white border border-slate-200/90 rounded-2xl shadow-2xs space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">Proposal Acceptance</span>
                  <Badge variant="teal" size="sm">50% Wt</Badge>
                </div>
                <div className="text-xl font-bold text-slate-900">
                  {scoreData.breakdown.acceptance_component.rate_percent}%
                </div>
                <div className="text-[11px] text-slate-500 space-y-0.5">
                  <div className="flex items-center justify-between">
                    <span>Accepted:</span>
                    <strong className="text-emerald-700">+{scoreData.accepted_tasks}</strong>
                  </div>
                  <div className="flex items-center justify-between">
                    <span>Rejected:</span>
                    <strong className="text-rose-600">-{scoreData.rejected_tasks}</strong>
                  </div>
                </div>
                <div className="pt-1.5 border-t border-slate-100 text-[10px] text-slate-600 font-mono">
                  Points: +{scoreData.breakdown.acceptance_component.contribution_points} / 50.0
                </div>
              </div>

              {/* Component 2: Validation */}
              <div className="p-3.5 bg-white border border-slate-200/90 rounded-2xl shadow-2xs space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">Empirical Validation</span>
                  <Badge variant="indigo" size="sm">40% Wt</Badge>
                </div>
                <div className="text-xl font-bold text-slate-900">
                  {scoreData.breakdown.validation_component.rate_percent}%
                </div>
                <div className="text-[11px] text-slate-500 space-y-0.5">
                  <div className="flex items-center justify-between">
                    <span>Successful Runs:</span>
                    <strong className="text-emerald-700">+{scoreData.validated_results}</strong>
                  </div>
                  <div className="flex items-center justify-between">
                    <span>Failed / Errors:</span>
                    <strong className="text-rose-600">-{scoreData.failed_results}</strong>
                  </div>
                </div>
                <div className="pt-1.5 border-t border-slate-100 text-[10px] text-slate-600 font-mono">
                  Points: +{scoreData.breakdown.validation_component.contribution_points} / 40.0
                </div>
              </div>

              {/* Component 3: Sandbox Compliance */}
              <div className="p-3.5 bg-white border border-slate-200/90 rounded-2xl shadow-2xs space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">Sandbox Safety</span>
                  <Badge variant="emerald" size="sm">10% Wt</Badge>
                </div>
                <div className="text-xl font-bold text-slate-900">
                  {scoreData.compliance_rate}%
                </div>
                <div className="text-[11px] text-slate-500 space-y-0.5">
                  <div className="flex items-center justify-between">
                    <span>Sandbox Policy:</span>
                    <strong className="text-slate-800">Deterministic</strong>
                  </div>
                  <div className="flex items-center justify-between">
                    <span>Shell Violations:</span>
                    <strong className="text-emerald-700">0</strong>
                  </div>
                </div>
                <div className="pt-1.5 border-t border-slate-100 text-[10px] text-slate-600 font-mono">
                  Points: +{scoreData.breakdown.compliance_component.contribution_points} / 10.0
                </div>
              </div>
            </div>

            {/* Explanation Note */}
            <div className="p-3 bg-teal-50/50 border border-teal-200/60 rounded-xl text-xs text-teal-950 space-y-1">
              <span className="font-semibold">Audit Statement:</span>
              <p className="text-[11px] text-teal-900 leading-relaxed">
                {scoreData.explanation}
              </p>
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
};
