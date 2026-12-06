import React, { useState, useEffect } from 'react';
import {
  History,
  Dna,
  Play,
  RotateCcw,
  CheckCircle2,
  Clock,
  Sparkles,
  ChevronRight,
  ChevronLeft,
  Link as LinkIcon,
  HelpCircle,
  FileText,
  Lightbulb,
  Cpu,
  Check
} from 'lucide-react';
import { Dialog } from '../ui/Dialog';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { apiClient } from '../../api/client';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { WorkspaceSnapshot, ResearchDNALineageResponse } from '../../types/api';

export const ResearchDNATimeMachine: React.FC = () => {
  const {
    isTimeMachineOpen,
    setTimeMachineOpen,
    activeWorkspaceId,
    startReplay,
    exitReplay,
    isReplayMode,
    replaySnapshot,
    triggerGraphRefresh,
    addTimelineEvent,
  } = useWorkspaceStore();

  const [activeTab, setActiveTab] = useState<'lineage' | 'timemachine'>('timemachine');
  const [snapshots, setSnapshots] = useState<WorkspaceSnapshot[]>([]);
  const [lineage, setLineage] = useState<ResearchDNALineageResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [autoConnecting, setAutoConnecting] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [currentStepIndex, setCurrentStepIndex] = useState(0);

  const loadData = async () => {
    if (!activeWorkspaceId) return;
    setLoading(true);
    try {
      const [snapList, linData] = await Promise.all([
        apiClient.listSnapshots(activeWorkspaceId),
        apiClient.getResearchDNALineage(activeWorkspaceId).catch(() => null),
      ]);
      setSnapshots(snapList);
      setLineage(linData);

      if (snapList.length > 0) {
        if (replaySnapshot) {
          const idx = snapList.findIndex((s) => s.id === replaySnapshot.id);
          if (idx >= 0) setCurrentStepIndex(idx);
        } else {
          setCurrentStepIndex(snapList.length - 1);
        }
      }
    } catch (err: any) {
      console.error('Failed to load Research DNA or Snapshots:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isTimeMachineOpen && activeWorkspaceId) {
      loadData();
    }
  }, [isTimeMachineOpen, activeWorkspaceId]);

  const handleStepTo = (index: number) => {
    if (index >= 0 && index < snapshots.length) {
      setCurrentStepIndex(index);
      const targetSnapshot = snapshots[index];
      startReplay(targetSnapshot);
      addTimelineEvent({
        agent: 'Time Machine Replay',
        action: `Stepped to snapshot: ${targetSnapshot.title}`,
        status: 'running',
        details: `Loaded historical state: ${targetSnapshot.node_count} nodes, ${targetSnapshot.edge_count} edges. Read-only mode.`,
      });
    }
  };

  const handleExitReplay = () => {
    exitReplay();
    triggerGraphRefresh();
  };

  const handleAutoConnect = async () => {
    if (!activeWorkspaceId) return;
    setAutoConnecting(true);
    try {
      const res = await apiClient.autoConnectLineage(activeWorkspaceId);
      setLineage(res.lineage);
      triggerGraphRefresh();
      addTimelineEvent({
        agent: 'Research DNA Engine',
        action: `Auto-connected ${res.created_edges_count} lineage links`,
        status: 'completed',
        details: 'Structured Question → Evidence → Hypothesis → Experiment → Result graph edges.',
      });
      loadData();
    } catch (err) {
      console.error('Failed to auto-connect lineage:', err);
    } finally {
      setAutoConnecting(false);
    }
  };

  const handleRestoreLiveState = async (snapshotId: string) => {
    if (!activeWorkspaceId) return;
    if (!window.confirm('Restore this historical snapshot as the current live canvas? This will reset the graph state to match this milestone.')) {
      return;
    }
    setRestoring(true);
    try {
      await apiClient.restoreSnapshot(activeWorkspaceId, snapshotId);
      exitReplay();
      triggerGraphRefresh();
      addTimelineEvent({
        agent: 'Time Machine Engine',
        action: 'Restored canvas to historical checkpoint',
        status: 'completed',
        details: 'Live SQLite graph reset to historical snapshot state.',
      });
      loadData();
      setTimeMachineOpen(false);
    } catch (err) {
      console.error('Failed to restore snapshot:', err);
    } finally {
      setRestoring(false);
    }
  };

  const getStageIcon = (stage: string) => {
    switch (stage) {
      case 'question':
        return <HelpCircle className="h-4 w-4 text-sky-600" />;
      case 'evidence':
        return <FileText className="h-4 w-4 text-teal-600" />;
      case 'hypothesis':
        return <Lightbulb className="h-4 w-4 text-amber-600" />;
      case 'experiment':
        return <Cpu className="h-4 w-4 text-emerald-600" />;
      case 'result':
        return <CheckCircle2 className="h-4 w-4 text-emerald-600" />;
      case 'next_direction':
        return <Sparkles className="h-4 w-4 text-indigo-600" />;
      default:
        return <Dna className="h-4 w-4 text-teal-600" />;
    }
  };

  const getEventBadgeVariant = (eventType: string) => {
    switch (eventType) {
      case 'question_created':
        return 'teal';
      case 'paper_added':
        return 'teal';
      case 'hypothesis_created':
        return 'amber';
      case 'experiment_approved':
        return 'indigo';
      case 'experiment_completed':
      case 'result_created':
        return 'emerald';
      default:
        return 'slate';
    }
  };

  return (
    <Dialog
      isOpen={isTimeMachineOpen}
      onClose={() => setTimeMachineOpen(false)}
      title="Research DNA & Time Machine"
      description="Linear research lineage • Immutable state snapshots • Non-destructive visual graph replay"
      maxWidth="3xl"
    >
      <div className="space-y-4">
        {/* Navigation Tabs */}
        <div className="flex items-center justify-between border-b border-slate-100 pb-2">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setActiveTab('timemachine')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                activeTab === 'timemachine'
                  ? 'bg-teal-50 text-teal-800 border border-teal-200'
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <History className="h-3.5 w-3.5 text-teal-600" />
              Time Machine Replay
              <span className="ml-1 text-[10px] px-1.5 py-0.2 bg-white rounded-full border border-slate-200 font-mono">
                {snapshots.length}
              </span>
            </button>

            <button
              onClick={() => setActiveTab('lineage')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                activeTab === 'lineage'
                  ? 'bg-teal-50 text-teal-800 border border-teal-200'
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Dna className="h-3.5 w-3.5 text-teal-600" />
              Research DNA Lineage
              {lineage && (
                <span className="ml-1 text-[10px] text-teal-700 font-mono">
                  {Math.round(lineage.completeness_score * 100)}%
                </span>
              )}
            </button>
          </div>

          {isReplayMode && (
            <div className="flex items-center gap-2">
              <Badge variant="amber" icon={<Clock className="h-3 w-3 animate-spin" />}>
                Replay Active
              </Badge>
              <Button size="xs" variant="outline" onClick={handleExitReplay}>
                Exit Replay
              </Button>
            </div>
          )}
        </div>

        {/* TAB 1: TIME MACHINE REPLAY */}
        {activeTab === 'timemachine' && (
          <div className="space-y-4">
            {/* Scrubber Controls */}
            {snapshots.length > 0 && (
              <div className="bg-slate-50/90 border border-slate-200/90 rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <History className="h-4 w-4 text-teal-600" />
                    <span className="font-semibold text-slate-800">
                      Milestone {currentStepIndex + 1} of {snapshots.length}:
                    </span>
                    <span className="text-slate-600 font-medium truncate max-w-sm">
                      {snapshots[currentStepIndex]?.title}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-slate-400">
                    {snapshots[currentStepIndex] &&
                      new Date(snapshots[currentStepIndex].created_at).toLocaleTimeString()}
                  </span>
                </div>

                {/* Progress bar / scrub range */}
                <input
                  type="range"
                  min="0"
                  max={snapshots.length - 1}
                  value={currentStepIndex}
                  onChange={(e) => handleStepTo(parseInt(e.target.value, 10))}
                  className="w-full accent-teal-600 cursor-pointer"
                />

                <div className="flex items-center justify-between pt-1">
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={currentStepIndex === 0}
                    onClick={() => handleStepTo(currentStepIndex - 1)}
                    icon={<ChevronLeft className="h-3.5 w-3.5" />}
                  >
                    Previous Milestone
                  </Button>

                  <div className="flex items-center gap-2">
                    {isReplayMode ? (
                      <Button size="xs" variant="outline" onClick={handleExitReplay}>
                        Exit Replay Mode
                      </Button>
                    ) : (
                      <Button
                        size="xs"
                        variant="primary"
                        onClick={() => handleStepTo(currentStepIndex)}
                        icon={<Play className="h-3.5 w-3.5" />}
                      >
                        Replay This State on Canvas
                      </Button>
                    )}

                    <Button
                      size="xs"
                      variant="outline"
                      loading={restoring}
                      onClick={() => handleRestoreLiveState(snapshots[currentStepIndex].id)}
                      title="Revert live database to this checkpoint"
                    >
                      <RotateCcw className="h-3 w-3 mr-1 text-amber-600" />
                      Restore as Live
                    </Button>
                  </div>

                  <Button
                    size="xs"
                    variant="outline"
                    disabled={currentStepIndex === snapshots.length - 1}
                    onClick={() => handleStepTo(currentStepIndex + 1)}
                  >
                    Next Milestone
                    <ChevronRight className="h-3.5 w-3.5 ml-1" />
                  </Button>
                </div>
              </div>
            )}

            {/* Chronological Snapshot List */}
            <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
              {snapshots.map((snap, idx) => {
                const isSelected = idx === currentStepIndex && isReplayMode;
                return (
                  <div
                    key={snap.id}
                    onClick={() => handleStepTo(idx)}
                    className={`p-3.5 rounded-xl border transition-all cursor-pointer flex items-start justify-between gap-3 ${
                      isSelected
                        ? 'bg-teal-50/70 border-teal-300 shadow-2xs'
                        : 'bg-white border-slate-200/90 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <div
                        className={`h-7 w-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 text-xs font-mono font-bold ${
                          isSelected
                            ? 'bg-teal-600 text-white'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {idx + 1}
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-slate-900">{snap.title}</span>
                          <Badge variant={getEventBadgeVariant(snap.event_type) as any} size="sm">
                            {snap.event_type.replace(/_/g, ' ')}
                          </Badge>
                        </div>
                        {snap.description && (
                          <p className="text-[11px] text-slate-500 leading-relaxed max-w-lg">
                            {snap.description}
                          </p>
                        )}
                        <div className="flex items-center gap-3 text-[10px] text-slate-400 font-mono pt-0.5">
                          <span>{snap.node_count} nodes</span>
                          <span>•</span>
                          <span>{snap.edge_count} edges</span>
                          <span>•</span>
                          <span>{new Date(snap.created_at).toLocaleString()}</span>
                        </div>
                      </div>
                    </div>

                    <div className="shrink-0 flex items-center gap-1.5">
                      <Button
                        size="xs"
                        variant={isSelected ? 'primary' : 'outline'}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleStepTo(idx);
                        }}
                      >
                        {isSelected ? 'Replaying' : 'Replay'}
                      </Button>
                    </div>
                  </div>
                );
              })}

              {snapshots.length === 0 && !loading && (
                <div className="p-8 text-center text-xs text-slate-400 bg-slate-50/50 rounded-xl border border-dashed border-slate-200">
                  No snapshots recorded yet. Ingest a paper or run an experiment to generate snapshots automatically.
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: RESEARCH DNA LINEAGE */}
        {activeTab === 'lineage' && lineage && (
          <div className="space-y-4">
            {/* Header Completeness Strip */}
            <div className="bg-slate-50/80 border border-slate-200/90 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Dna className="h-4 w-4 text-teal-600" />
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                    Research Lineage Chain
                  </h4>
                </div>
                <p className="text-xs text-slate-500">
                  Question → Evidence → Hypothesis → Experiment → Result → Next Experiment
                </p>
              </div>

              <div className="flex items-center gap-3">
                <div className="text-right">
                  <div className="text-xs font-bold text-slate-900 font-mono">
                    {Math.round(lineage.completeness_score * 100)}% Complete
                  </div>
                  <div className="text-[10px] text-slate-400">
                    {6 - lineage.missing_stages.length} of 6 Stages Active
                  </div>
                </div>

                <Button
                  size="xs"
                  variant="outline"
                  loading={autoConnecting}
                  onClick={handleAutoConnect}
                  icon={<LinkIcon className="h-3 w-3" />}
                  title="Create missing connecting edges on canvas"
                >
                  Auto-Connect Lineage
                </Button>
              </div>
            </div>

            {/* Linear Stepper Chain */}
            <div className="space-y-2.5">
              {lineage.chain.map((step, idx) => {
                const isPopulated = !!step.node_id;
                return (
                  <div
                    key={step.stage}
                    className={`p-3.5 rounded-xl border transition-all flex items-start gap-3.5 ${
                      isPopulated
                        ? 'bg-white border-slate-200/90 shadow-2xs'
                        : 'bg-slate-50/60 border-dashed border-slate-300'
                    }`}
                  >
                    <div
                      className={`h-8 w-8 rounded-lg flex items-center justify-center shrink-0 ${
                        isPopulated
                          ? 'bg-teal-50 border border-teal-200/80'
                          : 'bg-slate-100 border border-slate-200'
                      }`}
                    >
                      {getStageIcon(step.stage)}
                    </div>

                    <div className="flex-1 space-y-0.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 font-mono">
                          Stage {idx + 1}: {step.stage.replace(/_/g, ' ')}
                        </span>
                        {isPopulated ? (
                          <Badge variant="emerald" size="sm" icon={<Check className="h-2.5 w-2.5" />}>
                            Populated
                          </Badge>
                        ) : (
                          <Badge variant="slate" size="sm">Pending</Badge>
                        )}
                      </div>

                      <div className="text-xs font-semibold text-slate-800">
                        {step.title || `Missing ${step.stage.replace(/_/g, ' ')}`}
                      </div>

                      {step.summary && (
                        <p className="text-[11px] text-slate-500 line-clamp-2 leading-relaxed">
                          {step.summary}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
          <span className="text-[11px] text-slate-400">
            {isReplayMode ? 'Replay Mode is non-destructive (live canvas is protected).' : 'All snapshots are verified and immutable.'}
          </span>
          <Button size="sm" variant="secondary" onClick={() => setTimeMachineOpen(false)}>
            Close
          </Button>
        </div>
      </div>
    </Dialog>
  );
};
