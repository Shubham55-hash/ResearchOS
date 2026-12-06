# ResearchOS — Development Status

## Project Status: MVP Completed, Hardened & Verified ✅

All core requirements and capabilities specified for the ResearchOS MVP have been implemented, audited for edge-case defects, hardened with regression tests, and verified end-to-end.

---

### Implementation Summary by Milestone

#### Milestone 1: Core Architecture & UI Shell
- **FastAPI Backend**: Modular structure with SQLAlchemy ORM, SQLite database, Pydantic v2 validation, CORS middleware, and environment configuration.
- **React Frontend**: Clean, responsive light workstation design with soft neutral background, white cards, subtle borders, and restrained teal accent.
- **Navigation & Controls**: Floating top navigation, workspace selector, live search input, contextual inspector, and agent activity timeline.

#### Milestone 2: Interactive Research Canvas
- **React Flow / XYFlow Integration**: 9 specialized node types (`paper`, `question`, `hypothesis`, `dataset`, `code`, `note`, `experiment`, `result`, `topic`).
- **Graph Interactions**: Drag-and-drop node creation, edge connections, title/summary editing, node deletion, topic clustering, and minimap navigation.
- **Persistence**: Real-time bidirectional synchronization with SQLite database for workspaces, nodes, edges, and coordinates.

#### Milestone 3: Paper Ingestion & Structured Analyst
- **PyMuPDF Extraction**: Ingestion of open-access PDFs and paper URLs.
- **Structured Paper Analyst**: Extraction of research question, methodology, main findings, dataset, limitations, key claims, and grounded evidence citations.
- **Researcher Workflow**: 1-click conversion of extracted claims into editable canvas nodes.
- **Basic Extraction Mode**: Rule-based local text processing fallback when no external LLM API key is configured.

#### Milestone 4: AI Agent Orchestration & Researcher Governance
- **5 Specialist Agents**: Librarian Agent, Paper Analyst Agent, Experiment Engineer Agent, Reviewer Agent, and Research Strategist Agent.
- **Agent Controller**: Automatic specialist dispatching, task tracking, confidence scoring with rationale explanations.
- **Researcher Governance**: Strict researcher authorization controls (Approve, Reject, Edit Proposal, Pause, Resume, Cancel). Zero arbitrary shell/code execution.

#### Milestone 5: Deterministic CPU Experiment Execution
- **CPU-Only Execution**: Python experiment runner for time-series demand forecasting using `experiments/datasets/electricity_demand.csv` (2,160 rows).
- **Model Comparison**: Autoregressive Ridge baseline versus Feature-Enhanced HistGradientBoosting / RandomForest with real metrics (MAE, RMSE, $R^2$, MAPE).
- **Execution Safeguards**: Mandatory researcher approval, parameter validation, process isolation, and live log streaming.

#### Milestone 6: Experiment Passport & Research DNA Time Machine
- **Experiment Passport**: Cryptographic audit records with dataset SHA-256 fingerprint, configuration canonical hash, runtime environment audit, and `reproducible_cpu_deterministic` certification.
- **What-If Reruns**: Rerunning with seed or hyperparameter variations generates distinct linked experiment runs.
- **Research DNA Lineage**: Canonical 6-stage research sequence (`Question → Evidence → Hypothesis → Experiment → Result → Next Experiment`) with auto-connect.
- **Time Machine Replay Mode**: Step forward and backward through immutable graph history checkpoints in read-only mode, guaranteeing live research graph safety.

#### Milestone 7: Research Intelligence Suite
- **Evidence Conflict Detector**: Cross-paper claim comparison detecting directional opposition with condition differentiation (`conditional_discrepancy` vs `direct_contradiction`) to prevent false alarms. Researcher Accept / Dismiss / Edit actions.
- **Research Memory & Error Diagnostician**: Persistent failure and bugfix memory with interactive error query matching.
- **Next-Best-Experiment Engine**: Rule-based proposals across 6 mandatory scientific dimensions with 1-click canvas materialization.

#### Milestone 8: MVP Completion & Defect Hardening
1. **Global Search**:
   - Live query input in floating navigation matching papers, questions, notes, tags, hypotheses, and experiments.
   - Smooth animated camera centering (`setCenter(x, y, { zoom: 1.15, duration: 800 })`) and automatic Contextual Inspector opening.
   - **Keyboard Shortcut**: Global `Cmd+K` / `Ctrl+K` listener focuses search anywhere in the workstation.
