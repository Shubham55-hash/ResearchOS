# ResearchOS — 40-Feature Specification & Verification Tracker

Single source of truth mapping all 10 modules (40 features) to their current repository status.

## Module 01 — Workspace & Onboarding (4)
1. **Workspace Management** — Implemented & Tested (`workspaces.py`, `WorkspaceSelector.tsx`, bulk delete, duplicate, rename)
2. **Guided Research Onboarding** — Implemented & Built (`WorkspaceOnboarding.tsx`)
3. **Research Overview Dashboard** — Implemented & Built (`WorkspaceOverview.tsx`, `workflow_service.py`)
4. **Research Progress Tracking** — Implemented & Tested (`ResearchProgressBar.tsx`, `test_unified_workflow.py`)

## Module 02 — Visual Research Canvas (6)
5. **Interactive Knowledge Graph** — Implemented & Tested (`ResearchCanvas.tsx`, `test_canvas_persistence.py`)
6. **Research Node System (15 types)** — Implemented & Built (`ResearchNode.tsx`, `CanvasToolbar.tsx`)
7. **Semantic Graph Relationships** — Implemented & Tested (`test_graph_connectivity.py`)
8. **Automatic Graph Layout** — Implemented & Built (`Auto Layout` in `ResearchCanvas.tsx` & `DemoOverlay.tsx`)
9. **Automatic Topic Organization** — Implemented & Tested (`organization.py`, `OrganizationDialog.tsx`, `test_organization.py`)
10. **Contextual Node Inspector** — Implemented & Built (`ContextualInspector.tsx`, 4 tabs)

## Module 03 — Document Intelligence (5)
11. **Document and Paper Ingestion** — Implemented & Tested (`papers.py`, `test_paper_ingestion.py`)
12. **Intelligent Document Classification** — Implemented & Tested (`_classify_document`, `test_document_analysis.py`)
13. **AI Document Analysis** — Implemented & Tested (`POST /papers/{id}/analyze`, `test_document_analysis.py`)
14. **Evidence and Fact Extraction** — Implemented & Tested (`POST /papers/{id}/extract-facts`, 10x dedup in `test_fact_extraction.py`)
15. **Document Reader and Question Answering** — Implemented & Tested (`GET /read`, `POST /ask`, `ContextualInspector.tsx`, `test_reader_and_mobile.py`)

## Module 04 — Research Reasoning (3)
16. **Research Question & Gap Identification** — Implemented & Built (`PaperIngestDialog.tsx`, `ResearchNode.tsx`)
17. **Hypothesis Generation** — Implemented & Tested (`test_unified_workflow.py`)
18. **Research Copilot** — Implemented & Built (`ContextualInspector.tsx` + `GET /workflow`)

## Module 05 — Evolving AI Agents (5)
19. **Specialized Research Agent Team** — Implemented & Tested (`agent_team.py`, `AgentTeamDialog.tsx`)
20. **Intelligent Agent Controller** — Implemented & Tested (`controller.py`, `test_agent_orchestration.py`)
21. **Agent Performance Evaluation** — Implemented & Tested (`registry.py`, `AgentTrustScoreDialog.tsx`)
22. **Dynamic Agent Evolution** — Implemented & Built (`AgentTeamDialog.tsx`, rollback proposals)
23. **Agent Transparency and Human Control** — Implemented & Tested (`AgentTimeline.tsx`)

## Module 06 — Experiment Engine (5)
24. **Dataset Management** — Implemented & Tested (`electricity_demand.csv` validation)
25. **Experiment Design and Reproduction** — Implemented & Tested (`POST /experiments/reproduce`, `test_researchgraph_compliance.py`)
26. **Real Experiment Execution** — Implemented & Tested (`LocalExperimentRunner`, `test_experiment_runner.py`)
27. **Result Analysis and Comparison** — Implemented & Built (`ExperimentRunnerDialog.tsx`, Recharts)
28. **What-If Experimentation and Debugging** — Implemented & Tested (`what-if` & `recover` endpoints)

## Module 07 — Research Continuity (3)
29. **Experiment Passport** — Implemented & Tested (`ExperimentPassportDialog.tsx`, `test_passport_and_dna.py`)
30. **Research DNA & Time Machine** — Implemented & Tested (`ResearchDNATimeMachine.tsx`, `snapshots.py`)
31. **Persistent Research Memory** — Implemented & Tested (`research_memory.py`, `test_research_intelligence.py`)

## Module 08 — Research Intelligence (2)
32. **Evidence Conflict Detector** — Implemented & Tested (`conflict_detector.py`, `test_research_intelligence.py`)
33. **Next-Best-Experiment** — Implemented & Tested (`next_best_experiment.py`, `ResearchIntelligenceDialog.tsx`)

## Module 09 — Product Utilities (3)
34. **Research Search and View Modes** — Implemented & Tested (`TopNav.tsx`, `WorkspaceListView.tsx`, `test_mvp_completion.py`)
35. **Research Sharing and Export** — Implemented & Tested (`export_share.py`, `ExportAndShareDialog.tsx`, HTML/Markdown/JSON/BibTeX)
36. **Mobile Research Monitoring** — Implemented & Built (`MobileMonitorView.tsx` on `/mobile`, `LeftSidebar.tsx`)

## Module 10 — Interactive Guided Demo (4)
37. **One-Click Demo Mode** — Implemented & Built (`Launch Demo` + `demoData.ts`)
38. **Virtual Cursor and Automated Interaction** — Implemented & Built (`VirtualCursor.tsx` portal)
39. **Demo Camera and Scene Orchestration** — Implemented & Built (`DemoOverlay.tsx` + `window.__researchosCamera`)
40. **Demo Playback and Recovery** — Implemented & Built (Play/Pause/Prev/Next/Restart/Speed/Take control/Retry scene)
