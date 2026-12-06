# ResearchGraph Compliance Matrix — ResearchOS

This document maps the official **ResearchGraph (Problem Statement 03)** requirements to the implemented features in **ResearchOS**.

| Requirement | Implemented Feature | Frontend Component | Backend Endpoint / Service | Status |
|---|---|---|---|---|
| **F01: Dynamic AI Agent Controller** | Centralized controller, task routing, lifecycle states, dynamic specialist proposals & approval | `AgentTeamDialog.tsx`, `AgentTimeline.tsx` | `/api/v1/workspaces/{id}/team`, `services/agents/registry.py` | Implemented and tested |
| **F02: Agent Performance & Evolution** | Deterministic weighted scoring, leaderboard, config versioning & rollback proposals | `AgentTeamDialog.tsx` | `/api/v1/workspaces/{id}/team/{agent_id}/action`, `/tasks/{id}/feedback` | Implemented and tested |
| **F03: Automatic Research Organization** | TF-IDF & keyword topic clustering, suggested relationships with approval workflow | `OrganizationDialog.tsx` | `/api/v1/workspaces/{id}/organization/suggestions`, `services/organization.py` | Implemented and tested |
| **F04: Complete Research Node System** | 15 node types (Paper, Webpage, Dataset, Code, Notebook, Question, Hypothesis, Evidence, Note, Experiment, Result, Failure, Fix, Topic, Agent Finding) | `ResearchNode.tsx`, `CanvasToolbar.tsx`, `ContextualInspector.tsx` | `/api/v1/workspaces/{id}/canvas` | Implemented and tested |
| **F05: Focused Research View Modes** | Graph, Topic Focus (with depth & type filters), List & Grid views, Global Search (`Cmd+K`) | `ResearchCanvas.tsx`, `WorkspaceListView.tsx`, `TopNav.tsx` | `/api/v1/workspaces/{id}/organization/search` | Implemented and tested |
| **F06: Experiment Reproduction Engine** | Structured reproduction plan from paper with fidelity label (`method_demonstration`, etc.) | `ExperimentRunnerDialog.tsx` | `POST /api/v1/workspaces/{id}/experiments/reproduce` | Implemented and tested |
| **F07: What-If Experiment Engine** | Natural-language what-if to controlled parameter variation, linked to parent run | `ExperimentRunnerDialog.tsx` | `POST /api/v1/workspaces/{id}/experiments/{run_id}/what-if` | Implemented and tested |
| **F08: Experiment Debugging & Recovery** | Failure categorization, linked `Failure` & `Fix` nodes, bounded recovery re-run | `ResearchNode.tsx` | `POST /api/v1/workspaces/{id}/experiments/{run_id}/recover` | Implemented and tested |
| **F09: Research Failure & Fix Memory** | Persistent memory of successes, failures, fixes, and warnings | `ResearchIntelligenceDialog.tsx` | `services/intelligence/research_memory.py` | Implemented and tested |
| **F10: Agent Transparency & Control** | Persistent Agent Activity Timeline with approve, reject, edit, pause, resume, cancel | `AgentTimeline.tsx` | `/api/v1/workspaces/{id}/agents` | Implemented and tested |
| **F11: Mobile Research Monitoring** | Responsive layout & mobile-accessible workspace/approval views | `App.tsx`, `TopNav.tsx` | All `/api/v1/workspaces` endpoints | Partially implemented |
| **F12: Sharing & Export** | Workspace duplicate, read-only share links, JSON bundle, Markdown, BibTeX, HTML report | `ExportAndShareDialog.tsx`, `WorkspaceSelector.tsx` | `/api/v1/workspaces/{id}/export/report.html`, `/duplicate`, `/share/link` | Implemented and tested |
| **F13: ResearchOS Innovations** | Experiment Passport, Research DNA / Time Machine, Evidence Conflict Detector, Next-Best-Experiment | `ExperimentPassportDialog.tsx`, `ResearchDNATimeMachine.tsx`, `ResearchIntelligenceDialog.tsx` | `experiments.py`, `snapshots.py`, `intelligence.py` | Implemented and tested |
