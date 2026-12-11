# ResearchOS

**ResearchOS** is an AI-powered visual research workspace designed to empower researchers throughout the complete scientific journey:

$$\text{Collect} \longrightarrow \text{Organize} \longrightarrow \text{Understand} \longrightarrow \text{Experiment} \longrightarrow \text{Learn} \longrightarrow \text{Share}$$

The system connects scientific papers, questions, hypotheses, datasets, code, AI specialist agents, experiment runs, reproduction passports, and research memory on an interactive, persistent infinite canvas.

---

## Architecture Overview

```
ResearchOS/
├── backend/                       # FastAPI backend application
│   ├── app/
│   │   ├── api/                   # RESTful API endpoints
│   │   │   ├── workspaces.py      # Workspace lifecycle & rename CRUD
│   │   │   ├── canvas.py          # Canvas nodes, edges, batch positions
│   │   │   ├── papers.py          # Paper ingestion & PDF extraction
│   │   │   ├── agents.py          # Specialist agent orchestration & trust score
│   │   │   ├── experiments.py     # CPU experiment execution & logs
│   │   │   ├── passports.py       # Experiment Passport & reproduction audit
│   │   │   ├── snapshots.py       # Research DNA & snapshot time machine
│   │   │   ├── intelligence.py    # Conflict detector, memory, next-best-exp
│   │   │   └── export_share.py    # Scientific exports, bundle, & share links
│   │   ├── models/                # SQLAlchemy ORM models (SQLite)
│   │   ├── schemas/               # Pydantic v2 data transfer schemas
│   │   ├── services/              # Domain logic & engines
│   │   │   ├── agents/            # Specialist agent implementations & controller
│   │   │   ├── experiments/       # CPU experiment runner & metrics engine
│   │   │   ├── intelligence/      # Conflict detector, memory, recommendation engine
│   │   │   ├── paper_analyst.py   # PyMuPDF parser & structured claim extractor
│   │   │   ├── passport_service.py# Cryptographic reproduction passports
│   │   │   └── snapshot_service.py# Graph lineage & snapshot time machine
│   │   ├── config.py              # Application settings
│   │   ├── database.py            # SQLite engine & session factory
│   │   └── main.py                # FastAPI entrypoint & CORS middleware
│   ├── tests/                     # Comprehensive Pytest suite (22 tests)
│   ├── demo_e2e.py                # Automated 13-stage end-to-end demo verification
│   ├── requirements.txt           # Python backend dependencies
│   ├── .env.example               # Backend configuration template
│   └── researchos.db              # SQLite persistence database
├── frontend/                      # React + TypeScript + Vite frontend
│   ├── src/
│   │   ├── api/                   # Typed API client
│   │   ├── components/
│   │   │   ├── canvas/            # React Flow canvas, custom nodes, list view, toolbar
│   │   │   ├── dialogs/           # Workstation modals (Search, Export, Trust Score, etc.)
│   │   │   ├── inspector/         # Contextual right-side node & experiment inspector
│   │   │   ├── navigation/        # Floating top nav, global search, workspace selector
│   │   │   └── timeline/          # Agent activity timeline & researcher controls
│   │   ├── store/                 # Zustand global application state
│   │   ├── types/                 # TypeScript interfaces
│   │   ├── App.tsx                # Workstation shell & dialog manager
│   │   ├── main.tsx               # Application root
│   │   └── index.css              # Tailwind CSS stylesheet
│   ├── package.json               # Node packages & build scripts
│   ├── tsconfig.json              # Strict TypeScript configuration
│   ├── vite.config.ts             # Vite build & proxy settings
│   └── .env.example               # Frontend environment template
└── experiments/                   # Local CPU benchmark execution artifacts
    └── datasets/
        └── electricity_demand.csv # 2,160 hourly records (90 days) public benchmark
```

---

## Technology Stack

- **Frontend**:
  - React 18, TypeScript, Vite
  - Tailwind CSS (Premium light workstation styling, subtle teal accents)
  - React Flow / `@xyflow/react` (Infinite canvas with custom node cards, minimap, controls)
  - Zustand (Reactive state management)
  - Recharts (Interactive metric charts, out-of-time forecast curves)
  - Lucide React (Scientific workstation icon set)
