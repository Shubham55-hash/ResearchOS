import { 
  HealthResponse, 
  RootInfoResponse, 
  WorkspaceResponse, 
  WorkspaceCreatePayload,
  CanvasNodeResponse,
  CanvasNodeCreatePayload,
  CanvasNodeUpdatePayload,
  CanvasEdgeResponse,
  CanvasEdgeCreatePayload,
  GraphStateResponse,
  NodePositionUpdate,
  PaperResponse,
  ClaimToNodePayload,
  AgentTaskResponse,
  AgentTaskCreatePayload,
  AgentTaskEditPayload,
  ExperimentRunResponse,
  ExperimentProposePayload,
  ExperimentPassport,
  WorkspaceSnapshot,
  ResearchDNALineageResponse,
  EvidenceConflict,
  EvidenceConflictUpdatePayload,
  ResearchMemory,
  ErrorDiagnosisResponse,
  ExperimentRecommendation,
  RecommendationActionPayload,
  WorkspaceUpdatePayload,
  AgentTrustScore,
  ShareLinkResponse,
  SharedWorkspaceResponse,
  ImportBundleResult
} from '../types/api';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000';

class ApiClient {
  async team<T = unknown>(workspaceId: string, path = '', body?: unknown): Promise<T> {
    return this.request<T>(`/api/v1/workspaces/${workspaceId}/team${path}`, body === undefined ? {} : {method: 'POST', body: JSON.stringify(body)});
  }
  async organization<T = unknown>(workspaceId: string, path: string, body?: unknown, method = 'POST'): Promise<T> {
    return this.request<T>(`/api/v1/workspaces/${workspaceId}/organization${path}`, body === undefined ? {} : { method, body: JSON.stringify(body) });
  }

  async analyzeDocumentNode<T = unknown>(workspaceId: string, nodeId: string): Promise<T> {
    return this.request<T>(`/api/v1/workspaces/${workspaceId}/papers/${nodeId}/analyze`, { method: 'POST' });
  }

  async getWorkflow<T = unknown>(workspaceId: string): Promise<T> {
    return this.request<T>(`/api/v1/workspaces/${workspaceId}/workflow`);
  }

  async bulkDeleteWorkspaces(workspaceIds: string[]): Promise<{ deleted_count: number }> {
    return this.request<{ deleted_count: number }>(`/api/v1/workspaces/bulk-delete`, {
      method: 'POST',
      body: JSON.stringify({ workspace_ids: workspaceIds }),
    });
  }

