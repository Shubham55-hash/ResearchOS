import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Cpu,
  RefreshCw,
  Smartphone,
  XCircle,
} from 'lucide-react';
import { apiClient } from '../../api/client';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';

interface MobileMonitorViewProps {
  onExit?: () => void;
}

export const MobileMonitorView: React.FC<MobileMonitorViewProps> = ({ onExit }) => {
  const {
    workspaces,
    activeWorkspaceId,
    setActiveWorkspace,
    loadWorkspaces,
    setMobileMonitorOpen,
    triggerGraphRefresh,
  } = useWorkspaceStore();

  const [summary, setSummary] = useState<{
    workspace: { id: string; name: string; domain: string; description?: string };
    active_experiments: Array<any>;
    pending_approvals: Array<any>;
    failure_alerts: Array<any>;
    recent_activity: Array<any>;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchSummary = async (wsId: string) => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiClient.getMobileSummary(wsId);
      setSummary(data);
    } catch (err: any) {
      setError(err?.message || 'Failed to load mobile monitoring state.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (workspaces.length === 0) {
      loadWorkspaces();
    }
  }, [workspaces.length, loadWorkspaces]);

  useEffect(() => {
    if (!activeWorkspaceId) return;
    fetchSummary(activeWorkspaceId);
    if (!autoRefresh) return;
    const id = setInterval(() => fetchSummary(activeWorkspaceId), 8000);
    return () => clearInterval(id);
  }, [activeWorkspaceId, autoRefresh]);

  const handleDecision = async (item: any, approve: boolean) => {
    if (!activeWorkspaceId) return;
    setBusyId(item.id);
    setError(null);
    try {
      if (item.kind === 'experiment') {
        if (approve) {
          await apiClient.approveExperiment(activeWorkspaceId, item.id);
        } else {
          await apiClient.cancelExperiment(activeWorkspaceId, item.id);
        }
      } else {
        if (approve) {
          await apiClient.approveAgentTask(activeWorkspaceId, item.id);
        } else {
          await apiClient.rejectAgentTask(activeWorkspaceId, item.id);
        }
      }
      await fetchSummary(activeWorkspaceId);
      triggerGraphRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to update approval status.');
    } finally {
      setBusyId(null);
    }
  };

  const handleBackToDesktop = () => {
    if (onExit) {
      onExit();
    } else if (window.location.pathname.startsWith('/mobile')) {
      window.location.href = '/';
    } else {
      setMobileMonitorOpen(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Compact Responsive Header */}
      <header className="sticky top-0 z-20 bg-white border-b border-slate-200 px-4 py-3 flex items-center justify-between gap-2 shadow-2xs">
        <div className="flex items-center gap-2 min-w-0">
          <div className="p-1.5 rounded-lg bg-teal-50 border border-teal-200 text-teal-700 shrink-0">
            <Smartphone className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="text-[10px] font-bold uppercase tracking-wider text-teal-700">
              ResearchOS Mobile Monitor
            </div>
            <div className="text-sm font-bold text-slate-900 truncate">
              {summary?.workspace.name || 'Select Workspace'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            onClick={() => activeWorkspaceId && fetchSummary(activeWorkspaceId)}
            className="p-2 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            title="Refresh live state"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin text-teal-600' : ''}`} />
          </button>
          <Button size="xs" variant="outline" onClick={handleBackToDesktop} icon={<ArrowLeft className="h-3.5 w-3.5" />}>
            Desktop
          </Button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-2xl mx-auto p-4 space-y-4">
        {/* Workspace Switcher & Auto-Refresh Bar */}
        <div className="bg-white border border-slate-200 rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-2">
          <select
            value={activeWorkspaceId}
            onChange={(e) => setActiveWorkspace(e.target.value)}
            className="flex-1 min-w-[180px] text-xs font-medium rounded-lg border border-slate-200 px-2.5 py-1.5 bg-slate-50"
          >
            {workspaces.map((ws) => (
              <option key={ws.id} value={ws.id}>
                {ws.name} ({ws.domain})
              </option>
            ))}
          </select>
          <label className="text-[11px] text-slate-600 inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={(e) => setAutoRefresh(e.target.checked)}
              className="accent-teal-600"
            />
            Live sync (8s)
          </label>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">{error}</div>
        )}

        {/* Failure Alerts */}
        {summary && summary.failure_alerts.length > 0 && (
          <section className="bg-rose-50/80 border border-rose-200 rounded-2xl p-4 space-y-2">
            <div className="text-xs font-bold text-rose-900 flex items-center gap-1.5">
              <AlertTriangle className="h-4 w-4 text-rose-600" />
              Failure Alerts ({summary.failure_alerts.length})
            </div>
            {summary.failure_alerts.map((f) => (
              <div key={f.id} className="bg-white rounded-xl p-2.5 border border-rose-200 text-xs space-y-0.5">
                <div className="font-semibold text-slate-900">{f.title}</div>
                <div className="text-rose-700 text-[11px]">{f.message}</div>
              </div>
            ))}
          </section>
        )}

        {/* Pending Approvals */}
        <section className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 text-amber-600" />
              Pending Approvals ({summary?.pending_approvals.length ?? 0})
            </h2>
          </div>

          {!summary || summary.pending_approvals.length === 0 ? (
            <p className="text-xs text-slate-400">No actions awaiting researcher approval.</p>
          ) : (
            <div className="space-y-2.5">
              {summary.pending_approvals.map((item) => (
                <div key={item.id} className="p-3 rounded-xl border border-amber-200 bg-amber-50/40 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900">{item.title}</span>
                    <Badge variant="amber" size="sm">{item.kind === 'experiment' ? 'Experiment' : item.actor}</Badge>
                  </div>
                  {item.summary && <p className="text-[11px] text-slate-600">{item.summary}</p>}
                  <div className="flex items-center gap-2 pt-1">
                    <Button
                      size="xs"
                      variant="primary"
                      loading={busyId === item.id}
                      onClick={() => handleDecision(item, true)}
                      icon={<CheckCircle2 className="h-3.5 w-3.5" />}
                    >
                      Approve
                    </Button>
                    <Button
                      size="xs"
                      variant="outline"
                      loading={busyId === item.id}
                      onClick={() => handleDecision(item, false)}
                      icon={<XCircle className="h-3.5 w-3.5 text-rose-600" />}
                    >
                      Reject
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Experiments Status & Results */}
        <section className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
            <Cpu className="h-3.5 w-3.5 text-teal-600" />
            Experiments &amp; Results ({summary?.active_experiments.length ?? 0})
          </h2>

          {!summary || summary.active_experiments.length === 0 ? (
            <p className="text-xs text-slate-400">No experiments queued or completed yet.</p>
          ) : (
            <div className="space-y-2">
              {summary.active_experiments.map((exp) => (
                <div key={exp.id} className="p-3 rounded-xl border border-slate-200 space-y-1 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900 truncate">{exp.name}</span>
                    <Badge
                      variant={
                        exp.status === 'completed'
                          ? 'emerald'
                          : exp.status === 'failed'
                          ? 'rose'
                          : exp.status === 'running'
                          ? 'teal'
                          : 'slate'
                      }
                      size="sm"
                    >
                      {exp.status}
                    </Badge>
                  </div>
                  <div className="text-[11px] text-slate-500 flex flex-wrap gap-3">
                    <span>Template: {exp.template_type}</span>
                    <span>Runtime: {Number(exp.runtime_seconds || 0).toFixed(2)}s</span>
                    {exp.metrics?.enhanced_mae_mw !== undefined && (
                      <span className="text-teal-700 font-semibold">
                        MAE: {exp.metrics.enhanced_mae_mw} ({exp.metrics.mae_improvement_pct}% delta)
                      </span>
                    )}
                    {exp.metrics?.enhanced_accuracy !== undefined && (
                      <span className="text-teal-700 font-semibold">
                        Accuracy: {(exp.metrics.enhanced_accuracy * 100).toFixed(1)}%
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Recent Activity Feed */}
        <section className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2.5">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
            <Activity className="h-3.5 w-3.5 text-indigo-600" />
            Recent Activity
          </h2>
          {!summary || summary.recent_activity.length === 0 ? (
            <p className="text-xs text-slate-400">No recent activity events recorded.</p>
          ) : (
            <div className="space-y-2">
              {summary.recent_activity.slice(0, 12).map((ev) => (
                <div key={ev.id} className="text-[11px] border-l-2 border-teal-400 pl-2.5 py-0.5">
                  <div className="font-semibold text-slate-800">{ev.actor}</div>
                  <div className="text-slate-600">{ev.summary}</div>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
};
