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
  DatasetResponse,
  DatasetValidationResponse,
  ExperimentComparisonResponse,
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
  ImportBundleResult,
  DocumentReaderResponse,
  DocumentQAResponse,
  ResearchGapProposal,
  HypothesisProposal,
  CopilotContextResponse,
  CopilotChatResponse
} from '../types/api';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '';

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

  async readDocument<T = unknown>(workspaceId: string, nodeId: string): Promise<T> {
    return this.request<T>(`/api/v1/workspaces/${workspaceId}/papers/${nodeId}/read`);
  }

  async askDocument<T = unknown>(workspaceId: string, nodeId: string, question: string): Promise<T> {
    return this.request<T>(`/api/v1/workspaces/${workspaceId}/papers/${nodeId}/ask`, {
      method: 'POST',
      body: JSON.stringify({ question }),
    });
  }

  async extractFacts<T = unknown>(workspaceId: string, nodeId: string, apply = false, selectedFacts?: any[]): Promise<T> {
    return this.request<T>(`/api/v1/workspaces/${workspaceId}/papers/${nodeId}/extract-facts`, {
      method: 'POST',
      body: JSON.stringify({ apply, selected_facts: selectedFacts }),
    });
  }

  async getDocumentReader(workspaceId: string, nodeId: string): Promise<DocumentReaderResponse> {
    return this.request<DocumentReaderResponse>(`/api/v1/workspaces/${workspaceId}/papers/${nodeId}/reader`);
  }

  async askDocumentQuestion(workspaceId: string, nodeId: string, question: string): Promise<DocumentQAResponse> {
    return this.request<DocumentQAResponse>(`/api/v1/workspaces/${workspaceId}/papers/${nodeId}/ask`, {
      method: 'POST',
      body: JSON.stringify({ question }),
    });
  }

  resolveUrl(path: string): string {
    return `${this.baseUrl}${path.startsWith('/') ? path : `/${path}`}`;
  }

  // Research Reasoning & Copilot (Features 16-18)
  async identifyResearchGaps(workspaceId: string): Promise<{ proposals: ResearchGapProposal[]; analysis_mode: string; message?: string }> {
    return this.request(`/api/v1/workspaces/${workspaceId}/research/gaps`, {
      method: 'POST',
    });
  }

  async approveResearchQuestion(
    workspaceId: string,
    payload: { question: string; identified_gap?: string; suggested_investigation?: string; source_ids?: string[] }
  ): Promise<{ node: CanvasNodeResponse; reused: boolean }> {
    return this.request(`/api/v1/workspaces/${workspaceId}/research/questions/approve`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async proposeHypotheses(
    workspaceId: string,
    payload: { question_id?: string | null; evidence_ids?: string[] }
  ): Promise<{ proposals: HypothesisProposal[]; analysis_mode: string; message?: string }> {
    return this.request(`/api/v1/workspaces/${workspaceId}/research/hypotheses/propose`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async approveHypothesis(
    workspaceId: string,
    payload: {
      title: string;
      statement: string;
      independent_variable?: string;
      dependent_variable?: string;
      controlled_conditions?: string;
      validation_method?: string;
      rationale?: string;
      question_id?: string | null;
      evidence_ids?: string[];
    }
  ): Promise<{ node: CanvasNodeResponse; reused: boolean }> {
    return this.request(`/api/v1/workspaces/${workspaceId}/research/hypotheses/approve`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async getCopilotContext(workspaceId: string, selectedNodeId?: string | null): Promise<CopilotContextResponse> {
    const q = selectedNodeId ? `?selected_node_id=${encodeURIComponent(selectedNodeId)}` : '';
    return this.request(`/api/v1/workspaces/${workspaceId}/copilot/context${q}`);
  }

  async copilotChat(
    workspaceId: string,
    message: string,
    selectedNodeId?: string | null
  ): Promise<CopilotChatResponse> {
    return this.request(`/api/v1/workspaces/${workspaceId}/copilot/chat`, {
      method: 'POST',
      body: JSON.stringify({ message, selected_node_id: selectedNodeId || null }),
    });
  }
  private baseUrl: string;
  private ownerSession: Promise<void> | null = null;

  private async ensureOwnerSession(): Promise<void> {
    if (!this.ownerSession) {
      this.ownerSession = fetch(`${this.baseUrl}/api/v1/session/local`, {method: 'POST', credentials: 'include'})
        .then(response => { if (!response.ok) throw new Error('Could not establish a local owner session. Open ResearchOS on this computer.'); })
        .finally(() => { this.ownerSession = null; });
    }
    return this.ownerSession;
  }

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  private async request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
    if (/\/papers\/[^/]+\/reader$/.test(endpoint) || /\/share\/links?(?:\/|$)/.test(endpoint)) await this.ensureOwnerSession();
    const url = `${this.baseUrl}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;
    
    try {
      const response = await fetch(url, {
        credentials: 'include',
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
  async getOwnerSession(): Promise<{ required: boolean; authenticated: boolean }> {
    return this.request('/api/v1/session/owner');
  }

  async unlockWorkspace(token: string): Promise<void> {
    await this.request('/api/v1/session/local', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
  }

  async getRootInfo(): Promise<RootInfoResponse> {
    return this.request<RootInfoResponse>('/');
  }

  async checkHealth(): Promise<HealthResponse> {
    return this.request<HealthResponse>('/api/v1/health');
  }

  // Workspaces
  async listWorkspaces(includeArchived = false): Promise<WorkspaceResponse[]> {
    return this.request<WorkspaceResponse[]>(`/api/v1/workspaces${includeArchived ? '?include_archived=true' : ''}`);
  }

  async duplicateWorkspace(id: string): Promise<WorkspaceResponse> {
    return this.request<WorkspaceResponse>(`/api/v1/workspaces/${id}/duplicate`, {
      method: 'POST',
    });
  }

  async archiveWorkspace(id: string, archived = true): Promise<WorkspaceResponse> {
    return this.request<WorkspaceResponse>(`/api/v1/workspaces/${id}/archive?archived=${archived ? 'true' : 'false'}`, {
      method: 'POST',
    });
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

  async redirectAgentTask(workspaceId: string, taskId: string, targetAgent: string, reason?: string): Promise<AgentTaskResponse> {
    return this.request<AgentTaskResponse>(`/api/v1/workspaces/${workspaceId}/agents/tasks/${taskId}/redirect`, {
      method: 'POST',
      body: JSON.stringify({ target_agent: targetAgent, reason }),
    });
  }

  async orchestrateAgentTeam(workspaceId: string, objective: string, nodeId?: string): Promise<any> {
    return this.request<any>(`/api/v1/workspaces/${workspaceId}/agents/orchestrate`, {
      method: 'POST',
      body: JSON.stringify({ objective, node_id: nodeId }),
    });
  }

  async listWorkspaceActivity(workspaceId: string): Promise<Array<{ id: string; actor: string; event_type: string; summary: string; status: string; created_at: string }>> {
    return this.request(`/api/v1/workspaces/${workspaceId}/agents/activity`);
  }

  async editTeamAgent(workspaceId: string, agentId: string, payload: { role?: string; instructions?: string; capabilities?: string[] }): Promise<any> {
    return this.request(`/api/v1/workspaces/${workspaceId}/team/${agentId}/edit`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  }

  async proposeTeamEvolution(workspaceId: string): Promise<any> {
    return this.request(`/api/v1/workspaces/${workspaceId}/team/evolve/propose`, {
      method: 'POST',
    });
  }

  async submitTaskFeedback(workspaceId: string, taskId: string, payload: { quality: number; text?: string; corrections?: number }): Promise<any> {
    return this.request(`/api/v1/workspaces/${workspaceId}/team/tasks/${taskId}/feedback`, {
      method: 'POST',
      body: JSON.stringify(payload),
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

  async runExperimentAsync(workspaceId: string, runId: string): Promise<ExperimentRunResponse> {
    return this.request<ExperimentRunResponse>(`/api/v1/workspaces/${workspaceId}/experiments/${runId}/run-async`, {
      method: 'POST',
    });
  }

  getExperimentStreamUrl(workspaceId: string, runId: string): string {
    return `${this.baseUrl}/api/v1/workspaces/${workspaceId}/experiments/${runId}/stream`;
  }

  async compareExperiments(
    workspaceId: string,
    baselineRunId: string,
    candidateRunId: string
  ): Promise<ExperimentComparisonResponse> {
    const params = new URLSearchParams({
      baseline_run_id: baselineRunId,
      candidate_run_id: candidateRunId,
    });
    return this.request<ExperimentComparisonResponse>(
      `/api/v1/workspaces/${workspaceId}/experiments/compare?${params.toString()}`
    );
  }

  async proposeWhatIf(
    workspaceId: string,
    runId: string,
    question: string
  ): Promise<{
    baseline_id: string;
    changed_parameters: Record<string, { from: any; to: any }>;
    expected_purpose: string;
    run: ExperimentRunResponse;
  }> {
    return this.request(`/api/v1/workspaces/${workspaceId}/experiments/${runId}/what-if`, {
      method: 'POST',
      body: JSON.stringify({ question }),
    });
  }

  async recoverExperiment(
    workspaceId: string,
    runId: string,
    applyFix: boolean = false
  ): Promise<{
    failure_node_id: string;
    category: string;
    suggested_fix?: string;
    proposed_configuration: Record<string, any>;
    applied: boolean;
    fix_node_id?: string;
    retry_run_id?: string;
  }> {
    return this.request(`/api/v1/workspaces/${workspaceId}/experiments/${runId}/recover?apply_fix=${applyFix}`, {
      method: 'POST',
    });
  }

  async proposeReproduction(
    workspaceId: string,
    payload: { paper_id: string; model_override?: string; dataset_id?: string }
  ): Promise<{ plan: Record<string, any>; run: ExperimentRunResponse }> {
    return this.request(`/api/v1/workspaces/${workspaceId}/experiments/reproduce`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  // Feature 24: Dataset Management
  async listDatasets(workspaceId: string): Promise<DatasetResponse[]> {
    return this.request<DatasetResponse[]>(`/api/v1/workspaces/${workspaceId}/datasets`);
  }

  async registerDefaultDataset(workspaceId: string): Promise<DatasetResponse> {
    return this.request<DatasetResponse>(`/api/v1/workspaces/${workspaceId}/datasets/register-default`, {
      method: 'POST',
    });
  }

  async uploadDataset(workspaceId: string, file: File): Promise<DatasetResponse> {
    const formData = new FormData();
    formData.append('file', file);
    const res = await fetch(`${this.baseUrl}/api/v1/workspaces/${workspaceId}/datasets/upload`, {
      method: 'POST',
      body: formData,
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({ detail: res.statusText }));
      throw new Error(errData.detail || `Upload failed: ${res.status}`);
    }
    return res.json();
  }

  async updateDatasetSchema(
    workspaceId: string,
    datasetId: string,
    payload: { default_target?: string; default_features?: string[] }
  ): Promise<DatasetResponse> {
    return this.request<DatasetResponse>(`/api/v1/workspaces/${workspaceId}/datasets/${datasetId}/schema`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  }

  async validateDataset(
    workspaceId: string,
    datasetId: string,
    payload: { template_type: string; target_column?: string; feature_columns?: string[] }
  ): Promise<DatasetValidationResponse> {
    return this.request<DatasetValidationResponse>(`/api/v1/workspaces/${workspaceId}/datasets/${datasetId}/validate`, {
      method: 'POST',
      body: JSON.stringify(payload),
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

  async rerunFromPassport(workspaceId: string, runId: string): Promise<ExperimentRunResponse> {
    return this.request<ExperimentRunResponse>(`/api/v1/workspaces/${workspaceId}/experiments/${runId}/rerun`, {
      method: 'POST',
    });
  }

  async getComprehensiveMemorySummary(workspaceId: string): Promise<Record<string, any[]>> {
    return this.request<Record<string, any[]>>(`/api/v1/workspaces/${workspaceId}/intelligence/memory/summary`);
  }

  async generateRecommendations(workspaceId: string): Promise<ExperimentRecommendation[]> {
    return this.request<ExperimentRecommendation[]>(
      `/api/v1/workspaces/${workspaceId}/intelligence/recommendations/generate`,
      { method: 'POST' }
    );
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

  async exportReportHtml(workspaceId: string): Promise<string> {
    const res = await fetch(`${this.baseUrl}/api/v1/workspaces/${workspaceId}/export/report.html`);
    if (!res.ok) throw new Error('Failed to export HTML report');
    return res.text();
  }

  async exportReportJson(workspaceId: string): Promise<any> {
    return this.request<any>(`/api/v1/workspaces/${workspaceId}/export/report.json`);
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

  async listShareLinks(workspaceId: string): Promise<Array<{ share_token: string; workspace_id: string; revoked: boolean; read_only_path: string; created_at?: string }>> {
    return this.request(`/api/v1/workspaces/${workspaceId}/share/links`);
  }

  async revokeShareLink(workspaceId: string, shareToken: string): Promise<{ share_token: string; revoked: boolean }> {
    return this.request(`/api/v1/workspaces/${workspaceId}/share/links/${encodeURIComponent(shareToken)}/revoke`, {
      method: 'POST',
    });
  }

  async getSharedWorkspace(shareToken: string): Promise<SharedWorkspaceResponse> {
    return this.request<SharedWorkspaceResponse>(`/api/v1/workspaces/shared/${encodeURIComponent(shareToken)}`);
  }

  async getMobileSummary(workspaceId: string): Promise<{
    workspace: { id: string; name: string; domain: string; description?: string };
    active_experiments: Array<any>;
    pending_approvals: Array<any>;
    failure_alerts: Array<any>;
    recent_activity: Array<any>;
  }> {
    return this.request(`/api/v1/workspaces/${workspaceId}/mobile-summary`);
  }
}

export const apiClient = new ApiClient(API_BASE_URL);