- **Backend**:
  - Python 3.11+ (Python 3.13 tested)
  - FastAPI, Starlette, Uvicorn (High-performance asynchronous API)
  - SQLAlchemy 2.0 (Relational ORM)
  - SQLite (Zero-configuration local persistence)
  - PyMuPDF (`fitz`) (Fast local PDF parsing & claim extraction)
  - Scikit-learn, NumPy, Pandas (Deterministic CPU machine learning)
- **Design Philosophy**:
  - Zero paid API dependencies required for core functionality.
  - CPU-only execution executable on any modern laptop.
  - Transparent empirical calculations (no black-box synthetic trust scores).

---

## Prerequisites

- **Python**: 3.11+ (Python 3.13 tested)
- **Node.js**: v18+ (Node v22 tested)
- **Package Manager**: npm

---

## Quickstart Guide

### 1. Backend Setup

```bash
# From repository root
cd backend

# Create and activate virtual environment
python -m venv .venv

# On Windows (PowerShell):
.\.venv\Scripts\activate
# On Linux/macOS:
# source .venv/bin/activate

# Install Python dependencies
pip install -r requirements.txt

# Start FastAPI development server
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

The backend will be available at:
- **API Root**: `http://localhost:8000/`
- **Swagger Documentation**: `http://localhost:8000/docs`
- **Health Check**: `http://localhost:8000/health` or `http://localhost:8000/api/v1/health`

### 2. Frontend Setup

```bash
# In a new terminal from repository root
cd frontend

# Install Node dependencies
npm install

# Start Vite development server
npm run dev
```

The frontend will start at: `http://localhost:5173/`

---

## Configuration & Environment Variables

Copy `.env.example` in both directories to configure local settings:

### Backend (`backend/.env`)
```ini
ENVIRONMENT=development
DEBUG=True
DATABASE_URL=sqlite:///./researchos.db
CORS_ORIGINS=["http://localhost:5173", "http://localhost:3000"]
OPENAI_API_KEY=               # Optional: If omitted, local basic extraction mode is used
DEFAULT_MODEL=gpt-4o-mini
```

### Frontend (`frontend/.env`)
```ini
VITE_API_BASE_URL=http://localhost:8000
```

---

## Persistent deployment on Vercel

