export interface DemoNodeSpec {
  id: string;
  node_type: 'paper' | 'evidence' | 'question' | 'hypothesis' | 'dataset' | 'note';
  title: string;
  summary: string;
  source: string;
  position_x: number;
  position_y: number;
  node_metadata: Record<string, any>;
}

export interface DemoEdgeSpec {
  id: string;
  source: string;
  target: string;
  label: string;
}

export const DEMO_WORKSPACE_PAYLOAD = {
  name: '[Guided Demo] Energy Demand Forecasting',
  domain: 'Energy & Machine Learning',
  description: 'Improving Electricity Demand Forecasting Using Machine Learning.',
};

export const RECORDED_ILLUSTRATIVE_RESULT = {
  mode: 'recorded' as const,
  label: 'Recorded Demonstration Scenario (Illustrative)',
  baselineModel: 'Ridge Regression',
  enhancedModel: 'HistGradientBoosting',
  baselineMaeMw: 94.76,
  enhancedMaeMw: 38.97,
  maeReductionPct: 58.9,
  rowsCount: 2160,
  summaryText:
    '[Recorded Demo] Illustrative benchmark: Ridge baseline 94.76 MW MAE vs HistGradientBoosting 38.97 MW MAE (58.9% error reduction). Switch to Live Execution Mode to train on CPU.',
};

export const DEMO_NODES: Record<string, DemoNodeSpec> = {
  paperA: {
    id: 'demo-paper-a',
    node_type: 'paper',
    title: 'Short-Term Electricity Demand Forecasting with Gradient Boosting',
    summary:
      'Evaluates HistGradientBoosting with lag and temperature features on hourly grid demand, reporting a 58% MAE reduction over linear baselines.',
    source: 'Bundled Demo Paper A (CC-BY)',
    position_x: 80,
    position_y: 60,
    node_metadata: {
      document_category: 'research_paper',
      tags: ['forecasting', 'gradient_boosting', 'electricity', 'weather'],
    },
  },
  paperB: {
    id: 'demo-paper-b',
    node_type: 'paper',
    title: 'Linear Autoregressive Baselines for Stationary Grid Load',
    summary:
      'Argues that Ridge and linear autoregressive models suffice under stationary seasonal load regimes without non-linear tree ensembles.',
    source: 'Bundled Demo Paper B (CC-BY)',
    position_x: 460,
    position_y: 60,
    node_metadata: {
      document_category: 'research_paper',
      tags: ['ridge', 'autoregressive', 'baseline', 'stationary'],
    },
  },
  evidenceA: {
    id: 'demo-ev-1',
    node_type: 'evidence',
    title: 'Evidence: GBDT Outperforms Linear Baselines on Electricity Demand',
    summary:
      'HistGradientBoosting with weather and lag features outperform linear baselines and reduce electricity demand forecasting MAE by 58% (38.97 MW vs 94.76 MW).',
    source: 'Bundled Demo Paper A (Page 4)',
    position_x: 80,
    position_y: 260,
    node_metadata: { page_reference: 'Page 4', source_document_id: 'demo-paper-a', method: 'HistGradientBoosting', dataset: 'Hourly Grid Demand' },
  },
  evidenceB: {
    id: 'demo-ev-2',
    node_type: 'evidence',
    title: 'Evidence: Tree Ensembles Underperform Ridge Under Stationary Load',
    summary:
      'Tree ensembles underperform linear Ridge baselines and increase variance on hourly electricity demand when seasonal temperature variance is stationary.',
    source: 'Bundled Demo Paper B (Page 7)',
    position_x: 460,
    position_y: 260,
    node_metadata: { page_reference: 'Page 7', source_document_id: 'demo-paper-b', method: 'Ridge Regression', dataset: 'Hourly Grid Demand' },
  },
  question: {
    id: 'demo-q-1',
    node_type: 'question',
    title: 'Research Question: Do GBDT + Weather Features Beat Ridge on Peak Load?',
    summary:
      'Investigating whether non-linear gradient boosting outperforms Ridge regression across non-stationary temperature regimes.',
    source: 'Research Objective',
    position_x: 270,
    position_y: 460,
    node_metadata: {},
  },
  hypothesis: {
    id: 'demo-hyp-1',
    node_type: 'hypothesis',
    title: 'Hypothesis: HistGradientBoosting Reduces Forecasting MAE vs Ridge',
    summary:
      'Independent: lag_hours [1,2,24], rolling_windows [6,24], temperature. Dependent: MAE, RMSE, R².',
    source: 'Evidence Synthesis',
    position_x: 270,
    position_y: 660,
    node_metadata: {},
  },
  dataset: {
    id: 'demo-ds-1',
    node_type: 'dataset',
    title: 'Dataset: Public Hourly Electricity Demand v1',
    summary: 'Hourly load (MW), temperature (°C), and calendar features with chronological 80/20 split.',
    source: 'public_electricity_demand_v1',
    position_x: 650,
    position_y: 660,
    node_metadata: { version: '1.0.0', split: '80/20 chronological' },
  },
};

export const DEMO_EDGES: DemoEdgeSpec[] = [
  { id: 'demo-e-1', source: 'demo-paper-a', target: 'demo-ev-1', label: 'provides_evidence' },
  { id: 'demo-e-2', source: 'demo-paper-b', target: 'demo-ev-2', label: 'provides_evidence' },
  { id: 'demo-e-3', source: 'demo-ev-1', target: 'demo-q-1', label: 'motivates' },
  { id: 'demo-e-4', source: 'demo-ev-2', target: 'demo-q-1', label: 'contradicts_condition' },
  { id: 'demo-e-5', source: 'demo-q-1', target: 'demo-hyp-1', label: 'formulates' },
  { id: 'demo-e-6', source: 'demo-ds-1', target: 'demo-hyp-1', label: 'supports' },
];
