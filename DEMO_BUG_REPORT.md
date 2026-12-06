# ResearchOS — Interactive Demo Repair Report (`DEMO_BUG_REPORT.md`)

## 1. Root Causes Identified
1. **Infinite Scene Re-execution Loop**: `demoWsId`, `demoPaperId`, and `demoRunId` were stored in React `useState` inside `executeScene`'s dependency array, causing `Scene 1` to re-trigger `POST /workspaces` infinitely.
2. **Blind Timer Advancement**: Scenes previously advanced on a fixed `setTimeout` without awaiting async API calls, cursor movement, or React Flow camera updates.
3. **Disconnected Graph & Empty Dialogs**: Demo nodes lacked connecting `CanvasEdge` records, Paper B / Conflict detection / Agent tasks / Next-Best-Experiment recommendations were not seeded, and React Flow's `fitView` / `setCenter` camera controls were not wired.
4. **Virtual Cursor Stacking**: `VirtualCursor` was not rendered via `ReactDOM.createPortal(..., document.body)` above modal dialogs.

## 2. Fixes Implemented
- **`frontend/src/demo/demoData.ts`**: Created canonical, non-overlapping hierarchical research scenario (`DEMO_NODES`, `DEMO_EDGES`) with stable IDs and semantic relationships (`provides_evidence`, `motivates`, `contradicts_condition`, `formulates`, `supports`).
- **`frontend/src/demo/VirtualCursor.tsx`**: Rendered via `ReactDOM.createPortal(..., document.body)` at `z-[9999]` with `pointer-events: none`, hover halo, and click ripple.
- **`frontend/src/components/canvas/ResearchCanvas.tsx`**: Exposed `window.__researchosCamera` (`fitView` and `setCenter` via `useReactFlow()`).
- **`frontend/src/components/navigation/TopNav.tsx`**, **`LeftSidebar.tsx`**, **`CanvasToolbar.tsx`**: Added stable `data-demo-id` selectors for every scene target.
- **`frontend/src/demo/DemoOverlay.tsx`**: Rewrote as an `AbortController`-backed async state machine (`Locate -> Scroll -> Move Cursor -> Hover -> Click -> Execute Real Action -> Camera Focus/FitView -> Explain -> Advance`), seeding real Agent Tasks, Evidence Conflicts, CPU Experiment (`propose` -> `approve` -> `run`), Experiment Passport, Research DNA snapshots, and Next-Best-Experiment recommendations.

## 3. Scene-by-Scene Summary (12 Scenes)
1. **Scene 1**: Creates isolated `Intelligent Energy Demand Forecasting` workspace.
2. **Scene 2**: Imports Paper A (`demo-paper-a`) and pans camera (`setCenter`).
3. **Scene 3**: Analyzes Paper A via `/papers/{id}/analyze` and opens Inspector.
4. **Scene 4**: Materializes `demo-ev-1` connected via `provides_evidence`.
5. **Scene 5**: Submits real `Experiment Engineer Agent` task and opens `AgentTeamDialog`.
6. **Scene 6**: Adds Paper B + Evidence B, runs `/intelligence/conflicts/detect`, and opens Conflicts tab.
7. **Scene 7**: Adds Question, Hypothesis, Dataset, and connecting edges; pans camera.
8. **Scene 8**: Proposes, approves, and executes real CPU `HistGradientBoosting vs Ridge` experiment.
9. **Scene 9**: Returns to Graph view and runs `fitView` to reveal linked results.
10. **Scene 10**: Opens `ExperimentPassportDialog` for the executed run.
11. **Scene 11**: Opens `ResearchDNATimeMachine` to inspect saved workspace snapshots.
12. **Scene 12**: Generates Next-Best-Experiment recommendations, opens Recommendations tab, and fits full graph.

## 4. Verification & Remaining Limitations
- **Frontend Build (`npm run build`)**: Verified with `0` TypeScript errors.
- **Limitation**: End-to-end Playwright browser recording was not executed in this environment because Chrome remote debugging (`--remote-debugging-port=9222`) was not active; live verification can be run directly in the browser at `http://localhost:5173` via **Launch Demo** at `2x` speed.
