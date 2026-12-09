import { create } from 'zustand';
import { apiClient } from '../api/client';
import { WorkspaceResponse, WorkspaceSnapshot, ViewMode } from '../types/api';

export interface SelectedItem {
  id: string;
  type: string;
  title: string;
  subtitle?: string;
  status: string;
  metadata: Record<string, any>;
  tags: string[];
  description?: string;
}

export interface AgentLogEvent {
  id: string;
  timestamp: string;
  agent: string;
  action: string;
  status: 'completed' | 'running' | 'queued' | 'warning';
  details?: string;
}

interface WorkspaceState {
  workspaces: WorkspaceResponse[];
  activeWorkspaceId: string;
  workspaceLoadStatus: 'loading' | 'ready' | 'error';
  searchQuery: string;
  isCreateDialogOpen: boolean;
  isPaperIngestDialogOpen: boolean;
  paperQuestionId: string | null;
  isExperimentDialogOpen: boolean;
  activeExperimentRunId: string | null;
  isPassportDialogOpen: boolean;
  passportRunId: string | null;
  isTimeMachineOpen: boolean;
  isReplayMode: boolean;
  replaySnapshot: WorkspaceSnapshot | null;
  isIntelligenceDialogOpen: boolean;
  intelligenceTab: 'conflicts' | 'memories' | 'recommendations';
  isOrganizationDialogOpen: boolean;
  isAgentTeamDialogOpen: boolean;
  isMobileMonitorOpen: boolean;
  documentReaderNodeId: string | null;
  viewMode: ViewMode;
  selectedTopicId: string | null;
  focusedNodeId: string | null;
  isRenameDialogOpen: boolean;
  isExportDialogOpen: boolean;
  isTrustScoreDialogOpen: boolean;
  isInspectorOpen: boolean;
  selectedItem: SelectedItem | null;
  isTimelineExpanded: boolean;
  timelineEvents: AgentLogEvent[];
  graphRefreshTrigger: number;

  // Actions
  loadWorkspaces: (includeArchived?: boolean) => Promise<void>;
  setActiveWorkspace: (id: string) => void;
  createWorkspace: (data: { name: string; description: string; domain: string }) => Promise<WorkspaceResponse>;
  deleteWorkspace: (id: string) => Promise<void>;
  duplicateWorkspace: (id: string) => Promise<WorkspaceResponse>;
  archiveWorkspace: (id: string, archived?: boolean) => Promise<void>;
  renameWorkspace: (id: string, name: string, description?: string, domain?: string) => Promise<WorkspaceResponse>;
  setViewMode: (mode: ViewMode) => void;
  setSelectedTopicId: (topicId: string | null) => void;
  setFocusedNodeId: (nodeId: string | null) => void;
  setRenameDialogOpen: (open: boolean) => void;
  setExportDialogOpen: (open: boolean) => void;
  setTrustScoreDialogOpen: (open: boolean) => void;
  setSearchQuery: (query: string) => void;
  setCreateDialogOpen: (open: boolean) => void;
  setPaperIngestDialogOpen: (open: boolean, questionId?: string) => void;
  setExperimentDialogOpen: (open: boolean) => void;
  setActiveExperimentRunId: (id: string | null) => void;
  setPassportDialogOpen: (open: boolean) => void;
  openPassport: (runId: string) => void;
  setTimeMachineOpen: (open: boolean) => void;
  startReplay: (snapshot: WorkspaceSnapshot) => void;
  exitReplay: () => void;
  setIntelligenceDialogOpen: (open: boolean) => void;
  openIntelligenceTab: (tab: 'conflicts' | 'memories' | 'recommendations') => void;
  setOrganizationDialogOpen: (open: boolean) => void;
  setAgentTeamDialogOpen: (open: boolean) => void;
  setMobileMonitorOpen: (open: boolean) => void;
  setDocumentReaderNodeId: (nodeId: string | null) => void;
  triggerGraphRefresh: () => void;
  setInspectorOpen: (open: boolean) => void;
  setSelectedItem: (item: SelectedItem | null) => void;
  toggleInspector: () => void;
  setTimelineExpanded: (expanded: boolean) => void;
  toggleTimeline: () => void;
  addTimelineEvent: (event: Omit<AgentLogEvent, 'id' | 'timestamp'>) => void;
}

const ACTIVE_WS_STORAGE_KEY = 'researchos_active_workspace_id';