2. **View Modes**:
   - `⊞ Full Graph`: Unconstrained infinite React Flow canvas.
   - `🎯 Focused Topic`: Subgraph highlighting nodes belonging to a selected topic cluster while gently dimming unrelated nodes.
   - `☰ List / Grid View`: Comprehensive tabular view with category filter tabs, search filter, column sorting, and direct action shortcuts ("Focus Canvas", "Inspect", "Passport", "Run").
3. **Workspace Management**:
   - Create new workspace dialog.
   - Inline workspace renaming (`PUT /api/v1/workspaces/{id}`).
   - Save, resume, and instant switching across workspaces.
4. **Scientific Export**:
   - Research Synthesis (`GET /export/synthesis`): Structured Markdown report mapping both standard and flat execution metrics keys.
   - Bibliography (`GET /export/bibliography`): Standard BibTeX (`.bib`) and APA citation formats.
   - Experiment Results (`GET /export/experiments?format=csv|json`): Empirical metrics table supporting flat metrics from local CPU runners.
   - Graph Connections (`GET /export/graph`): Nodes, edges, and graph adjacency list JSON.
   - Research Timeline (`GET /export/timeline`): Chronological milestone log.
5. **Sharing & Portability**:
   - **Offline Portable Bundle**: Full workspace export to `.researchos.json` and lossless offline local import (`POST /api/v1/workspaces/import`) restoring all 8 entities: nodes, edges, papers, experiments, snapshots, evidence conflicts, research memories, recommendations, and agent tasks.
   - **Read-Only Collaborative Link**: Cryptographic share token generation (`POST /share/link`) and read-only snapshot retrieval (`GET /shared/{token}`).
   - **Share Registry Persistence**: Share tokens backed by persistent disk registry (`researchos_shares.json`) to survive process reboots and uvicorn reloads.
6. **Agent Trust Score**:
   - Transparent, empirical evaluation formula:
     $$\text{Trust Score} = 0.50 \times \text{AcceptanceRate} + 0.40 \times \text{ValidationRate} + 0.10 \times \text{ComplianceRate}$$
   - Transparent point attribution breakdown dialog showing exact calculations with zero arbitrary synthetic scores.

---

### Defect Analysis & Fixes (Post-Phase Hardening)

1. **Issue 1: Blank Metrics in Exported CSV and Synthesis Report**
   - *Problem*: `export_experiments` (CSV) and `export_research_synthesis` (Markdown) looked strictly for standard keys (`m.get("mae")`), leaving columns blank or displaying `N/A` when real experiments from `ExperimentRunner` stored flat metrics (`enhanced_mae_mw`, `enhanced_rmse_mw`, `baseline_mae_mw`, `mae_improvement_pct`).
   - *Fix*: Updated `backend/app/api/export_share.py` to extract from flat runner keys with fallback to standard keys.
   - *Verification*: Added regression test `test_real_runner_flat_metrics_export_regression`.

2. **Issue 2: Lossy Portable Bundle Import**
   - *Problem*: `export_portable_bundle` packaged `evidence_conflicts`, `research_memories`, `recommendations`, and `agent_tasks`, but `import_portable_bundle` only restored nodes, edges, papers, experiments, and snapshots, dropping intelligence entities.
   - *Fix*: Implemented restoration of all four intelligence and task entity collections in `backend/app/api/export_share.py` with foreign key safeguards.
   - *Verification*: Added regression test `test_full_portable_bundle_entity_restoration_regression`.

3. **Issue 3: Ephemeral Read-Only Share Token Invalidation on Server Reload**
   - *Problem*: `_SHARE_REGISTRY` was an in-memory dictionary. Any server restart or uvicorn worker reload wiped active share tokens, causing `404 Share token not found`.
   - *Fix*: Added persistent disk caching via `researchos_shares.json` in `backend/app/api/export_share.py`.
   - *Verification*: Added regression test `test_share_token_persistence_across_cache_reload_regression`.

4. **Issue 4: Inactive `Cmd+K` / `Ctrl+K` Search Shortcut**
   - *Problem*: UI displayed a `⌘K` badge inside the search input, but no global window listener existed to focus the search input.
   - *Fix*: Added global `keydown` event listener in `frontend/src/components/navigation/TopNav.tsx`.

