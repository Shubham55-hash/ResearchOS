/**
 * Typed API interfaces for ResearchOS
 */

export interface DatabaseHealth {
  status: 'ok' | 'error' | 'degraded';
  engine: string;
  details?: string | null;
}

export interface HealthResponse {
  status: 'ok' | 'degraded' | 'error';
  project: string;
  version: string;
  environment: string;
  database: DatabaseHealth;
  system_time: string;
}

export interface RootInfoResponse {
  project: string;
  version: string;
  docs_url: string;
  health_check: string;
}

export interface WorkspaceResponse {
  id: string;
  name: string;
  description?: string | null;
  domain: string;
  is_archived?: boolean;
  nodes_count: number;
  experiments_count: number;
  created_at: string;
  updated_at: string;
}

export interface WorkspaceCreatePayload {
  id?: string;
  name: string;
  description?: string;
  domain?: string;
}

export type ResearchNodeType = 
  | 'paper'
  | 'document'
  | 'question'
  | 'hypothesis'
  | 'dataset'
  | 'code'
  | 'notebook'
  | 'evidence'
  | 'note'
  | 'experiment'
  | 'result'
  | 'failure'
  | 'fix'
  | 'topic'
  | 'webpage'
  | 'agent_finding';

export interface CanvasNodeData {
  id: string;
  node_type: ResearchNodeType;
  title: string;
  summary?: string;
  status: string;
  source?: string;
  parent_id?: string;
  node_metadata: Record<string, any>;
  [key: string]: any;
}

export interface CanvasNodeResponse {
  id: string;
  workspace_id: string;
  node_type: ResearchNodeType;
  title: string;
  summary?: string;
  status: string;
  source?: string;
  position_x: number;
  position_y: number;
  parent_id?: string;
  node_metadata: Record<string, any>;
  created_at: string;
  updated_at: string;
}

export interface CanvasNodeCreatePayload {
  id?: string;
  node_type: ResearchNodeType;
  title: string;
  summary?: string;
  status?: string;
  source?: string;
  position_x?: number;
  position_y?: number;
  parent_id?: string;
  node_metadata?: Record<string, any>;
}

export interface CanvasNodeUpdatePayload {
  title?: string;
  summary?: string;
  status?: string;
  source?: string;
  position_x?: number;
  position_y?: number;
  parent_id?: string;
  node_metadata?: Record<string, any>;
}

export interface CanvasEdgeResponse {
  id: string;
  workspace_id: string;
  source: string;
  target: string;
  source_handle?: string;
  target_handle?: string;
  label?: string;
  edge_type: string;
  created_at: string;
  updated_at: string;
}

export interface CanvasEdgeCreatePayload {
  id?: string;
  source: string;
  target: string;
  source_handle?: string;
  target_handle?: string;
  label?: string;
  edge_type?: string;
  rationale?: string;
  supporting_evidence?: string[];
  approval_status?: string;
}

export interface GraphStateResponse {
  workspace_id: string;
  nodes: CanvasNodeResponse[];
  edges: CanvasEdgeResponse[];
}

export interface NodePositionUpdate {
  id: string;
  position_x: number;
  position_y: number;
}

// Paper Analyst & Ingestion Types
export interface KeyClaim {
  id: string;
  claim: string;
  source_reference: string;
  excerpt: string;
}

export interface PaperAnalysisResult {
  title: string;
  authors: string[];
  year?: number | null;
  abstract: string;
  pages_count: number;
  research_question: string;
  method: string;
  main_findings: string[];
  dataset: string;
  limitations: string[];
  key_claims: KeyClaim[];
  analysis_mode: 'basic_extraction' | 'llm_enhanced';
  disclaimer?: string | null;
}

export interface PaperResponse {
  id: number;
  paper_node_id: string;
  question_node_id?: string | null;
  title: string;
  authors: string[];
  abstract?: string | null;
  local_pdf_path?: string | null;
  source_url?: string | null;
  publication_year?: number | null;
  checksum?: string | null;
  page_count?: number;
  document_classification?: string;
  import_status?: string;
  is_duplicate?: boolean;
  analysis: PaperAnalysisResult;
  created_at: string;
}

export interface DocumentReaderResponse {
  node_id: string;
  paper_id: number | null;
  title: string;
  source_url?: string | null;
  has_pdf: boolean;
  pdf_path?: string | null;
  page_count: number;
  pages: Array<{ page: number; text: string; char_count?: number }>;
  raw_text: string;
  highlights: Array<{ node_id: string; title: string; excerpt: string; page_reference: string }>;
}

