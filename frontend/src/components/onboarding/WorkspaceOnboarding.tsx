import React, { useState } from 'react';
import {
  Sparkles,
  Paperclip,
  ArrowRight,
  FileText,
  Search,
  FlaskConical,
  LayoutGrid
} from 'lucide-react';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { apiClient } from '../../api/client';

interface WorkspaceOnboardingProps {
  onDismissToBlank: () => void;
}

export const WorkspaceOnboarding: React.FC<WorkspaceOnboardingProps> = ({ onDismissToBlank }) => {
  const {
    activeWorkspaceId,
    workspaces,
    loadWorkspaces,
    setPaperIngestDialogOpen,
    setExperimentDialogOpen,
    setViewMode,
    setInspectorOpen,
    triggerGraphRefresh,
    addTimelineEvent,
  } = useWorkspaceStore();

  const activeWorkspace = workspaces.find((w) => w.id === activeWorkspaceId);
  const [objective, setObjective] = useState(activeWorkspace?.description || '');
  const [submitting, setSubmitting] = useState(false);

  const saveObjective = async (text: string) => {
    if (!activeWorkspaceId || !text.trim()) return;
    try {
      await apiClient.updateWorkspace(activeWorkspaceId, {
        name: activeWorkspace?.name || 'Research Workspace',
        description: text.trim(),
      });
      await loadWorkspaces();
    } catch (err) {
      console.error('Failed to save research objective:', err);
    }
  };

  const handleStartResearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspaceId || !objective.trim()) return;
    setSubmitting(true);
    try {
      await saveObjective(objective);
      const qNode = await apiClient.createNode(activeWorkspaceId, {
        node_type: 'question',
        title: objective.trim().slice(0, 120),
        summary: objective.trim(),
        status: 'active',
        source: 'Research Objective',
        position_x: 240,
        position_y: 160,
      });
      const planNode = await apiClient.createNode(activeWorkspaceId, {
        node_type: 'note',
        title: 'Initial Research Plan',
        summary: `Objective: ${objective.trim()}\n1. Import primary papers or datasets.\n2. Analyze documents & extract verifiable evidence.\n3. Formulate a testable hypothesis.\n4. Design & run a reproducible CPU experiment.`,
        status: 'active',
        source: 'Guided Onboarding Plan',
        position_x: 240,
        position_y: 360,
      });
      await apiClient.createEdge(activeWorkspaceId, {
        source: qNode.id,
        target: planNode.id,
        label: 'guides',
      }).catch(() => {});
      addTimelineEvent({
        agent: 'Researcher',
        action: 'Defined research objective & initial plan',
        status: 'completed',
        details: objective.trim(),
      });
      triggerGraphRefresh();
      setViewMode('graph');
      setInspectorOpen(true);
      onDismissToBlank();
    } catch (err) {
      console.error('Failed to start research:', err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleExploreTopic = async () => {
    if (objective.trim() && activeWorkspaceId) {
      await handleStartResearch({ preventDefault: () => {} } as React.FormEvent);
    } else {
      onDismissToBlank();
      setViewMode('graph');
    }
  };

  return (
    <div className="flex-1 flex items-center justify-center p-6 bg-[#F8FAFC] overflow-y-auto">
      <div className="w-full max-w-2xl space-y-6">
        <div className="text-center space-y-2">
          <div className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-teal-50 border border-teal-200/80 text-teal-600 mx-auto">
            <Sparkles className="h-5 w-5" />
          </div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            What are you researching?
          </h1>
          <p className="text-sm text-slate-500 max-w-md mx-auto">
            Start with a question, paper or idea. Your AI research team will help you take it further.
          </p>
        </div>

        {/* Natural-language research objective input */}
        <form
          onSubmit={handleStartResearch}
          className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-4 space-y-3"
        >
          <textarea
            rows={3}
            value={objective}
            onChange={(e) => setObjective(e.target.value)}
            placeholder="I want to investigate whether machine learning can improve electricity demand forecasting..."
            className="w-full text-sm text-slate-800 placeholder-slate-400 bg-transparent focus:outline-hidden resize-none"
          />
          <div className="flex items-center justify-between pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setPaperIngestDialogOpen(true)}
              className="flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-teal-700 transition-colors cursor-pointer"
            >
              <Paperclip className="h-3.5 w-3.5" />
              <span>Attach files</span>
            </button>

            <button
              type="submit"
              disabled={submitting || !objective.trim()}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-xs font-semibold text-white shadow-2xs transition-colors cursor-pointer"
            >
              <span>{submitting ? 'Starting...' : 'Start research'}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </form>

        {/* Four alternative starting options */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => setPaperIngestDialogOpen(true)}
            className="p-4 rounded-2xl bg-white border border-slate-200/90 hover:border-teal-300 hover:bg-teal-50/30 transition-all text-left group cursor-pointer"
          >
            <FileText className="h-4 w-4 text-teal-600 mb-2" />
            <div className="text-sm font-semibold text-slate-900 group-hover:text-teal-900">
              Analyze a Paper
            </div>
            <div className="text-xs text-slate-500 mt-0.5">
              Understand scientific findings.
            </div>
          </button>

          <button
            type="button"
            onClick={handleExploreTopic}
            className="p-4 rounded-2xl bg-white border border-slate-200/90 hover:border-teal-300 hover:bg-teal-50/30 transition-all text-left group cursor-pointer"
          >
            <Search className="h-4 w-4 text-teal-600 mb-2" />
            <div className="text-sm font-semibold text-slate-900 group-hover:text-teal-900">
              Explore a Topic
            </div>
            <div className="text-xs text-slate-500 mt-0.5">
              Investigate a research question.
            </div>
          </button>

          <button
            type="button"
            onClick={() => setExperimentDialogOpen(true)}
            className="p-4 rounded-2xl bg-white border border-slate-200/90 hover:border-teal-300 hover:bg-teal-50/30 transition-all text-left group cursor-pointer"
          >
            <FlaskConical className="h-4 w-4 text-teal-600 mb-2" />
            <div className="text-sm font-semibold text-slate-900 group-hover:text-teal-900">
              Run an Experiment
            </div>
            <div className="text-xs text-slate-500 mt-0.5">
              Test an idea with real data.
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              onDismissToBlank();
              setViewMode('graph');
            }}
            className="p-4 rounded-2xl bg-white border border-slate-200/90 hover:border-teal-300 hover:bg-teal-50/30 transition-all text-left group cursor-pointer"
          >
            <LayoutGrid className="h-4 w-4 text-teal-600 mb-2" />
            <div className="text-sm font-semibold text-slate-900 group-hover:text-teal-900">
              Blank Workspace
            </div>
            <div className="text-xs text-slate-500 mt-0.5">
              Organize research manually.
            </div>
          </button>
        </div>
      </div>
    </div>
  );
};