5. **Issue 5: Unhandled 404 & Missing Authorization Strip on Proposed Agent Nodes**
   - *Problem*: Speculative agent proposals displayed on the canvas as suggested cards (`proposal-${task.id}`) failed to receive `is_proposal` flags, causing them to render an active `Passport` button before being approved or executed on CPU. Clicking `Passport` triggered a 404 API error dialog.
   - *Fix*: 
     - Added `is_proposal: true`, `task_id`, `onApproveProposal`, and `onRejectProposal` in `ResearchCanvas.tsx`.
     - Connected 1-click `Approve` and `Reject` controls directly on proposed canvas cards and in `ContextualInspector.tsx`.
     - Hardened backend `experiments.py` to resolve canvas node IDs via `node_metadata['run_id']` and return a safe proposed state for speculative IDs.
     - Enhanced `ExperimentPassportDialog.tsx` to display a clean "Execution Pending" state with direct 1-click access to the Experiment Runner instead of throwing raw 404 errors.
   - *Verification*: Added regression test `test_proposal_node_passport_and_node_lookup_regression`. Passed all 26 backend tests and Vite production build.

---

## Verification & Quality Assurance

### 1. Automated 13-Stage End-to-End Demo (`backend/demo_e2e.py`)
- **Status**: **13/13 stages passed** (`Exit code 0`):
  1. Create Research Workspace
  2. Ingest Scientific Paper & Extract Structured Analysis
  3. Canvas Graph Hydration from SQLite
  4. Agent Orchestration & Proposal Creation
  5. Researcher Audit & Proposal Approval
  6. CPU Experiment Execution (Baseline vs Feature-Enhanced)
  7. Audit Experiment Passport (Dataset & Config Fingerprints)
  8. What-If Rerun with Seed Variation
  9. Research Intelligence Synthesis & Materialization
  10. Agent Trust Score Evaluation
  11. Export Scientific Assets & Portable Bundle
  12. Offline Portable Bundle Lossless Import Verification (nodes, edges, papers, experiments, snapshots, memories, recs, tasks)
  13. Read-Only Collaborative Share Link Verification

### 2. Backend Pytest Suite
- **Status**: **26/26 tests passed** (100% pass rate in 16.51s):
  - `test_mvp_completion.py` (8 tests):
    - `test_workspace_rename_and_crud`
    - `test_agent_trust_score_breakdown`
    - `test_export_assets_synthesis_and_bibliography`
    - `test_portable_bundle_export_and_import`
    - `test_read_only_share_link`
    - `test_real_runner_flat_metrics_export_regression`
    - `test_full_portable_bundle_entity_restoration_regression`
    - `test_share_token_persistence_across_cache_reload_regression`
  - `test_research_intelligence.py` (3 tests):
    - `test_evidence_conflict_detector_and_condition_differentiation`
    - `test_research_memory_storage_and_error_diagnosis`
    - `test_next_best_experiment_engine_and_materialization`
  - `test_passport_and_dna.py` (5 tests):
    - `test_experiment_passport_generation`
    - `test_research_dna_lineage_and_auto_connect`
    - `test_snapshots_chronology_and_safe_restoration`
    - `test_api_snapshots_and_passport_endpoints`
    - `test_proposal_node_passport_and_node_lookup_regression` *(New)*
  - `test_experiment_runner.py` (1 test):
    - `test_experiment_proposal_approval_and_execution_lifecycle`
  - `test_agent_orchestration.py` (3 tests):
    - `test_agent_specialist_routing_and_task_attributes`
    - `test_researcher_controls_and_approval_materialization`
    - `test_researcher_reject_and_cancel_transitions`
  - `test_paper_ingestion.py` (1 test):
    - `test_pdf_upload_and_structured_analysis`
  - `test_canvas_persistence.py` (2 tests):
    - `test_workspaces_crud_and_seeding`
    - `test_canvas_nodes_and_edges_persistence`
  - `test_health.py` (3 tests):
    - `test_root_endpoint`
    - `test_health_check_endpoint`
    - `test_api_v1_health_check_endpoint`

### 3. Frontend Production Build
- **Command**: `npm run build` (`tsc && vite build`)
- **Status**: **Success (0 errors)** in 34.33s.
- **Output**: Production bundle in `frontend/dist/`.