export interface DocumentQAResponse {
  supported: boolean;
  answer: string;
  citations: Array<{ page: number; excerpt: string }>;
  analysis_mode: string;
}

export interface ResearchGapProposal {
  id: string;
  question: string;
  identified_gap: string;
  suggested_investigation: string;
  source_references: Array<{ node_id: string; title: string }>;
  caveat: string;
  analysis_mode: string;
}

export interface HypothesisProposal {
  id: string;
  title: string;
  statement: string;
  independent_variable: string;
  dependent_variable: string;
  controlled_conditions: string;
  validation_method: string;
  rationale: string;
  question_id?: string | null;
  evidence_ids: string[];
  is_verified_finding: boolean;
  analysis_mode: string;
}

export interface CopilotContextResponse {
  workspace_id: string;
  workspace_name: string;
  objective: string;
  selected_node: {
    id: string;
    node_type: string;
    title: string;
    summary?: string;
    status: string;
  } | null;
  workflow: any;
  pending_approvals: {
    agent_tasks: Array<{ id: string; agent: string; description: string }>;
    experiments: Array<{ id: string; name: string }>;
    organization: Array<{ id: string; kind: string; title: string }>;
    total: number;
  };
  relevant_memories: Array<{
    id: string;
    experiment_name: string;
    outcome: string;
    summary: string;
  }>;
  conflicts_count: number;
}

export interface CopilotChatResponse {
  reply: string;
  analysis_mode: string;
  grounded_sources: Array<{ id: string; node_type: string; title: string }>;
  proposed_actions: Array<{ key: string; label: string; target_id?: string | null }>;
  context: CopilotContextResponse;
}

export interface ClaimToNodePayload {
  claim_id: string;
  claim_text: string;
  source_reference: string;
  target_node_type: 'hypothesis' | 'question' | 'note';
}

// AI Agent Orchestration Types
export type AgentName = 
  | 'Librarian Agent'
  | 'Paper Analyst Agent'
  | 'Experiment Engineer Agent'
  | 'Reviewer Agent'
  | 'Research Strategist Agent';

export type TaskStatus = 
  | 'pending'
  | 'running'
  | 'proposed'
  | 'approved'
  | 'rejected'
  | 'paused'
  | 'cancelled'
  | 'completed';

export interface ProposedActionData {
  action_type: string;
  proposal_summary: string;
  node_data?: {
    node_type: ResearchNodeType;
    title: string;
    summary: string;
    status: string;
    source?: string;
    node_metadata?: Record<string, any>;
  };
  edge_data?: {
    source: string;
    target: string;
    label: string;
    edge_type: string;
  };
  details?: Record<string, any>;
  is_simulated?: boolean;
}

export interface AgentTaskResponse {
  id: string;
  workspace_id: string;
  agent_name: AgentName;
  task_description: string;
  status: TaskStatus;
  task_input: Record<string, any>;
  proposed_action: ProposedActionData;
  evidence_explanation: string;
  confidence_score: number;
  confidence_explanation: string;
  is_simulated: boolean;
  created_at: string;
  updated_at: string;
}

export interface AgentTaskCreatePayload {
  agent_name?: string;
  task_description: string;
  task_input?: Record<string, any>;
}

export interface AgentTaskEditPayload {
  task_description?: string;
  proposed_action?: Partial<ProposedActionData>;
  evidence_explanation?: string;
}

// Experiment Execution Types
export type ExperimentStatus = 'proposed' | 'approved' | 'running' | 'completed' | 'failed' | 'cancelled';

export interface PredictionPoint {
  timestamp: string;
  actual: number;
  baseline: number;
  enhanced: number;
  error_baseline: number;
  error_enhanced: number;
}

export interface ExperimentMetrics {
  task_type?: string;
  unit?: string;
  baseline_model: string;
  enhanced_model: string;
  baseline_mae_mw: number;
  enhanced_mae_mw: number;
  baseline_mae?: number;
  enhanced_mae?: number;
  mae_improvement_pct: number;
  baseline_rmse_mw: number;
  enhanced_rmse_mw: number;
  rmse_improvement_pct: number;
  baseline_r2: number;
  enhanced_r2: number;
  baseline_mape_pct: number;
  enhanced_mape_pct: number;
  baseline_accuracy?: number;
  enhanced_accuracy?: number;
  accuracy_improvement_pct?: number;
  baseline_f1?: number;
  enhanced_f1?: number;
  enhanced_precision?: number;
  enhanced_recall?: number;
  classes?: string[];
  comparison_items?: Array<Record<string, any>>;
  analysis?: {
    hypothesis_supported: boolean;
    conclusion: string;
    limitations: string[];
  };
  train_samples: number;
  test_samples: number;
  baseline_train_time_ms: number;
  enhanced_train_time_ms: number;
}