Import the repository root as a Vercel **Services** project. The Vite frontend serves `/`, and FastAPI serves `/api/*` on the same domain. Leave `VITE_API_BASE_URL` unset on Vercel. Enable Vercel Authentication for **All Deployments** when the project should be private. Keep Fluid Compute enabled for the Python function. New projects support its larger dependency bundle automatically. If an existing project reports a bundle-size error, set `VERCEL_SUPPORT_LARGE_FUNCTIONS=1` and redeploy. [Vercel Large Functions](https://vercel.com/changelog/vercel-functions-can-now-be-up-to-5-gb-in-package-size)

Connect an empty managed PostgreSQL database and a **private** Vercel Blob store. Set `DATABASE_URL`, `BLOB_READ_WRITE_TOKEN`, `RESEARCHOS_MANAGED=true`, and a random `RESEARCHOS_OWNER_TOKEN` of at least 32 characters in the Vercel project. Keep these server-side. The deployed frontend uses the owner token to establish an HttpOnly session.

For an existing desktop installation, make a fresh backup before moving to the hosted version. Use the path printed by the first command in the next two commands. The first migration command checks the archive locally. Add `--apply` only after confirming the target credentials point to the empty managed database and private Blob store. Install `backend/requirements.txt` locally before running the migration.

```powershell
python backend/backup_researchos.py
python backend/migrate_vercel.py <backup.zip>
python backend/migrate_vercel.py <backup.zip> --env-file .env.vercel.local --apply
```

Set `DATABASE_URL` and `BLOB_READ_WRITE_TOKEN` in the ignored `.env.vercel.local` file, or supply them in the shell environment and omit `--env-file`. The migration validates imported row counts and Blob bytes. The complete backup is copied to the private store for recovery, including records whose parent rows are missing. After import, sign in on the deployed site and verify the workspaces and original documents. The `/api/v1/health` endpoint should report `postgresql` and `ok`.

Hosted experiments execute within a single function request and return their final results when it finishes. Uploads sent through the FastAPI function are subject to Vercel’s request size limit. [Vercel Functions limits](https://vercel.com/docs/functions/limitations)

## Core Capabilities & Features

### 1. Interactive Research Canvas
- **9 Specialized Research Nodes**: Paper, Research Question, Hypothesis, Dataset, Code, Note, Experiment, Result, Topic Group.
- **Visual Style**: Clean card-based visual design with status indicators, metadata badges, and drag-and-drop connectors.
- **Persistence**: Workspaces, nodes, edges, and positions are saved in SQLite in real time.
- **View Modes**:
  - `⊞ Full Graph`: Unconstrained infinite research canvas with minimap and zoom controls.
  - `🎯 Focused Topic`: Subgraph isolating nodes linked to a selected Topic cluster.
  - `☰ List / Grid View`: Tabular overview with search filtering, sort by type/title/status, and direct action shortcuts.

### 2. Paper Ingestion & Structured Analyst
- Upload open-access PDF research papers or ingest via URL.
- PyMuPDF extracts text, title, authors, abstract, and publication metadata.
- Automatically generates:
  - Formulated Research Question
  - Methodology & Dataset
  - Key Claims with Page/Section Citations
  - Supporting Evidence Excerpts
  - Important Limitations
- Supports 1-click materialization of claims into editable canvas nodes.
- **Basic Extraction Mode**: When no external LLM API key is configured, a deterministic rule-based local parser processes the paper without hallucinating or pretending to be synthetic AI.

### 3. AI Agent Orchestration & Researcher Governance
- **5 Specialist Agents**:
  1. **Librarian Agent**: Suggests related literature and topic clusters.
  2. **Paper Analyst Agent**: Extracts claims and grounded evidence from papers.
  3. **Experiment Engineer Agent**: Drafts structured CPU experiment proposals.
  4. **Reviewer Agent**: Audits evidence, result validity, and baseline comparisons.
  5. **Research Strategist Agent**: Recommends next experimental steps.
- **Agent Activity Timeline**: Real-time audit log with agent name, task input, proposed action, confidence explanation, and timestamps.
- **Full Researcher Governance**: Researcher must **Approve**, **Reject**, or **Edit** proposals. Agents never execute arbitrary code or shell commands.

### 4. Deterministic CPU Experiment Execution
- **Benchmark Dataset**: `backend/app/data/electricity_demand.csv` (2,160 hourly records / 90 days).
- **Supported Template**: Time-Series Demand Forecasting.
  - **Baseline**: Autoregressive Lag-1 / Lag-24 Ridge Regression.
  - **Enhanced Model**: Histogram-Based Gradient Boosting (or Random Forest) with engineered cyclical features, temperature interactions, and multi-lag lookback windows.
- **Metrics**: Real-time evaluation returning MAE (MW), RMSE (MW), $R^2$, MAPE (%), runtime in seconds, and out-of-time forecast prediction logs.
- **Execution Safeguards**: Runs in isolated local CPU worker processes with strict timeout protection.

### 5. Signature Features: Experiment Passport & Research DNA
- **Experiment Passport**: Every executed run receives a tamper-evident audit record:
  - Dataset SHA-256 fingerprint & row count verification
  - Configuration canonical SHA-256 hash & hyperparameter specification
  - Random seed & CPU environment audit (Python, OS, library versions)
  - `reproducible_cpu_deterministic` certification
- **What-If Reruns**: Rerunning with altered hyperparameters or seeds creates new, distinct experiment records linked to the parent.
- **Research DNA Lineage**: Automatically connects and visualizes the 6-stage scientific sequence:
  $$\text{Question} \longrightarrow \text{Evidence} \longrightarrow \text{Hypothesis} \longrightarrow \text{Experiment} \longrightarrow \text{Result} \longrightarrow \text{Next Experiment}$$
- **Time Machine Replay Mode**: Step forward and backward through immutable graph history checkpoints. Read-only replay ensures live research data is never corrupted.

### 6. Research Intelligence Suite
- **Evidence Conflict Detector**:
  - Scans extracted claims across papers for directional opposition (`outperform` vs `underperform`, `increase` vs `decrease`, etc.).
  - **Condition Differentiation**: Distinguishes true contradictions from differing datasets or algorithmic regimes (`conditional_discrepancy` vs `direct_contradiction`), preventing false alarms.
  - Researcher can Accept, Dismiss, or Edit conflicts.
- **Research Memory & Error Diagnostician**:
  - Logs successful runs, failure modes, exceptions, and verified bugfix solutions.
  - Live query tool: Paste an exception or error string to receive matched historical solutions and links to the source experiment run.
- **Next-Best-Experiment Engine**:
  - Automatically synthesizes 6-dimension proposals following experiment completion:
    1. Research Question
    2. Motivating Result
    3. What Will Change
    4. What Remains Fixed
    5. Expected Scientific Value
    6. Estimated CPU Runtime
  - 1-click **Materialize onto Canvas & Run** converts approved proposals into canvas nodes.

### 7. Global Search, Export, Sharing & Agent Trust Score
- **Global Search**: Search across papers, questions, notes, tags, hypotheses, and experiments from the top navigation. Selecting an item smoothly pans and centers the canvas on that node and opens the Contextual Inspector.
- **Scientific Asset Export**:
  - **Research Synthesis**: Full Markdown executive summary.
  - **Bibliography**: Formatted BibTeX (`.bib`) and APA citation files.
  - **Experiment Results**: Flat structured CSV or JSON metrics export.
  - **Graph Connections**: Canvas nodes, edges, and full adjacency list JSON.
  - **Research Timeline**: Chronological Markdown milestone report.
- **Offline Portable Bundle**: Export workspace as a `.researchos.json` file. Any other ResearchOS user can import this bundle offline into their local database with zero data loss.
- **Read-Only Share Link**: Generate tokenized read-only links (`/shared/{token}`) to share interactive snapshots of the research workspace.
- **Agent Trust Score**: Transparent, auditable empirical formula based on validated results:
  $$\text{Trust Score} = 0.50 \times \text{AcceptanceRate} + 0.40 \times \text{ValidationRate} + 0.10 \times \text{ComplianceRate}$$
  Provides a transparent breakdown showing exactly how points are awarded (no black-box magic numbers).

---

## Verification & Automated Testing

### 1. Run Full End-to-End Demo Script (13 Stages)
Verify all capabilities from workspace creation, paper analysis, agent proposals, CPU training, passport audit, what-if reruns, recommendation materialization, trust score, and portable import:

```bash
$env:PYTHONPATH="backend"
.\.venv\Scripts\python backend\demo_e2e.py
```
*Expected output: `🎉 ALL 13 DEMO STAGES PASSED SUCCESSFULLY!`*

### 2. Run Backend Pytest Suite
```bash
$env:PYTHONPATH="backend"
.\.venv\Scripts\pytest backend\tests -v
```
*Result: 22/22 unit and integration tests passing.*

### 3. Verify Frontend Production Build
```bash
cd frontend
npm run build
```
*Result: Clean TypeScript compilation and Vite production bundle generated with 0 errors.*

---

## Known Limitations & Design Choices

1. **Local CPU Execution**: The experiment execution runner is intentionally designed for lightweight, deterministic CPU execution using fixed, validated templates (Scikit-learn / LightGBM). Arbitrary remote shell scripts or unvalidated repositories are disallowed for safety and reproducibility.
2. **Deterministic Fallback**: If an external LLM API key (`OPENAI_API_KEY`) is not supplied, ResearchOS defaults to its local rule-based text processing engine for claim extraction and proposal synthesis, clearly indicating basic extraction mode rather than simulating synthetic intelligence.
3. **Transparent Trust Scoring**: Agent trust scores reflect verifiable researcher approvals and empirical experiment metrics rather than arbitrary AI-generated self-ratings.
