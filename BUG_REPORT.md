# ResearchOS — Functional QA Audit & Bug Report (`BUG_REPORT.md`)

## 1. Verified Defects Fixed

### Bug 1: "Analyze document with AI" did not analyze the selected document
- **Severity**: High
- **Reproduction Steps**: Select a document node on the canvas -> open Inspector -> click "Analyze document with AI".
- **Root Cause**: `ContextualInspector.tsx` wired the button to `setPaperIngestDialogOpen(true)` instead of an analysis endpoint, and `papers.py` had no `POST /{node_id}/analyze` endpoint.
- **Changed Files**: `backend/app/api/papers.py`, `frontend/src/api/client.ts`, `frontend/src/components/inspector/ContextualInspector.tsx`, `backend/tests/test_document_analysis.py`.
- **Fix Implemented**: Added `POST /api/v1/workspaces/{id}/papers/{node_id}/analyze` with content-based classification, grounded summary generation, findings, tags, and SQLite persistence; wired Inspector button with loading/error/retry states.
- **Verification**: `test_document_analysis.py` passed (`1 passed`); `npm run build` passed (`0` TS errors).

### Bug 2: Unrelated business documents connected to scientific hypotheses & generic-word topic names
- **Severity**: High
- **Reproduction Steps**: Add a business PDF (`BASCH SPORTS TECHNOLOGIES PRIVATE LIMITED`) and a scientific hypothesis -> run Auto-Organization.
- **Root Cause**: `TfidfVectorizer` in `backend/app/services/organization.py` only used `stop_words="english"` and did not exclude `business_document` / `unknown` nodes from scientific relationship suggestions.
- **Changed Files**: `backend/app/services/organization.py`, `backend/tests/test_graph_connectivity.py`.
- **Fix Implemented**: Added company-suffix & generic-term stop words (`private`, `limited`, `technologies`, `sports`, etc.) and excluded `business_document` / `unknown` nodes from scientific relationship suggestions.
- **Verification**: `test_graph_connectivity.py` passed (`1 passed`).

### Bug 3: Global dashed edge styling applied to all canvas edges
- **Severity**: Low
- **Reproduction Steps**: View any materialized edge on the canvas.
- **Root Cause**: `stroke-dasharray: 6 4;` was applied globally to `.react-flow__edge-path` in `frontend/src/index.css`.
- **Changed Files**: `frontend/src/index.css`.
- **Fix Implemented**: Removed global `stroke-dasharray` so materialized edges remain solid while proposal/animated edges remain dashed.
- **Verification**: Verified in `index.css` and `npm run build`.

## 2. Full Test Suite & Build Verification
- **Backend (`pytest`)**: **35 passed, 1 warning in 10.65s** across all test files (`test_health.py`, `test_canvas_persistence.py`, `test_paper_ingestion.py`, `test_agent_orchestration.py`, `test_experiment_runner.py`, `test_passport_and_dna.py`, `test_research_intelligence.py`, `test_mvp_completion.py`, `test_organization.py`, `test_researchgraph_compliance.py`, `test_document_analysis.py`, `test_graph_connectivity.py`, `test_unified_workflow.py`).
- **Frontend (`npm run build`)**: `tsc && vite build` passed with **0 TypeScript errors**.

## 3. Remaining Limitations
- Scanned image-only PDFs without embedded text return `422` (no local OCR engine).
- Dedicated `/mobile` monitoring route and live SSE log streaming are queued for future phases.
