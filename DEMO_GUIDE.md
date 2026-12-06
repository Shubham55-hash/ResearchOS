# ResearchOS — Hackathon Demonstration Guide

## Quick Start (Local CPU, No Paid APIs Required)

1. **Start Backend (FastAPI + SQLite)**:
   ```powershell
   $env:PYTHONPATH="backend"
   .\.venv\Scripts\uvicorn app.main:app --host 0.0.0.0 --port 8000
   ```
2. **Start Frontend (React + Vite)**:
   ```powershell
   cd frontend
   npm run dev -- --host
   ```
3. Open `http://localhost:5173`.

## Interactive Autonomous Demo Mode
Click **Launch Demo** in the top navigation bar to start the 12-scene self-running demonstration (*"Intelligent Energy Demand Forecasting"*):
- **Playback Controls**: Play, Pause, Resume, Previous Scene, Next Scene, Restart, Speed (`0.5x`, `1x`, `1.5x`, `2x`), **Take control**, and **Exit demo**.
- **Modes**: `Guided Demo — Recorded Results` (offline-safe) or `Live Execution Mode`.
- **Virtual Cursor**: Moves smoothly to actual DOM targets without controlling the OS mouse.

## End-to-End Demo Flow
1. **Create / Select Workspace** from the top-left Workspace Selector (or duplicate an existing one).
2. **Ingest Paper** via the teal `Ingest Paper` button in `TopNav`.
3. **Auto-Organize**: Open `Tools -> Auto-Organization` and click **Analyze & Suggest** to generate TF-IDF topic clusters and relationship suggestions, then approve them onto the canvas.
4. **Agent Team & Evolution**: Open `Tools -> Agent Team & Evolution` to inspect active agents, propose a dynamic specialist, approve it, and view the performance leaderboard.
5. **CPU Experiment & Passport**: Open `Experiments` to propose, approve, and run a local CPU time-series forecasting benchmark, then inspect its **Experiment Passport**.
6. **What-If & Recovery**: Use `POST /experiments/{run_id}/what-if` or `POST /experiments/{run_id}/recover` to test controlled variations and failure/fix recovery.
7. **Export & Share**: Open `Tools -> Export & Share` to export Markdown synthesis, BibTeX, JSON bundles, or the HTML report (`/export/report.html`).
