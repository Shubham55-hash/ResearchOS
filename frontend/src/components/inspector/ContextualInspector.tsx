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
import { NodeAnnotations } from './NodeAnnotations';
import { ResearchCopilotPanel } from './ResearchCopilotPanel';
import { ExperimentRunResponse } from '../../types/api';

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
    setDocumentReaderNodeId,
    openPassport,
    openIntelligenceTab,
    triggerGraphRefresh,
  } = useWorkspaceStore();

  const [activeTab, setActiveTab] = useState<'overview' | 'evidence' | 'notes' | 'details' | 'copilot'>('overview');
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
  const [factPreview, setFactPreview] = useState<any[] | null>(null);
  const [selectedFactIds, setSelectedFactIds] = useState<Record<string, boolean>>({});
  const [extractingFacts, setExtractingFacts] = useState(false);
  const [expRunDetail, setExpRunDetail] = useState<ExperimentRunResponse | null>(null);
  const [indepVar, setIndepVar] = useState('');
  const [depVar, setDepVar] = useState('');
  const [ctrlCond, setCtrlCond] = useState('');
  const [valMethod, setValMethod] = useState('');
  const [savingHypo, setSavingHypo] = useState(false);
  const [docPages, setDocPages] = useState<Array<{ page: number; text: string }>>([]);
  const [docQuestion, setDocQuestion] = useState('');
  const [docAnswer, setDocAnswer] = useState<{ supported: boolean; answer: string; citations: Array<{ page: number; excerpt: string }> } | null>(null);
  const [askingDoc, setAskingDoc] = useState(false);
  const [panelWidth, setPanelWidth] = useState<number>(360);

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
      const rawNotes = selectedItem.metadata?.notes;
      setPersonalNote(Array.isArray(rawNotes) ? '' : String(rawNotes || ''));
      const existingTags = Array.isArray(selectedItem.metadata?.tags)
        ? selectedItem.metadata.tags.join(', ')
        : (selectedItem.tags || []).join(', ');
      setTagsInput(existingTags);
      setDocCategory(String(selectedItem.metadata?.document_category || 'research_paper'));
      setIndepVar(String(selectedItem.metadata?.independent_variable || ''));
      setDepVar(String(selectedItem.metadata?.dependent_variable || ''));
      setCtrlCond(String(selectedItem.metadata?.controlled_conditions || ''));
      setValMethod(String(selectedItem.metadata?.validation_method || ''));
      setExpRunDetail(null);
      if ((selectedItem.type === 'experiment' || selectedItem.type === 'result') && activeWorkspaceId) {
        const rid = selectedItem.metadata?.run_id || selectedItem.id.replace('node-exp-', 'exp-').replace('node-result-', 'exp-');
        if (rid && !rid.startsWith('proposal-')) {
          apiClient.getExperiment(activeWorkspaceId, rid).then(setExpRunDetail).catch(() => {});
        }
      }
      setIsEditing(false);
      setAnalysisError(null);
      setFactPreview(null);
      setDocPages([]);
      setDocAnswer(null);
      setDocQuestion('');
      setActiveTab('overview');
    }
  }, [selectedItem, activeWorkspaceId]);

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
      let latestMeta: Record<string, any> = { ...(selectedItem.metadata || {}), tags };
      const updatedNode = await apiClient.updateNode(activeWorkspaceId, selectedItem.id, {
        node_metadata: latestMeta,
      });
      latestMeta = updatedNode.node_metadata || latestMeta;
      if (personalNote.trim()) {
        const annotated = await apiClient.organization<any>(
          activeWorkspaceId,
          `/nodes/${selectedItem.id}/annotations`,
          { kind: 'notes', text: personalNote.trim(), reference: null },
          'POST'
        );
        latestMeta = annotated?.node_metadata || latestMeta;
        setPersonalNote('');
      }
      setSelectedItem({
        ...selectedItem,
        tags,
        metadata: latestMeta,
      });
      triggerGraphRefresh();
    } catch (err) {
      console.error('Failed to save notes:', err);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveHypothesisStructure = async () => {
    if (!selectedItem || !activeWorkspaceId) return;
    setSavingHypo(true);
    try {
      const updated = await apiClient.updateNode(activeWorkspaceId, selectedItem.id, {
        node_metadata: {
          ...(selectedItem.metadata || {}),
          independent_variable: indepVar.trim(),
          dependent_variable: depVar.trim(),
          controlled_conditions: ctrlCond.trim(),
          validation_method: valMethod.trim(),
        },
      });
      setSelectedItem({
        ...selectedItem,
        metadata: updated.node_metadata || selectedItem.metadata,
      });
      triggerGraphRefresh();
    } catch (err) {
      console.error('Failed to save hypothesis variables:', err);
    } finally {
      setSavingHypo(false);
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
                ? ((selectedItem.type === 'paper' || selectedItem.type === 'document' || selectedItem.type === 'webpage') && selectedItem.metadata?.document_category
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
          {/* Tabs: Overview | Evidence | Notes | Details | Copilot */}
          <div className="px-4 pt-2 border-b border-slate-100 flex items-center gap-3 text-xs font-medium overflow-x-auto">
            {(['overview', 'evidence', 'notes', 'details', 'copilot'] as const).map((tab) => (
              <button
                key={tab}
                onClick={() => setActiveTab(tab)}
                className={`pb-2.5 border-b-2 transition-colors capitalize cursor-pointer shrink-0 ${
                  activeTab === tab
                    ? 'border-teal-600 text-teal-700 font-semibold'
                    : 'border-transparent text-slate-500 hover:text-slate-700'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          {activeTab === 'copilot' ? (
            <ResearchCopilotPanel />
          ) : (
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
                {(selectedItem.type === 'paper' || selectedItem.type === 'document' || selectedItem.type === 'webpage') && (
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
                              classification_overridden: true,
                            },
                          });
                          setSelectedItem({
                            ...selectedItem,
                            metadata: updated.node_metadata || { ...(selectedItem.metadata || {}), document_category: nextCat, classification_overridden: true },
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

                {/* Node-Type Specific Structured Details */}
                {selectedItem.type === 'hypothesis' && (
                  <div className="p-3 rounded-xl border border-amber-200/80 bg-amber-50/30 space-y-2 text-xs">
                    <div className="text-[10px] font-semibold text-amber-800 uppercase tracking-wider">
                      Structured Hypothesis Design
                    </div>
                    <input
                      type="text"
                      value={indepVar}
                      onChange={(e) => setIndepVar(e.target.value)}
                      placeholder="Independent variable (e.g. Forecasting algorithm)"
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px]"
                    />
                    <input
                      type="text"
                      value={depVar}
                      onChange={(e) => setDepVar(e.target.value)}
                      placeholder="Dependent variable (e.g. Mean Absolute Error)"
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px]"
                    />
                    <input
                      type="text"
                      value={ctrlCond}
                      onChange={(e) => setCtrlCond(e.target.value)}
                      placeholder="Controlled conditions (e.g. Same dataset & split)"
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px]"
                    />
                    <input
                      type="text"
                      value={valMethod}
                      onChange={(e) => setValMethod(e.target.value)}
                      placeholder="Validation method (e.g. Chronological holdout)"
                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px]"
                    />
                    <Button variant="outline" size="xs" loading={savingHypo} onClick={handleSaveHypothesisStructure}>
                      Save Hypothesis Variables
                    </Button>
                  </div>
                )}

                {(selectedItem.type === 'experiment' || selectedItem.type === 'result') && expRunDetail && (
                  <div className="p-3 rounded-xl border border-emerald-200/80 bg-emerald-50/30 space-y-1.5 text-xs">
                    <div className="text-[10px] font-semibold text-emerald-800 uppercase tracking-wider">
                      Experiment Specification &amp; Metrics
                    </div>
                    <div className="text-[11px] text-slate-700">
                      <strong>Model:</strong> {String(expRunDetail.configuration?.enhanced_model || expRunDetail.configuration?.model_type || expRunDetail.template_type)}
                    </div>
                    <div className="text-[11px] text-slate-700">
                      <strong>Dataset:</strong> {String(expRunDetail.configuration?.dataset_path || 'electricity_demand.csv')}
                    </div>
                    {expRunDetail.metrics && Object.keys(expRunDetail.metrics).length > 0 && (
                      <div className="grid grid-cols-2 gap-1.5 pt-1 text-[11px] font-mono">
                        <div className="bg-white rounded p-1.5 border border-emerald-200/60">
                          MAE: {String(expRunDetail.metrics.enhanced_mae_mw ?? 'N/A')}
                        </div>
                        <div className="bg-white rounded p-1.5 border border-emerald-200/60">
                          R²: {String(expRunDetail.metrics.enhanced_r2 ?? 'N/A')}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {selectedItem.type === 'evidence' && (
                  <div className="p-3 rounded-xl border border-teal-200/80 bg-teal-50/40 space-y-1.5 text-xs">
                    <div className="text-[10px] font-semibold text-teal-800 uppercase tracking-wider">
                      Source Provenance
                    </div>
                    {selectedItem.metadata?.page_reference && (
                      <div className="text-[11px] font-mono text-teal-700">
                        Reference: {String(selectedItem.metadata.page_reference)}
                      </div>
                    )}
                    {selectedItem.metadata?.excerpt && (
                      <blockquote className="text-[11px] text-slate-700 italic border-l-2 border-teal-400 pl-2">
                        &ldquo;{String(selectedItem.metadata.excerpt)}&rdquo;
                      </blockquote>
                    )}
                    {selectedItem.metadata?.source_document_id && (
                      <Button
                        variant="outline"
                        size="xs"
                        icon={<BookOpen className="h-3 w-3 text-teal-600" />}
                        onClick={() => setDocumentReaderNodeId(String(selectedItem.metadata.source_document_id))}
                      >
                        Open Source in Reader
                      </Button>
                    )}
                  </div>
                )}

                {/* Contextual Research Actions */}
                <div className="space-y-1.5">
                  <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                    Next Actions
                  </div>
                  <div className="space-y-1.5">
                    {(selectedItem.type === 'paper' || selectedItem.type === 'document' || selectedItem.type === 'webpage') && (
                      <>
                        <Button
                          variant="outline"
                          size="xs"
                          className="w-full justify-start"
                          icon={<BookOpen className="h-3.5 w-3.5 text-teal-600" />}
                          onClick={() => setDocumentReaderNodeId(selectedItem.id)}
                        >
                          Open Document Reader &amp; Q&amp;A
                        </Button>
                        {selectedItem.metadata?.analysis ? (
                          <>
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
                            {factPreview && (
                              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-[11px]">
                                <div className="font-semibold text-slate-800">
                                  Extracted information preview ({Object.values(selectedFactIds).filter(Boolean).length} selected)
                                </div>
                                {factPreview.length === 0 ? (
                                  <div className="text-slate-500">No additional distinct facts found.</div>
                                ) : (
                                  <div className="space-y-2 max-h-56 overflow-y-auto">
                                    {factPreview.map((f, fIdx) => (
                                      <div key={f.id} className="flex items-start gap-2 p-2 rounded bg-white border border-slate-200">
                                        <input
                                          type="checkbox"
                                          disabled={f.already_exists}
                                          checked={Boolean(selectedFactIds[f.id])}
                                          onChange={(e) => setSelectedFactIds({ ...selectedFactIds, [f.id]: e.target.checked })}
                                          className="mt-1"
                                        />
                                        <div className="min-w-0 flex-1 space-y-1">
                                          <input
                                            type="text"
                                            disabled={f.already_exists}
                                            value={f.title}
                                            onChange={(e) => {
                                              const next = [...factPreview];
                                              next[fIdx] = { ...f, title: e.target.value };
                                              setFactPreview(next);
                                            }}
                                            className="w-full font-medium text-slate-800 border border-slate-200 rounded px-1.5 py-0.5 text-[11px]"
                                          />
                                          <textarea
                                            rows={2}
                                            disabled={f.already_exists}
                                            value={f.content}
                                            onChange={(e) => {
                                              const next = [...factPreview];
                                              next[fIdx] = { ...f, content: e.target.value };
                                              setFactPreview(next);
                                            }}
                                            className="w-full text-slate-600 border border-slate-200 rounded px-1.5 py-0.5 text-[11px] resize-none"
                                          />
                                          <div className="flex items-center justify-between text-[10px] text-slate-400 font-mono">
                                            <span>{f.page_reference}</span>
                                            {f.already_exists && <span className="text-teal-700">Already on canvas</span>}
                                          </div>
                                        </div>
                                      </div>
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
                        {(docCategory === 'research_paper' || docCategory === 'technical_report') && activeWorkspaceId && (
                          <Button
                            variant="outline"
                            size="xs"
                            className="w-full justify-start"
                            icon={<Cpu className="h-3.5 w-3.5 text-indigo-600" />}
                            onClick={async () => {
                              try {
                                const res = await apiClient.proposeReproduction(activeWorkspaceId, {
                                  paper_id: selectedItem.id,
                                });
                                setActiveExperimentRunId(res.run.id);
                                setExperimentDialogOpen(true);
                                triggerGraphRefresh();
                              } catch (err) {
                                console.error('Reproduction proposal failed:', err);
                              }
                            }}
                          >
                            Propose CPU Reproduction Plan
                          </Button>
                        )}
                        {selectedItem.subtitle && /^https?:\/\//i.test(selectedItem.subtitle) && (
                          <Button
                            variant="outline"
                            size="xs"
                            className="w-full justify-start"
                            icon={<ExternalLink className="h-3.5 w-3.5 text-slate-500" />}
                            onClick={() => window.open(selectedItem.subtitle, '_blank', 'noopener,noreferrer')}
                          >
                            Open External Source URL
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
                      <div className="space-y-1.5">
                        {selectedItem.metadata?.run_id && activeWorkspaceId && (
                          <Button
                            variant="primary"
                            size="xs"
                            className="w-full justify-start"
                            icon={<Cpu className="h-3.5 w-3.5" />}
                            onClick={async () => {
                              try {
                                const res = await apiClient.recoverExperiment(
                                  activeWorkspaceId,
                                  String(selectedItem.metadata.run_id),
                                  true
                                );
                                if (res.retry_run_id) setActiveExperimentRunId(res.retry_run_id);
                                setExperimentDialogOpen(true);
                                triggerGraphRefresh();
                              } catch (err) {
                                console.error('Recovery failed:', err);
                              }
                            }}
                          >
                            Create Fix &amp; Retry Experiment
                          </Button>
                        )}
                        <Button
                          variant="outline"
                          size="xs"
                          className="w-full justify-start"
                          icon={<BrainCircuit className="h-3.5 w-3.5" />}
                          onClick={() => openIntelligenceTab('memories')}
                        >
                          Suggest fix from Research Memory
                        </Button>
                      </div>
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

                {(selectedItem.type === 'paper' || selectedItem.type === 'webpage') && activeWorkspaceId && (
                  <div className="p-3 rounded-xl border border-slate-200/90 bg-white space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-800">Document Reader &amp; Q&amp;A</span>
                      <Button
                        variant="outline"
                        size="xs"
                        onClick={async () => {
                          const res = await apiClient.readDocument<{ pages: Array<{ page: number; text: string }> }>(activeWorkspaceId, selectedItem.id);
                          setDocPages(res.pages || []);
                        }}
                      >
                        Load Pages
                      </Button>
                    </div>
                    {docPages.length > 0 && (
                      <div className="max-h-36 overflow-y-auto space-y-2 text-[11px] bg-slate-50 p-2 rounded-lg border border-slate-100">
                        {docPages.map((p) => (
                          <div key={p.page}>
                            <div className="font-semibold text-teal-700">Page {p.page}</div>
                            <p className="text-slate-600 whitespace-pre-wrap">{p.text.slice(0, 500)}{p.text.length > 500 ? '...' : ''}</p>
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={docQuestion}
                        onChange={(e) => setDocQuestion(e.target.value)}
                        placeholder="Ask a question grounded in this document..."
                        className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] focus:border-teal-500 focus:outline-hidden"
                      />
                      <Button
                        variant="primary"
                        size="xs"
                        loading={askingDoc}
                        disabled={!docQuestion.trim() || askingDoc}
                        onClick={async () => {
                          setAskingDoc(true);
                          try {
                            const ans = await apiClient.askDocument<any>(activeWorkspaceId, selectedItem.id, docQuestion.trim());
                            setDocAnswer(ans);
                          } finally {
                            setAskingDoc(false);
                          }
                        }}
                      >
                        Ask
                      </Button>
                    </div>
                    {docAnswer && (
                      <div className={`p-2.5 rounded-lg border text-[11px] space-y-1.5 ${docAnswer.supported ? 'bg-teal-50/50 border-teal-200' : 'bg-amber-50 border-amber-200'}`}>
                        <div className="text-slate-800">{docAnswer.answer}</div>
                        {docAnswer.citations?.map((c, idx) => (
                          <div key={idx} className="text-[10px] font-mono text-teal-700">
                            [Page {c.page}] {c.excerpt.slice(0, 120)}...
                          </div>
                        ))}
                        {docAnswer.supported && (
                          <Button
                            variant="outline"
                            size="xs"
                            onClick={async () => {
                              await apiClient.createNode(activeWorkspaceId, {
                                node_type: 'note',
                                title: `Q&A: ${docQuestion.slice(0, 45)}`,
                                summary: docAnswer.answer,
                                status: 'active',
                                source: selectedItem.title,
                                position_x: 340,
                                position_y: 340,
                              });
                              triggerGraphRefresh();
                            }}
                          >
                            Save answer as Note
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                )}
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
                <NodeAnnotations nodeId={selectedItem.id} />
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
          )}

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
        <ResearchCopilotPanel />
      )}
    </aside>
  );
};
