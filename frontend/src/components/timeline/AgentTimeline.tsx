import React, { useState, useEffect, useCallback } from 'react';
import { 
  Terminal, 
  ChevronUp, 
  ChevronDown, 
  Play, 
  Pause, 
  Check, 
  X, 
  Edit3, 
  Sparkles,
  BookOpen,
  Cpu,
  ShieldCheck,
  Compass,
  FileText,
  Save
} from 'lucide-react';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { apiClient } from '../../api/client';
import { AgentTaskResponse, AgentName, TaskStatus } from '../../types/api';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';

const SPECIALISTS: Array<{ name: AgentName; label: string; icon: React.ReactNode; defaultTask: string }> = [
  {
    name: 'Librarian Agent',
    label: 'Librarian (Literature & Clusters)',
    icon: <BookOpen className="h-3.5 w-3.5 text-teal-600" />,
    defaultTask: 'Suggest related open-access sources and topic cluster for scaling laws',
  },
  {
    name: 'Paper Analyst Agent',
    label: 'Paper Analyst (Claims & Evidence)',
    icon: <FileText className="h-3.5 w-3.5 text-sky-600" />,
    defaultTask: 'Extract quantitative memory bandwidth saturation claims from literature',
  },
  {
    name: 'Experiment Engineer Agent',
    label: 'Experiment Engineer (Benchmark Suite)',
    icon: <Cpu className="h-3.5 w-3.5 text-emerald-600" />,
    defaultTask: 'Design scikit-learn 5-fold CV CPU benchmark template for throughput validation',
  },
  {
    name: 'Reviewer Agent',
    label: 'Reviewer (Validity & Audit)',
    icon: <ShieldCheck className="h-3.5 w-3.5 text-amber-600" />,
    defaultTask: 'Audit hardware validity and flag thread contention risks',
  },
  {
    name: 'Research Strategist Agent',
    label: 'Research Strategist (Next Direction)',
    icon: <Compass className="h-3.5 w-3.5 text-indigo-600" />,
    defaultTask: 'Recommend next high-priority experimental milestone for the workspace',
  },
];

