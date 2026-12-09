import React, { useCallback, useEffect, useState } from 'react';
import {
  Sparkles,
  Send,
  HelpCircle,
  Lightbulb,
  Check,
  X,
  AlertCircle,
  BrainCircuit,
  Clock,
  FileText,
  ArrowRight,
  LoaderCircle,
} from 'lucide-react';
import { apiClient } from '../../api/client';
import { useWorkspaceStore } from '../../store/workspaceStore';
import {
  CopilotChatResponse,
  CopilotContextResponse,
  HypothesisProposal,
  ResearchGapProposal,
} from '../../types/api';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';

export const ResearchCopilotPanel: React.FC = () => {
  const {
    activeWorkspaceId,
    selectedItem,
    graphRefreshTrigger,
    triggerGraphRefresh,
    setPaperIngestDialogOpen,
    setExperimentDialogOpen,
    setActiveExperimentRunId,
    setOrganizationDialogOpen,
    setTimelineExpanded,
    setDocumentReaderNodeId,
    openPassport,
    openIntelligenceTab,
    setSelectedItem,
    setFocusedNodeId,
    addTimelineEvent,
  } = useWorkspaceStore();

  const [context, setContext] = useState<CopilotContextResponse | null>(null);
  const [loadingCtx, setLoadingCtx] = useState(false);

  // Gap identification state
  const [gapProposals, setGapProposals] = useState<ResearchGapProposal[]>([]);
  const [loadingGaps, setLoadingGaps] = useState(false);
  const [gapMessage, setGapMessage] = useState<string | null>(null);
  const [approvingGapId, setApprovingGapId] = useState<string | null>(null);

  // Hypothesis generation state
  const [hypoProposals, setHypoProposals] = useState<HypothesisProposal[]>([]);
  const [loadingHypos, setLoadingHypos] = useState(false);
  const [hypoMessage, setHypoMessage] = useState<string | null>(null);
  const [approvingHypoId, setApprovingHypoId] = useState<string | null>(null);

  // Copilot chat state
  const [chatInput, setChatInput] = useState('');
  const [asking, setAsking] = useState(false);
  const [chatResponse, setChatResponse] = useState<CopilotChatResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadContext = useCallback(async () => {
    if (!activeWorkspaceId) return;
    setLoadingCtx(true);
    try {
      const data = await apiClient.getCopilotContext(activeWorkspaceId, selectedItem?.id || null);
      setContext(data);
    } catch {
      // keep previous context if transient error
    } finally {
      setLoadingCtx(false);
    }
  }, [activeWorkspaceId, selectedItem?.id, graphRefreshTrigger]);

  useEffect(() => {
    loadContext();
  }, [loadContext]);

  const handleFindGaps = async () => {
    if (!activeWorkspaceId || loadingGaps) return;
    setLoadingGaps(true);
    setError(null);
    setGapMessage(null);
    try {
      const res = await apiClient.identifyResearchGaps(activeWorkspaceId);
      setGapProposals(res.proposals || []);
      if (res.message) setGapMessage(res.message);
      else if (!res.proposals?.length) setGapMessage('No new unresolved gaps detected beyond existing questions.');
    } catch (err: any) {
      setError(err?.message || 'Failed to identify research gaps.');
    } finally {
      setLoadingGaps(false);
    }
  };

  const handleApproveGap = async (gap: ResearchGapProposal) => {
    if (!activeWorkspaceId) return;
    setApprovingGapId(gap.id);
    setError(null);
    try {
      const res = await apiClient.approveResearchQuestion(activeWorkspaceId, {
        question: gap.question,
        identified_gap: gap.identified_gap,
        suggested_investigation: gap.suggested_investigation,
        source_ids: gap.source_references.map((s) => s.node_id).filter(Boolean),
      });
      setGapProposals((prev) => prev.filter((g) => g.id !== gap.id));
      triggerGraphRefresh();
      setFocusedNodeId(res.node.id);
      addTimelineEvent({
        agent: 'Research Copilot',
        action: `Approved research question: ${res.node.title.slice(0, 60)}`,
        status: 'completed',
      });
    } catch (err: any) {
      setError(err?.message || 'Failed to approve research question.');
    } finally {
      setApprovingGapId(null);
    }
  };

  const handleProposeHypotheses = async () => {
    if (!activeWorkspaceId || loadingHypos) return;
    setLoadingHypos(true);
    setError(null);
    setHypoMessage(null);
    try {
      const qId = selectedItem?.type === 'question' ? selectedItem.id : null;
      const evIds = selectedItem?.type === 'evidence' ? [selectedItem.id] : [];
      const res = await apiClient.proposeHypotheses(activeWorkspaceId, {
        question_id: qId,
        evidence_ids: evIds,
      });
      setHypoProposals(res.proposals || []);
      if (res.message) setHypoMessage(res.message);
    } catch (err: any) {
      setError(err?.message || 'Failed to propose hypotheses.');
    } finally {
      setLoadingHypos(false);
    }
  };

  const handleApproveHypothesis = async (h: HypothesisProposal) => {
    if (!activeWorkspaceId) return;
    setApprovingHypoId(h.id);
    setError(null);
    try {
      const res = await apiClient.approveHypothesis(activeWorkspaceId, {
        title: h.title,
        statement: h.statement,
        independent_variable: h.independent_variable,
        dependent_variable: h.dependent_variable,
        controlled_conditions: h.controlled_conditions,
        validation_method: h.validation_method,
        rationale: h.rationale,
        question_id: h.question_id,
        evidence_ids: h.evidence_ids,
      });
      setHypoProposals((prev) => prev.filter((item) => item.id !== h.id));
      triggerGraphRefresh();
      setFocusedNodeId(res.node.id);
      setSelectedItem({
        id: res.node.id,
        type: res.node.node_type,
        title: res.node.title,
        subtitle: res.node.source,
        status: res.node.status,
        metadata: res.node.node_metadata || {},
        tags: [],
        description: res.node.summary,
      });
      addTimelineEvent({
        agent: 'Research Copilot',
        action: `Approved testable hypothesis: ${res.node.title.slice(0, 60)}`,
        status: 'completed',
      });
    } catch (err: any) {
      setError(err?.message || 'Failed to approve hypothesis.');
    } finally {
      setApprovingHypoId(null);
    }
  };

  const executeCopilotAction = async (key: string, targetId?: string | null) => {
    if (!activeWorkspaceId) return;
    if (key === 'import_document') setPaperIngestDialogOpen(true);
    else if (key === 'analyze_document' && targetId) {
      await apiClient.analyzeDocumentNode(activeWorkspaceId, targetId);
      triggerGraphRefresh();
      loadContext();
    } else if (key === 'identify_gaps') {
      await handleFindGaps();
    } else if (key === 'generate_hypothesis') {
      await handleProposeHypotheses();
    } else if (key === 'design_experiment' || key === 'review_and_run' || key === 'open_experiments') {
      if (targetId && key === 'review_and_run') setActiveExperimentRunId(targetId);
      setExperimentDialogOpen(true);
    } else if (key === 'understand_results' && targetId) {
      openPassport(targetId);
    } else if (key === 'investigate_failure' || key === 'open_memories') {
      openIntelligenceTab('memories');
    } else if (key === 'open_conflicts') {
      openIntelligenceTab('conflicts');
    } else if (key === 'keep_as_reference' && targetId) {
      setDocumentReaderNodeId(targetId);
    }
  };

  const handleChatSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspaceId || !chatInput.trim() || asking) return;
    setAsking(true);
    setError(null);
    try {
      const res = await apiClient.copilotChat(activeWorkspaceId, chatInput.trim(), selectedItem?.id || null);
      setChatResponse(res);
      setContext(res.context);
      setChatInput('');
    } catch (err: any) {
      setError(err?.message || 'Copilot request failed.');
    } finally {
      setAsking(false);
    }
  };

  const workflow = context?.workflow;
  const nextAction = workflow?.next_action;
  const pending = context?.pending_approvals;

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      <div className="flex-1 overflow-y-auto p-4 space-y-3.5 text-xs">
        {/* Objective & Selected Context */}
        <div className="p-3.5 rounded-xl bg-teal-50/60 border border-teal-200/70 space-y-1.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 font-semibold text-teal-900">
              <Sparkles className="h-3.5 w-3.5 text-teal-600" />
              <span>Research Copilot</span>
            </div>
            {loadingCtx && <LoaderCircle className="h-3 w-3 animate-spin text-teal-600" />}
          </div>
          <p className="text-[11px] text-teal-800 leading-relaxed">
            {context?.objective || 'Set a research objective to guide literature analysis, hypotheses, and experiments.'}
          </p>
          {context?.selected_node && (
            <div className="pt-1.5 border-t border-teal-200/60 text-[11px] text-teal-900">
              <span className="font-semibold uppercase text-[10px]">Focused: </span>
              <span>[{context.selected_node.node_type}] {context.selected_node.title}</span>
            </div>
          )}
        </div>

        {error && (
          <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-[11px] text-rose-700 flex items-center gap-1.5">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Recommended Next Step */}
        {nextAction && (
          <div className="p-3 rounded-xl bg-white border border-slate-200/90 space-y-2">
            <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
              Recommended Next Step
            </div>
            <div className="font-semibold text-slate-900">{nextAction.label}</div>
            <p className="text-[11px] text-slate-500 leading-relaxed">{nextAction.reason}</p>
            <Button
              variant="primary"
              size="xs"
              className="w-full"
              icon={<ArrowRight className="h-3 w-3" />}
              iconPosition="right"
              onClick={() => executeCopilotAction(nextAction.key, nextAction.target_id)}
            >
              {nextAction.label}
            </Button>
          </div>
        )}

        {/* Pending Approvals Summary */}
        {pending && pending.total > 0 && (
          <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200/90 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold text-amber-900 uppercase tracking-wider flex items-center gap-1">
                <Clock className="h-3 w-3" /> Pending Approvals ({pending.total})
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {pending.agent_tasks.length > 0 && (
                <Button variant="outline" size="xs" onClick={() => setTimelineExpanded(true)}>
                  {pending.agent_tasks.length} Agent task(s)
                </Button>
              )}
              {pending.experiments.length > 0 && (
                <Button
                  variant="outline"
                  size="xs"
                  onClick={() => {
                    setActiveExperimentRunId(pending.experiments[0].id);
                    setExperimentDialogOpen(true);
                  }}
                >
                  {pending.experiments.length} Experiment(s)
                </Button>
              )}
              {pending.organization.length > 0 && (
                <Button variant="outline" size="xs" onClick={() => setOrganizationDialogOpen(true)}>
                  {pending.organization.length} Org suggestion(s)
                </Button>
              )}
            </div>
          </div>
        )}

        {/* Research Reasoning Triggers (Features 16 & 17) */}
        <div className="grid grid-cols-2 gap-2">
          <Button
            variant="outline"
            size="xs"
            icon={<HelpCircle className="h-3.5 w-3.5 text-sky-600" />}
            loading={loadingGaps}
            onClick={handleFindGaps}
          >
            Identify Gaps
          </Button>
          <Button
            variant="outline"
            size="xs"
            icon={<Lightbulb className="h-3.5 w-3.5 text-amber-600" />}
            loading={loadingHypos}
            onClick={handleProposeHypotheses}
          >
            Propose Hypothesis
          </Button>
        </div>

        {/* Proposed Research Questions / Gaps (Feature 16) */}
        {(gapMessage || gapProposals.length > 0) && (
          <div className="space-y-2">
            <div className="text-[10px] font-semibold text-sky-800 uppercase tracking-wider">
              Proposed Research Questions
            </div>
            {gapMessage && <p className="text-[11px] text-slate-500">{gapMessage}</p>}
            {gapProposals.map((gap, idx) => (
              <div key={gap.id} className="p-3 rounded-xl bg-sky-50/50 border border-sky-200 space-y-2">
                <input
                  type="text"
                  value={gap.question}
                  onChange={(e) => {
                    const next = [...gapProposals];
                    next[idx] = { ...gap, question: e.target.value };
                    setGapProposals(next);
                  }}
                  className="w-full font-semibold text-slate-900 bg-white border border-sky-200 rounded-lg px-2 py-1 text-[11px]"
                />
                <p className="text-[11px] text-slate-600">
                  <strong>Gap:</strong> {gap.identified_gap}
                </p>
                <p className="text-[11px] text-slate-600">
                  <strong>Investigation:</strong> {gap.suggested_investigation}
                </p>
                <p className="text-[10px] text-slate-400 italic">{gap.caveat}</p>
                <div className="flex items-center gap-1.5 pt-1">
                  <Button
                    variant="primary"
                    size="xs"
                    icon={<Check className="h-3 w-3" />}
                    loading={approvingGapId === gap.id}
                    onClick={() => handleApproveGap(gap)}
                  >
                    Approve Question
                  </Button>
                  <Button
                    variant="ghost"
                    size="xs"
                    icon={<X className="h-3 w-3" />}
                    onClick={() => setGapProposals((prev) => prev.filter((g) => g.id !== gap.id))}
                  >
                    Dismiss
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Proposed Testable Hypotheses (Feature 17) */}
        {(hypoMessage || hypoProposals.length > 0) && (
          <div className="space-y-2">
            <div className="text-[10px] font-semibold text-amber-800 uppercase tracking-wider">
              Proposed Testable Hypotheses
            </div>
            {hypoMessage && <p className="text-[11px] text-slate-500">{hypoMessage}</p>}
            {hypoProposals.map((hyp, idx) => (
              <div key={hyp.id} className="p-3 rounded-xl bg-amber-50/50 border border-amber-200 space-y-2">
                <Badge variant="amber" size="sm" className="text-[10px]">
                  Testable Prediction (Unverified)
                </Badge>
                <textarea
                  rows={2}
                  value={hyp.statement}
                  onChange={(e) => {
                    const next = [...hypoProposals];
                    next[idx] = { ...hyp, statement: e.target.value };
                    setHypoProposals(next);
                  }}
                  className="w-full font-medium text-slate-900 bg-white border border-amber-200 rounded-lg p-2 text-[11px] resize-none"
                />
                <div className="space-y-1 text-[11px] text-slate-700">
                  <div><strong>Independent:</strong> {hyp.independent_variable}</div>
                  <div><strong>Dependent:</strong> {hyp.dependent_variable}</div>
                  <div><strong>Controlled:</strong> {hyp.controlled_conditions}</div>
                  <div><strong>Validation:</strong> {hyp.validation_method}</div>
                </div>
                <div className="flex items-center gap-1.5 pt-1">
                  <Button
                    variant="primary"
                    size="xs"
                    icon={<Check className="h-3 w-3" />}
                    loading={approvingHypoId === hyp.id}
                    onClick={() => handleApproveHypothesis(hyp)}
                  >
                    Approve Hypothesis
                  </Button>
                  <Button
                    variant="ghost"
                    size="xs"
                    icon={<X className="h-3 w-3" />}
                    onClick={() => setHypoProposals((prev) => prev.filter((h) => h.id !== hyp.id))}
                  >
                    Dismiss
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Copilot Chat Output */}
        {chatResponse && (
          <div className="p-3 rounded-xl bg-white border border-teal-200 space-y-2.5">
            <div className="flex items-center justify-between text-[10px] text-slate-400">
              <span className="font-semibold text-teal-700 uppercase">Copilot Response</span>
              <span className="font-mono">{chatResponse.analysis_mode}</span>
            </div>
            <p className="text-[11px] text-slate-800 leading-relaxed whitespace-pre-wrap">
              {chatResponse.reply}
            </p>
            {chatResponse.grounded_sources.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {chatResponse.grounded_sources.slice(0, 4).map((src) => (
                  <button
                    key={src.id}
                    type="button"
                    onClick={() => setFocusedNodeId(src.id)}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 hover:bg-teal-50 text-[10px] text-slate-700 font-mono cursor-pointer"
                  >
                    <FileText className="h-2.5 w-2.5 text-teal-600" />
                    <span className="truncate max-w-[140px]">{src.title}</span>
                  </button>
                ))}
              </div>
            )}
            {chatResponse.proposed_actions.length > 0 && (
              <div className="pt-1.5 border-t border-slate-100 flex flex-wrap gap-1.5">
                {chatResponse.proposed_actions.map((act) => (
                  <Button
                    key={act.key}
                    variant="outline"
                    size="xs"
                    onClick={() => executeCopilotAction(act.key, act.target_id)}
                  >
                    {act.label}
                  </Button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Relevant Research Memory */}
        {context && context.relevant_memories.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1">
              <BrainCircuit className="h-3 w-3" /> Recent Research Memory
            </div>
            {context.relevant_memories.slice(0, 3).map((mem) => (
              <div key={mem.id} className="p-2 rounded-lg bg-slate-50 border border-slate-200/70 text-[11px]">
                <div className="font-medium text-slate-800 flex items-center justify-between">
                  <span className="truncate">{mem.experiment_name}</span>
                  <span className={`text-[10px] font-mono ${mem.outcome === 'success' ? 'text-emerald-700' : 'text-rose-700'}`}>
                    {mem.outcome}
                  </span>
                </div>
                {mem.summary && <p className="text-slate-500 line-clamp-2 mt-0.5">{mem.summary}</p>}
              </div>
            ))}
          </div>
        )}

        {/* Accomplished / Missing */}
        {workflow?.accomplished?.length > 0 && (
          <div className="space-y-1 text-[11px]">
            <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">Accomplished</div>
            <ul className="space-y-0.5 text-slate-600 list-disc pl-4">
              {workflow.accomplished.map((item: string, idx: number) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* Persistent Copilot Chat Input */}
      <form onSubmit={handleChatSubmit} className="p-3 border-t border-slate-200 bg-white flex items-center gap-1.5">
        <input
          type="text"
          value={chatInput}
          onChange={(e) => setChatInput(e.target.value)}
          placeholder="Ask Copilot about your research..."
          className="flex-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs text-slate-800 focus:border-teal-500 focus:outline-hidden"
        />
        <Button
          type="submit"
          variant="primary"
          size="xs"
          loading={asking}
          disabled={!chatInput.trim() || asking}
          icon={<Send className="h-3 w-3" />}
          aria-label="Send Copilot message"
        />
      </form>
    </div>
  );
};