  async extractFacts<T = unknown>(workspaceId: string, nodeId: string, apply = false, selectedFacts?: any[]): Promise<T> {
    return this.request<T>(`/api/v1/workspaces/${workspaceId}/papers/${nodeId}/extract-facts`, {
      method: 'POST',
      body: JSON.stringify({ apply, selected_facts: selectedFacts }),
    });
  }
  private baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  private async request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
    const url = `${this.baseUrl}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;
    
    try {
      const response = await fetch(url, {
        ...options,
        headers: {
          'Accept': 'application/json',
          ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
          ...(options.headers || {}),
        },
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`API Error [${response.status}]: ${errorText || response.statusText}`);
      }

      if (response.status === 204) {
        return {} as T;
      }

      return await response.json();
    } catch (err: unknown) {
      if (err instanceof Error) {
        throw err;
      }
      throw new Error('An unexpected network error occurred.');
    }
  }

  // System & Health
  async getRootInfo(): Promise<RootInfoResponse> {
    return this.request<RootInfoResponse>('/');
  }

  async checkHealth(): Promise<HealthResponse> {
    return this.request<HealthResponse>('/health');
  }

  // Workspaces
  async listWorkspaces(): Promise<WorkspaceResponse[]> {
    return this.request<WorkspaceResponse[]>('/api/v1/workspaces');
  }

  async createWorkspace(payload: WorkspaceCreatePayload): Promise<WorkspaceResponse> {
    return this.request<WorkspaceResponse>('/api/v1/workspaces', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async getWorkspace(id: string): Promise<WorkspaceResponse> {
    return this.request<WorkspaceResponse>(`/api/v1/workspaces/${id}`);
  }

  async deleteWorkspace(id: string): Promise<void> {
    await this.request<void>(`/api/v1/workspaces/${id}`, {
      method: 'DELETE',
    });
  }

  async updateWorkspace(id: string, payload: WorkspaceUpdatePayload): Promise<WorkspaceResponse> {
    return this.request<WorkspaceResponse>(`/api/v1/workspaces/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  }

  // Canvas Graph
  async getGraph(workspaceId: string): Promise<GraphStateResponse> {
    return this.request<GraphStateResponse>(`/api/v1/workspaces/${workspaceId}/graph`);
  }

  async createNode(workspaceId: string, payload: CanvasNodeCreatePayload): Promise<CanvasNodeResponse> {
    return this.request<CanvasNodeResponse>(`/api/v1/workspaces/${workspaceId}/graph/nodes`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async updateNode(workspaceId: string, nodeId: string, payload: CanvasNodeUpdatePayload): Promise<CanvasNodeResponse> {
    return this.request<CanvasNodeResponse>(`/api/v1/workspaces/${workspaceId}/graph/nodes/${nodeId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  }

  async batchUpdatePositions(workspaceId: string, positions: NodePositionUpdate[]): Promise<{ status: string; updated_count: number }> {
    return this.request<{ status: string; updated_count: number }>(`/api/v1/workspaces/${workspaceId}/graph/nodes/batch-positions`, {
      method: 'POST',
      body: JSON.stringify(positions),
    });
  }

  async deleteNode(workspaceId: string, nodeId: string): Promise<void> {
    await this.request<void>(`/api/v1/workspaces/${workspaceId}/graph/nodes/${nodeId}`, {
      method: 'DELETE',
    });
  }

  async createEdge(workspaceId: string, payload: CanvasEdgeCreatePayload): Promise<CanvasEdgeResponse> {
    return this.request<CanvasEdgeResponse>(`/api/v1/workspaces/${workspaceId}/graph/edges`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async deleteEdge(workspaceId: string, edgeId: string): Promise<void> {
    await this.request<void>(`/api/v1/workspaces/${workspaceId}/graph/edges/${edgeId}`, {
      method: 'DELETE',
    });
  }

  // Paper Ingestion & Analysis
  async uploadPaperPdf(workspaceId: string, file: File, questionId?: string): Promise<PaperResponse> {
    const formData = new FormData();
    formData.append('file', file);
    if (questionId) formData.append('question_id', questionId);

    return this.request<PaperResponse>(`/api/v1/workspaces/${workspaceId}/papers/upload`, {
      method: 'POST',
      body: formData,
    });
  }

  async ingestPaperUrl(workspaceId: string, url: string, questionId?: string): Promise<PaperResponse> {
    return this.request<PaperResponse>(`/api/v1/workspaces/${workspaceId}/papers/url`, {
      method: 'POST',
      body: JSON.stringify({ url, question_id: questionId }),
    });
  }

  async convertClaimToNode(
    workspaceId: string,
    paperId: number,
    payload: ClaimToNodePayload
  ): Promise<{ status: string; node_id: string; node_type: string; title: string }> {
    return this.request<{ status: string; node_id: string; node_type: string; title: string }>(
      `/api/v1/workspaces/${workspaceId}/papers/${paperId}/claim-to-node`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  }

  // AI Agent Orchestration
  async listAgentTasks(workspaceId: string): Promise<AgentTaskResponse[]> {
    return this.request<AgentTaskResponse[]>(`/api/v1/workspaces/${workspaceId}/agents/tasks`);
  }

  async submitAgentTask(workspaceId: string, payload: AgentTaskCreatePayload): Promise<AgentTaskResponse> {
    return this.request<AgentTaskResponse>(`/api/v1/workspaces/${workspaceId}/agents/tasks`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async approveAgentTask(workspaceId: string, taskId: string): Promise<any> {
    return this.request<any>(`/api/v1/workspaces/${workspaceId}/agents/tasks/${taskId}/approve`, {
      method: 'POST',
    });
  }

  async rejectAgentTask(workspaceId: string, taskId: string): Promise<any> {
    return this.request<any>(`/api/v1/workspaces/${workspaceId}/agents/tasks/${taskId}/reject`, {
      method: 'POST',
    });
  }

  async editAgentProposal(workspaceId: string, taskId: string, payload: AgentTaskEditPayload): Promise<AgentTaskResponse> {
    return this.request<AgentTaskResponse>(`/api/v1/workspaces/${workspaceId}/agents/tasks/${taskId}/edit`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  }

  async pauseAgentTask(workspaceId: string, taskId: string): Promise<any> {
    return this.request<any>(`/api/v1/workspaces/${workspaceId}/agents/tasks/${taskId}/pause`, {
      method: 'POST',
    });
  }

  async resumeAgentTask(workspaceId: string, taskId: string): Promise<any> {
    return this.request<any>(`/api/v1/workspaces/${workspaceId}/agents/tasks/${taskId}/resume`, {
      method: 'POST',
    });
  }

  async cancelAgentTask(workspaceId: string, taskId: string): Promise<any> {
    return this.request<any>(`/api/v1/workspaces/${workspaceId}/agents/tasks/${taskId}/cancel`, {
      method: 'POST',
    });
  }

  // Experiment Execution
  async listExperiments(workspaceId: string): Promise<ExperimentRunResponse[]> {
    return this.request<ExperimentRunResponse[]>(`/api/v1/workspaces/${workspaceId}/experiments`);
  }

  async proposeExperiment(workspaceId: string, payload: ExperimentProposePayload): Promise<ExperimentRunResponse> {
    return this.request<ExperimentRunResponse>(`/api/v1/workspaces/${workspaceId}/experiments/propose`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async getExperiment(workspaceId: string, runId: string): Promise<ExperimentRunResponse> {
    return this.request<ExperimentRunResponse>(`/api/v1/workspaces/${workspaceId}/experiments/${runId}`);
  }

  async getExperimentLogs(workspaceId: string, runId: string): Promise<{ id: string; status: string; runtime_seconds: number; logs: string; error_message?: string }> {
    return this.request<{ id: string; status: string; runtime_seconds: number; logs: string; error_message?: string }>(
      `/api/v1/workspaces/${workspaceId}/experiments/${runId}/logs`
    );
  }

  async approveExperiment(workspaceId: string, runId: string): Promise<ExperimentRunResponse> {
    return this.request<ExperimentRunResponse>(`/api/v1/workspaces/${workspaceId}/experiments/${runId}/approve`, {
      method: 'POST',
    });
  }

  async runExperiment(workspaceId: string, runId: string): Promise<ExperimentRunResponse> {
    return this.request<ExperimentRunResponse>(`/api/v1/workspaces/${workspaceId}/experiments/${runId}/run`, {
      method: 'POST',
    });
  }

  async cancelExperiment(workspaceId: string, runId: string): Promise<ExperimentRunResponse> {
    return this.request<ExperimentRunResponse>(`/api/v1/workspaces/${workspaceId}/experiments/${runId}/cancel`, {
      method: 'POST',
    });
  }

  async getExperimentPassport(workspaceId: string, runId: string): Promise<{
    id: string;
    workspace_id: string;
    name: string;
    status: string;
    passport: ExperimentPassport;
    metrics: Record<string, any>;
    runtime_seconds: number;
    created_at: string;
  }> {
    return this.request(`/api/v1/workspaces/${workspaceId}/experiments/${runId}/passport`);
  }

  // Research DNA & Time Machine Snapshots
  async listSnapshots(workspaceId: string): Promise<WorkspaceSnapshot[]> {
    return this.request<WorkspaceSnapshot[]>(`/api/v1/workspaces/${workspaceId}/snapshots`);
  }

  async createSnapshot(
    workspaceId: string,
    payload: { event_type: string; title: string; description?: string }
  ): Promise<WorkspaceSnapshot> {
    return this.request<WorkspaceSnapshot>(`/api/v1/workspaces/${workspaceId}/snapshots`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async getSnapshot(workspaceId: string, snapshotId: string): Promise<WorkspaceSnapshot> {
    return this.request<WorkspaceSnapshot>(`/api/v1/workspaces/${workspaceId}/snapshots/${snapshotId}`);
  }

  async restoreSnapshot(workspaceId: string, snapshotId: string): Promise<WorkspaceSnapshot> {
    return this.request<WorkspaceSnapshot>(`/api/v1/workspaces/${workspaceId}/snapshots/${snapshotId}/restore`, {
      method: 'POST',
    });
  }

  async getResearchDNALineage(workspaceId: string): Promise<ResearchDNALineageResponse> {
    return this.request<ResearchDNALineageResponse>(`/api/v1/workspaces/${workspaceId}/lineage`);
  }

  async autoConnectLineage(workspaceId: string): Promise<{
    workspace_id: string;
    created_edges_count: number;
    lineage: ResearchDNALineageResponse;
  }> {
    return this.request(`/api/v1/workspaces/${workspaceId}/lineage/auto-connect`, {
      method: 'POST',
    });
  }

  // ==========================================
  // Research Intelligence APIs
  // ==========================================

  // Feature 1: Evidence Conflict Detector
  async listEvidenceConflicts(workspaceId: string): Promise<EvidenceConflict[]> {
    return this.request<EvidenceConflict[]>(`/api/v1/workspaces/${workspaceId}/intelligence/conflicts`);
  }

  async scanEvidenceConflicts(workspaceId: string): Promise<EvidenceConflict[]> {
    return this.request<EvidenceConflict[]>(`/api/v1/workspaces/${workspaceId}/intelligence/conflicts/scan`, {
      method: 'POST',
    });
  }

  async updateEvidenceConflict(
    workspaceId: string,
    conflictId: string,
    payload: EvidenceConflictUpdatePayload
  ): Promise<EvidenceConflict> {
    return this.request<EvidenceConflict>(
      `/api/v1/workspaces/${workspaceId}/intelligence/conflicts/${conflictId}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    );
  }

  // Feature 2: Research Memory & Error Diagnosis
  async listResearchMemories(workspaceId: string): Promise<ResearchMemory[]> {
    return this.request<ResearchMemory[]>(`/api/v1/workspaces/${workspaceId}/intelligence/memories`);
  }

  async diagnoseError(workspaceId: string, errorMessage: string): Promise<ErrorDiagnosisResponse> {
    return this.request<ErrorDiagnosisResponse>(
      `/api/v1/workspaces/${workspaceId}/intelligence/memories/diagnose`,
      {
        method: 'POST',
        body: JSON.stringify({ error_message: errorMessage }),
      }
    );
  }

  // Feature 3: Next-Best-Experiment Engine
  async listExperimentRecommendations(workspaceId: string): Promise<ExperimentRecommendation[]> {
    return this.request<ExperimentRecommendation[]>(`/api/v1/workspaces/${workspaceId}/intelligence/recommendations`);
  }

  async updateRecommendation(
    workspaceId: string,
    recId: string,
    payload: RecommendationActionPayload
  ): Promise<ExperimentRecommendation> {
    return this.request<ExperimentRecommendation>(
      `/api/v1/workspaces/${workspaceId}/intelligence/recommendations/${recId}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    );
  }

  async materializeRecommendation(
    workspaceId: string,
    recId: string
  ): Promise<{ message: string; experiment: ExperimentRunResponse; node_id: string }> {
    return this.request<{ message: string; experiment: ExperimentRunResponse; node_id: string }>(
      `/api/v1/workspaces/${workspaceId}/intelligence/recommendations/${recId}/materialize`,
      {
        method: 'POST',
      }
    );
  }

  // ==========================================
  // Agent Trust Score API
  // ==========================================

  async getAgentTrustScore(workspaceId: string): Promise<AgentTrustScore> {
    return this.request<AgentTrustScore>(`/api/v1/workspaces/${workspaceId}/agents/trust-score`);
  }

  // ==========================================
  // Export & Sharing APIs
  // ==========================================

  async exportResearchSynthesis(workspaceId: string): Promise<string> {
    const res = await fetch(`${this.baseUrl}/api/v1/workspaces/${workspaceId}/export/synthesis`);
    if (!res.ok) throw new Error('Failed to export research synthesis');
    return res.text();
  }

  async exportBibliography(workspaceId: string): Promise<string> {
    const res = await fetch(`${this.baseUrl}/api/v1/workspaces/${workspaceId}/export/bibliography`);
    if (!res.ok) throw new Error('Failed to export bibliography');
    return res.text();
  }

  async exportExperimentsCsv(workspaceId: string): Promise<string> {
    const res = await fetch(`${this.baseUrl}/api/v1/workspaces/${workspaceId}/export/experiments?format=csv`);
    if (!res.ok) throw new Error('Failed to export experiment results');
    return res.text();
  }

  async exportGraphConnections(workspaceId: string): Promise<any> {
    return this.request<any>(`/api/v1/workspaces/${workspaceId}/export/graph`);
  }

  async exportResearchTimeline(workspaceId: string, format: 'markdown' | 'json' = 'markdown'): Promise<any> {
    if (format === 'markdown') {
      const res = await fetch(`${this.baseUrl}/api/v1/workspaces/${workspaceId}/export/timeline?format=markdown`);
      if (!res.ok) throw new Error('Failed to export research timeline');
      return res.text();
    }
    return this.request<any>(`/api/v1/workspaces/${workspaceId}/export/timeline?format=json`);
  }

  async exportPortableBundle(workspaceId: string): Promise<any> {
    const res = await fetch(`${this.baseUrl}/api/v1/workspaces/${workspaceId}/share/bundle`);
    if (!res.ok) throw new Error('Failed to export portable bundle');
    return res.json();
  }

  async importPortableBundle(payload: any): Promise<ImportBundleResult> {
    return this.request<ImportBundleResult>('/api/v1/workspaces/import', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async createShareLink(workspaceId: string): Promise<ShareLinkResponse> {
    return this.request<ShareLinkResponse>(`/api/v1/workspaces/${workspaceId}/share/link`, {
      method: 'POST',
    });
  }

  async getSharedWorkspace(shareToken: string): Promise<SharedWorkspaceResponse> {
    return this.request<SharedWorkspaceResponse>(`/api/v1/workspaces/shared/${encodeURIComponent(shareToken)}`);
  }
}

export const apiClient = new ApiClient(API_BASE_URL);
