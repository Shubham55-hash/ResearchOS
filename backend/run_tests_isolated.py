"""Run pytest without opening or changing the user's database or uploads."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

root = Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory(prefix='researchos-tests-') as directory:
    target = Path(directory)
    shutil.copytree(root / 'experiments', target / 'experiments')
    env = dict(os.environ, PYTHONPATH=str(root / 'backend'), DATABASE_URL='sqlite:///' + (target / 'test.db').as_posix(), PYTHONUTF8='1')
    result = subprocess.run([sys.executable, '-m', 'pytest', str(root / 'backend' / 'tests'), '-q', *sys.argv[1:]], cwd=target, env=env)
    sys.exit(result.returncode)
