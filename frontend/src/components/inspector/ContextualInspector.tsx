import React, { useState, useEffect } from 'react';
import {
  X,
  FileText,
  Cpu,
  Copy,
  Check,
  Info,
  Layers,
  Edit2,
  Save,
  Play,
  ShieldCheck,
  BrainCircuit,
  Sparkles,
  ExternalLink,
  StickyNote,
  BookOpen,
  AlertTriangle,
  Tag
} from 'lucide-react';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { apiClient } from '../../api/client';
import { Button } from '../ui/Button';

const NODE_EXPLANATIONS: Record<string, { what: string; why: string }> = {
  paper: {
    what: 'Uploaded or linked source document.',
    why: 'Grounds hypotheses and experiments in verifiable primary literature.',
  },
  webpage: {
    what: 'Web reference or documentation page.',
    why: 'Captures external technical context and baseline references.',
  },
  dataset: {
    what: 'Structured dataset or benchmark partition.',
    why: 'Provides reproducible empirical inputs for CPU experiments.',
  },
  question: {
    what: 'Core research question guiding investigation.',
    why: 'Aligns literature review, hypotheses, and experiments.',
  },
  hypothesis: {
    what: 'Testable scientific or engineering hypothesis.',
    why: 'Bridges literature claims to controlled CPU experiments.',
  },
  evidence: {
    what: 'Extracted claim or empirical evidence excerpt.',
    why: 'Supports or contradicts hypotheses with traceable citations.',
  },
  experiment: {
    what: 'Configured CPU experiment run.',
    why: 'Tests hypotheses with deterministic parameters and logs.',
  },
  result: {
    what: 'Measured experimental outcome.',
    why: 'Records actual metrics and links to an Experiment Passport.',
  },
  failure: {
    what: 'Recorded experiment or pipeline failure.',
    why: 'Preserves error context so debugging agents and researchers can recover.',
  },
  fix: {
    what: 'Verified fix for a recorded failure.',
    why: 'Prevents repeating known configuration or data errors.',
  },
  note: {
    what: 'Researcher note or observation.',
    why: 'Captures qualitative insights alongside structured graph entities.',
  },
};

const DOC_CATEGORIES = [
  { value: 'research_paper', label: 'Research Paper' },
  { value: 'technical_report', label: 'Technical Report' },
  { value: 'business_document', label: 'Business Document' },
  { value: 'dataset', label: 'Dataset' },
  { value: 'general_document', label: 'General Document' },
  { value: 'unknown', label: 'Unknown' },
];