function saveLastActiveWorkspace(id: string) {
  try {
    if (id) localStorage.setItem(ACTIVE_WS_STORAGE_KEY, id);
    else localStorage.removeItem(ACTIVE_WS_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

function getLastActiveWorkspace(): string {
  try {
    return localStorage.getItem(ACTIVE_WS_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

function workspaceSelection(activeWorkspaceId: string) {
  saveLastActiveWorkspace(activeWorkspaceId);
  return {
    activeWorkspaceId,
    selectedItem: null,
    isInspectorOpen: false,
    searchQuery: '',
    viewMode: 'overview' as const,
    isPaperIngestDialogOpen: false,
    paperQuestionId: null,
    documentReaderNodeId: null,
    selectedTopicId: null,
    focusedNodeId: null,
    activeExperimentRunId: null,
    isExperimentDialogOpen: false,
    passportRunId: null,
    isPassportDialogOpen: false,
    isTimeMachineOpen: false,
    isReplayMode: false,
    replaySnapshot: null,
    isTimelineExpanded: false,
  };
}

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  workspaces: [],
  activeWorkspaceId: '',
  workspaceLoadStatus: 'loading',
  searchQuery: '',
  isCreateDialogOpen: false,
  isPaperIngestDialogOpen: false,
  paperQuestionId: null,
  isExperimentDialogOpen: false,
  activeExperimentRunId: null,
  isPassportDialogOpen: false,
  passportRunId: null,
  isTimeMachineOpen: false,
  isReplayMode: false,
  replaySnapshot: null,
  isIntelligenceDialogOpen: false,
  intelligenceTab: 'conflicts',
  isOrganizationDialogOpen: false,
  isAgentTeamDialogOpen: false,
  isMobileMonitorOpen: false,
  documentReaderNodeId: null,
  viewMode: 'overview',
  selectedTopicId: null,
  focusedNodeId: null,
  isRenameDialogOpen: false,
  isExportDialogOpen: false,
  isTrustScoreDialogOpen: false,
  isInspectorOpen: false,
  selectedItem: null,
  isTimelineExpanded: false,
  timelineEvents: [],
  graphRefreshTrigger: 0,

  loadWorkspaces: async (includeArchived = false) => {
    set({ workspaceLoadStatus: 'loading' });
    try {
      const list = await apiClient.listWorkspaces(includeArchived);
      const savedId = getLastActiveWorkspace();
      set((state) => {
        const currentOk = list.some((workspace) => workspace.id === state.activeWorkspaceId);
        const savedOk = !currentOk && savedId && list.some((workspace) => workspace.id === savedId);
        const fallbackId = savedOk ? savedId : (list[0]?.id ?? '');
        return {
          workspaces: list,
          workspaceLoadStatus: 'ready',
          ...(!currentOk ? workspaceSelection(fallbackId) : {}),
        };
      });
    } catch (err: unknown) {
      console.error('Failed to load workspaces from backend:', err);
      set({ workspaceLoadStatus: 'error' });
    }
  },

  setActiveWorkspace: (id: string) => {
    if (id !== get().activeWorkspaceId && get().workspaces.some((workspace) => workspace.id === id)) {
      set(workspaceSelection(id));
    }
  },

  duplicateWorkspace: async (id: string) => {
    const dup = await apiClient.duplicateWorkspace(id);
    set((state) => ({
      workspaces: [dup, ...state.workspaces],
      ...workspaceSelection(dup.id),
      workspaceLoadStatus: 'ready',
    }));
    return dup;
  },

  archiveWorkspace: async (id: string, archived = true) => {
    await apiClient.archiveWorkspace(id, archived);
    await get().loadWorkspaces(false);
  },

  createWorkspace: async ({ name, description, domain }) => {
    try {
      const created = await apiClient.createWorkspace({
        name: name.trim() || 'Untitled Workspace',
        description: description.trim() || undefined,
        domain: domain.trim() || 'General Research',
      });

      set((state) => ({
        workspaces: [created, ...state.workspaces],
        ...workspaceSelection(created.id),
        workspaceLoadStatus: 'ready',
        isCreateDialogOpen: false,
      }));

      return created;
    } catch (err: unknown) {
      console.error('Failed to create workspace:', err);
      throw err;
    }
  },

  deleteWorkspace: async (id: string) => {
    try {
      await apiClient.deleteWorkspace(id);
      set((state) => {
        const remaining = state.workspaces.filter((w) => w.id !== id);
        return {
          workspaces: remaining,
          ...(state.activeWorkspaceId === id ? workspaceSelection(remaining[0]?.id ?? '') : {}),
        };
      });
    } catch (err: unknown) {
      console.error('Failed to delete workspace:', err);
      throw err;
    }
  },

  renameWorkspace: async (id: string, name: string, description?: string, domain?: string) => {
    try {
      const updated = await apiClient.updateWorkspace(id, { name, description, domain });
      set((state) => ({
        workspaces: state.workspaces.map((w) => (w.id === id ? updated : w)),
        isRenameDialogOpen: false,
      }));
      return updated;
    } catch (err: unknown) {
      console.error('Failed to rename workspace:', err);
      throw err;
    }
  },

  setViewMode: (viewMode) => set({
    viewMode,
    ...(viewMode === 'overview' ? { isInspectorOpen: false, selectedItem: null, focusedNodeId: null } : {}),
  }),
  setSelectedTopicId: (selectedTopicId) => set({ selectedTopicId }),
  setFocusedNodeId: (focusedNodeId) => set({ focusedNodeId }),
  setRenameDialogOpen: (isRenameDialogOpen) => set({ isRenameDialogOpen }),
  setExportDialogOpen: (isExportDialogOpen) => set({ isExportDialogOpen }),
  setTrustScoreDialogOpen: (isTrustScoreDialogOpen) => set({ isTrustScoreDialogOpen }),

  setSearchQuery: (searchQuery) => set({ searchQuery }),
  setCreateDialogOpen: (isCreateDialogOpen) => set({ isCreateDialogOpen }),
  setPaperIngestDialogOpen: (isPaperIngestDialogOpen, questionId) => set({
    isPaperIngestDialogOpen,
    paperQuestionId: isPaperIngestDialogOpen ? questionId ?? null : null,
  }),
  setExperimentDialogOpen: (isExperimentDialogOpen) => set({ isExperimentDialogOpen }),
  setActiveExperimentRunId: (activeExperimentRunId) => set({ activeExperimentRunId }),
  setPassportDialogOpen: (isPassportDialogOpen) => set({ isPassportDialogOpen }),
  openPassport: (passportRunId) => set({ passportRunId, isPassportDialogOpen: true }),
  setTimeMachineOpen: (isTimeMachineOpen) => set({ isTimeMachineOpen }),
  startReplay: (replaySnapshot) => set({
    isReplayMode: true, replaySnapshot, viewMode: 'graph', selectedItem: null,
    isInspectorOpen: false, focusedNodeId: null, searchQuery: '',
  }),
  exitReplay: () => set({
    isReplayMode: false, replaySnapshot: null, selectedItem: null, isInspectorOpen: false,
  }),
  setIntelligenceDialogOpen: (isIntelligenceDialogOpen) => set({ isIntelligenceDialogOpen }),
  openIntelligenceTab: (intelligenceTab) => set({ intelligenceTab, isIntelligenceDialogOpen: true }),
  setOrganizationDialogOpen: (isOrganizationDialogOpen) => set({ isOrganizationDialogOpen }),
  setAgentTeamDialogOpen: (isAgentTeamDialogOpen) => set({ isAgentTeamDialogOpen }),
  setMobileMonitorOpen: (isMobileMonitorOpen) => set({ isMobileMonitorOpen }),
  setDocumentReaderNodeId: (documentReaderNodeId) => set({ documentReaderNodeId }),
  triggerGraphRefresh: () => set((state) => ({ graphRefreshTrigger: state.graphRefreshTrigger + 1 })),
  setInspectorOpen: (isInspectorOpen) => set({ isInspectorOpen }),
  setSelectedItem: (selectedItem) =>
    set({ selectedItem, isInspectorOpen: selectedItem !== null }),
  toggleInspector: () => set((state) => ({ isInspectorOpen: !state.isInspectorOpen })),
  setTimelineExpanded: (isTimelineExpanded) => set({ isTimelineExpanded }),
  toggleTimeline: () => set((state) => ({ isTimelineExpanded: !state.isTimelineExpanded })),
  addTimelineEvent: (event) => {
    const newEvent: AgentLogEvent = {
      id: `ev-${Date.now()}`,
      timestamp: new Date().toLocaleTimeString(),
      ...event,
    };
    set((state) => ({
      timelineEvents: [newEvent, ...state.timelineEvents],
    }));
  },
}));
