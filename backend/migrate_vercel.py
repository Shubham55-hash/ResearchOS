"""Validate a ResearchOS backup and import it into an empty managed deployment."""
import argparse
from collections import Counter
from hashlib import sha256
import json
import math
import os
from pathlib import Path, PurePosixPath
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from dotenv import load_dotenv
from sqlalchemy import create_engine, func, select, text


def replace_file_references(value, references):
    if isinstance(value, dict):
        return {key: replace_file_references(item, references) for key, item in value.items()}
    if isinstance(value, list):
        return [replace_file_references(item, references) for item in value]
    if isinstance(value, float) and not math.isfinite(value):
        return None
    if isinstance(value, str):
        if value in references:
            return references[value]
        benchmark = "experiments/datasets/electricity_demand.csv"
        if value.replace("\\", "/").endswith(f"/{benchmark}"):
            return benchmark
    return value


def read_importable_rows(database_path, tables, references):
    source = create_engine(f"sqlite:///{database_path.as_posix()}")
    rows_by_table = {}
    identities = {}
    skipped = Counter()
    try:
        with source.connect() as connection:
            if connection.execute(text("PRAGMA integrity_check")).scalar_one() != "ok":
                raise ValueError("The backup database failed its integrity check.")

            for table in tables:
                rows = []
                for source_row in connection.execute(select(table)).mappings():
                    if any(
                        source_row[fk.parent.name] is not None
                        and source_row[fk.parent.name] not in identities[(fk.column.table.name, fk.column.name)]
                        for fk in table.foreign_keys
                    ):
                        skipped[table.name] += 1
                        continue
                    rows.append(replace_file_references(dict(source_row), references))
                rows_by_table[table.name] = rows
                for column in table.primary_key:
                    identities[(table.name, column.name)] = {row[column.name] for row in rows}
    finally:
        source.dispose()
    return rows_by_table, skipped


def stored_file_references(archive, manifest):
    references = {}
    uploads = {}
    for original, entry in manifest["file_paths"].items():
        extension = PurePosixPath(entry).suffix.lower()
        category, media = {
            ".csv": ("datasets", "text/csv"),
            ".pdf": ("papers", "application/pdf"),
        }[extension]
        content = archive.read(entry)
        reference = f"blob:researchos/{category}/{sha256(content).hexdigest()}{extension}"
        references[original] = reference
        uploads[reference] = (content, media)
    return references, uploads


def reset_sequences(connection, table, rows):
    for column in table.primary_key:
        sequence = connection.execute(
            text("SELECT pg_get_serial_sequence(:table, :column)"),
            {"table": table.name, "column": column.name},
        ).scalar_one()
        if sequence:
            connection.execute(
                text("SELECT setval(to_regclass(:sequence), :maximum, true)"),
                {"sequence": sequence, "maximum": max(row[column.name] for row in rows)},
            )


def import_rows(target, tables, grouped_rows, uploads, backup_path):
    from app.database import initialize_schema
    from app.services.file_storage import put_private_file, read_private_file

    initialize_schema(target)
    with target.begin() as connection:
        connection.execute(text("SELECT pg_advisory_xact_lock(:lock)"), {"lock": 183226527})
        for table in tables:
            connection.execute(text(f"LOCK TABLE {connection.dialect.identifier_preparer.format_table(table)} IN SHARE ROW EXCLUSIVE MODE"))
        if any(connection.execute(select(func.count()).select_from(table)).scalar_one() for table in tables):
            raise ValueError("The target database already contains ResearchOS data. Use an empty database or database branch.")

        recovery_copy = backup_path.read_bytes()
        recovery_key = f"blob:researchos/recovery/{sha256(recovery_copy).hexdigest()}.zip"
        uploads[recovery_key] = (recovery_copy, "application/zip")
        for reference, (content, media) in uploads.items():
            put_private_file(reference, content, media, overwrite=True)
            if sha256(read_private_file(reference)).digest() != sha256(content).digest():
                raise ValueError("A private storage upload failed verification.")

        for table in tables:
            rows = grouped_rows[table.name]
            if not rows:
                continue
            connection.execute(table.insert(), rows)
            reset_sequences(connection, table, rows)
            count = connection.execute(select(func.count()).select_from(table)).scalar_one()
            if count != len(rows):
                raise ValueError(f"Imported row count did not match for {table.name}.")
    print("Import committed and verified. The complete recovery archive is also in private Blob storage.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("backup", type=Path, help="Path to the verified ResearchOS ZIP backup")
    parser.add_argument("--env-file", type=Path, help="Local secret file containing DATABASE_URL and BLOB_READ_WRITE_TOKEN")
    parser.add_argument("--apply", action="store_true", help="Write to the configured database and Blob store. The default only checks the backup.")
    args = parser.parse_args()
    if args.env_file and not load_dotenv(args.env_file):
        parser.error("The specified environment file was empty or unavailable.")

    from app.database import Base, normalize_database_url
    import app.models  # noqa: F401

    tables = Base.metadata.sorted_tables
    with ZipFile(args.backup) as archive, TemporaryDirectory(prefix="researchos-migration-") as temporary:
        if archive.testzip() is not None:
            raise ValueError("The backup ZIP failed its checksum check.")
        with archive.open("manifest.json") as manifest_file:
            references, uploads = stored_file_references(archive, json.load(manifest_file))
        database_path = Path(temporary) / "researchos.db"
        database_path.write_bytes(archive.read("researchos.db"))
        grouped_rows, skipped = read_importable_rows(database_path, tables, references)

    print(f"Importable records by table: {json.dumps({name: len(rows) for name, rows in grouped_rows.items()})}")
    print(f"Archived records with missing parents: {json.dumps(skipped)}")
    print(f"Verified {len(references)} file references covering {len(uploads)} distinct private files.")
    if args.apply:
        if not os.getenv("DATABASE_URL") or not os.getenv("BLOB_READ_WRITE_TOKEN"):
            parser.error("Apply requires a managed DATABASE_URL and BLOB_READ_WRITE_TOKEN.")
        url = normalize_database_url(os.environ["DATABASE_URL"])
        if url.get_backend_name() != "postgresql":
            parser.error("Apply requires a PostgreSQL DATABASE_URL.")
        target = create_engine(url, hide_parameters=True)
        try:
            import_rows(target, tables, grouped_rows, uploads, args.backup)
        finally:
            target.dispose()


if __name__ == "__main__":
    main()
