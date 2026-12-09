import React, { useEffect, useState } from 'react';
import { TopNav } from './components/navigation/TopNav';
import { LeftSidebar } from './components/navigation/LeftSidebar';
import { ResearchCanvas } from './components/canvas/ResearchCanvas';
import { ContextualInspector } from './components/inspector/ContextualInspector';
import { AgentTimeline } from './components/timeline/AgentTimeline';
import { CreateWorkspaceDialog } from './components/dialogs/CreateWorkspaceDialog';
import { PaperIngestDialog } from './components/dialogs/PaperIngestDialog';
import { ExperimentRunnerDialog } from './components/dialogs/ExperimentRunnerDialog';
import { ExperimentPassportDialog } from './components/dialogs/ExperimentPassportDialog';
import { ResearchDNATimeMachine } from './components/timeline/ResearchDNATimeMachine';
import { ResearchIntelligenceDialog } from './components/dialogs/ResearchIntelligenceDialog';
import { RenameWorkspaceDialog } from './components/dialogs/RenameWorkspaceDialog';
import { ExportAndShareDialog } from './components/dialogs/ExportAndShareDialog';
import { AgentTrustScoreDialog } from './components/dialogs/AgentTrustScoreDialog';
import { OrganizationDialog } from './components/dialogs/OrganizationDialog';
import { AgentTeamDialog } from './components/dialogs/AgentTeamDialog';
import { DocumentReaderDialog } from './components/dialogs/DocumentReaderDialog';
import { DemoOverlay } from './demo/DemoOverlay';
import { useWorkspaceStore } from './store/workspaceStore';
import { AlertCircle, FolderOpen, LoaderCircle } from 'lucide-react';
import { EmptyState } from './components/ui/EmptyState';
import { SharedWorkspace } from './components/canvas/SharedWorkspace';
import { MobileMonitorView } from './components/mobile/MobileMonitorView';

const WorkspaceApp: React.FC = () => {
  const {
    loadWorkspaces, activeWorkspaceId, workspaceLoadStatus, setCreateDialogOpen,
    setExportDialogOpen, isReplayMode, viewMode, isTimelineExpanded, isMobileMonitorOpen, setMobileMonitorOpen,
  } = useWorkspaceStore();

  const [isDemoOpen, setIsDemoOpen] = useState(false);

  useEffect(() => {
    loadWorkspaces();
  }, [loadWorkspaces]);

  if (isMobileMonitorOpen) {
    return <MobileMonitorView onExit={() => setMobileMonitorOpen(false)} />;
  }

  return (
    <div className="h-[100dvh] flex flex-col bg-slate-50 text-slate-800 antialiased overflow-hidden selection:bg-teal-100 selection:text-teal-900">
      <TopNav onLaunchDemo={() => setIsDemoOpen(true)} />

      {activeWorkspaceId ? (
        <div key={activeWorkspaceId} className="flex-1 flex overflow-hidden relative min-h-0">
          <LeftSidebar />
          <div className="flex-1 flex flex-col h-full overflow-hidden relative min-w-0">
            <main className="flex-1 flex flex-col overflow-hidden relative min-h-0">
              <ResearchCanvas />
            </main>
            {!isReplayMode && viewMode !== 'overview' && isTimelineExpanded && <AgentTimeline />}
          </div>
          {!isReplayMode && viewMode !== 'overview' && <ContextualInspector />}
        </div>
      ) : (
        <main className="flex-1 min-h-0 overflow-auto grid place-items-center px-4 workspace-grid">
          {workspaceLoadStatus === 'loading' ? (
            <div role="status" className="flex items-center gap-2 text-sm text-slate-600">
              <LoaderCircle className="h-4 w-4 animate-spin text-teal-700" />
              Loading workspaces…
            </div>
          ) : workspaceLoadStatus === 'error' ? (
            <EmptyState
              className="rounded-2xl border border-slate-200 bg-white shadow-sm"
              icon={<AlertCircle className="h-6 w-6" />}
              title="Couldn’t load workspaces"
              description="ResearchOS couldn’t reach the API. Check that the backend is running, then try again."
              actionText="Try again"
              onAction={loadWorkspaces}
            />
          ) : (
            <EmptyState
              className="rounded-2xl border border-slate-200 bg-white shadow-sm"
              icon={<FolderOpen className="h-6 w-6" />}
              title="Create your first workspace"
              description="Group the papers, questions, and experiments for a research project in one place."
              actionText="New workspace"
              onAction={() => setCreateDialogOpen(true)}
              secondaryActionText="Import workspace"
              onSecondaryAction={() => setExportDialogOpen(true)}
            />
          )}
        </main>
      )}

      <CreateWorkspaceDialog />
      <React.Fragment key={`dialogs-${activeWorkspaceId}`}>
        <PaperIngestDialog />
        <ExperimentRunnerDialog />
        <ExperimentPassportDialog />
        <ResearchDNATimeMachine />
        <ResearchIntelligenceDialog />
        <AgentTrustScoreDialog />
        <OrganizationDialog />
        <AgentTeamDialog />
        <DocumentReaderDialog />
      </React.Fragment>
      <RenameWorkspaceDialog />
      <ExportAndShareDialog />
      <DemoOverlay isOpen={isDemoOpen} onClose={() => setIsDemoOpen(false)} />
    </div>
  );
};

export const App: React.FC = () => {
  const shareToken = window.location.pathname.match(/^\/shared\/([^/]+)\/?$/)?.[1];
  const isMobileRoute = window.location.pathname.startsWith('/mobile');
  if (shareToken) return <SharedWorkspace token={shareToken} />;
  if (isMobileRoute) return <MobileMonitorView />;
  return <WorkspaceApp />;
};
