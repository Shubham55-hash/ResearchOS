
import json, os, shutil, subprocess, sys, time, urllib.request
from pathlib import Path

root = Path.cwd()
frontend = root / "frontend"
processes = []

def wait_for(url):
    for attempt in range(30):
        try:
            with urllib.request.urlopen(url, timeout=3) as response:
                return response.read()
        except OSError:
            if any(proc.poll() is not None for proc in processes) or attempt == 29:
                raise
            time.sleep(0.5)

try:
    processes.append(subprocess.Popen(
        [sys.executable, "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8000", "--reload", "--reload-dir", str(root / "backend/app")],
        cwd=root, env={**os.environ, "PYTHONPATH": str(root / "backend")}, creationflags=subprocess.CREATE_NO_WINDOW,
    ))
    processes.append(subprocess.Popen(
        [shutil.which("node.exe"), str(frontend / "node_modules/vite/bin/vite.js"),
         "--host", "127.0.0.1", "--port", "5173", "--strictPort"],
        cwd=frontend, env={**os.environ, "VITE_API_BASE_URL": "http://127.0.0.1:8000"}, creationflags=subprocess.CREATE_NO_WINDOW,
    ))
    assert json.loads(wait_for("http://127.0.0.1:8000/health"))["status"] == "ok"
    assert b"ResearchOS" in wait_for("http://127.0.0.1:5173/")
    workspaces = json.loads(wait_for("http://127.0.0.1:8000/api/v1/workspaces"))
    print(f"Updated ResearchOS running at http://127.0.0.1:5173/ with {len(workspaces)} saved workspaces.", flush=True)
    while all(proc.poll() is None for proc in processes):
        time.sleep(1)
finally:
    for proc in reversed(processes):
        if proc.poll() is None:
            proc.terminate()

