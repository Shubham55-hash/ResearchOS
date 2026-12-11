export type DemoSpeed = 0.5 | 1 | 1.5 | 2;
export type DemoModeType = 'recorded' | 'live';

export interface DemoScene {
  id: string;
  title: string;
  explanation: string;
  whyItMatters: string;
  targetSelector: string;
  verifySelector?: string;
  typingPrompt?: string;
  actionType:
    | 'create_workspace'
    | 'import_paper'
    | 'analyze_document'
    | 'extract_evidence'
    | 'open_team'
    | 'open_conflicts'
    | 'create_hypothesis'
    | 'run_experiment'
    | 'view_results'
    | 'open_passport'
    | 'open_timemachine'
    | 'next_best_experiment';
}

export const DEMO_SCENES: DemoScene[] = [
  {
    id: 'scene-1-workspace',
    title: '1. Create Research Workspace',
    explanation: 'Creating an isolated workspace "Intelligent Energy Demand Forecasting" with a clear scientific objective.',
    whyItMatters: 'ResearchOS organizes papers, hypotheses, and experiments around an explicit research objective.',
    targetSelector: '[data-demo-id="new-workspace-btn"]',
    typingPrompt: 'Improving Electricity Demand Forecasting Using Machine Learning',
    verifySelector: '[data-demo-id="import-paper-btn"]',
    actionType: 'create_workspace',
  },
  {
    id: 'scene-2-import',
    title: '2. Import Scientific Literature',
    explanation: 'Importing a scientific paper on electricity demand forecasting and placing it on the canvas.',
    whyItMatters: 'Literature is immediately structured as a graph node rather than buried in folders.',
    targetSelector: '[data-demo-id="import-paper-btn"]',
    actionType: 'import_paper',
  },
  {
    id: 'scene-3-analyze',
    title: '3. AI Document Understanding',
    explanation: 'Analyzing the imported paper to extract summary, key findings, entities, and relevance.',
    whyItMatters: 'Researchers get grounded, non-fabricated insights linked to source pages.',
    targetSelector: '[data-demo-id="inspector-toggle-btn"]',
    actionType: 'analyze_document',
  },
  {
    id: 'scene-4-evidence',
    title: '4. Intelligent Knowledge Canvas',
    explanation: 'Extracting verifiable evidence nodes and connecting them to the source paper.',
    whyItMatters: 'Duplicate-safe extraction keeps the knowledge graph clean and traceable.',
    targetSelector: '[data-demo-id="auto-layout-btn"]',
    actionType: 'extract_evidence',
  },
  {
    id: 'scene-5-agents',
    title: '5. Evolving AI Research Team',
    explanation: 'Inspecting specialized agents, task routing, and performance evaluation.',
    whyItMatters: 'Agent performance is tracked deterministically and requires human approval for lifecycle changes.',
    targetSelector: '[data-demo-id="sidebar-agents-btn"]',
    actionType: 'open_team',
  },
  {
    id: 'scene-6-conflicts',
    title: '6. Evidence Conflict Detection',
    explanation: 'Comparing claims across sources to surface methodological disagreements.',
    whyItMatters: 'Prevents overlooking contradictory findings before designing experiments.',
    targetSelector: '[data-demo-id="sidebar-intelligence-btn"]',
    actionType: 'open_conflicts',
  },
  {
    id: 'scene-7-hypothesis',
    title: '7. Hypothesis Generation',
    explanation: 'Adding a testable hypothesis: GBDT with weather & lag features will reduce forecasting MAE vs Ridge.',
    whyItMatters: 'Hypotheses explicitly bridge literature evidence to controlled experiments.',
    targetSelector: '[data-demo-id="add-node-btn"]',
    typingPrompt: 'HistGradientBoosting with weather & lag features lowers MAE vs Ridge',
    actionType: 'create_hypothesis',
  },
  {
    id: 'scene-8-experiment',
    title: '8. Experiment Design & CPU Execution',
    explanation: 'Proposing, approving, and executing a real local CPU time-series forecasting benchmark.',
    whyItMatters: 'Human approval is enforced before any experiment runs on local CPU.',
    targetSelector: '[data-demo-id="sidebar-experiments-btn"]',
    typingPrompt: 'Baseline: Ridge | Enhanced: HistGradientBoosting | Split: 80/20',
    actionType: 'run_experiment',
  },
  {
    id: 'scene-9-results',
    title: '9. Results & Evaluation',
    explanation: 'Linking measured MAE/RMSE/R² results back to the hypothesis and experiment.',
    whyItMatters: 'Every result node is backed by real metrics rather than fabricated claims.',
    targetSelector: '[data-demo-id="sidebar-canvas-btn"]',
    actionType: 'view_results',
  },
  {
    id: 'scene-10-passport',
    title: '10. Experiment Passport',
    explanation: 'Inspecting dataset checksums, hyperparameters, random seed, and environment specs.',
    whyItMatters: 'Guarantees full reproducibility for every experiment run.',
    targetSelector: '[data-demo-id="sidebar-experiments-btn"]',
    actionType: 'open_passport',
  },
  {
    id: 'scene-11-timemachine',
    title: '11. Research DNA & Time Machine',
    explanation: 'Stepping through saved workspace snapshots to inspect how the research graph evolved.',
    whyItMatters: 'Preserves complete research lineage without destructively overwriting history.',
    targetSelector: '[data-demo-id="sidebar-history-btn"]',
    actionType: 'open_timemachine',
  },
  {
    id: 'scene-12-next',
    title: '12. Continuous Scientific Discovery',
    explanation: 'ResearchOS transforms isolated research activities into a continuous, intelligent and reproducible discovery process.',
    whyItMatters: 'Next-Best-Experiment recommendations guide the next iteration.',
    targetSelector: '[data-demo-id="sidebar-intelligence-btn"]',
    actionType: 'next_best_experiment',
  },
];
