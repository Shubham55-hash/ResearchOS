# ResearchOS — UX & System Audit (`UX_AUDIT.md`)

## 1. Current Implementation Status

| Area | Status | Notes |
|---|---|---|
| **Workspaces & Persistence** | Fully functional | SQLite + SQLAlchemy (`workspaces`, `canvas_nodes`, `canvas_edges`), create, rename, duplicate, delete, portable JSON bundle import/export. |
| **Research Canvas (15 Node Types)** | Fully functional | React Flow canvas with Graph, Topic Focus, List & Grid views, global search (`Cmd+K`), and `ContextualInspector`. |
| **Paper Ingestion & Analysis** | Fully functional | PyMuPDF PDF extraction + URL ingestion + structured claims/questions/hypotheses. |
| **CPU Experiment Runner & Passport** | Fully functional | Local `scikit-learn` time-series forecasting (`HistGradientBoosting`, `RandomForest`, `Ridge`), approval gate, logs, metrics, and cryptographic `ExperimentPassport`. |
| **Reproduction, What-If & Recovery** | Implemented & tested | `/experiments/reproduce` (`method_demonstration` fidelity label), `/experiments/{id}/what-if`, `/experiments/{id}/recover` (`failure` + `fix` nodes). |
| **Dynamic Agent Team & Evolution** | Implemented & tested | `/workspaces/{id}/team` backend + `AgentTeamDialog` UI (active cards, lifecycle actions, specialist proposals, leaderboard, config rollback). |
| **Automatic Organization** | Implemented & tested | `/workspaces/{id}/organization/suggestions` + `OrganizationDialog` UI (TF-IDF clustering & relationship suggestions with approval). |
| **Research Intelligence & DNA** | Fully functional | Evidence Conflict Detector, Research Memory, Next-Best-Experiment, Research DNA Time Machine replay. |
| **Mobile Monitoring** | Partially implemented | Responsive layout works on smaller viewports; dedicated `/mobile` monitoring view is planned for a later phase. |

## 2. Identified Problems
1. **Canvas Edge Styling**: Global `stroke-dasharray` made all edges dashed instead of reserving dashed styling for proposed/animated edges.
2. **Duplicate Prop Wiring**: `ResearchCanvas.tsx` previously passed unused `onOpenIngestPaper` / `setOrganizationOpen` references.
3. **HTML Report Export**: Needed a clean self-contained HTML export distinguishing locally measured results from paper-reported claims.

## 3. Fixes Completed
- Reverted global `stroke-dasharray` in `frontend/src/index.css` so materialized edges remain solid while proposal/animated edges are dashed.
- Cleaned up `ResearchCanvas.tsx` and `apiClient.team` / `apiClient.organization` typing so `tsc && vite build` passes with 0 errors.
- Added `POST /workspaces/{id}/duplicate`, `GET /workspaces/{id}/export/report.html`, `/experiments/reproduce`, `/experiments/{id}/what-if`, and `/experiments/{id}/recover` with regression tests in `backend/tests/test_researchgraph_compliance.py`.

## 4. Remaining Blockers
- None blocking local CPU execution or core research workflows.

## 5. Features Requiring Later Improvement
- Dedicated `/mobile` monitoring route for one-tap mobile approvals.
- Live SSE/WebSocket streaming for long-running experiment logs (currently polling/synchronous).
- Multi-user authentication if deployed beyond local/LAN.
