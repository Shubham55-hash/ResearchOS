import React, { useState, useEffect } from 'react';
import {
  BrainCircuit,
  AlertTriangle,
  History,
  Search,
  CheckCircle2,
  XCircle,
  Edit3,
  RefreshCw,
  Database,
  Cpu,
  Sparkles,
  ExternalLink,
  Save,
  Check
} from 'lucide-react';
import { Dialog } from '../ui/Dialog';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { apiClient } from '../../api/client';
import { useWorkspaceStore } from '../../store/workspaceStore';
import {
  EvidenceConflict,
  ConflictSeverity,
  ConflictStatus,
  ResearchMemory,
  ErrorDiagnosisResponse,
  ExperimentRecommendation,
  RecommendationStatus
} from '../../types/api';

export const ResearchIntelligenceDialog: React.FC = () => {
  const {
    isIntelligenceDialogOpen,
    setIntelligenceDialogOpen,
    intelligenceTab,
    openIntelligenceTab,
    activeWorkspaceId,
    triggerGraphRefresh,
    openPassport,
    addTimelineEvent,
  } = useWorkspaceStore();

  // Active sub-tab
  const [activeTab, setActiveTab] = useState<'conflicts' | 'memories' | 'recommendations'>('conflicts');

  // Loading & error states
  const [loading, setLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Tab 1: Conflicts state
  const [conflicts, setConflicts] = useState<EvidenceConflict[]>([]);
  const [conflictFilter, setConflictFilter] = useState<'all' | ConflictSeverity>('all');
  const [editingConflictId, setEditingConflictId] = useState<string | null>(null);
  const [editNotes, setEditNotes] = useState('');
  const [editExplanation, setEditExplanation] = useState('');

  // Tab 2: Memories state
  const [memories, setMemories] = useState<ResearchMemory[]>([]);
  const [memorySummary, setMemorySummary] = useState<Record<string, any[]> | null>(null);
  const [diagnoseQuery, setDiagnoseQuery] = useState('');
  const [diagnosisResult, setDiagnosisResult] = useState<ErrorDiagnosisResponse | null>(null);
  const [isDiagnosing, setIsDiagnosing] = useState(false);

  // Tab 3: Recommendations state
  const [recommendations, setRecommendations] = useState<ExperimentRecommendation[]>([]);
  const [recFeedback, setRecFeedback] = useState('');

  // Sync tab with store
  useEffect(() => {
    if (intelligenceTab) {
      setActiveTab(intelligenceTab);
    }
  }, [intelligenceTab]);

  // Load data when dialog opens
  useEffect(() => {
    if (isIntelligenceDialogOpen && activeWorkspaceId) {
      loadTabData(activeTab);
    }
  }, [isIntelligenceDialogOpen, activeWorkspaceId, activeTab]);

  const loadTabData = async (tab: 'conflicts' | 'memories' | 'recommendations') => {
    if (!activeWorkspaceId) return;
    setLoading(true);
    setErrorMessage(null);
    try {
      if (tab === 'conflicts') {
        const data = await apiClient.listEvidenceConflicts(activeWorkspaceId);
        setConflicts(data);
      } else if (tab === 'memories') {
        const [data, summaryData] = await Promise.all([
          apiClient.listResearchMemories(activeWorkspaceId),
          apiClient.getComprehensiveMemorySummary(activeWorkspaceId).catch(() => null),
        ]);
        setMemories(data);
        setMemorySummary(summaryData);
      } else if (tab === 'recommendations') {
        const data = await apiClient.listExperimentRecommendations(activeWorkspaceId);
        setRecommendations(data);
      }
    } catch (err: any) {
      console.error(`Failed to load intelligence ${tab}:`, err);
      setErrorMessage(err?.message || `Failed to load ${tab}.`);
    } finally {
      setLoading(false);
    }
  };

  // Actions for Conflicts
  const handleScanConflicts = async () => {
    if (!activeWorkspaceId) return;
    setActionLoading('scan');
    try {
      const refreshed = await apiClient.scanEvidenceConflicts(activeWorkspaceId);
      setConflicts(refreshed);
      addTimelineEvent({
        agent: 'Evidence Conflict Detector',
        action: `Scanned workspace claims: identified ${refreshed.length} condition-checked conflict records`,
        status: 'completed',
        details: 'Evaluated cross-paper claims against method and dataset distributions.',
      });
    } catch (err: any) {
      setErrorMessage(err?.message || 'Failed to scan claims.');
    } finally {
      setActionLoading(null);
    }
  };

  const handleUpdateConflict = async (conflictId: string, status: ConflictStatus) => {
    if (!activeWorkspaceId) return;
    setActionLoading(conflictId);
    try {
      const updated = await apiClient.updateEvidenceConflict(activeWorkspaceId, conflictId, {
        status,
        researcher_notes: editNotes || undefined,
        conflict_explanation: editExplanation || undefined,
      });
      setConflicts((prev) => prev.map((c) => (c.id === conflictId ? updated : c)));
      setEditingConflictId(null);
      setEditNotes('');
      setEditExplanation('');
      addTimelineEvent({
        agent: 'Evidence Conflict Detector',
        action: `Researcher marked conflict ${conflictId} as ${status}`,
        status: 'completed',
      });
    } catch (err: any) {
      setErrorMessage(err?.message || 'Failed to update conflict.');
    } finally {
      setActionLoading(null);
    }
  };

  // Actions for Error Diagnosis
  const handleDiagnoseError = async () => {
    if (!activeWorkspaceId || !diagnoseQuery.trim()) return;
    setIsDiagnosing(true);
    setErrorMessage(null);
    try {
      const res = await apiClient.diagnoseError(activeWorkspaceId, diagnoseQuery.trim());
      setDiagnosisResult(res);
      addTimelineEvent({
        agent: 'Research Memory Diagnostician',
        action: res.matched
          ? `Diagnosed error pattern: matched previous experiment ${res.source_experiment_name}`
          : 'Queried research memory: no historical match found',
        status: 'completed',
      });
    } catch (err: any) {
      setErrorMessage(err?.message || 'Failed to diagnose error.');
    } finally {
      setIsDiagnosing(false);
    }
  };

  // Actions for Recommendations
  const handleUpdateRecommendation = async (recId: string, status: RecommendationStatus) => {
    if (!activeWorkspaceId) return;
    setActionLoading(recId);
    try {
      const updated = await apiClient.updateRecommendation(activeWorkspaceId, recId, {
        status,
        researcher_feedback: recFeedback || undefined,
      });
      setRecommendations((prev) => prev.map((r) => (r.id === recId ? updated : r)));
      setRecFeedback('');
      addTimelineEvent({
        agent: 'Next-Best-Experiment Engine',
        action: `Researcher set recommendation ${recId} status to ${status}`,
        status: 'completed',
      });
    } catch (err: any) {
      setErrorMessage(err?.message || 'Failed to update recommendation.');
    } finally {
      setActionLoading(null);
    }
  };

  const handleMaterialize = async (recId: string) => {
    if (!activeWorkspaceId) return;
    setActionLoading(`mat-${recId}`);
    try {
      const res = await apiClient.materializeRecommendation(activeWorkspaceId, recId);
      // Refresh recommendations list
      const updatedList = await apiClient.listExperimentRecommendations(activeWorkspaceId);
      setRecommendations(updatedList);
      triggerGraphRefresh();
      const expName = res?.experiment?.name || (res as any)?.experiment_id || recId;
      const nodeId = (res as any)?.experiment_node_id || res?.node_id || '';
      addTimelineEvent({
        agent: 'Next-Best-Experiment Engine',
        action: `Materialized proposal: created Experiment ${expName} on canvas`,
        status: 'completed',
        details: nodeId ? `Canvas Node: ${nodeId}` : 'Materialized on canvas',
      });
    } catch (err: any) {
      setErrorMessage(err?.message || 'Failed to materialize experiment proposal.');
    } finally {
      setActionLoading(null);
    }
  };

  const filteredConflicts = conflicts.filter((c) => {
    if (conflictFilter === 'all') return true;
    return c.severity === conflictFilter;
  });

  return (
    <Dialog
      isOpen={isIntelligenceDialogOpen}
      onClose={() => setIntelligenceDialogOpen(false)}
      title="Research Intelligence Suite"
      maxWidth="3xl"
    >
      <div className="flex flex-col h-[750px] max-h-[85vh]">
        {/* Header & Tabs */}
        <div className="flex items-center justify-between border-b border-neutral-100 pb-3 mb-4">
          <div className="flex items-center space-x-2">
            <div className="w-8 h-8 rounded-lg bg-teal-50 border border-teal-200 flex items-center justify-center text-teal-600">
              <BrainCircuit className="w-4 h-4" />
            </div>
            <div>
              <div className="text-xs font-semibold text-neutral-800 tracking-wide uppercase">
                Autonomous Research Intelligence
              </div>
              <div className="text-[11px] text-neutral-500">
                Cross-paper conflict detection, error memory diagnosis & next experiment engine
              </div>
            </div>
          </div>

          <div className="flex items-center bg-neutral-100/80 p-1 rounded-lg border border-neutral-200/60">
            <button
              onClick={() => {
                setActiveTab('conflicts');
                openIntelligenceTab('conflicts');
              }}
              className={`flex items-center space-x-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-all ${
                activeTab === 'conflicts'
                  ? 'bg-white text-neutral-800 shadow-xs border border-neutral-200/50'
                  : 'text-neutral-500 hover:text-neutral-700'
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
              <span>Conflict Detector</span>
              <span className="text-[10px] px-1.5 py-0.2 bg-neutral-100 text-neutral-600 rounded-full font-mono">
                {conflicts.length}
              </span>
            </button>

            <button
              onClick={() => {
                setActiveTab('memories');
                openIntelligenceTab('memories');
              }}
              className={`flex items-center space-x-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-all ${
                activeTab === 'memories'
                  ? 'bg-white text-neutral-800 shadow-xs border border-neutral-200/50'
                  : 'text-neutral-500 hover:text-neutral-700'
              }`}
            >
              <History className="w-3.5 h-3.5 text-blue-500" />
              <span>Research Memory</span>
              <span className="text-[10px] px-1.5 py-0.2 bg-neutral-100 text-neutral-600 rounded-full font-mono">
                {memories.length}
              </span>
            </button>

            <button
              onClick={() => {
                setActiveTab('recommendations');
                openIntelligenceTab('recommendations');
              }}
              className={`flex items-center space-x-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-all ${
                activeTab === 'recommendations'
                  ? 'bg-white text-neutral-800 shadow-xs border border-neutral-200/50'
                  : 'text-neutral-500 hover:text-neutral-700'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 text-teal-600" />
              <span>Next-Best-Experiment</span>
              <span className="text-[10px] px-1.5 py-0.2 bg-neutral-100 text-neutral-600 rounded-full font-mono">
                {recommendations.length}
              </span>
            </button>
          </div>
        </div>

        {/* Global Error Banner */}
        {errorMessage && (
          <div className="mb-3 px-3 py-2 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-lg flex items-center justify-between">
            <span>{errorMessage}</span>
            <button onClick={() => setErrorMessage(null)} className="text-rose-500 hover:text-rose-700 text-xs font-bold">
              ✕
            </button>
          </div>
        )}

        {/* Tab 1: Evidence Conflict Detector */}
        {activeTab === 'conflicts' && (
          <div className="flex-1 flex flex-col min-h-0">
            {/* Action Bar */}
            <div className="flex items-center justify-between mb-3 px-1">
              <div className="flex items-center space-x-2">
                <span className="text-xs text-neutral-500">Filter Severity:</span>
                {(['all', 'direct_contradiction', 'methodological_divergence', 'conditional_discrepancy'] as const).map(
                  (f) => (
                    <button
                      key={f}
                      onClick={() => setConflictFilter(f)}
                      className={`text-xs px-2.5 py-1 rounded-md transition-all ${
                        conflictFilter === f
                          ? 'bg-teal-50 text-teal-700 font-medium border border-teal-200'
                          : 'text-neutral-500 hover:bg-neutral-100'
                      }`}
                    >
                      {f === 'all'
                        ? 'All'
                        : f === 'direct_contradiction'
                        ? 'Direct Contradictions'
                        : f === 'methodological_divergence'
                        ? 'Methodological Divergences'
                        : 'Conditional Discrepancies'}
                    </button>
                  )
                )}
              </div>

              <Button
                variant="outline"
                size="sm"
                onClick={handleScanConflicts}
                disabled={actionLoading === 'scan'}
                className="text-xs text-teal-700 border-teal-200 hover:bg-teal-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${actionLoading === 'scan' ? 'animate-spin' : ''}`} />
                Scan Claims for Conflicts
              </Button>
            </div>

            {/* List of Conflicts */}
            <div className="flex-1 overflow-y-auto space-y-4 pr-1">
              {loading ? (
                <div className="py-20 text-center text-xs text-neutral-400">Loading evidence conflicts...</div>
              ) : filteredConflicts.length === 0 ? (
                <div className="py-16 text-center border-2 border-dashed border-neutral-200 rounded-xl">
                  <AlertTriangle className="w-8 h-8 text-neutral-300 mx-auto mb-2" />
                  <div className="text-sm font-medium text-neutral-700">No Evidence Conflicts Found</div>
                  <div className="text-xs text-neutral-400 mt-1 max-w-md mx-auto">
                    All paper claims currently align or conditions differ predictably without unhandled contradictions.
                    Click "Scan Claims for Conflicts" to run a fresh cross-paper analysis.
                  </div>
                </div>
              ) : (
                filteredConflicts.map((c) => (
                  <div
                    key={c.id}
                    className="p-4 bg-white border border-neutral-200/80 rounded-xl shadow-xs space-y-3 transition-all hover:border-neutral-300"
                  >
                    {/* Card Header */}
                    <div className="flex items-center justify-between">
                      <div className="flex items-center space-x-2">
                        {c.severity === 'direct_contradiction' && (
                          <Badge variant="rose" className="text-[10px] uppercase font-bold tracking-wider">
                            Direct Contradiction
                          </Badge>
                        )}
                        {c.severity === 'methodological_divergence' && (
                          <Badge variant="amber" className="text-[10px] uppercase font-bold tracking-wider">
                            Methodological Divergence
                          </Badge>
                        )}
                        {c.severity === 'conditional_discrepancy' && (
                          <Badge variant="teal" className="text-[10px] uppercase font-bold tracking-wider">
                            Conditional Discrepancy
                          </Badge>
                        )}

                        <Badge
                          variant={c.status === 'accepted' ? 'emerald' : c.status === 'dismissed' ? 'slate' : 'indigo'}
                          className="text-[10px] capitalize font-medium"
                        >
                          Status: {c.status}
                        </Badge>
                      </div>

                      <div className="text-[11px] text-neutral-400 font-mono">
                        {new Date(c.created_at).toLocaleDateString()}
                      </div>
                    </div>

                    {/* Claims Side by Side */}
                    <div className="grid grid-cols-2 gap-3">
                      {/* Claim A */}
                      <div className="p-3 bg-neutral-50/70 border border-neutral-200/60 rounded-lg space-y-1.5">
                        <div className="text-[11px] font-semibold text-neutral-700 flex items-center justify-between">
                          <span className="truncate" title={c.source_a}>
                            📄 {c.source_a}
                          </span>
                        </div>
                        <div className="text-xs text-neutral-800 font-medium leading-relaxed italic">
                          "{c.claim_a_text}"
                        </div>
                        {c.excerpt_a && (
                          <div className="text-[11px] text-neutral-500 bg-white p-2 rounded border border-neutral-200/50">
                            <span className="font-semibold text-neutral-600">Excerpt:</span> {c.excerpt_a}
                          </div>
                        )}
                        <div className="flex items-center space-x-3 text-[10px] text-neutral-500 pt-1">
                          <span>
                            <strong className="text-neutral-600">Dataset:</strong> {c.condition_comparison.dataset_a || 'N/A'}
                          </span>
                          <span>•</span>
                          <span>
                            <strong className="text-neutral-600">Method:</strong> {c.condition_comparison.method_a || 'N/A'}
                          </span>
                        </div>
                      </div>

                      {/* Claim B */}
                      <div className="p-3 bg-neutral-50/70 border border-neutral-200/60 rounded-lg space-y-1.5">
                        <div className="text-[11px] font-semibold text-neutral-700 flex items-center justify-between">
                          <span className="truncate" title={c.source_b}>
                            📄 {c.source_b}
                          </span>
                        </div>
                        <div className="text-xs text-neutral-800 font-medium leading-relaxed italic">
                          "{c.claim_b_text}"
                        </div>
                        {c.excerpt_b && (
                          <div className="text-[11px] text-neutral-500 bg-white p-2 rounded border border-neutral-200/50">
                            <span className="font-semibold text-neutral-600">Excerpt:</span> {c.excerpt_b}
                          </div>
                        )}
                        <div className="flex items-center space-x-3 text-[10px] text-neutral-500 pt-1">
                          <span>
                            <strong className="text-neutral-600">Dataset:</strong> {c.condition_comparison.dataset_b || 'N/A'}
                          </span>
                          <span>•</span>
                          <span>
                            <strong className="text-neutral-600">Method:</strong> {c.condition_comparison.method_b || 'N/A'}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Condition Analysis Callout */}
                    <div className="p-2.5 bg-amber-50/50 border border-amber-200/50 rounded-lg text-xs space-y-1">
                      <div className="flex items-center space-x-1.5 text-amber-800 font-semibold">
                        <Database className="w-3.5 h-3.5" />
                        <span>Condition & Context Discrepancy Analysis:</span>
                      </div>
                      <div className="text-neutral-700 text-[11px] leading-relaxed">
                        {c.condition_comparison.differing_conditions}
                      </div>
                      <div className="text-neutral-600 text-[11px] pt-1">
                        <strong className="text-neutral-700">Analytical Explanation:</strong> {c.conflict_explanation}
                      </div>
                    </div>

                    {/* Researcher Notes */}
                    {c.researcher_notes && (
                      <div className="text-xs bg-teal-50/50 border border-teal-200/60 p-2.5 rounded-lg text-teal-900">
                        <span className="font-semibold">Researcher Decision Notes:</span> {c.researcher_notes}
                      </div>
                    )}

                    {/* Inline Edit Form */}
                    {editingConflictId === c.id && (
                      <div className="p-3 bg-neutral-50 border border-neutral-200 rounded-lg space-y-2 text-xs">
                        <div>
                          <label className="block text-[11px] font-medium text-neutral-600 mb-1">
                            Researcher Notes & Resolution:
                          </label>
                          <textarea
                            value={editNotes}
                            onChange={(e) => setEditNotes(e.target.value)}
                            placeholder="State rationale for accepting or resolving this discrepancy..."
                            rows={2}
                            className="w-full text-xs p-2 border border-neutral-200 rounded-md focus:outline-teal-500"
                          />
                        </div>
                        <div className="flex justify-end space-x-2">
                          <Button size="sm" variant="ghost" onClick={() => setEditingConflictId(null)}>
                            Cancel
                          </Button>
                          <Button
                            size="sm"
                            variant="primary"
                            onClick={() => handleUpdateConflict(c.id, 'edited')}
                            disabled={actionLoading === c.id}
                          >
                            <Save className="w-3.5 h-3.5 mr-1" />
                            Save Update
                          </Button>
                        </div>
                      </div>
                    )}

                    {/* Action Bar */}
                    <div className="flex items-center justify-between pt-1 border-t border-neutral-100">
                      <div className="text-[11px] text-neutral-400">
                        Identified pair: <code className="font-mono text-[10px]">{c.claim_a_id}</code> vs{' '}
                        <code className="font-mono text-[10px]">{c.claim_b_id}</code>
                      </div>

                      <div className="flex items-center space-x-2">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setEditingConflictId(c.id);
                            setEditNotes(c.researcher_notes || '');
                            setEditExplanation(c.conflict_explanation || '');
                          }}
                          className="text-xs text-neutral-600 hover:text-neutral-900"
                        >
                          <Edit3 className="w-3.5 h-3.5 mr-1" />
                          Edit
                        </Button>

                        {c.status !== 'dismissed' && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleUpdateConflict(c.id, 'dismissed')}
                            disabled={actionLoading === c.id}
                            className="text-xs text-neutral-500 hover:text-neutral-700"
                          >
                            <XCircle className="w-3.5 h-3.5 mr-1 text-neutral-400" />
                            Dismiss
                          </Button>
                        )}

                        {c.status !== 'accepted' && (
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => handleUpdateConflict(c.id, 'accepted')}
                            disabled={actionLoading === c.id}
                            className="text-xs bg-teal-600 hover:bg-teal-700 text-white"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
                            Accept Conflict
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* Tab 2: Research Memory & Error Diagnosis */}
        {activeTab === 'memories' && (
          <div className="flex-1 flex flex-col min-h-0 space-y-4">
            {/* Top Diagnostician Tool */}
            <div className="p-4 bg-gradient-to-r from-blue-50/50 to-indigo-50/50 border border-blue-200/60 rounded-xl space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center space-x-2">
                  <Search className="w-4 h-4 text-blue-600" />
                  <span className="text-xs font-semibold text-neutral-800">
                    Instant Research Memory Diagnostician
                  </span>
                </div>
                <span className="text-[11px] text-neutral-500">
                  Matches exceptions against recorded workspace experiments
                </span>
              </div>

              <div className="flex space-x-2">
                <input
                  type="text"
                  value={diagnoseQuery}
                  onChange={(e) => setDiagnoseQuery(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleDiagnoseError()}
                  placeholder="Paste error, e.g.: 'ValueError: Dataset contains only 20 rows' or 'KeyError: target'"
                  className="flex-1 text-xs px-3 py-2 border border-neutral-300 rounded-lg focus:outline-teal-600 bg-white"
                />
                <Button
                  variant="primary"
                  size="sm"
                  onClick={handleDiagnoseError}
                  disabled={isDiagnosing || !diagnoseQuery.trim()}
                  className="bg-blue-600 hover:bg-blue-700 text-white text-xs whitespace-nowrap"
                >
                  <Search className={`w-3.5 h-3.5 mr-1.5 ${isDiagnosing ? 'animate-spin' : ''}`} />
                  Diagnose
                </Button>
              </div>

              {/* Diagnosis Output */}
              {diagnosisResult && (
                <div
                  className={`p-3 rounded-lg border text-xs space-y-2 ${
                    diagnosisResult.matched
                      ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                      : 'bg-neutral-50 border-neutral-200 text-neutral-700'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-2">
                      {diagnosisResult.matched ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-neutral-400" />
                      )}
                      <span className="font-semibold text-xs">
                        {diagnosisResult.matched
                          ? `Solution Found (Confidence: ${(diagnosisResult.confidence * 100).toFixed(0)}%)`
                          : 'No Previous Solution Found'}
                      </span>
                    </div>

                    {diagnosisResult.source_experiment_id && (
                      <button
                        onClick={() => openPassport(diagnosisResult.source_experiment_id!)}
                        className="text-[11px] text-blue-600 hover:underline flex items-center space-x-1"
                      >
                        <span>Inspect Run: {diagnosisResult.source_experiment_name}</span>
                        <ExternalLink className="w-3 h-3" />
                      </button>
                    )}
                  </div>

                  <div className="text-[11px] leading-relaxed">
                    <strong className="text-neutral-800">Suggested Fix:</strong>{' '}
                    {diagnosisResult.suggested_solution || diagnosisResult.explanation}
                  </div>

                  {diagnosisResult.bugfix_notes && (
                    <div className="text-[11px] text-neutral-600 bg-white/70 p-2 rounded border border-emerald-200/50">
                      <strong>Recorded Fix Notes:</strong> {diagnosisResult.bugfix_notes}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* 6-Type Persistent Research Memory Overview (Feature 31) */}
            {memorySummary && (
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                {[
                  ['knowledge_memory', 'Knowledge'],
                  ['experiment_memory', 'Experiments'],
                  ['failure_memory', 'Failures'],
                  ['fix_memory', 'Fixes'],
                  ['decision_memory', 'Decisions'],
                  ['agent_memory', 'Agents'],
                ].map(([key, label]) => (
                  <div key={key} className="p-2 rounded-lg bg-white border border-neutral-200 text-center">
                    <div className="text-sm font-bold text-neutral-900">
                      {memorySummary[key]?.length ?? 0}
                    </div>
                    <div className="text-[10px] text-neutral-500 uppercase tracking-wide">{label}</div>
                  </div>
                ))}
              </div>
            )}

            {/* Past Memories Timeline */}
            <div className="flex-1 overflow-y-auto space-y-3 pr-1">
              <div className="text-xs font-semibold text-neutral-700 px-1">
                Recorded Workspace Memories & Experiment Bugfixes ({memories.length})
              </div>

              {loading ? (
                <div className="py-20 text-center text-xs text-neutral-400">Loading research memories...</div>
              ) : memories.length === 0 ? (
                <div className="py-16 text-center border-2 border-dashed border-neutral-200 rounded-xl">
                  <History className="w-8 h-8 text-neutral-300 mx-auto mb-2" />
                  <div className="text-sm font-medium text-neutral-700">No Research Memories Recorded Yet</div>
                  <div className="text-xs text-neutral-400 mt-1 max-w-md mx-auto">
                    Execute experiments or reproduce errors to build the persistent workspace research memory.
                  </div>
                </div>
              ) : (
                memories.map((m) => (
                  <div
                    key={m.id}
                    className="p-3.5 bg-white border border-neutral-200/80 rounded-xl shadow-xs space-y-2 hover:border-neutral-300 transition-all"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center space-x-2">
                        <Badge
                          variant={
                            m.outcome === 'success' ? 'emerald' : m.outcome === 'bugfix' ? 'teal' : 'rose'
                          }
                          className="text-[10px] uppercase font-bold"
                        >
                          {m.outcome}
                        </Badge>
                        <span className="text-xs font-semibold text-neutral-800">{m.experiment_name}</span>
                      </div>

                      <button
                        onClick={() => openPassport(m.experiment_id)}
                        className="text-[11px] text-teal-600 hover:text-teal-700 flex items-center space-x-1"
                      >
                        <span className="font-mono text-[10px]">{m.experiment_id}</span>
                        <ExternalLink className="w-3 h-3" />
                      </button>
                    </div>

                    {m.error_message && (
                      <div className="p-2 bg-rose-50/70 border border-rose-200/60 rounded text-[11px] text-rose-800 font-mono">
                        {m.error_message}
                      </div>
                    )}

                    {m.solution_summary && (
                      <div className="text-xs text-neutral-700 bg-neutral-50 p-2.5 rounded-lg border border-neutral-200/60">
                        <strong className="text-neutral-800">Recorded Resolution:</strong> {m.solution_summary}
                      </div>
                    )}

                    <div className="flex items-center justify-between pt-1 text-[10px] text-neutral-400">
                      <div className="flex items-center space-x-1.5">
                        {m.tags.map((t) => (
                          <span key={t} className="px-1.5 py-0.5 bg-neutral-100 rounded text-neutral-600">
                            #{t}
                          </span>
                        ))}
                      </div>
                      <span>{new Date(m.created_at).toLocaleString()}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* Tab 3: Next-Best-Experiment Engine */}
        {activeTab === 'recommendations' && (
          <div className="flex-1 flex flex-col min-h-0 space-y-3">
            <div className="text-xs text-neutral-500 px-1 flex items-center justify-between">
              <span>
                Rule-based recommendations derived from empirical outcomes. All proposals require researcher approval.
              </span>
              <div className="flex items-center space-x-2">
                <span className="font-mono text-[11px] text-neutral-400">{recommendations.length} proposals</span>
                <Button
                  size="xs"
                  variant="outline"
                  onClick={async () => {
                    if (!activeWorkspaceId) return;
                    setLoading(true);
                    try {
                      const nextRecs = await apiClient.generateRecommendations(activeWorkspaceId);
                      setRecommendations(nextRecs);
                    } finally {
                      setLoading(false);
                    }
                  }}
                >
                  Refresh Proposals
                </Button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto space-y-4 pr-1">
              {loading ? (
                <div className="py-20 text-center text-xs text-neutral-400">Loading recommendations...</div>
              ) : recommendations.length === 0 ? (
                <div className="py-16 text-center border-2 border-dashed border-neutral-200 rounded-xl">
                  <Sparkles className="w-8 h-8 text-neutral-300 mx-auto mb-2" />
                  <div className="text-sm font-medium text-neutral-700">No Experiment Proposals Yet</div>
                  <div className="text-xs text-neutral-400 mt-1 max-w-md mx-auto">
                    Execute a baseline experiment on the canvas. Upon completion or failure, the Next-Best-Experiment
                    Engine automatically synthesizes principled follow-up proposals.
                  </div>
                </div>
              ) : (
                recommendations.map((rec) => (
                  <div
                    key={rec.id}
                    className="p-4 bg-white border border-neutral-200/80 rounded-xl shadow-xs space-y-3 hover:border-neutral-300 transition-all"
                  >
                    {/* Header */}
                    <div className="flex items-center justify-between">
                      <div className="flex items-center space-x-2">
                        <Badge
                          variant={
                            rec.recommendation_type === 'feature_expansion'
                              ? 'teal'
                              : rec.recommendation_type === 'architecture_ablation'
                              ? 'indigo'
                              : 'amber'
                          }
                          className="text-[10px] uppercase font-bold"
                        >
                          {rec.recommendation_type.replace('_', ' ')}
                        </Badge>
                        <span className="text-xs font-bold text-neutral-800">{rec.title}</span>
                      </div>

                      <div className="flex items-center space-x-2">
                        <Badge
                          variant={
                            rec.status === 'executed'
                              ? 'emerald'
                              : rec.status === 'approved'
                              ? 'teal'
                              : rec.status === 'rejected'
                              ? 'slate'
                              : 'indigo'
                          }
                          className="text-[10px] font-medium capitalize"
                        >
                          Status: {rec.status}
                        </Badge>
                      </div>
                    </div>

                    {/* Six Mandatory Dimensions */}
                    <div className="grid grid-cols-2 gap-3 text-xs">
                      {/* 1. Research Question */}
                      <div className="p-2.5 bg-neutral-50/80 border border-neutral-200/60 rounded-lg">
                        <div className="text-[10px] font-semibold text-neutral-500 uppercase tracking-wider mb-1">
                          1. Investigated Question
                        </div>
                        <div className="text-neutral-800 font-medium leading-relaxed">
                          {rec.research_question}
                        </div>
                      </div>

                      {/* 2. Motivating Result */}
                      <div className="p-2.5 bg-neutral-50/80 border border-neutral-200/60 rounded-lg">
                        <div className="text-[10px] font-semibold text-neutral-500 uppercase tracking-wider mb-1">
                          2. Motivating Baseline Result
                        </div>
                        <div className="text-neutral-800 leading-relaxed">{rec.motivating_result}</div>
                      </div>

                      {/* 3. What Will Change */}
                      <div className="p-2.5 bg-teal-50/50 border border-teal-200/60 rounded-lg">
                        <div className="text-[10px] font-semibold text-teal-700 uppercase tracking-wider mb-1">
                          3. What Will Change
                        </div>
                        <div className="text-teal-900 leading-relaxed">{rec.what_will_change}</div>
                      </div>

                      {/* 4. What Remains Fixed */}
                      <div className="p-2.5 bg-neutral-50/80 border border-neutral-200/60 rounded-lg">
                        <div className="text-[10px] font-semibold text-neutral-500 uppercase tracking-wider mb-1">
                          4. What Remains Fixed
                        </div>
                        <div className="text-neutral-800 leading-relaxed">{rec.what_will_remain_fixed}</div>
                      </div>

                      {/* 5. Expected Value */}
                      <div className="p-2.5 bg-neutral-50/80 border border-neutral-200/60 rounded-lg">
                        <div className="text-[10px] font-semibold text-neutral-500 uppercase tracking-wider mb-1">
                          5. Expected Scientific Value
                        </div>
                        <div className="text-neutral-800 leading-relaxed">{rec.expected_value}</div>
                      </div>

                      {/* 6. Estimated Resources */}
                      <div className="p-2.5 bg-neutral-50/80 border border-neutral-200/60 rounded-lg">
                        <div className="text-[10px] font-semibold text-neutral-500 uppercase tracking-wider mb-1">
                          6. Estimated Resources
                        </div>
                        <div className="text-neutral-800 flex items-center space-x-2 pt-0.5">
                          <Cpu className="w-3.5 h-3.5 text-neutral-500" />
                          <span>{rec.estimated_resources}</span>
                        </div>
                      </div>
                    </div>

                    {/* Proposed Config Preview */}
                    <details className="text-xs text-neutral-600 bg-neutral-50 p-2 rounded-lg border border-neutral-200/60">
                      <summary className="cursor-pointer font-medium text-neutral-700 hover:text-neutral-900">
                        View Proposed Configuration Parameters
                      </summary>
                      <pre className="mt-2 text-[11px] font-mono bg-white p-2 rounded border border-neutral-200 overflow-x-auto text-neutral-800">
                        {JSON.stringify(rec.proposed_configuration, null, 2)}
                      </pre>
                    </details>

                    {/* Action Footer */}
                    <div className="flex items-center justify-between pt-2 border-t border-neutral-100">
                      <div className="text-[11px] text-neutral-400 font-mono">
                        Source Experiment: {rec.source_experiment_id}
                      </div>

                      <div className="flex items-center space-x-2">
                        {rec.status === 'proposed' && (
                          <>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleUpdateRecommendation(rec.id, 'rejected')}
                              disabled={actionLoading === rec.id}
                              className="text-xs text-neutral-500 hover:text-neutral-700"
                            >
                              <XCircle className="w-3.5 h-3.5 mr-1" />
                              Reject
                            </Button>

                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() => handleUpdateRecommendation(rec.id, 'approved')}
                              disabled={actionLoading === rec.id}
                              className="text-xs bg-teal-600 hover:bg-teal-700 text-white"
                            >
                              <Check className="w-3.5 h-3.5 mr-1" />
                              Approve Proposal
                            </Button>
                          </>
                        )}

                        {rec.status === 'approved' && (
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => handleMaterialize(rec.id)}
                            disabled={actionLoading === `mat-${rec.id}`}
                            className="text-xs bg-teal-600 hover:bg-teal-700 text-white shadow-xs"
                          >
                            <Sparkles
                              className={`w-3.5 h-3.5 mr-1.5 ${
                                actionLoading === `mat-${rec.id}` ? 'animate-spin' : ''
                              }`}
                            />
                            Materialize onto Canvas & Run
                          </Button>
                        )}

                        {rec.status === 'executed' && (
                          <div className="flex items-center space-x-1 text-xs text-emerald-600 font-medium">
                            <CheckCircle2 className="w-4 h-4" />
                            <span>Materialized onto Canvas</span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
};