export const ContextualInspector: React.FC = () => {
  const {
    isInspectorOpen,
    setInspectorOpen,
    selectedItem,
    setSelectedItem,
    activeWorkspaceId,
    setExperimentDialogOpen,
    setActiveExperimentRunId,
    setOrganizationDialogOpen,
    openPassport,
    openIntelligenceTab,
    triggerGraphRefresh,
  } = useWorkspaceStore();

  const [activeTab, setActiveTab] = useState<'overview' | 'evidence' | 'notes' | 'details'>('overview');
  const [copied, setCopied] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editStatus, setEditStatus] = useState('');
  const [personalNote, setPersonalNote] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [docCategory, setDocCategory] = useState('research_paper');
  const [saving, setSaving] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [workflow, setWorkflow] = useState<any>(null);
  const [factPreview, setFactPreview] = useState<any[] | null>(null);
  const [selectedFactIds, setSelectedFactIds] = useState<Record<string, boolean>>({});
  const [extractingFacts, setExtractingFacts] = useState(false);
  const [panelWidth, setPanelWidth] = useState<number>(360);

  useEffect(() => {
    if (isInspectorOpen && !selectedItem && activeWorkspaceId) {
      apiClient.getWorkflow(activeWorkspaceId).then(setWorkflow).catch(() => {});
    }
  }, [isInspectorOpen, selectedItem, activeWorkspaceId]);

  const handleResizeStart = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = panelWidth;
    const onMouseMove = (moveEvent: MouseEvent) => {
      const next = Math.min(560, Math.max(280, startWidth + (startX - moveEvent.clientX)));
      setPanelWidth(next);
    };
    const onMouseUp = () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  useEffect(() => {
    if (selectedItem) {
      setEditTitle(selectedItem.title);
      setEditDescription(selectedItem.description || '');
      setEditStatus(selectedItem.status || 'active');
      setPersonalNote(String(selectedItem.metadata?.notes || ''));
      const existingTags = Array.isArray(selectedItem.metadata?.tags)
        ? selectedItem.metadata.tags.join(', ')
        : (selectedItem.tags || []).join(', ');
      setTagsInput(existingTags);
      setDocCategory(String(selectedItem.metadata?.document_category || 'research_paper'));
      setIsEditing(false);
      setAnalysisError(null);
      setFactPreview(null);
      setActiveTab('overview');
    }
  }, [selectedItem]);

  if (!isInspectorOpen) return null;

  const handleAnalyzeDocument = async () => {
    if (!selectedItem || !activeWorkspaceId || analyzing) return;
    setAnalyzing(true);
    setAnalysisError(null);
    try {
      const res = await apiClient.analyzeDocumentNode<{ node: any; analysis: any }>(
        activeWorkspaceId,
        selectedItem.id
      );
      if (res?.node) {
        setDocCategory(res.analysis?.document_classification || docCategory);
        setSelectedItem({
          ...selectedItem,
          description: res.node.summary || selectedItem.description,
          tags: res.analysis?.suggested_tags || selectedItem.tags,
          metadata: res.node.node_metadata || selectedItem.metadata,
        });
        triggerGraphRefresh();
      }
    } catch (err: any) {
      setAnalysisError(err?.message || 'Document analysis failed. Please retry.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleCopy = () => {
    if (selectedItem) {
      navigator.clipboard.writeText(JSON.stringify(selectedItem, null, 2));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleSaveEdit = async () => {
    if (!selectedItem || !activeWorkspaceId) return;
    setSaving(true);
    try {
      if (selectedItem.type !== 'workspace') {
        if (selectedItem.id.startsWith('proposal-') || selectedItem.status === 'proposed') {
          const taskId = selectedItem.metadata?.task_id || selectedItem.id.replace('proposal-', '');
          await apiClient.editAgentProposal(activeWorkspaceId, taskId, {
            task_description: editTitle,
            evidence_explanation: editDescription,
          });
          setSelectedItem({
            ...selectedItem,
            title: editTitle,
            description: editDescription,
            status: editStatus,
          });
          triggerGraphRefresh();
        } else {
          const updated = await apiClient.updateNode(activeWorkspaceId, selectedItem.id, {
            title: editTitle,
            summary: editDescription,
            status: editStatus,
            node_metadata: {
              ...(selectedItem.metadata || {}),
              document_category: docCategory,
            },
          });
          setSelectedItem({
            ...selectedItem,
            title: updated.title,
            description: updated.summary || '',
            status: updated.status,
            metadata: updated.node_metadata || selectedItem.metadata,
          });
          triggerGraphRefresh();
        }
      }
      setIsEditing(false);
    } catch (err: unknown) {
      console.error('Failed to save node from inspector:', err);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveNotes = async () => {
    if (!selectedItem || !activeWorkspaceId || selectedItem.type === 'workspace') return;
    setSaving(true);
    try {
      const tags = tagsInput.split(',').map((t) => t.trim()).filter(Boolean);
      const updated = await apiClient.organization<any>(
        activeWorkspaceId,
        `/nodes/${selectedItem.id}/annotations`,
        { notes: personalNote, tags },
        'POST'
      );
      setSelectedItem({
        ...selectedItem,
        tags,
        metadata: updated?.node_metadata || { ...(selectedItem.metadata || {}), notes: personalNote, tags },
      });
      triggerGraphRefresh();
    } catch (err) {
      console.error('Failed to save notes:', err);
    } finally {
      setSaving(false);
    }
  };

  const getTypeIcon = (type: string) => {
    switch (type) {
      case 'paper':
        return <FileText className="h-4 w-4 text-teal-600" />;
      case 'experiment':
      case 'result':
        return <Cpu className="h-4 w-4 text-teal-600" />;
      case 'failure':
        return <AlertTriangle className="h-4 w-4 text-rose-600" />;
      case 'note':
        return <StickyNote className="h-4 w-4 text-amber-600" />;
      default:
        return <Info className="h-4 w-4 text-teal-600" />;
    }
  };

  const explanation = selectedItem ? (NODE_EXPLANATIONS[selectedItem.type] || NODE_EXPLANATIONS.note) : null;
  const runId = selectedItem
    ? selectedItem.metadata?.run_id || selectedItem.id.replace('node-exp-', 'exp-').replace('node-result-', 'exp-')
    : '';

  return (
    <aside
      aria-label="Node inspector"
      style={{ width: `${panelWidth}px` }}
      className="absolute inset-y-0 right-0 max-w-full shrink-0 bg-white border-l border-slate-200 flex flex-col h-full shadow-xl z-30 lg:relative lg:shadow-none"
    >
      {/* Left-edge resize handle */}
      <div
        onMouseDown={handleResizeStart}
        title="Drag to resize panel"
        className="hidden lg:block absolute left-0 top-0 bottom-0 w-1.5 cursor-col-resize hover:bg-teal-400/40 active:bg-teal-500/50 transition-colors z-40"
      />

      {/* Header */}
      <div className="p-4 border-b border-slate-100 flex items-center justify-between">
        <div className="flex items-center gap-2 min-w-0">
          <div className="h-7 w-7 rounded-lg bg-teal-50 border border-teal-200/60 flex items-center justify-center shrink-0">
            {selectedItem ? getTypeIcon(selectedItem.type) : <Info className="h-3.5 w-3.5 text-teal-600" />}
          </div>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-800 truncate">
              {selectedItem
                ? ((selectedItem.type === 'paper' || selectedItem.type === 'webpage') && selectedItem.metadata?.document_category
                    ? String(selectedItem.metadata.document_category).replace(/_/g, ' ').toUpperCase()
                    : selectedItem.type.replace(/_/g, ' ').toUpperCase())
                : 'RESEARCH INSPECTOR'}
            </div>
            <div className="text-[10px] text-slate-400 capitalize">
              {selectedItem ? selectedItem.status : 'Select a node to inspect'}
            </div>
          </div>
        </div>

        <button
          onClick={() => setInspectorOpen(false)}
          className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100 transition-colors"
          title="Close Inspector"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {selectedItem ? (
        <>
          {/* 4 Redesign Tabs: Overview | Evidence | Notes | Details */}
          <div className="px-4 pt-2 border-b border-slate-100 flex items-center gap-4 text-xs font-medium">
            {(['overview', 'evidence', 'notes', 'details'] as const).map((tab) => (
              <button
                key={tab}
                onClick={() => setActiveTab(tab)}
                className={`pb-2.5 border-b-2 transition-colors capitalize cursor-pointer ${
                  activeTab === tab
                    ? 'border-teal-600 text-teal-700 font-semibold'
                    : 'border-transparent text-slate-500 hover:text-slate-700'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {activeTab === 'overview' && (
              <div className="space-y-4">
                <div>
                  <h4 className="text-sm font-semibold text-slate-900 leading-snug">{selectedItem.title}</h4>
                  {selectedItem.description && (
                    <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">{selectedItem.description}</p>
                  )}
                </div>

                {/* What this item is & Why it matters */}
                {explanation && (
                  <div className="p-3 rounded-xl bg-slate-50/90 border border-slate-200/80 space-y-1.5 text-xs">
                    <div>
                      <span className="font-semibold text-slate-700">What this is: </span>
                      <span className="text-slate-600">
                        {(selectedItem.type === 'paper' || selectedItem.type === 'webpage') && docCategory === 'business_document'
                          ? 'Business or administrative reference document.'
                          : explanation.what}
                      </span>
                    </div>
                    <div>
                      <span className="font-semibold text-slate-700">Why it matters: </span>
                      <span className="text-slate-600">
                        {(selectedItem.type === 'paper' || selectedItem.type === 'webpage') && docCategory === 'business_document'
                          ? 'Captures organizational context, facts, and entities without generating unrelated scientific hypotheses.'
                          : explanation.why}
                      </span>
                    </div>
                  </div>
                )}

                {/* Document classification for papers/documents */}
                {(selectedItem.type === 'paper' || selectedItem.type === 'webpage') && (
                  <div className="p-3 rounded-xl border border-slate-200/80 bg-white space-y-1.5">
                    <label className="block text-[10px] font-semibold text-slate-500 uppercase tracking-wider">
                      Document Classification
                    </label>
                    <select
                      value={docCategory}
                      onChange={async (e) => {
                        const nextCat = e.target.value;
                        setDocCategory(nextCat);
                        if (!activeWorkspaceId || !selectedItem) return;
                        try {
                          const updated = await apiClient.updateNode(activeWorkspaceId, selectedItem.id, {
                            node_metadata: {
                              ...(selectedItem.metadata || {}),
                              document_category: nextCat,
                            },
                          });
                          setSelectedItem({
                            ...selectedItem,
                            metadata: updated.node_metadata || { ...(selectedItem.metadata || {}), document_category: nextCat },
                          });
                          triggerGraphRefresh();
                        } catch (err) {
                          console.error('Failed to persist document classification:', err);
                        }
                      }}
                      className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-800 bg-slate-50/60 focus:border-teal-500 focus:outline-hidden"
                    >
                      {DOC_CATEGORIES.map((c) => (
                        <option key={c.value} value={c.value}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Contextual Research Actions */}
                <div className="space-y-1.5">
                  <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                    Next Actions
                  </div>
                  <div className="space-y-1.5">
                    {(selectedItem.type === 'paper' || selectedItem.type === 'webpage') && (
                      <>
                        {selectedItem.metadata?.analysis ? (
                          <>
                            {selectedItem.metadata?.facts_extracted ? (
                              <Button
                                variant="primary"
                                size="xs"
                                className="w-full justify-start"
                                icon={<Layers className="h-3.5 w-3.5" />}
                                onClick={() => setOrganizationDialogOpen(true)}
                              >
                                Explore Extracted Information
                              </Button>
                            ) : (
                              <Button
                                variant="primary"
                                size="xs"
                                className="w-full justify-start"
                                icon={<Layers className="h-3.5 w-3.5" />}
                                loading={extractingFacts}
                                disabled={extractingFacts}
                                onClick={async () => {
                                  if (!activeWorkspaceId) return;
                                  setExtractingFacts(true);
                                  try {
                                    const res = await apiClient.extractFacts<{ proposed_facts: any[] }>(activeWorkspaceId, selectedItem.id, false);
                                    const facts = res.proposed_facts || [];
                                    setFactPreview(facts);
                                    const initSel: Record<string, boolean> = {};
                                    facts.forEach((f) => { if (!f.already_exists) initSel[f.id] = true; });
                                    setSelectedFactIds(initSel);
                                  } finally {
                                    setExtractingFacts(false);
                                  }
                                }}
                              >
                                {docCategory === 'research_paper' || docCategory === 'technical_report'
                                  ? 'Extract Scientific Evidence to Canvas'
                                  : 'Extract Key Facts to Canvas'}
                              </Button>
                            )}
                            {factPreview && (
                              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-[11px]">
                                <div className="font-semibold text-slate-800">
                                  Extracted information preview ({Object.values(selectedFactIds).filter(Boolean).length} selected)
                                </div>
                                {factPreview.length === 0 ? (
                                  <div className="text-slate-500">No additional distinct facts found.</div>
                                ) : (
                                  <div className="space-y-1.5 max-h-48 overflow-y-auto">
                                    {factPreview.map((f) => (
                                      <label key={f.id} className="flex items-start gap-2 p-1.5 rounded bg-white border border-slate-100 cursor-pointer">
                                        <input
                                          type="checkbox"
                                          disabled={f.already_exists}
                                          checked={Boolean(selectedFactIds[f.id])}
                                          onChange={(e) => setSelectedFactIds({ ...selectedFactIds, [f.id]: e.target.checked })}
                                          className="mt-0.5"
                                        />
                                        <div className="min-w-0">
                                          <div className="font-medium text-slate-800">{f.title}</div>
                                          <div className="text-slate-500 line-clamp-2">{f.content}</div>
                                          {f.already_exists && <span className="text-[10px] text-teal-700 font-mono">Already on canvas</span>}
                                        </div>
                                      </label>
                                    ))}
                                  </div>
                                )}
                                <div className="flex gap-1.5 pt-1">
                                  <Button
                                    variant="primary"
                                    size="xs"
                                    disabled={Object.values(selectedFactIds).filter(Boolean).length === 0 || extractingFacts}
                                    loading={extractingFacts}
                                    onClick={async () => {
                                      if (!activeWorkspaceId) return;
                                      setExtractingFacts(true);
                                      try {
                                        const chosen = factPreview.filter((f) => selectedFactIds[f.id]);
                                        await apiClient.extractFacts(activeWorkspaceId, selectedItem.id, true, chosen);
                                        setFactPreview(null);
                                        setSelectedItem({
                                          ...selectedItem,
                                          metadata: { ...(selectedItem.metadata || {}), facts_extracted: true },
                                        });
                                        triggerGraphRefresh();
                                      } finally {
                                        setExtractingFacts(false);
                                      }
                                    }}
                                  >
                                    Add {Object.values(selectedFactIds).filter(Boolean).length} selected to canvas
                                  </Button>
                                  <Button variant="ghost" size="xs" onClick={() => setFactPreview(null)}>
                                    Cancel
                                  </Button>
                                </div>
                              </div>
                            )}
                            <Button
                              variant="outline"
                              size="xs"
                              className="w-full justify-start"
                              icon={<Sparkles className="h-3.5 w-3.5 text-teal-600" />}
                              loading={analyzing}
                              disabled={analyzing}
                              onClick={handleAnalyzeDocument}
                            >
                              {analyzing ? 'Reanalyzing...' : 'Reanalyze document'}
                            </Button>
                          </>
                        ) : (
                          <Button
                            variant="primary"
                            size="xs"
                            className="w-full justify-start"
                            icon={<Sparkles className="h-3.5 w-3.5" />}
                            loading={analyzing}
                            disabled={analyzing}
                            onClick={handleAnalyzeDocument}
                          >
                            {analyzing ? 'Analyzing document...' : 'Analyze document with AI'}
                          </Button>
                        )}
                        {analysisError && (
                          <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-[11px] text-rose-700 space-y-1.5">
                            <div>{analysisError}</div>
                            <button
                              type="button"
                              onClick={handleAnalyzeDocument}
                              className="font-semibold underline cursor-pointer"
                            >
                              Retry analysis
                            </button>
                          </div>
                        )}
                        {selectedItem.metadata?.analysis && (
                          <div className="p-3 rounded-xl bg-teal-50/50 border border-teal-200/80 space-y-2 text-[11px]">
                            <div className="font-semibold text-teal-900">AI Analysis Result</div>
                            {selectedItem.metadata.analysis.summary && (
                              <p className="text-slate-700 leading-relaxed">{selectedItem.metadata.analysis.summary}</p>
                            )}
                            {Array.isArray(selectedItem.metadata.analysis.key_information) && selectedItem.metadata.analysis.key_information.length > 0 && (
                              <div>
                                <div className="font-semibold text-slate-700 mb-0.5">Key Information</div>
                                <ul className="list-disc pl-4 space-y-0.5 text-slate-600">
                                  {selectedItem.metadata.analysis.key_information.slice(0, 3).map((k: string, idx: number) => (
                                    <li key={idx}>{k}</li>
                                  ))}
                                </ul>
                              </div>
                            )}
                            {Array.isArray(selectedItem.metadata.analysis.suggested_tags) && selectedItem.metadata.analysis.suggested_tags.length > 0 && (
                              <div className="flex flex-wrap gap-1 pt-0.5">
                                {selectedItem.metadata.analysis.suggested_tags.map((t: string) => (
                                  <span key={t} className="px-1.5 py-0.5 rounded bg-white border border-teal-200 text-teal-800 font-mono text-[10px]">
                                    #{t}
                                  </span>
                                ))}
                              </div>
                            )}
                            {selectedItem.metadata.analysis.relevance_to_objective && (
                              <div className="text-slate-600 italic">
                                {selectedItem.metadata.analysis.relevance_to_objective}
                              </div>
                            )}
                          </div>
                        )}
                        <Button
                          variant="outline"
                          size="xs"
                          className="w-full justify-start"
                          icon={<Layers className="h-3.5 w-3.5 text-teal-600" />}
                          onClick={() => setOrganizationDialogOpen(true)}
                        >
                          Connect to existing research
                        </Button>
                        {selectedItem.subtitle && (
                          <Button
                            variant="outline"
                            size="xs"
                            className="w-full justify-start"
                            icon={<ExternalLink className="h-3.5 w-3.5 text-slate-500" />}
                            onClick={() => window.open(selectedItem.subtitle, '_blank', 'noopener,noreferrer')}
                          >
                            Read original document
                          </Button>
                        )}
                      </>
                    )}

                    {selectedItem.type === 'hypothesis' && (
                      <>
                        <Button
                          variant="primary"
                          size="xs"
                          className="w-full justify-start"
                          icon={<Cpu className="h-3.5 w-3.5" />}
                          onClick={() => setExperimentDialogOpen(true)}
                        >
                          Design experiment
                        </Button>
                        <Button
                          variant="outline"
                          size="xs"
                          className="w-full justify-start"
                          icon={<BookOpen className="h-3.5 w-3.5 text-teal-600" />}
                          onClick={() => openIntelligenceTab('conflicts')}
                        >
                          Find supporting / conflicting evidence
                        </Button>
                      </>
                    )}

                    {(selectedItem.type === 'experiment' || selectedItem.type === 'result') && (
                      <>
                        <Button
                          variant="primary"
                          size="xs"
                          className="w-full justify-start"
                          icon={<Play className="h-3.5 w-3.5" />}
                          onClick={() => {
                            setActiveExperimentRunId(runId);
                            setExperimentDialogOpen(true);
                          }}
                        >
                          Review &amp; Run Experiment
                        </Button>
                        {(selectedItem.status === 'completed' || selectedItem.type === 'result') && (
                          <Button
                            variant="outline"
                            size="xs"
                            className="w-full justify-start"
                            icon={<ShieldCheck className="h-3.5 w-3.5 text-teal-600" />}
                            onClick={() => openPassport(runId)}
                          >
                            View Experiment Passport
                          </Button>
                        )}
                      </>
                    )}

                    {selectedItem.type === 'failure' && (
                      <Button
                        variant="primary"
                        size="xs"
                        className="w-full justify-start"
                        icon={<BrainCircuit className="h-3.5 w-3.5" />}
                        onClick={() => openIntelligenceTab('memories')}
                      >
                        Suggest fix from Research Memory
                      </Button>
                    )}

                    {selectedItem.status === 'proposed' && activeWorkspaceId && (
                      <div className="flex gap-1.5 pt-1">
                        <Button
                          variant="primary"
                          size="xs"
                          className="flex-1"
                          icon={<Check className="h-3 w-3" />}
                          onClick={async () => {
                            const taskId = selectedItem.metadata?.task_id || selectedItem.id.replace('proposal-', '');
                            await apiClient.approveAgentTask(activeWorkspaceId, taskId);
                            setSelectedItem(null);
                            triggerGraphRefresh();
                          }}
                        >
                          Approve
                        </Button>
                        <Button
                          variant="outline"
                          size="xs"
                          className="flex-1 text-rose-700 border-rose-200"
                          icon={<X className="h-3 w-3" />}
                          onClick={async () => {
                            const taskId = selectedItem.metadata?.task_id || selectedItem.id.replace('proposal-', '');
                            await apiClient.rejectAgentTask(activeWorkspaceId, taskId);
                            setSelectedItem(null);
                            triggerGraphRefresh();
                          }}
                        >
                          Reject
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'evidence' && (
              <div className="space-y-3 text-xs">
                <div className="p-3 rounded-xl border border-slate-200/80 bg-slate-50/70">
                  <div className="font-semibold text-slate-800">Source &amp; Lineage</div>
                  <div className="mt-1 text-slate-600 font-mono text-[11px] break-all">
                    {selectedItem.subtitle || 'Local workspace entity'}
                  </div>
                </div>
                <div className="p-3 rounded-xl border border-slate-200/80 bg-white">
                  <div className="font-semibold text-slate-800">Provenance</div>
                  <p className="mt-1 text-[11px] text-slate-500 leading-relaxed">
                    Persisted in local SQLite (`canvas_nodes` &amp; `canvas_edges`). Paper-reported claims are kept distinct from locally measured CPU results.
                  </p>
                </div>
              </div>
            )}

            {activeTab === 'notes' && (
              <div className="space-y-3 text-xs">
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-1">
                    Personal Research Notes
                  </label>
                  <textarea
                    rows={5}
                    value={personalNote}
                    onChange={(e) => setPersonalNote(e.target.value)}
                    placeholder="Add observations, page references, or follow-up questions..."
                    className="w-full rounded-xl border border-slate-200 p-2.5 text-xs text-slate-800 focus:border-teal-500 focus:outline-hidden resize-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-1">
                    <Tag className="inline h-3 w-3 mr-1" />
                    Tags (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={tagsInput}
                    onChange={(e) => setTagsInput(e.target.value)}
                    placeholder="e.g., forecasting, baseline, verified"
                    className="w-full rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs text-slate-800 focus:border-teal-500 focus:outline-hidden"
                  />
                </div>
                <Button variant="primary" size="xs" icon={<Save className="h-3 w-3" />} loading={saving} onClick={handleSaveNotes}>
                  Save Notes &amp; Tags
                </Button>
              </div>
            )}

            {activeTab === 'details' && (
              <div className="space-y-4 text-xs">
                {isEditing ? (
                  <div className="space-y-2.5">
                    <input
                      type="text"
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 p-2 text-xs font-semibold"
                    />
                    <textarea
                      rows={3}
                      value={editDescription}
                      onChange={(e) => setEditDescription(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 p-2 text-xs resize-none"
                    />
                    <div className="flex gap-1.5">
                      <Button variant="primary" size="xs" loading={saving} onClick={handleSaveEdit}>
                        Save
                      </Button>
                      <Button variant="ghost" size="xs" onClick={() => setIsEditing(false)}>
                        Cancel
                      </Button>
                    </div>
                  </div>
                ) : (
                  <Button variant="outline" size="xs" icon={<Edit2 className="h-3 w-3" />} onClick={() => setIsEditing(true)}>
                    Edit Raw Title &amp; Summary
                  </Button>
                )}

                <div className="border-t border-slate-100 pt-3">
                  <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider mb-2">
                    Raw Metadata
                  </div>
                  <table className="w-full text-left text-xs">
                    <tbody className="divide-y divide-slate-100">
                      {Object.entries(selectedItem.metadata || {}).map(([key, val]) => (
                        <tr key={key}>
                          <td className="py-1.5 text-slate-400 font-medium text-[11px]">{key}</td>
                          <td className="py-1.5 text-slate-800 font-mono text-[11px] text-right break-all">
                            {typeof val === 'object' ? JSON.stringify(val) : String(val)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          {/* Footer Actions */}
          <div className="p-3 border-t border-slate-100 bg-slate-50/50 flex items-center justify-between gap-2">
            <Button
              variant="outline"
              size="xs"
              icon={copied ? <Check className="h-3 w-3 text-teal-600" /> : <Copy className="h-3 w-3" />}
              onClick={handleCopy}
            >
              {copied ? 'Copied' : 'Copy JSON'}
            </Button>
            <Button variant="ghost" size="xs" onClick={() => setSelectedItem(null)}>
              Clear Selection
            </Button>
          </div>
        </>
      ) : (
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <div className="p-3.5 rounded-xl bg-teal-50/60 border border-teal-200/70 space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-teal-900">
              <Sparkles className="h-3.5 w-3.5 text-teal-600" />
              <span>Research Copilot</span>
            </div>
            <p className="text-[11px] text-teal-800 leading-relaxed">
              {workflow?.objective || 'Set a research objective to guide your workflow.'}
            </p>
          </div>

          {workflow?.next_action && (
            <div className="p-3.5 rounded-xl bg-white border border-slate-200/90 space-y-2.5">
              <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                Recommended Next Action
              </div>
              <div className="text-xs font-semibold text-slate-900">{workflow.next_action.label}</div>
              <p className="text-[11px] text-slate-500 leading-relaxed">{workflow.next_action.reason}</p>
              <Button
                variant="primary"
                size="xs"
                className="w-full"
                onClick={async () => {
                  const k = workflow.next_action.key;
                  if (k === 'import_document') useWorkspaceStore.getState().setPaperIngestDialogOpen(true);
                  else if (k === 'analyze_document' && workflow.next_action.target_id && activeWorkspaceId) {
                    await apiClient.analyzeDocumentNode(activeWorkspaceId, workflow.next_action.target_id);
                    triggerGraphRefresh();
                    apiClient.getWorkflow(activeWorkspaceId).then(setWorkflow).catch(() => {});
                  } else if (k === 'review_and_run' || k === 'design_experiment') {
                    if (workflow.next_action.target_id) setActiveExperimentRunId(workflow.next_action.target_id);
                    setExperimentDialogOpen(true);
                  } else if (k === 'understand_results' && workflow.next_action.target_id) {
                    openPassport(workflow.next_action.target_id);
                  } else if (k === 'investigate_failure') {
                    openIntelligenceTab('memories');
                  }
                }}
              >
                {workflow.next_action.label}
              </Button>
            </div>
          )}

          {workflow?.accomplished?.length > 0 && (
            <div className="space-y-1.5 text-xs">
              <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">Accomplished</div>
              <ul className="space-y-1 text-[11px] text-slate-600 list-disc pl-4">
                {workflow.accomplished.map((item: string, idx: number) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
          )}

          {workflow?.missing?.length > 0 && (
            <div className="space-y-1.5 text-xs">
              <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">Missing</div>
              <ul className="space-y-1 text-[11px] text-slate-500 list-disc pl-4">
                {workflow.missing.map((item: string, idx: number) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </aside>
  );
};