export interface DatasetColumnInfo {
  name: string;
  dtype: string;
  missing_count: number;
  missing_pct: number;
  unique_count: number;
  sample_values: any[];
}

export interface DatasetResponse {
  id: string;
  workspace_id: string;
  name: string;
  file_path: string;
  checksum: string;
  version: number;
  row_count: number;
  column_count: number;
  columns: DatasetColumnInfo[];
  default_target?: string | null;
  default_features: string[];
  preview_rows: Array<Record<string, any>>;
  is_builtin: boolean;
  is_duplicate?: boolean;
  created_at?: string | null;
}

export interface DatasetValidationResponse {
  compatible: boolean;
  issues: string[];
  warnings: string[];
  resolved_target?: string | null;
  resolved_features: string[];
  row_count: number;
  checksum: string;
}

export interface ExperimentComparisonResponse {
  baseline_run_id: string;
  candidate_run_id: string;
  compatible: boolean;
  warnings: string[];
  deltas: Record<string, any>;
  scientific_interpretation: string;
}

export interface ExperimentPassport {
  dataset_source: string;
  dataset_full_path: string;
  dataset_version: string;
  dataset_row_count: number;
  experiment_name: string;
  template_type: string;
  configuration: Record<string, any>;
  parameters: Record<string, any>;
  random_seed: number;
  code_version: string;
  configuration_hash: string;
  environment: {
    os: string;
    python_version: string;
    sklearn_version: string;
    numpy_version: string;
    cpu_cores: number;
    processor: string;
  };
  runtime_seconds: number;
  metrics: Record<string, any>;
  logs: string;
  error_information?: string | null;
  reproduction_status: string;
  executed_at: string;
}

