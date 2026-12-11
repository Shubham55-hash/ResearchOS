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
import { apiClient } from './api/client';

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
  const [ownerStatus, setOwnerStatus] = useState<'checking' | 'locked' | 'ready'>('checking');
  const [isUnlocking, setIsUnlocking] = useState(false);
  const [unlockError, setUnlockError] = useState('');

  useEffect(() => {
    let active = true;
    apiClient.getOwnerSession()
      .then(session => {
        if (active) setOwnerStatus(session.required && !session.authenticated ? 'locked' : 'ready');
      })
      .catch(() => { if (active) setOwnerStatus('ready'); });
    return () => { active = false; };
  }, []);

  if (ownerStatus === 'checking') {
    return <main className="grid min-h-dvh place-items-center bg-slate-50 text-sm text-slate-600" role="status">Connecting to ResearchOS…</main>;
  }

  if (ownerStatus === 'locked') {
    async function unlock(event: React.FormEvent<HTMLFormElement>) {
      event.preventDefault();
      if (isUnlocking) return;
      const form = event.currentTarget;
      const token = String(new FormData(form).get('ownerToken') ?? '').trim();
      setIsUnlocking(true);
      setUnlockError('');
      try {
        await apiClient.unlockWorkspace(token);
        setOwnerStatus('ready');
      } catch {
        setUnlockError('Couldn’t sign in. Check your owner token and try again.');
      } finally {
        form.reset();
        setIsUnlocking(false);
      }
    }

    return (
      <main className="grid min-h-dvh place-items-center bg-slate-50 px-4">
        <form onSubmit={unlock} className="w-full max-w-sm space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h1 className="text-xl font-semibold text-slate-900">Sign in to ResearchOS</h1>
          <label className="block text-sm font-medium text-slate-700">
            Owner token
            <input name="ownerToken" type="password" required autoComplete="current-password" className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2" />
          </label>
          {unlockError && <p role="alert" className="text-sm text-red-700">{unlockError}</p>}
          <button disabled={isUnlocking} className="w-full rounded-md bg-teal-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-60">
            {isUnlocking ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      </main>
    );
  }

  const shareToken = window.location.pathname.match(/^\/shared\/([^/]+)\/?$/)?.[1];
  const isMobileRoute = window.location.pathname.startsWith('/mobile');
  if (shareToken) return <SharedWorkspace token={shareToken} />;
  if (isMobileRoute) return <MobileMonitorView />;
  return <WorkspaceApp />;
};
