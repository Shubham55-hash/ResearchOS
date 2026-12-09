import React, { useState, useEffect, useCallback } from 'react';
import {
  Users,
  Sparkles,
  Pause,
  Play,
  Archive,
  Check,
  X,
  Plus,
  History,
  Award,
  RefreshCw,
  AlertCircle,
  RotateCcw
} from 'lucide-react';
import { Dialog } from '../ui/Dialog';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { apiClient } from '../../api/client';
import { useWorkspaceStore } from '../../store/workspaceStore';

interface TeamAgent {
  id: string;
  name: string;
  state: string;
  configuration: {
    role?: string;
    description?: string;
    capabilities?: string[];
    allowed_tools?: string[];
    version?: number;
    core?: boolean;
  };
  versions: Array<{ version: number; role?: string; description?: string }>;
  events: Array<{ action: string; at: string; reason?: string; approval_status?: string }>;
  score: number | null;
  available_metrics?: string[];
  unavailable_metrics?: string[];
  evaluations: Array<{ id: string; task_id: string; score: number | null; created_at: string }>;
  tasks: Array<{ id: string; description: string; status: string; selection_reason?: string }>;
}

export const AgentTeamDialog: React.FC = () => {
  const {
    isAgentTeamDialogOpen,
    setAgentTeamDialogOpen,
    activeWorkspaceId,
    workspaces,
    triggerGraphRefresh,
    addTimelineEvent,
  } = useWorkspaceStore();

  const [agents, setAgents] = useState<TeamAgent[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [evolutionNote, setEvolutionNote] = useState<string | null>(null);
  const [tab, setTab] = useState<'team' | 'evolution' | 'propose'>('team');
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [editingAgent, setEditingAgent] = useState<TeamAgent | null>(null);
  const [editRole, setEditRole] = useState('');
  const [editInstructions, setEditInstructions] = useState('');
  const [editCaps, setEditCaps] = useState('');
  const [orchestrating, setOrchestrating] = useState(false);

  // Propose specialist form
  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [instructions, setInstructions] = useState('');
  const [capabilitiesText, setCapabilitiesText] = useState('statistics, evaluation');
  const [submitting, setSubmitting] = useState(false);

  const loadTeam = useCallback(async () => {
    if (!activeWorkspaceId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await apiClient.team<TeamAgent[]>(activeWorkspaceId);
      setAgents(Array.isArray(data) ? data : []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load agent team.');
    } finally {
      setLoading(false);
    }
  }, [activeWorkspaceId]);

  useEffect(() => {
    if (isAgentTeamDialogOpen && activeWorkspaceId) {
      loadTeam();
    }
  }, [isAgentTeamDialogOpen, activeWorkspaceId, loadTeam]);

  const handleAction = async (agentId: string, action: 'approve' | 'reject' | 'pause' | 'resume' | 'retire' | 'propose_rollback', version?: number) => {
    if (!activeWorkspaceId) return;
    setActionLoading(agentId);
    setError(null);
    try {
      await apiClient.team(activeWorkspaceId, `/${agentId}/action`, { action, version });
      await loadTeam();
      addTimelineEvent({
        agent: 'Agent Controller',
        action: `Agent lifecycle action: ${action}`,
        status: 'completed',
      });
    } catch (err: any) {
      setError(err?.message || `Failed to ${action} agent.`);
    } finally {
      setActionLoading(null);
    }
  };

  const handleProposeSpecialist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspaceId || !name.trim() || !role.trim() || instructions.trim().length < 10) return;
    setSubmitting(true);
    setError(null);
    try {
      const capabilities = capabilitiesText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      await apiClient.team(
        activeWorkspaceId,
        '',
        {
          name: name.trim(),
          role: role.trim(),
          instructions: instructions.trim(),
          capabilities: capabilities.length > 0 ? capabilities : ['general_research'],
        }
      );
      setName('');
      setRole('');
      setInstructions('');
      setTab('team');
      await loadTeam();
      addTimelineEvent({
        agent: 'Agent Controller',
        action: `Proposed dynamic specialist: ${name.trim()}`,
        status: 'queued',
        details: 'Awaiting researcher approval before activation.',
      });
    } catch (err: any) {
      setError(err?.message || 'Failed to propose specialist.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleProposeEvolution = async () => {
    if (!activeWorkspaceId) return;
    setActionLoading('evolve');
    setError(null);
    setEvolutionNote(null);
    try {
      const res = await apiClient.proposeTeamEvolution(activeWorkspaceId);
      setEvolutionNote(res.reason || res.message || `Evolution proposal: ${res.proposal_type}`);
      await loadTeam();
      setTab('team');
    } catch (err: any) {
      setError(err?.message || 'Failed to evaluate team evolution.');
    } finally {
      setActionLoading(null);
    }
  };

  const handleOrchestrateTeam = async () => {
    if (!activeWorkspaceId || orchestrating) return;
    setOrchestrating(true);
    setError(null);
    try {
      const ws = workspaces.find((w) => w.id === activeWorkspaceId);
      const obj = ws?.description || ws?.name || 'Advance active research objective';
      const res = await apiClient.orchestrateAgentTeam(activeWorkspaceId, obj);
      setEvolutionNote(`Coordinated ${res.tasks_created} specialist(s). Review pending proposals in Agent Activity.`);
      await loadTeam();
      triggerGraphRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to orchestrate agent team.');
    } finally {
      setOrchestrating(false);
    }
  };

  const handleSaveAgentEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspaceId || !editingAgent) return;
    setActionLoading(editingAgent.id);
    setError(null);
    try {
      await apiClient.editTeamAgent(activeWorkspaceId, editingAgent.id, {
        role: editRole.trim(),
        instructions: editInstructions.trim(),
        capabilities: editCaps.split(',').map((s) => s.trim()).filter(Boolean),
      });
      setEditingAgent(null);
      await loadTeam();
    } catch (err: any) {
      setError(err?.message || 'Failed to save agent configuration.');
    } finally {
      setActionLoading(null);
    }
  };

  const leaderboard = [...agents].sort((a, b) => (b.score ?? -1) - (a.score ?? -1));

  return (
    <Dialog
      isOpen={isAgentTeamDialogOpen}
      onClose={() => setAgentTeamDialogOpen(false)}
      title="Dynamic AI Agent Team & Evolution"
      description="Manage core & specialist agents, lifecycle states, performance scores, and configuration versions"
      maxWidth="3xl"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setTab('team')}
              className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors ${
                tab === 'team' ? 'bg-teal-50 text-teal-800 border border-teal-200' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              Active Team ({agents.length})
            </button>
            <button
              onClick={() => setTab('evolution')}
              className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors ${
                tab === 'evolution' ? 'bg-teal-50 text-teal-800 border border-teal-200' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              Leaderboard &amp; Evolution
            </button>
            <button
              onClick={() => setTab('propose')}
              className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors flex items-center gap-1 ${
                tab === 'propose' ? 'bg-teal-50 text-teal-800 border border-teal-200' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Plus className="h-3 w-3" /> Propose Specialist
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <Button
              variant="outline"
              size="xs"
              icon={<Sparkles className="h-3 w-3 text-teal-600" />}
              loading={actionLoading === 'evolve'}
              onClick={handleProposeEvolution}
            >
              Check Evolution
            </Button>
            <Button
              variant="primary"
              size="xs"
              icon={<Play className="h-3 w-3" />}
              loading={orchestrating}
              onClick={handleOrchestrateTeam}
            >
              Coordinate Team
            </Button>
            <Button variant="outline" size="xs" icon={<RefreshCw className="h-3 w-3" />} onClick={loadTeam}>
              Refresh
            </Button>
          </div>
        </div>

        {evolutionNote && (
          <div className="p-3 rounded-xl bg-teal-50/70 border border-teal-200 text-xs text-teal-900">
            {evolutionNote}
          </div>
        )}

        {error && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {loading ? (
          <div className="py-10 text-center text-xs text-slate-500">
            <RefreshCw className="h-5 w-5 animate-spin text-teal-600 mx-auto mb-2" />
            Loading agent team...
          </div>
        ) : tab === 'team' ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[440px] overflow-y-auto pr-1">
            {agents.map((agent) => (
              <div
                key={agent.id}
                className="p-3.5 rounded-xl border border-slate-200/90 bg-white space-y-2.5 flex flex-col justify-between"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <Users className="h-3.5 w-3.5 text-teal-600 shrink-0" />
                        <span className="text-xs font-semibold text-slate-900">{agent.name}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">{agent.configuration?.role || 'Specialist'}</div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Badge
                        variant={
                          agent.state === 'idle' || agent.state === 'active'
                            ? 'emerald'
                            : agent.state === 'paused'
                            ? 'amber'
                            : agent.state === 'retired'
                            ? 'slate'
                            : 'teal'
                        }
                        size="sm"
                        className="capitalize text-[10px]"
                      >
                        {agent.state.replace('_', ' ')}
                      </Badge>
                      {agent.score !== null && (
                        <span className="text-[10px] font-mono font-semibold text-teal-700 bg-teal-50 px-1.5 py-0.5 rounded">
                          {Math.round(agent.score)}%
                        </span>
                      )}
                    </div>
                  </div>

                  {agent.configuration?.description && (
                    <p className="text-[11px] text-slate-600 line-clamp-2">{agent.configuration.description}</p>
                  )}

                  {agent.configuration?.capabilities && agent.configuration.capabilities.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {agent.configuration.capabilities.slice(0, 4).map((cap) => (
                        <span key={cap} className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-mono">
                          {cap}
                        </span>
                      ))}
                    </div>
                  )}

                  {agent.tasks.length > 0 && (
                    <div className="text-[10px] text-slate-500 bg-slate-50 rounded-lg p-2 border border-slate-100">
                      <span className="font-semibold text-slate-700">Latest task:</span>{' '}
                      <span className="line-clamp-1">{agent.tasks[0].description}</span>
                    </div>
                  )}
                </div>

                <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-1.5">
                  <span className="text-[10px] font-mono text-slate-400">
                    v{agent.configuration?.version || 1} &middot; {agent.tasks.length} tasks
                  </span>
                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => {
                        setEditingAgent(agent);
                        setEditRole(agent.configuration?.role || '');
                        setEditInstructions(agent.configuration?.description || '');
                        setEditCaps((agent.configuration?.capabilities || []).join(', '));
                      }}
                    >
                      Edit
                    </Button>
                    {(agent.state === 'proposed' || agent.state === 'awaiting_approval') && (
                      <>
                        <Button
                          variant="primary"
                          size="xs"
                          icon={<Check className="h-3 w-3" />}
                          loading={actionLoading === agent.id}
                          onClick={() => handleAction(agent.id, 'approve')}
                        >
                          Approve
                        </Button>
                        {agent.state === 'proposed' && (
                          <Button
                            variant="outline"
                            size="xs"
                            icon={<X className="h-3 w-3 text-rose-600" />}
                            disabled={actionLoading === agent.id}
                            onClick={() => handleAction(agent.id, 'reject')}
                          >
                            Reject
                          </Button>
                        )}
                      </>
                    )}
                    {(agent.state === 'idle' || agent.state === 'active') && (
                      <Button
                        variant="outline"
                        size="xs"
                        icon={<Pause className="h-3 w-3" />}
                        disabled={actionLoading === agent.id}
                        onClick={() => handleAction(agent.id, 'pause')}
                      >
                        Pause
                      </Button>
                    )}
                    {agent.state === 'paused' && (
                      <Button
                        variant="outline"
                        size="xs"
                        icon={<Play className="h-3 w-3 text-teal-600" />}
                        disabled={actionLoading === agent.id}
                        onClick={() => handleAction(agent.id, 'resume')}
                      >
                        Resume
                      </Button>
                    )}
                    {!agent.configuration?.core && (agent.state === 'idle' || agent.state === 'paused' || agent.state === 'active') && (
                      <Button
                        variant="ghost"
                        size="xs"
                        icon={<Archive className="h-3 w-3 text-slate-500" />}
                        disabled={actionLoading === agent.id}
                        onClick={() => handleAction(agent.id, 'retire')}
                      >
                        Retire
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : tab === 'evolution' ? (
          <div className="space-y-3 max-h-[440px] overflow-y-auto pr-1">
            {leaderboard.map((agent, idx) => (
              <div key={agent.id} className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Award className={`h-4 w-4 ${idx === 0 ? 'text-amber-500' : 'text-slate-400'}`} />
                    <span className="text-xs font-semibold text-slate-900">
                      #{idx + 1} {agent.name}
                    </span>
                    <Badge variant="slate" size="sm" className="text-[10px]">
                      v{agent.configuration?.version || 1}
                    </Badge>
                  </div>
                  <span className="text-xs font-mono font-semibold text-teal-700">
                    {agent.score !== null ? `${agent.score.toFixed(1)} / 100` : 'No evaluations yet'}
                  </span>
                </div>

                {agent.unavailable_metrics && agent.unavailable_metrics.length > 0 && (
                  <div className="text-[10px] text-slate-400">
                    Unmeasured metrics: {agent.unavailable_metrics.join(', ')}
                  </div>
                )}

                {agent.versions.length > 1 && (
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                    <History className="h-3.5 w-3.5" />
                    <span>{agent.versions.length} saved configuration versions</span>
                    <Button
                      variant="ghost"
                      size="xs"
                      icon={<RotateCcw className="h-3 w-3" />}
                      onClick={() => handleAction(agent.id, 'propose_rollback', agent.versions[0].version)}
                    >
                      Propose Rollback to v{agent.versions[0].version}
                    </Button>
                  </div>
                )}

                {agent.events.length > 0 && (
                  <div className="text-[10px] text-slate-500 font-mono bg-slate-50 p-2 rounded-lg">
                    Latest event: {agent.events[agent.events.length - 1].action} ({agent.events[agent.events.length - 1].approval_status || 'recorded'})
                  </div>
                )}
              </div>
            ))}
          </div>
        ) : (
          <form onSubmit={handleProposeSpecialist} className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 uppercase mb-1">
                  Specialist Name
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g., Statistics Specialist"
                  className="w-full rounded-lg border border-slate-200 p-2 text-xs focus:border-teal-500 focus:outline-hidden"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 uppercase mb-1">
                  Role
                </label>
                <input
                  type="text"
                  required
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  placeholder="e.g., Statistical Significance Auditor"
                  className="w-full rounded-lg border border-slate-200 p-2 text-xs focus:border-teal-500 focus:outline-hidden"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 uppercase mb-1">
                Capabilities (comma-separated)
              </label>
              <input
                type="text"
                value={capabilitiesText}
                onChange={(e) => setCapabilitiesText(e.target.value)}
                className="w-full rounded-lg border border-slate-200 p-2 text-xs focus:border-teal-500 focus:outline-hidden"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 uppercase mb-1">
                System Instructions (min 10 chars)
              </label>
              <textarea
                rows={3}
                required
                minLength={10}
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                placeholder="Describe what this specialist analyzes and what constraints it must follow..."
                className="w-full rounded-lg border border-slate-200 p-2 text-xs focus:border-teal-500 focus:outline-hidden resize-none"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <Button type="button" variant="ghost" size="sm" onClick={() => setTab('team')}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" icon={<Sparkles className="h-3.5 w-3.5" />} loading={submitting}>
                Propose Specialist
              </Button>
            </div>
          </form>
        )}

        {editingAgent && (
          <form onSubmit={handleSaveAgentEdit} className="p-3.5 rounded-xl border border-teal-200 bg-teal-50/30 space-y-2.5 text-xs">
            <div className="font-semibold text-slate-900">Edit Specialist Configuration: {editingAgent.name}</div>
            <input
              type="text"
              value={editRole}
              onChange={(e) => setEditRole(e.target.value)}
              placeholder="Role"
              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
            />
            <input
              type="text"
              value={editCaps}
              onChange={(e) => setEditCaps(e.target.value)}
              placeholder="Capabilities (comma-separated)"
              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
            />
            <textarea
              rows={2}
              value={editInstructions}
              onChange={(e) => setEditInstructions(e.target.value)}
              placeholder="System instructions (min 10 chars)"
              className="w-full rounded-lg border border-slate-200 bg-white p-2 text-xs resize-none"
            />
            <div className="flex justify-end gap-1.5">
              <Button type="button" variant="ghost" size="xs" onClick={() => setEditingAgent(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="xs" loading={actionLoading === editingAgent.id}>
                Save Configuration
              </Button>
            </div>
          </form>
        )}
      </div>
    </Dialog>
  );
};