export interface ExperimentRunResponse {
  id: string;
  workspace_id: string;
  name: string;
  template_type: string;
  status: ExperimentStatus;
  configuration: Record<string, any>;
  metrics: Partial<ExperimentMetrics>;
  passport?: ExperimentPassport;
  runtime_seconds: number;
  logs: string;
  predictions_summary: PredictionPoint[];
  error_message?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ExperimentProposePayload {
  name: string;
  template_type: string;
  configuration?: Record<string, any>;
}

// Research DNA & Snapshots Types
export interface WorkspaceSnapshot {
  id: string;
  workspace_id: string;
  event_type: string; // question_created, paper_added, hypothesis_created, experiment_approved, experiment_completed, result_created, hypothesis_updated, checkpoint
  title: string;
  description: string;
  node_count: number;
  edge_count: number;
  snapshot_data: {
    nodes: CanvasNodeResponse[];
    edges: CanvasEdgeResponse[];
    metadata?: Record<string, any>;
  };
  created_at: string;
}

export interface LineageChainStep {
  stage: 'question' | 'evidence' | 'hypothesis' | 'experiment' | 'result' | 'next_direction';
  node_id?: string | null;
  title?: string | null;
  summary?: string | null;
  status?: string | null;
  created_at?: string | null;
}

export interface ResearchDNALineageResponse {
  workspace_id: string;
  chain: LineageChainStep[];
  completeness_score: number;
  missing_stages: string[];
  total_nodes: number;
  total_edges: number;
  lineage_edges: Array<{
    id: string;
    source: string;
    target: string;
    label?: string;
    edge_type: string;
  }>;
}

// ==========================================
// Research Intelligence Types
// ==========================================

export type ConflictSeverity = 'direct_contradiction' | 'methodological_divergence' | 'conditional_discrepancy';
export type ConflictStatus = 'detected' | 'accepted' | 'dismissed' | 'edited';

export interface ConditionComparison {
  dataset_a?: string;
  dataset_b?: string;
  method_a?: string;
  method_b?: string;
  differing_conditions?: string;
}

export interface EvidenceConflict {
  id: string;
  workspace_id: string;
  claim_a_id: string;
  claim_b_id: string;
  paper_a_id?: string | null;
  paper_b_id?: string | null;
  claim_a_text: string;
  claim_b_text: string;
  excerpt_a: string;
  excerpt_b: string;
  source_a: string;
  source_b: string;
  condition_comparison: ConditionComparison;
  conflict_explanation: string;
  severity: ConflictSeverity;
  status: ConflictStatus;
  researcher_notes?: string | null;
  created_at: string;
  updated_at: string;
}

export interface EvidenceConflictUpdatePayload {
  status: ConflictStatus;
  researcher_notes?: string;
  conflict_explanation?: string;
}

export type MemoryOutcome = 'success' | 'failure' | 'bugfix';

export interface ResearchMemory {
  id: string;
  workspace_id: string;
  experiment_id: string;
  experiment_name: string;
  outcome: MemoryOutcome;
  error_pattern?: string | null;
  error_message?: string | null;
  solution_summary?: string | null;
  bugfix_notes?: string | null;
  configuration_snapshot: Record<string, any>;
  metrics_summary: Record<string, any>;
  tags: string[];
  created_at: string;
}

export interface ErrorDiagnosisRequest {
  error_message: string;
}

export interface ErrorDiagnosisResponse {
  matched: boolean;
  confidence: number;
  matched_error_pattern?: string | null;
  suggested_solution?: string | null;
  bugfix_notes?: string | null;
  source_experiment_id?: string | null;
  source_experiment_name?: string | null;
  explanation: string;
}

export type RecommendationType = 'feature_expansion' | 'architecture_ablation' | 'hyperparameter_tuning';
export type RecommendationStatus = 'proposed' | 'approved' | 'rejected' | 'executed';

export interface ExperimentRecommendation {
  id: string;
  workspace_id: string;
  source_experiment_id: string;
  title: string;
  recommendation_type: RecommendationType;
  research_question: string;
  motivating_result: string;
  what_will_change: string;
  what_will_remain_fixed: string;
  expected_value: string;
  estimated_resources: string;
  proposed_configuration: Record<string, any>;
  status: RecommendationStatus;
  researcher_feedback?: string | null;
  created_at: string;
  updated_at: string;
}

export interface RecommendationActionPayload {
  status: RecommendationStatus;
  researcher_feedback?: string;
  proposed_configuration?: Record<string, any>;
}

// ==========================================
// Workspace Management, Export & Sharing Types
// ==========================================

export type ViewMode = 'overview' | 'graph' | 'topic' | 'list';

export interface WorkspaceUpdatePayload {
  name?: string;
  description?: string;
  domain?: string;
}

export interface AgentTrustScore {
  workspace_id: string;
  trust_score: number;
  rating: string;
  total_tasks: number;
  accepted_tasks: number;
  rejected_tasks: number;
  pending_tasks: number;
  validated_results: number;
  failed_results: number;
  acceptance_rate: number;
  validation_rate: number;
  compliance_rate: number;
  formula: string;
  breakdown: {
    acceptance_component: {
      weight: string;
      accepted_proposals: number;
      rejected_proposals: number;
      rate_percent: number;
      contribution_points: number;
    };
    validation_component: {
      weight: string;
      successful_experiments: number;
      failed_experiments: number;
      rate_percent: number;
      contribution_points: number;
    };
    compliance_component: {
      weight: string;
      sandboxed_execution: string;
      arbitrary_shell_attempts: number;
      rate_percent: number;
      contribution_points: number;
    };
  };
  explanation: string;
}

export interface ShareLinkResponse {
  share_token: string;
  workspace_id: string;
  workspace_name: string;
  read_only_path: string;
  sharing_type: string;
  created_at: string;
  disclaimer: string;
}

export interface SharedWorkspaceResponse {
  workspace: Pick<WorkspaceResponse, 'id' | 'name' | 'description' | 'domain'>;
  graph: {
    nodes: Array<Pick<CanvasNodeResponse, 'id' | 'node_type' | 'title' | 'summary' |
      'status' | 'source' | 'position_x' | 'position_y' | 'node_metadata'>>;
    edges: Array<Pick<CanvasEdgeResponse, 'id' | 'source' | 'target' | 'label' | 'edge_type'> &
      Partial<Pick<CanvasEdgeResponse, 'source_handle' | 'target_handle'>>>;
  };
}

export interface ImportBundleResult {
  message: string;
  workspace_id: string;
  name: string;
  domain: string;
  imported_counts: {
    nodes: number;
    edges: number;
    papers: number;
    experiments: number;
    snapshots: number;
  };
}