export const AgentTimeline: React.FC = () => {
  const { 
    activeWorkspaceId,
    workspaces,
    isTimelineExpanded, 
    toggleTimeline,
    graphRefreshTrigger,
    triggerGraphRefresh,
  } = useWorkspaceStore();

  const [tasks, setTasks] = useState<AgentTaskResponse[]>([]);
  const [activityEvents, setActivityEvents] = useState<Array<{ id: string; actor: string; event_type: string; summary: string; status: string; created_at: string }>>([]);
  const [viewTab, setViewTab] = useState<'tasks' | 'activity'>('tasks');
  const [filter, setFilter] = useState<string>('all');
  const [isSpecialistMenuOpen, setIsSpecialistMenuOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<AgentTaskResponse | null>(null);
  const [editDescription, setEditDescription] = useState('');
  const [editProposalSummary, setEditProposalSummary] = useState('');
  const [editEvidence, setEditEvidence] = useState('');
  const [ratingTaskId, setRatingTaskId] = useState<string | null>(null);
  const [ratingScore, setRatingScore] = useState<number>(85);
  const [ratingNotes, setRatingNotes] = useState('');
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);
  const [taskError, setTaskError] = useState<string | null>(null);

  // Fetch real agent tasks and persistent activity events from SQLite
  const loadTasks = useCallback(async () => {
    if (!activeWorkspaceId) return;
    try {
      const [data, events] = await Promise.all([
        apiClient.listAgentTasks(activeWorkspaceId),
        apiClient.listWorkspaceActivity(activeWorkspaceId).catch(() => []),
      ]);
      setTasks(data);
      setActivityEvents(events);
      setTaskError(null);
    } catch (err: unknown) {
      console.error('Failed to load agent tasks:', err);
      setTaskError('Couldn’t load agent activity.');
    }
  }, [activeWorkspaceId]);

  useEffect(() => {
    loadTasks();
  }, [loadTasks, graphRefreshTrigger]);

  const handleTriggerSpecialist = async (specialist: typeof SPECIALISTS[0]) => {
    if (!activeWorkspaceId) return;
    setIsSpecialistMenuOpen(false);

    try {
      await apiClient.submitAgentTask(activeWorkspaceId, {
        agent_name: specialist.name,
        task_description: specialist.defaultTask,
        task_input: { triggered_by: 'Researcher', timestamp: new Date().toISOString() },
      });
      loadTasks();
      triggerGraphRefresh();
    } catch (err: unknown) {
      console.error('Failed to submit agent task:', err);
    }
  };

  const handleApprove = async (taskId: string) => {
    if (!activeWorkspaceId) return;
    setActionLoadingId(taskId);
    try {
      await apiClient.approveAgentTask(activeWorkspaceId, taskId);
      loadTasks();
      triggerGraphRefresh();
    } catch (err: unknown) {
      console.error('Failed to approve task:', err);
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleReject = async (taskId: string) => {
    if (!activeWorkspaceId) return;
    setActionLoadingId(taskId);
    try {
      await apiClient.rejectAgentTask(activeWorkspaceId, taskId);
      loadTasks();
      triggerGraphRefresh();
    } catch (err: unknown) {
      console.error('Failed to reject task:', err);
    } finally {
      setActionLoadingId(null);
    }
  };

  const handlePause = async (taskId: string) => {
    if (!activeWorkspaceId) return;
    setActionLoadingId(taskId);
    try {
      await apiClient.pauseAgentTask(activeWorkspaceId, taskId);
      loadTasks();
      triggerGraphRefresh();
    } catch (err: unknown) {
      console.error('Failed to pause task:', err);
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleResume = async (taskId: string) => {
    if (!activeWorkspaceId) return;
    setActionLoadingId(taskId);
    try {
      await apiClient.resumeAgentTask(activeWorkspaceId, taskId);
      loadTasks();
      triggerGraphRefresh();
    } catch (err: unknown) {
      console.error('Failed to resume task:', err);
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleCancel = async (taskId: string) => {
    if (!activeWorkspaceId) return;
    setActionLoadingId(taskId);
    try {
      await apiClient.cancelAgentTask(activeWorkspaceId, taskId);
      loadTasks();
    } catch (err: unknown) {
      console.error('Failed to cancel task:', err);
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleOpenEdit = (task: AgentTaskResponse) => {
    setEditingTask(task);
    setEditDescription(task.task_description);
    setEditProposalSummary(task.proposed_action?.proposal_summary || '');
    setEditEvidence(task.evidence_explanation);
  };

  const handleSaveEdit = async () => {
    if (!activeWorkspaceId || !editingTask) return;
    try {
      await apiClient.editAgentProposal(activeWorkspaceId, editingTask.id, {
        task_description: editDescription,
        evidence_explanation: editEvidence,
        proposed_action: {
          ...editingTask.proposed_action,
          proposal_summary: editProposalSummary,
        },
      });
      setEditingTask(null);
      loadTasks();
    } catch (err: unknown) {
      console.error('Failed to save proposal edit:', err);
    }
  };

  const handleRedirect = async (taskId: string, targetAgent: string) => {
    if (!activeWorkspaceId || !targetAgent) return;
    setActionLoadingId(taskId);
    try {
      await apiClient.redirectAgentTask(activeWorkspaceId, taskId, targetAgent);
      await loadTasks();
      triggerGraphRefresh();
    } catch (err: unknown) {
      console.error('Failed to redirect task:', err);
      setTaskError('Couldn’t redirect task to selected specialist.');
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleOrchestrate = async () => {
    if (!activeWorkspaceId) return;
    setActionLoadingId('orchestrate');
    try {
      const ws = workspaces.find((w) => w.id === activeWorkspaceId);
      await apiClient.orchestrateAgentTeam(activeWorkspaceId, ws?.description || ws?.name || 'Advance research objective');
      await loadTasks();
      triggerGraphRefresh();
    } catch (err: unknown) {
      console.error('Failed to coordinate team:', err);
      setTaskError('Couldn’t coordinate agent team.');
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleSubmitFeedback = async (taskId: string) => {
    if (!activeWorkspaceId) return;
    setActionLoadingId(taskId);
    try {
      await apiClient.submitTaskFeedback(activeWorkspaceId, taskId, {
        quality: ratingScore,
        text: ratingNotes.trim(),
      });
      setRatingTaskId(null);
      setRatingNotes('');
      await loadTasks();
    } catch (err: unknown) {
      console.error('Failed to submit feedback:', err);
      setTaskError('Couldn’t record quality feedback.');
    } finally {
      setActionLoadingId(null);
    }
  };

  const filteredTasks = tasks.filter((t) => {
    if (filter === 'all') return true;
    return t.status === filter;
  });

  const pendingCount = tasks.filter((t) => t.status === 'proposed').length;

  const getStatusBadge = (status: TaskStatus) => {
    switch (status) {
      case 'proposed':
        return <Badge variant="amber" size="sm">Review Required</Badge>;
      case 'approved':
        return <Badge variant="teal" size="sm">Approved</Badge>;
      case 'rejected':
        return <Badge variant="rose" size="sm">Rejected</Badge>;
      case 'paused':
        return <Badge variant="slate" size="sm">Paused</Badge>;
      case 'cancelled':
        return <Badge variant="slate" size="sm">Cancelled</Badge>;
      default:
        return <Badge variant="slate" size="sm">{status}</Badge>;
    }
  };

  return (
    <>
      <div className="w-full shrink-0 z-20 px-3 sm:px-4 pb-2 pt-1 transition-all duration-200">
        <div className="mx-auto w-full max-w-[1600px]">
          <div className="relative bg-white border border-slate-200 shadow-sm rounded-2xl">
            
            {/* Header Bar */}
            <div 
              className="px-3 sm:px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs cursor-pointer select-none"
              onClick={toggleTimeline}
            >
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-2 font-semibold text-slate-800">
                  <Terminal className="h-3.5 w-3.5 text-teal-600" />
                  <span>Agent activity</span>
                </div>
                <span className="text-slate-300">|</span>
                <div className="flex items-center gap-1.5 text-slate-500 text-[11px]">
                  <span className="h-1.5 w-1.5 rounded-full bg-teal-500 animate-pulse" />
                  {pendingCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 font-medium">
                      {pendingCount} proposal{pendingCount > 1 ? 's' : ''} waiting approval
                    </span>
                  )}
                  <span className="text-slate-500">{tasks.length} {tasks.length === 1 ? 'task' : 'tasks'}</span>
                </div>
              </div>

              <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                <Button
                  variant="outline"
                  size="xs"
                  loading={actionLoadingId === 'orchestrate'}
                  onClick={handleOrchestrate}
                >
                  Coordinate Team
                </Button>
                {/* Trigger Specialist Dropdown Trigger */}
                <div>
                  <Button
                    variant="outline"
                    size="xs"
                    icon={<Sparkles className="h-3 w-3 text-teal-600" />}
                    onClick={() => setIsSpecialistMenuOpen(!isSpecialistMenuOpen)}
                  >
                    Dispatch Specialist
                  </Button>

                  {isSpecialistMenuOpen && (
                    <div className="absolute right-2 bottom-full mb-2 w-[min(18rem,calc(100%-1rem))] rounded-xl bg-white border border-slate-200 shadow-xl p-1.5 z-50 text-xs animate-fade-in">
                      <div className="px-2 py-1 text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                        Available AI Specialists
                      </div>
                      <div className="space-y-0.5 my-1">
                        {SPECIALISTS.map((s) => (
                          <button
                            key={s.name}
                            onClick={() => handleTriggerSpecialist(s)}
                            className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-slate-50 text-slate-700 hover:text-slate-900 transition-colors text-left"
                          >
                            {s.icon}
                            <span className="truncate">{s.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <button
                  onClick={toggleTimeline}
                  className="p-1 rounded text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors"
                  aria-label={isTimelineExpanded ? 'Collapse timeline' : 'Expand timeline'}
                  aria-expanded={isTimelineExpanded}
                >
                  {isTimelineExpanded ? (
                    <ChevronDown className="h-4 w-4" />
                  ) : (
                    <ChevronUp className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            {/* Expanded Task & Proposal Stream */}
            {isTimelineExpanded && (
              <div className="p-4 pt-2 border-t border-slate-100 max-h-[min(18rem,36dvh)] overflow-y-auto space-y-3">
                {taskError && (
                  <div role="alert" className="flex items-center justify-between gap-2 text-xs text-rose-700">
                    {taskError}
                    <button onClick={loadTasks} className="underline">Retry</button>
                  </div>
                )}
                {/* Filter Bar & Activity Log Switcher */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs pb-1">
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => setViewTab('tasks')}
                      className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                        viewTab === 'tasks' ? 'bg-teal-600 text-white' : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      Proposals ({tasks.length})
                    </button>
                    <button
                      onClick={() => setViewTab('activity')}
                      className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                        viewTab === 'activity' ? 'bg-teal-600 text-white' : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      Activity Log ({activityEvents.length})
                    </button>
                    <span className="text-slate-300 mx-1">|</span>
                    {viewTab === 'tasks' && ['all', 'proposed', 'approved', 'paused', 'rejected'].map((f) => (
                      <button
                        key={f}
                        onClick={() => setFilter(f)}
                        className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors capitalize ${
                          filter === f
                            ? 'bg-teal-50 text-teal-700 font-semibold'
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        {f === 'proposed' ? 'Pending Proposals' : f}
                      </button>
                    ))}
                  </div>
                  <span className="text-[11px] text-slate-400 font-mono">
                    {viewTab === 'tasks' ? `Showing ${filteredTasks.length} tasks` : `${activityEvents.length} events`}
                  </span>
                </div>

                {viewTab === 'activity' ? (
                  activityEvents.length === 0 ? (
                    <div className="py-6 text-center text-xs text-slate-400">
                      No persistent activity events recorded yet.
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {activityEvents.map((ev) => (
                        <div key={ev.id} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 text-xs flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <span className="font-semibold text-slate-800">{ev.actor}: </span>
                            <span className="text-slate-600">{ev.summary}</span>
                          </div>
                          <span className="text-[10px] font-mono text-slate-400 shrink-0">
                            {ev.created_at ? new Date(ev.created_at).toLocaleTimeString() : ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  )
                ) : filteredTasks.length === 0 ? (
                  <div className="py-6 text-center text-xs text-slate-400">
                    No agent tasks found matching filter "{filter}".
                  </div>
                ) : (
                  filteredTasks.map((task) => (
                    <div
                      key={task.id}
                      className={`p-3.5 rounded-xl border transition-all text-xs ${
                        task.status === 'proposed'
                          ? 'bg-amber-50/30 border-amber-200/80 shadow-2xs'
                          : task.status === 'approved'
                          ? 'bg-teal-50/20 border-teal-200/60'
                          : 'bg-slate-50/60 border-slate-200'
                      }`}
                    >
                      {/* Top Bar: Specialist Name, Timestamp, Simulation Badge, Status */}
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-slate-900 text-xs">
                            {task.agent_name}
                          </span>
                          <span className="text-[10px] text-slate-400 font-mono">
                            {new Date(task.created_at).toLocaleTimeString()}
                          </span>
                          {task.is_simulated && (
                            <span className="text-[9px] uppercase font-bold tracking-wider px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 border border-amber-200">
                              Simulated Action
                            </span>
                          )}
                        </div>
                        {getStatusBadge(task.status)}
                      </div>

                      {/* Task Description */}
                      <p className="text-slate-700 font-medium leading-relaxed mb-2">
                        {task.task_description}
                      </p>

                      {/* Proposed Action Box */}
                      {task.proposed_action && (
                        <div className="p-2.5 rounded-lg bg-white border border-slate-200/80 mb-2">
                          <div className="text-[10px] uppercase font-semibold text-teal-700 tracking-wider mb-0.5">
                            Proposed Action ({task.proposed_action.action_type})
                          </div>
                          <div className="text-xs font-semibold text-slate-800">
                            {task.proposed_action.proposal_summary}
                          </div>
                          {task.proposed_action.node_data && (
                            <div className="mt-1 text-[11px] text-slate-500 font-mono">
                              Will materialize as node: <strong>{task.proposed_action.node_data.title}</strong> ({task.proposed_action.node_data.node_type})
                            </div>
                          )}
                        </div>
                      )}

                      {/* Evidence & Confidence Explanation */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2 mb-3 text-[11px]">
                        <div className="p-2 rounded-lg bg-slate-100/70 text-slate-600">
                          <span className="font-semibold text-slate-700 block text-[10px] uppercase">Evidence / Rationale</span>
                          {task.evidence_explanation}
                        </div>
                        <div className="p-2 rounded-lg bg-slate-100/70 text-slate-600">
                          <span className="font-semibold text-slate-700 block text-[10px] uppercase">
                            Confidence: {Math.round(task.confidence_score * 100)}%
                          </span>
                          {task.confidence_explanation}
                        </div>
                      </div>

                      {/* Researcher Controls */}
                      <div className="pt-2 border-t border-slate-200/60 flex items-center justify-between">
                        <div className="text-[10px] font-mono text-slate-400">
                          Governance ID: {task.id}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {(task.status === 'proposed' || task.status === 'paused') && (
                            <select
                              aria-label="Redirect task to specialist"
                              value=""
                              disabled={actionLoadingId === task.id}
                              onChange={(e) => {
                                if (e.target.value) handleRedirect(task.id, e.target.value);
                              }}
                              className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] text-slate-700"
                            >
                              <option value="">Redirect to...</option>
                              {SPECIALISTS.filter((s) => s.name !== task.agent_name).map((s) => (
                                <option key={s.name} value={s.name}>{s.name}</option>
                              ))}
                            </select>
                          )}
                          {task.status === 'proposed' && (
                            <>
                              <Button
                                variant="outline"
                                size="xs"
                                icon={<Edit3 className="h-2.5 w-2.5 text-slate-600" />}
                                onClick={() => handleOpenEdit(task)}
                              >
                                Edit Proposal
                              </Button>

                              <Button
                                variant="outline"
                                size="xs"
                                icon={<Pause className="h-2.5 w-2.5 text-slate-500" />}
                                disabled={actionLoadingId === task.id}
                                onClick={() => handlePause(task.id)}
                              >
                                Pause
                              </Button>

                              <Button
                                variant="danger"
                                size="xs"
                                icon={<X className="h-2.5 w-2.5" />}
                                disabled={actionLoadingId === task.id}
                                onClick={() => handleReject(task.id)}
                              >
                                Reject
                              </Button>

                              <Button
                                variant="primary"
                                size="xs"
                                icon={<Check className="h-2.5 w-2.5" />}
                                loading={actionLoadingId === task.id}
                                onClick={() => handleApprove(task.id)}
                              >
                                Approve & Materialize
                              </Button>
                            </>
                          )}

                          {task.status === 'paused' && (
                            <>
                              <Button
                                variant="primary"
                                size="xs"
                                icon={<Play className="h-2.5 w-2.5" />}
                                onClick={() => handleResume(task.id)}
                              >
                                Resume
                              </Button>
                              <Button
                                variant="ghost"
                                size="xs"
                                onClick={() => handleCancel(task.id)}
                              >
                                Cancel
                              </Button>
                            </>
                          )}

                          {(task.status === 'approved' || task.status === 'rejected') && (
                            ratingTaskId === task.id ? (
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="number"
                                  min={0}
                                  max={100}
                                  value={ratingScore}
                                  onChange={(e) => setRatingScore(Number(e.target.value))}
                                  className="w-14 rounded border border-slate-200 px-1.5 py-0.5 text-[11px]"
                                />
                                <input
                                  type="text"
                                  value={ratingNotes}
                                  onChange={(e) => setRatingNotes(e.target.value)}
                                  placeholder="Feedback..."
                                  className="w-28 rounded border border-slate-200 px-1.5 py-0.5 text-[11px]"
                                />
                                <Button variant="primary" size="xs" onClick={() => handleSubmitFeedback(task.id)}>
                                  Save
                                </Button>
                                <Button variant="ghost" size="xs" onClick={() => setRatingTaskId(null)}>
                                  Cancel
                                </Button>
                              </div>
                            ) : (
                              <Button
                                variant="outline"
                                size="xs"
                                onClick={() => {
                                  setRatingTaskId(task.id);
                                  setRatingScore(85);
                                  setRatingNotes('');
                                }}
                              >
                                Rate Output
                              </Button>
                            )
                          )}
                        </div>
                      </div>

                    </div>
                  ))
                )}

              </div>
            )}

          </div>
        </div>
      </div>

      {/* Edit Proposal Dialog */}
      <Dialog
        isOpen={editingTask !== null}
        onClose={() => setEditingTask(null)}
        title="Edit Agent Proposal"
        description="Modify the proposed action, parameters, and rationale prior to researcher approval."
        maxWidth="md"
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 uppercase mb-1">
              Task Description
            </label>
            <input
              type="text"
              value={editDescription}
              onChange={(e) => setEditDescription(e.target.value)}
              className="w-full rounded-lg border border-slate-200 p-2 text-xs focus:border-teal-500 focus:outline-hidden"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 uppercase mb-1">
              Proposal Summary
            </label>
            <input
              type="text"
              value={editProposalSummary}
              onChange={(e) => setEditProposalSummary(e.target.value)}
              className="w-full rounded-lg border border-slate-200 p-2 text-xs focus:border-teal-500 focus:outline-hidden"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 uppercase mb-1">
              Evidence / Justification
            </label>
            <textarea
              rows={3}
              value={editEvidence}
              onChange={(e) => setEditEvidence(e.target.value)}
              className="w-full rounded-lg border border-slate-200 p-2 text-xs focus:border-teal-500 focus:outline-hidden resize-none"
            />
          </div>

          <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setEditingTask(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              icon={<Save className="h-3 w-3" />}
              onClick={handleSaveEdit}
            >
              Save Proposal Changes
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
};
