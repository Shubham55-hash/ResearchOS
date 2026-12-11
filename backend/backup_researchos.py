"""Create a verified migration archive from a local ResearchOS database."""
import argparse
from contextlib import closing
from datetime import datetime, timezone
import json
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile


REPO_ROOT = Path(__file__).resolve().parents[1]


def backup(source: Path, destination: Path):
    source = source.resolve(strict=True)
    destination = destination.resolve()
    if destination.exists():
        raise FileExistsError(destination)
    destination.parent.mkdir(parents=True, exist_ok=True)

    with TemporaryDirectory(prefix="researchos-backup-", dir=destination.parent) as directory:
        snapshot = Path(directory) / "researchos.db"
        with closing(sqlite3.connect(f"{source.as_uri()}?mode=ro", uri=True)) as live:
            with closing(sqlite3.connect(snapshot)) as saved:
                live.backup(saved)
                if saved.execute("PRAGMA integrity_check").fetchone() != ("ok",):
                    raise ValueError("The backup database failed its integrity check.")
                counts = {
                    table: saved.execute(f"SELECT count(*) FROM {table}").fetchone()[0]
                    for table in ("workspaces", "papers", "datasets", "experiment_runs")
                }
                originals = {
                    value
                    for query in (
                        "SELECT DISTINCT local_pdf_path FROM papers WHERE local_pdf_path IS NOT NULL AND local_pdf_path != ''",
                        "SELECT DISTINCT file_path FROM datasets WHERE is_builtin = 0 AND file_path IS NOT NULL AND file_path != ''",
                    )
                    for value, in saved.execute(query)
                }

        files = {}
        for original in sorted(originals):
            location = Path(original)
            if not location.is_absolute():
                location = source.parent / location
            path = location.resolve(strict=True)
            if path == (REPO_ROOT / "backend/app/data/electricity_demand.csv"):
                continue
            if not path.is_relative_to(REPO_ROOT) or not path.is_file():
                raise ValueError("An upload is outside the ResearchOS workspace or is not a regular file.")
            files[original] = f"files/{path.relative_to(REPO_ROOT).as_posix()}"

        pending = Path(directory) / "verified.zip"
        with ZipFile(pending, "x", ZIP_DEFLATED) as archive:
            archive.write(snapshot, "researchos.db")
            for entry in sorted(set(files.values())):
                archive.write(REPO_ROOT / entry.removeprefix("files/"), entry)
            archive.writestr("manifest.json", json.dumps({"rows": counts, "file_paths": files}, indent=2))
        with ZipFile(pending) as archive:
            if archive.testzip() is not None:
                raise ValueError("The backup ZIP failed its checksum check.")
        pending.rename(destination)

    print(f"Verified backup: {destination}")
    print(f"Records: {counts}; archived files: {len(set(files.values()))}")


def main():
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--database", type=Path, default=REPO_ROOT / "researchos.db")
    parser.add_argument("--output", type=Path, default=REPO_ROOT / f"backend/artifacts/deployment-backups/researchos-{stamp}.zip")
    args = parser.parse_args()
    backup(args.database, args.output)


if __name__ == "__main__":
    main()
