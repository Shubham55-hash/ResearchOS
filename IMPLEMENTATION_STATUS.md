# ResearchGraph implementation audit

Audit date: 2026-12-05. Scope: the supplied 18-feature request. Existing data must remain compatible.

## Architecture and gaps

React/Vite uses Zustand for workspace selection and dialogs, React Flow for graph rendering, and a shared HTTP client. FastAPI uses SQLAlchemy/SQLite. CanvasNode metadata can retain annotations without a second node model. ExperimentRun already owns configuration, metrics, logs and passports. WorkspaceSnapshot records graph history. ResearchMemory and recommendations already exist.

| Phase | Existing functionality | Missing or incomplete |
|---|---|---|
| A | Persistent node/edge CRUD, PDF ingestion, basic list/grid and topic highlighting | Six node kinds, annotations, real clustering and reviewed relationship suggestions, connected focus depth, metadata/full-text search |
| B | Five fixed specialists, persistent proposal tasks, approve/reject/edit/pause/cancel | Specialists currently produce simulated canned claims. No persistent agent registry, configuration versions, outcome scoring or evolution. Trust defaults to an unsupported 95 |
| C | Real CPU forecasting runner, approval, three regression estimators, logs, passports | Paper reproduction mapping, controlled what-if branches, classification templates, process cancellation/timeouts, failure/fix graph nodes |
| D | Snapshots, memory rows, heuristic conflicts and recommendations | Configuration lineage, failure/fix integration, evidence-grounded recommendations. Some recommendations contain invented resource estimates and changes the runner ignores |
| E | Workspace CRUD, JSON import/export, Markdown reports, token shares, responsive dialogs | Archive, complete sanitized reports, authenticated mobile monitoring, complete offline demo and verified compliance |

## Implementation sequence and verification gates

1. A: Extend existing node metadata and add a reviewed organization suggestion table. Implement deterministic TF-IDF similarity, topic management, annotations, search and graph focus. Verify isolation, persistence, rejection/acceptance and preservation of manual links. Build frontend.
2. B: Replace canned output with grounded local operations. Add persistent agent configurations and evaluations, approval-gated lifecycle/version changes and UI. Verify routing and score calculation from available evidence only.
3. C: Extend the runner through validated templates and immutable variation records. Add supported reproduction plans, failure/fix lineage and bounded execution. Verify execution, approval, cancellation and comparison conditions.
4. D: Integrate recorded results, failures, decisions and evolution with memory, snapshots and recommendations. Verify workspace scope and lineage.
5. E: Complete reporting, sharing and monitoring within explicit security boundaries. Run all suites and verify the demo. Document exact remaining limitations.

Tests must use a disposable database and copied datasets, never the user's researchos.db. No frontend test runner currently exists; TypeScript/Vite build and browser verification are distinct from automated interaction tests.

## Current progress

Audit and implementation plan recorded. Phase A in progress. Later phases have not yet been verified or completed. This file is a progress record, not a compliance certification.
