import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  RotateCcw,
  X,
  Sparkles,
  Hand,
  CheckCircle2,
} from 'lucide-react';
import { DEMO_SCENES, DemoSpeed, DemoModeType } from './demoScenes';
import {
  DEMO_WORKSPACE_PAYLOAD,
  DEMO_NODES,
  DEMO_EDGES,
  RECORDED_ILLUSTRATIVE_RESULT,
} from './demoData';
import { VirtualCursor } from './VirtualCursor';
import { useWorkspaceStore } from '../store/workspaceStore';
import { apiClient } from '../api/client';
import { Button } from '../components/ui/Button';

interface DemoOverlayProps {
  isOpen: boolean;
  onClose: () => void;
}

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(new DOMException('Aborted', 'AbortError'));
    const id = window.setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        window.clearTimeout(id);
        reject(new DOMException('Aborted', 'AbortError'));
      },
      { once: true }
    );
  });

export const DemoOverlay: React.FC<DemoOverlayProps> = ({ isOpen, onClose }) => {
  const {
    activeWorkspaceId,
    loadWorkspaces,
    setActiveWorkspace,
    setViewMode,
    triggerGraphRefresh,
    setSelectedItem,
    setInspectorOpen,
    setAgentTeamDialogOpen,
    setIntelligenceDialogOpen,
    openIntelligenceTab,
    setExperimentDialogOpen,
    setActiveExperimentRunId,
    setTimeMachineOpen,
    openPassport,
    setPassportDialogOpen,
    startReplay,
    exitReplay,
  } = useWorkspaceStore();

  const [started, setStarted] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<DemoSpeed>(1);
  const [mode, setMode] = useState<DemoModeType>('recorded');
  const [sceneIndex, setSceneIndex] = useState(0);
  const [cursorPos, setCursorPos] = useState({ x: 320, y: 80 });
  const [hovering, setHovering] = useState(false);
  const [clicking, setClicking] = useState(false);
  const [typingText, setTypingText] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [sceneError, setSceneError] = useState<string | null>(null);
  const [completed, setCompleted] = useState(false);
  const [checkpoints, setCheckpoints] = useState<string[]>([]);

  const priorWorkspaceIdRef = useRef<string>('');
  const demoWsIdRef = useRef<string | null>(null);
  const demoRunIdRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const scene = DEMO_SCENES[sceneIndex];

  useEffect(() => {
    if (isOpen && !started) {
      priorWorkspaceIdRef.current = activeWorkspaceId;
    }
  }, [isOpen, started, activeWorkspaceId]);

  const closeAllDialogs = useCallback(() => {
    setAgentTeamDialogOpen(false);
    setIntelligenceDialogOpen(false);
    setExperimentDialogOpen(false);
    setTimeMachineOpen(false);
    setPassportDialogOpen(false);
    setInspectorOpen(false);
  }, [
    setAgentTeamDialogOpen,
    setIntelligenceDialogOpen,
    setExperimentDialogOpen,
    setTimeMachineOpen,
    setPassportDialogOpen,
    setInspectorOpen,
  ]);

  const cleanupDemoWorkspace = useCallback(async () => {
    const wsId = demoWsIdRef.current;
    demoWsIdRef.current = null;
    demoRunIdRef.current = null;
    if (!wsId) return;
    try {
      await apiClient.deleteWorkspace(wsId);
    } catch {
      // ignore if already removed
    }
    await loadWorkspaces().catch(() => {});
    const remaining = useWorkspaceStore.getState().workspaces;
    const prior = priorWorkspaceIdRef.current;
    if (prior && remaining.some((w) => w.id === prior)) {
      setActiveWorkspace(prior);
    } else if (remaining.length > 0) {
      setActiveWorkspace(remaining[0].id);
    } else {
      setActiveWorkspace('');
    }
  }, [loadWorkspaces, setActiveWorkspace]);

  const waitForElement = useCallback(
    async (selector: string, signal: AbortSignal, timeoutMs = 2200): Promise<Element> => {
      const startedAt = Date.now();
      while (Date.now() - startedAt < timeoutMs) {
        if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
        const el = document.querySelector(selector);
        if (el) {
          const rect = el.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            return el;
          }
        }
        await wait(120, signal);
      }
      throw new Error(`Expected demo UI target not mounted: ${selector}`);
    },
    []
  );

  const animateCursorAndTyping = useCallback(
    async (selector: string, prompt: string | undefined, signal: AbortSignal, spd: DemoSpeed) => {
      const el = await waitForElement(selector, signal);
      el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      await wait(Math.round(100 / spd), signal);
      const rect = el.getBoundingClientRect();
      setCursorPos({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
      await wait(Math.round(480 / spd), signal);
      setHovering(true);
      await wait(Math.round(200 / spd), signal);

      if (prompt) {
        const preview = prompt.slice(0, 48);
        const step = Math.max(2, Math.ceil(preview.length / 8));
        for (let i = step; i <= preview.length; i += step) {
          setTypingText(preview.slice(0, i));
          await wait(Math.round(55 / spd), signal);
        }
        setTypingText(preview);
        await wait(Math.round(180 / spd), signal);
        setTypingText(null);
      }

      setClicking(true);
      await wait(Math.round(180 / spd), signal);
      setClicking(false);
      setHovering(false);
    },
    [waitForElement]
  );

  const nid = useCallback((wsId: string, baseId: string) => `${wsId}-${baseId}`, []);

  const ensureNode = useCallback(async (wsId: string, spec: typeof DEMO_NODES.paperA) => {
    try {
      await apiClient.createNode(wsId, { ...spec, id: `${wsId}-${spec.id}` });
    } catch {
      // idempotent within isolated demo workspace
    }
  }, []);

  const ensureEdge = useCallback(async (wsId: string, edge: typeof DEMO_EDGES[0]) => {
    try {
      await apiClient.createEdge(wsId, {
        id: `${wsId}-${edge.id}`,
        source: `${wsId}-${edge.source}`,
        target: `${wsId}-${edge.target}`,
        label: edge.label,
        edge_type: 'smoothstep',
      });
    } catch {
      // idempotent
    }
  }, []);

  const organizeDemoLayout = useCallback(async (wsId: string) => {
    const graph = await apiClient.getGraph(wsId);
    const rankOrder: Record<string, number> = {
      topic: 0,
      paper: 0,
      webpage: 0,
      evidence: 1,
      question: 2,
      hypothesis: 3,
      dataset: 3,
      agent_finding: 3,
      note: 3,
      experiment: 4,
      result: 5,
      failure: 5,
      fix: 6,
    };
    const buckets: Record<number, typeof graph.nodes> = {};
    graph.nodes.forEach((n) => {
      const r = rankOrder[n.node_type] ?? 2;
      if (!buckets[r]) buckets[r] = [];
      buckets[r].push(n);
    });
    const updates: Array<{ id: string; position_x: number; position_y: number }> = [];
    Object.entries(buckets).forEach(([rankStr, row]) => {
      const rank = Number(rankStr);
      row.forEach((n, idx) => {
        updates.push({ id: n.id, position_x: 100 + idx * 350, position_y: 80 + rank * 230 });
      });
    });
    if (updates.length > 0) {
      await apiClient.batchUpdatePositions(wsId, updates);
    }
  }, []);

  // Ensure isolated demo workspace & prerequisite entities exist even when jumping directly between scenes
  const prepareSceneState = useCallback(
    async (idx: number) => {
      closeAllDialogs();
      if (idx > 0 && !demoWsIdRef.current) {
        const ws = await apiClient.createWorkspace(DEMO_WORKSPACE_PAYLOAD);
        demoWsIdRef.current = ws.id;
        await loadWorkspaces();
        setActiveWorkspace(ws.id);
      }
      if (demoWsIdRef.current) {
        setActiveWorkspace(demoWsIdRef.current);
        setViewMode('graph');
        const wsId = demoWsIdRef.current;
        if (idx >= 2) await ensureNode(wsId, DEMO_NODES.paperA);
        if (idx >= 3) {
          await ensureNode(wsId, DEMO_NODES.evidenceA);
          await ensureEdge(wsId, DEMO_EDGES[0]);
        }
        if (idx >= 6) {
          await ensureNode(wsId, DEMO_NODES.paperB);
          await ensureNode(wsId, DEMO_NODES.evidenceB);
          await ensureEdge(wsId, DEMO_EDGES[1]);
        }
        if (idx >= 7) {
          await ensureNode(wsId, DEMO_NODES.question);
          await ensureNode(wsId, DEMO_NODES.hypothesis);
          await ensureNode(wsId, DEMO_NODES.dataset);
          for (const e of DEMO_EDGES.slice(2)) await ensureEdge(wsId, e);
        }
        triggerGraphRefresh();
      } else {
        setViewMode('graph');
      }
    },
    [closeAllDialogs, ensureEdge, ensureNode, loadWorkspaces, setActiveWorkspace, setViewMode, triggerGraphRefresh]
  );

  const runSceneStateMachine = useCallback(
    async (idx: number, signal: AbortSignal) => {
      const s = DEMO_SCENES[idx];
      if (!s) return;
      setStatusNote(null);

      // 1. Prepare expected prerequisite state
      await prepareSceneState(idx);
      await wait(Math.round(180 / speed), signal);

      // 2 & 3. Locate visible DOM control & animate virtual cursor + typing
      await animateCursorAndTyping(s.targetSelector, s.typingPrompt, signal, speed);

      const isRecorded = mode === 'recorded';

      // 4. Execute scene action (distinguishing Recorded illustrative mode vs Live CPU mode)
      if (s.actionType === 'create_workspace') {
        if (!demoWsIdRef.current) {
          const ws = await apiClient.createWorkspace(DEMO_WORKSPACE_PAYLOAD);
          demoWsIdRef.current = ws.id;
          await loadWorkspaces();
          setActiveWorkspace(ws.id);
        }
        setViewMode('graph');
        setStatusNote(isRecorded ? 'Recorded Mode: Isolated demo workspace initialized' : 'Live Mode: Isolated demo workspace created in SQLite');
      } else if (s.actionType === 'import_paper' && demoWsIdRef.current) {
        await ensureNode(demoWsIdRef.current, DEMO_NODES.paperA);
        triggerGraphRefresh();
        await wait(Math.round(450 / speed), signal);
        (window as any).__researchosCamera?.setCenter(260, 160);
      } else if (s.actionType === 'analyze_document' && demoWsIdRef.current) {
        const paperId = nid(demoWsIdRef.current, DEMO_NODES.paperA.id);
        if (!isRecorded) {
          await apiClient.analyzeDocumentNode(demoWsIdRef.current, paperId);
        }
        setSelectedItem({
          id: paperId,
          type: 'paper',
          title: DEMO_NODES.paperA.title,
          subtitle: DEMO_NODES.paperA.source,
          status: 'active',
          metadata: {
            ...DEMO_NODES.paperA.node_metadata,
            analysis_mode: isRecorded ? 'recorded_demo_illustration' : 'live_execution',
          },
          tags: ['paper'],
          description: DEMO_NODES.paperA.summary,
        });
        setInspectorOpen(true);
        triggerGraphRefresh();
      } else if (s.actionType === 'extract_evidence' && demoWsIdRef.current) {
        await ensureNode(demoWsIdRef.current, DEMO_NODES.evidenceA);
        await ensureEdge(demoWsIdRef.current, DEMO_EDGES[0]);
        triggerGraphRefresh();
        await wait(Math.round(450 / speed), signal);
        (window as any).__researchosCamera?.setCenter(260, 260);
      } else if (s.actionType === 'open_team' && demoWsIdRef.current) {
        if (!isRecorded) {
          const task = await apiClient
            .submitAgentTask(demoWsIdRef.current, {
              agent_name: 'Experiment Engineer Agent',
              task_description: 'Prepare CPU forecasting benchmark comparing HistGradientBoosting vs Ridge',
              task_input: { selection_reason: 'Matched time-series forecasting objective' },
            })
            .catch(() => null);
          if (task?.id) {
            await apiClient.approveAgentTask(demoWsIdRef.current, task.id).catch(() => {});
          }
        }
        setAgentTeamDialogOpen(true);
      } else if (s.actionType === 'open_conflicts' && demoWsIdRef.current) {
        await ensureNode(demoWsIdRef.current, DEMO_NODES.paperB);
        await ensureNode(demoWsIdRef.current, DEMO_NODES.evidenceB);
        await ensureEdge(demoWsIdRef.current, DEMO_EDGES[1]);
        const conflicts = await apiClient.scanEvidenceConflicts(demoWsIdRef.current);
        if (!Array.isArray(conflicts) || conflicts.length === 0) {
          throw new Error('Conflict detector returned 0 conflicts for diverging demo claims.');
        }
        triggerGraphRefresh();
        openIntelligenceTab('conflicts');
      } else if (s.actionType === 'create_hypothesis' && demoWsIdRef.current) {
        await ensureNode(demoWsIdRef.current, DEMO_NODES.question);
        await ensureNode(demoWsIdRef.current, DEMO_NODES.hypothesis);
        await ensureNode(demoWsIdRef.current, DEMO_NODES.dataset);
        for (const e of DEMO_EDGES.slice(2)) {
          await ensureEdge(demoWsIdRef.current, e);
        }
        triggerGraphRefresh();
        await wait(Math.round(500 / speed), signal);
        (window as any).__researchosCamera?.setCenter(420, 620);
      } else if (s.actionType === 'run_experiment' && demoWsIdRef.current) {
        if (isRecorded) {
          // Recorded mode: create deterministic illustrative experiment + result node without waiting for worker process
          const run = await apiClient.proposeExperiment(demoWsIdRef.current, {
            name: '[Recorded Demo] Electricity Demand: GBDT vs Ridge',
            template_type: 'electricity_forecasting_comparison',
            configuration: { enhanced_model: 'HistGradientBoosting', train_split_ratio: 0.8, n_estimators: 20, random_state: 42 },
          });
          demoRunIdRef.current = run.id;
          await ensureNode(demoWsIdRef.current, {
            id: `result-${run.id.slice(-6)}`,
            node_type: 'note',
            title: `Recorded Result: ${RECORDED_ILLUSTRATIVE_RESULT.enhancedMaeMw} MW MAE`,
            summary: RECORDED_ILLUSTRATIVE_RESULT.summaryText,
            source: RECORDED_ILLUSTRATIVE_RESULT.label,
            position_x: 420,
            position_y: 860,
            node_metadata: { is_recorded_demo: true, run_id: run.id },
          });
          setStatusNote(RECORDED_ILLUSTRATIVE_RESULT.label);
        } else {
          // Live Execution Mode: actually approve & run Python worker on CPU
          const run = await apiClient.proposeExperiment(demoWsIdRef.current, {
            name: 'Electricity Demand: GBDT vs Ridge (Live CPU)',
            template_type: 'electricity_forecasting_comparison',
            configuration: { enhanced_model: 'HistGradientBoosting', train_split_ratio: 0.8, n_estimators: 25, random_state: 42 },
          });
          await apiClient.approveExperiment(demoWsIdRef.current, run.id);
          const executed = await apiClient.runExperiment(demoWsIdRef.current, run.id);
          if (executed.status !== 'completed') {
            throw new Error(`Live CPU experiment ended in status '${executed.status}'.`);
          }
          demoRunIdRef.current = run.id;
          setStatusNote(`Live CPU Executed: MAE=${executed.metrics?.enhanced_mae_mw} MW (${executed.runtime_seconds}s)`);
        }

        const runId = demoRunIdRef.current;
        if (runId) {
          const expNodeId = `node-exp-${runId.slice(-6)}`;
          try {
            await apiClient.createEdge(demoWsIdRef.current, {
              id: `${demoWsIdRef.current}-e-hyp-${runId.slice(-6)}`,
              source: nid(demoWsIdRef.current, DEMO_NODES.hypothesis.id),
              target: expNodeId,
              label: 'tests',
              edge_type: 'smoothstep',
            });
            await apiClient.createEdge(demoWsIdRef.current, {
              id: `${demoWsIdRef.current}-e-ds-${runId.slice(-6)}`,
              source: nid(demoWsIdRef.current, DEMO_NODES.dataset.id),
              target: expNodeId,
              label: 'uses',
              edge_type: 'smoothstep',
            });
          } catch {
            // ignore duplicate links
          }
          await organizeDemoLayout(demoWsIdRef.current);
          setActiveExperimentRunId(runId);
          setExperimentDialogOpen(true);
        }
        triggerGraphRefresh();
      } else if (s.actionType === 'view_results') {
        setViewMode('graph');
        if (demoWsIdRef.current) await organizeDemoLayout(demoWsIdRef.current);
        triggerGraphRefresh();
        await wait(Math.round(500 / speed), signal);
        (window as any).__researchosCamera?.fitView({ padding: 0.25, minZoom: 0.5, maxZoom: 1.0, duration: 750 });
      } else if (s.actionType === 'open_passport' && demoRunIdRef.current) {
        openPassport(demoRunIdRef.current);
      } else if (s.actionType === 'open_timemachine' && demoWsIdRef.current) {
        setTimeMachineOpen(true);
        const snaps = await apiClient.listSnapshots(demoWsIdRef.current).catch(() => []);
        if (snaps.length > 0) {
          await wait(Math.round(900 / speed), signal);
          startReplay(snaps[0]);
          await wait(Math.round(1400 / speed), signal);
          exitReplay();
        }
      } else if (s.actionType === 'next_best_experiment' && demoWsIdRef.current) {
        if (!isRecorded) {
          const recs = await apiClient.listExperimentRecommendations(demoWsIdRef.current);
          if (!Array.isArray(recs) || recs.length === 0) {
            throw new Error('No Next-Best-Experiment recommendations generated.');
          }
        }
        openIntelligenceTab('recommendations');
        await wait(Math.round(600 / speed), signal);
        await organizeDemoLayout(demoWsIdRef.current);
        triggerGraphRefresh();
        (window as any).__researchosCamera?.fitView({ padding: 0.25, minZoom: 0.5, maxZoom: 1.0, duration: 700 });
      }

      // 5. Verify expected component/state mounted before advancing!
      if (s.verifySelector) {
        await waitForElement(s.verifySelector, signal, 2500);
      }

      // Record checkpoint
      setCheckpoints((prev) => (prev.includes(s.id) ? prev : [...prev, s.id]));

      // 6 & 7. Hold cleanly for narration reading
      await wait(Math.round(10500 / speed), signal);
    },
    [
      speed,
      mode,
      prepareSceneState,
      animateCursorAndTyping,
      loadWorkspaces,
      setActiveWorkspace,
      setViewMode,
      ensureNode,
      ensureEdge,
      triggerGraphRefresh,
      nid,
      setSelectedItem,
      setInspectorOpen,
      setAgentTeamDialogOpen,
      openIntelligenceTab,
      organizeDemoLayout,
      setActiveExperimentRunId,
      setExperimentDialogOpen,
      openPassport,
      setTimeMachineOpen,
      startReplay,
      exitReplay,
      waitForElement,
    ]
  );

  useEffect(() => {
    if (!started || !playing) {
      abortRef.current?.abort();
      setTypingText(null);
      setHovering(false);
      setClicking(false);
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;

    setSceneError(null);
    runSceneStateMachine(sceneIndex, controller.signal)
      .then(() => {
        if (controller.signal.aborted) return;
        if (sceneIndex < DEMO_SCENES.length - 1) {
          setSceneIndex((prev) => prev + 1);
        } else {
          closeAllDialogs();
          (window as any).__researchosCamera?.fitView({ padding: 0.24, duration: 900 });
          setCompleted(true);
          setPlaying(false);
        }
      })
      .catch((err) => {
        if (err?.name === 'AbortError') return;
        setSceneError(err?.message || 'Scene step failed.');
        setStatusNote(mode === 'live' ? `Live error: ${err?.message || 'Step failed'}` : 'Demo paused due to missing UI component.');
        setPlaying(false);
      });

    return () => {
      controller.abort();
    };
  }, [started, playing, sceneIndex, runSceneStateMachine, closeAllDialogs, mode]);

  const handleRestartDemo = async () => {
    abortRef.current?.abort();
    setPlaying(false);
    setCompleted(false);
    setSceneError(null);
    setCheckpoints([]);
    closeAllDialogs();
    await cleanupDemoWorkspace();
    setSceneIndex(0);
    setPlaying(true);
  };

  const handleExitDemo = async () => {
    abortRef.current?.abort();
    setPlaying(false);
    setCompleted(false);
    setSceneError(null);
    setCheckpoints([]);
    setStarted(false);
    closeAllDialogs();
    exitReplay();
    await cleanupDemoWorkspace();
    onClose();
  };

  if (!isOpen) return null;

  if (!started) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 backdrop-blur-xs p-4">
        <div className="w-full max-w-lg bg-white rounded-2xl border border-slate-200 shadow-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-teal-700 font-semibold text-sm">
              <Sparkles className="h-4 w-4" />
              <span>ResearchOS Interactive Demo</span>
            </div>
            <button onClick={handleExitDemo} className="text-slate-400 hover:text-slate-600 p-1 rounded-lg">
              <X className="h-4 w-4" />
            </button>
          </div>
          <p className="text-sm text-slate-700 leading-relaxed">
            Experience how ResearchOS connects scientific literature, evolving AI agents, reproducible CPU experimentation, and Research DNA in an isolated demonstration workspace.
          </p>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block text-[10px] font-semibold text-slate-500 uppercase mb-1">Playback Speed</label>
              <select
                value={speed}
                onChange={(e) => setSpeed(Number(e.target.value) as DemoSpeed)}
                className="w-full rounded-lg border border-slate-200 p-2 text-xs"
              >
                <option value={0.5}>0.5x</option>
                <option value={1}>1x (Normal)</option>
                <option value={1.5}>1.5x</option>
                <option value={2}>2x</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-semibold text-slate-500 uppercase mb-1">Execution Mode</label>
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as DemoModeType)}
                className="w-full rounded-lg border border-slate-200 p-2 text-xs"
              >
                <option value="recorded">Recorded Illustration (Fast Deterministic)</option>
                <option value="live">Live Execution Mode (Real CPU Worker)</option>
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <Button variant="ghost" size="sm" onClick={handleExitDemo}>Exit demo</Button>
            <Button
              variant="primary"
              size="sm"
              data-testid="start-guided-demo-btn"
              icon={<Play className="h-3.5 w-3.5" />}
              onClick={async () => {
                await cleanupDemoWorkspace();
                setCheckpoints([]);
                setCompleted(false);
                setSceneError(null);
                setSceneIndex(0);
                setStarted(true);
                setPlaying(true);
              }}
            >
              Start guided demo
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <VirtualCursor
        x={cursorPos.x}
        y={cursorPos.y}
        clicking={clicking}
        hovering={hovering}
        visible={playing}
        typingText={typingText}
      />

      {/* Compact Floating Explanation Panel */}
      <div
        data-testid="demo-narration-panel"
        className="fixed bottom-16 left-16 z-[60] w-72 sm:w-80 bg-white/95 backdrop-blur-md border border-teal-200 rounded-2xl shadow-xl p-3.5 space-y-1.5"
      >
        <div className="flex items-center justify-between text-[10px] font-semibold text-teal-700 uppercase tracking-wider">
          <span>{mode === 'recorded' ? 'Recorded Demo (Illustrative)' : 'Live Execution (CPU)'}</span>
          <span>Step {sceneIndex + 1} / {DEMO_SCENES.length}</span>
        </div>
        <div className="text-sm font-semibold text-slate-900 flex items-center justify-between gap-2">
          <span>{scene.title}</span>
          {checkpoints.includes(scene.id) && (
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
          )}
        </div>
        <p className="text-xs text-slate-600 leading-relaxed">{scene.explanation}</p>
        <p className="text-[11px] text-teal-800 bg-teal-50/70 rounded-lg p-2">{scene.whyItMatters}</p>
        {statusNote && <div className="text-[11px] text-amber-700 font-medium">{statusNote}</div>}
        {sceneError && (
          <div className="p-2 rounded-lg bg-rose-50 border border-rose-200 text-[11px] text-rose-700 flex items-center justify-between gap-2">
            <span className="truncate">{sceneError}</span>
            <button
              type="button"
              onClick={() => {
                setSceneError(null);
                setPlaying(true);
              }}
              className="font-semibold underline shrink-0 cursor-pointer"
            >
              Retry scene
            </button>
          </div>
        )}
        {completed && (
          <div className="p-2.5 rounded-xl bg-emerald-50/80 border border-emerald-200 space-y-1.5 text-[11px]">
            <div className="font-semibold text-emerald-900">Demo Complete ({checkpoints.length}/{DEMO_SCENES.length} Checkpoints Verified)</div>
            <div className="flex gap-1.5 pt-1">
              <Button variant="primary" size="xs" onClick={handleRestartDemo}>
                Replay Demo
              </Button>
              <Button variant="outline" size="xs" onClick={handleExitDemo}>
                Exit &amp; Cleanup
              </Button>
            </div>
          </div>
        )}
        <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
          <div
            className="h-full bg-teal-600 transition-all duration-300"
            style={{ width: `${((sceneIndex + 1) / DEMO_SCENES.length) * 100}%` }}
          />
        </div>
      </div>

      {/* Persistent Demo Playback Controls */}
      <div
        data-testid="demo-playback-controls"
        className="fixed bottom-3 left-1/2 -translate-x-1/2 z-[60] flex items-center gap-1.5 bg-white/95 backdrop-blur-md border border-slate-200 rounded-2xl shadow-xl px-3 py-1.5 text-xs"
      >
        <button
          onClick={() => setSceneIndex((i) => Math.max(0, i - 1))}
          disabled={sceneIndex === 0}
          className="p-1.5 rounded-lg hover:bg-slate-100 disabled:opacity-40"
          title="Previous scene"
        >
          <SkipBack className="h-3.5 w-3.5" />
        </button>
        <button
          onClick={() => {
            setSceneError(null);
            setPlaying((p) => !p);
          }}
          className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-600 text-white font-medium hover:bg-teal-700"
        >
          {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          <span>{playing ? 'Pause' : 'Resume'}</span>
        </button>
        <button
          onClick={() => setSceneIndex((i) => Math.min(DEMO_SCENES.length - 1, i + 1))}
          disabled={sceneIndex === DEMO_SCENES.length - 1}
          className="p-1.5 rounded-lg hover:bg-slate-100 disabled:opacity-40"
          title="Next scene"
        >
          <SkipForward className="h-3.5 w-3.5" />
        </button>
        <button
          onClick={handleRestartDemo}
          className="p-1.5 rounded-lg hover:bg-slate-100"
          title="Restart demo (clean reset)"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
        <select
          value={sceneIndex}
          onChange={(e) => setSceneIndex(Number(e.target.value))}
          className="rounded-lg border border-slate-200 px-1.5 py-1 text-[11px] max-w-[140px]"
          title="Jump to scene checkpoint"
        >
          {DEMO_SCENES.map((sc, i) => (
            <option key={sc.id} value={i}>{sc.title}</option>
          ))}
        </select>
        <select
          value={speed}
          onChange={(e) => setSpeed(Number(e.target.value) as DemoSpeed)}
          className="rounded-lg border border-slate-200 px-1.5 py-1 text-[11px]"
          title="Playback speed"
        >
          <option value={0.5}>0.5x</option>
          <option value={1}>1x</option>
          <option value={1.5}>1.5x</option>
          <option value={2}>2x</option>
        </select>
        <button
          onClick={() => {
            setPlaying(false);
            setStatusNote('Manual takeover active — inspect or edit freely, then click Resume.');
          }}
          className="flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 text-[11px]"
          title="Pause and interact manually"
        >
          <Hand className="h-3 w-3" />
          <span className="hidden sm:inline">Take control</span>
        </button>
        <button
          onClick={handleExitDemo}
          className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
          title="Exit & cleanup demo"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </>
  );
};
