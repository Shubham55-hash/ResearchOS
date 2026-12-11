import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowRight, BookOpen, CircleHelp, FlaskConical, Network, Plus } from 'lucide-react';
import { apiClient } from '../../api/client';
import { useWorkspaceStore } from '../../store/workspaceStore';
import type { CanvasEdgeResponse, CanvasNodeResponse, ExperimentRunResponse, WorkspaceResponse } from '../../types/api';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { Input } from '../ui/Input';
import { nodeStatusLabel } from './nodeDisplay';

interface WorkspaceOverviewProps {
  workspace: WorkspaceResponse;
  nodes: CanvasNodeResponse[];
  edges: Pick<CanvasEdgeResponse, 'source' | 'target'>[];
  onSaveQuestion: (title: string) => Promise<void>;
}

export function WorkspaceOverview({ workspace, nodes, edges, onSaveQuestion }: WorkspaceOverviewProps) {
  const {
    setViewMode, setFocusedNodeId, setPaperIngestDialogOpen, setExperimentDialogOpen,
    setActiveExperimentRunId, graphRefreshTrigger,
  } = useWorkspaceStore();
  const [questionOpen, setQuestionOpen] = useState(false);
  const [questionTitle, setQuestionTitle] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [runs, setRuns] = useState<ExperimentRunResponse[] | null>(null);
  const [workflow, setWorkflow] = useState<any>(null);
  const [runError, setRunError] = useState(false);
  const [showLinkedPapers, setShowLinkedPapers] = useState(false);
  const evidenceHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let current = true;
    apiClient.listExperiments(workspace.id).then(
      (data) => {
        if (current) {
          setRuns(data);
          setRunError(false);
        }
      },
      () => { if (current) setRunError(true); },
    );
    apiClient.getWorkflow<any>(workspace.id).then(
      (wf) => { if (current) setWorkflow(wf); },
      () => {},
    );
    return () => { current = false; };
  }, [workspace.id, graphRefreshTrigger]);

  const latestNodes = [...nodes].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const questions = latestNodes.filter((node) => node.node_type === 'question');
  const papers = latestNodes.filter((node) => node.node_type === 'paper');
  const question = questions[0];
  const paperIds = new Set(papers.map((paper) => paper.id));
  const linkedPaperIds = new Set(question ? edges.flatMap((edge) => {
    if (edge.target === question.id && paperIds.has(edge.source)) return [edge.source];
    if (edge.source === question.id && paperIds.has(edge.target)) return [edge.target];
    return [];
  }) : []);
  const linkedPaperCount = linkedPaperIds.size;
  const visiblePapers = showLinkedPapers ? papers.filter((paper) => linkedPaperIds.has(paper.id)) : papers;
  const pendingRun = runs?.find((run) => run.status === 'proposed' || run.status === 'approved');
  const completedRun = runs?.find((run) => run.status === 'completed');
  const displayedRun = pendingRun ?? completedRun ?? runs?.[0];
  const openRun = () => {
    setActiveExperimentRunId(displayedRun?.id ?? null);
    setExperimentDialogOpen(true);
  };
  const openNode = (node: CanvasNodeResponse) => {
    setViewMode('graph');
    setFocusedNodeId(node.id);
  };
  const openQuestion = () => {
    setQuestionTitle('');
    setSaveError('');
    setQuestionOpen(true);
  };
  const saveQuestion = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || !questionTitle.trim()) return;
    setSaving(true);
    setSaveError('');
    try {
      await onSaveQuestion(questionTitle.trim());
      setQuestionOpen(false);
    } catch {
      setSaveError('Couldn’t save your question. Try again.');
    } finally {
      setSaving(false);
    }
  };

  const next = !question ? {
    icon: CircleHelp,
    title: 'What do you want to find out?',
    description: 'Write one research question to give the papers and notes you collect a purpose.',
    action: 'Write a research question',
    onClick: openQuestion,
  } : !linkedPaperCount ? {
    icon: BookOpen,
    title: 'Find evidence for your question',
    description: 'Import a PDF or open-access link. ResearchOS extracts key claims and connects the paper to your question on the canvas.',
    action: 'Import a paper',
    onClick: () => setPaperIngestDialogOpen(true, question.id),
  } : {
    icon: Network,
    title: 'Review your evidence',
    description: 'See which papers are linked to this question. Open a paper on the canvas to review its summary and connections.',
    action: 'Review linked evidence',
    onClick: () => {
      setShowLinkedPapers(true);
      evidenceHeading.current?.focus();
    },
  };

  return (
    <div className="flex-1 min-h-0 overflow-auto bg-[#f4f7f7]">
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-8 sm:py-9">
        <div className="mb-6 max-w-2xl">
          <h2 className="text-2xl font-semibold tracking-tight text-slate-950 sm:text-3xl">Plan your research and track the evidence</h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            {workspace.description || 'Keep your research question, papers, and findings together so you can see how you reached a conclusion.'}
          </p>
        </div>

        {/* Real Persisted Workspace Metrics Strip */}
        <div className="mb-6 grid grid-cols-2 sm:grid-cols-5 gap-3">
          {[
            { label: 'Research sources', value: workflow?.counts?.sources ?? papers.length },
            { label: 'Evidence items', value: workflow?.counts?.evidence ?? nodes.filter((n) => n.node_type === 'evidence').length },
            { label: 'Hypotheses', value: workflow?.counts?.hypotheses ?? nodes.filter((n) => n.node_type === 'hypothesis').length },
            { label: 'Completed experiments', value: workflow?.counts?.completed_experiments ?? (runs?.filter((r) => r.status === 'completed').length ?? 0) },
            { label: 'Pending approvals', value: workflow?.counts?.pending_approvals ?? 0 },
          ].map((stat) => (
            <div key={stat.label} className="rounded-xl border border-slate-200 bg-white px-4 py-3">
              <div className="text-xl font-bold text-slate-900 font-mono">{stat.value}</div>
              <div className="text-[11px] font-medium text-slate-500 mt-0.5">{stat.label}</div>
            </div>
          ))}
        </div>

        <section aria-label="Recommended next step" className="mb-7 flex flex-col gap-4 rounded-2xl bg-[#123c39] p-5 text-white sm:p-7 md:flex-row md:items-center md:justify-between">
          <div className="flex items-start gap-3 sm:gap-4">
            <div className="rounded-xl bg-white/10 p-2.5 text-teal-100"><next.icon size={21} aria-hidden="true" /></div>
            <div>
              <h3 className="text-lg font-semibold tracking-tight sm:text-xl">{next.title}</h3>
              <p className="mt-1 max-w-xl text-sm leading-relaxed text-teal-50/90">{next.description}</p>
              {question && <p className="mt-2 max-w-xl break-words text-sm font-medium text-teal-100">{question.title === 'Formulated Research Question' ? question.summary : question.title}</p>}
            </div>
          </div>
          <Button variant="outline" size="md" onClick={next.onClick} icon={<ArrowRight size={16} />} iconPosition="right"
            className="self-start md:self-center md:shrink-0">
            {next.action}
          </Button>
        </section>

        <div className="grid items-start gap-4 md:grid-cols-2">
          <section aria-labelledby="questions-heading" className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between gap-2">
              <h3 id="questions-heading" className="flex items-center gap-2 text-base font-semibold text-slate-900">
                <CircleHelp size={17} className="text-teal-700" /> Questions
              </h3>
              {question && <Button variant="outline" onClick={openQuestion} icon={<Plus size={14} />}>Add question</Button>}
            </div>
            {!question ? <p className="mt-3 text-sm text-slate-600">Your saved questions will appear here.</p> : (
              <ul className="mt-3 divide-y divide-slate-100 border-t border-slate-100">
                {questions.slice(0, 3).map((item) => (
                  <li key={item.id}>
                    <button type="button" onClick={() => openNode(item)} className="flex w-full items-center justify-between gap-3 rounded-md py-2.5 text-left text-sm text-slate-700 hover:text-teal-800">
                      <span className="line-clamp-2">{item.title === 'Formulated Research Question' ? item.summary || item.title : item.title}</span>
                      <ArrowRight size={15} className="shrink-0 text-teal-700" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {questions.length > 3 && <Button variant="ghost" onClick={() => setViewMode('list')}>Browse all research items</Button>}
          </section>

          <section aria-labelledby="evidence-heading" className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between gap-2">
              <h3 id="evidence-heading" ref={evidenceHeading} tabIndex={-1}
                className="flex items-center gap-2 text-base font-semibold text-slate-900">
                <BookOpen size={17} className="text-teal-700" /> {showLinkedPapers ? 'Papers linked to your question' : 'Evidence'}
              </h3>
              {showLinkedPapers ? (
                <Button variant="outline" className="shrink-0" onClick={() => setShowLinkedPapers(false)}>All papers</Button>
              ) : (!question || linkedPaperCount > 0) && (
                <Button variant="outline" onClick={() => setPaperIngestDialogOpen(true, question?.id)} icon={<Plus size={14} />}>Import paper</Button>
              )}
            </div>
            {!visiblePapers.length ? <p className="mt-3 text-sm text-slate-600">Use papers to collect claims and sources for your research.</p> : (
              <ul className="mt-3 divide-y divide-slate-100 border-t border-slate-100">
                {(showLinkedPapers ? visiblePapers : visiblePapers.slice(0, 3)).map((paper) => (
                  <li key={paper.id}>
                    <button type="button" onClick={() => openNode(paper)} className="flex w-full items-center justify-between gap-3 rounded-md py-2.5 text-left text-sm text-slate-700 hover:text-teal-800">
                      <span className="line-clamp-2">{paper.title}</span>
                      <ArrowRight size={15} className="shrink-0 text-teal-700" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {!showLinkedPapers && papers.length > 3 && <Button variant="ghost" onClick={() => setViewMode('list')}>Browse all research items</Button>}
          </section>
        </div>

        <section aria-labelledby="experiments-heading" className="mt-4 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5">
          <div>
            <h3 id="experiments-heading" className="flex items-center gap-2 text-base font-semibold text-slate-900">
              <FlaskConical size={17} className="text-teal-700" /> Experiments
            </h3>
            <p className="mt-1 text-sm text-slate-600">
              {displayedRun ? [displayedRun.name, nodeStatusLabel(displayedRun.status)].filter(Boolean).join(' · ')
                : runError ? 'Couldn’t load runs. Open experiments to retry.'
                : runs === null ? 'Loading runs…' : 'No runs yet.'}
            </p>
          </div>
          <Button variant="outline" onClick={() => openRun()} icon={<ArrowRight size={15} />} iconPosition="right">
            {pendingRun ? 'Continue experiment' : completedRun ? 'View results' : 'Open experiments'}
          </Button>
        </section>
      </div>

      <Dialog isOpen={questionOpen} onClose={() => { if (!saving) setQuestionOpen(false); }}
        title="Write a research question" description="Make it specific enough to answer with evidence.">
        <form onSubmit={saveQuestion} className="space-y-4">
          <Input label="Research question" placeholder="Which model forecasts peak demand more accurately?"
            value={questionTitle} onChange={(event) => setQuestionTitle(event.target.value)}
            maxLength={255} required autoFocus error={saveError} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" disabled={saving} onClick={() => setQuestionOpen(false)}>Cancel</Button>
            <Button type="submit" size="md" loading={saving} disabled={!questionTitle.trim()}>Save question</Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
