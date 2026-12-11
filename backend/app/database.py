from typing import Generator
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import declarative_base, sessionmaker, Session
from sqlalchemy.pool import NullPool
from app.config import settings

def normalize_database_url(value):
    url = make_url(value)
    if url.drivername in {"postgres", "postgresql"}:
        return url.set(drivername="postgresql+psycopg")
    return url


database_url = normalize_database_url(settings.DATABASE_URL)
if settings.RESEARCHOS_MANAGED and database_url.get_backend_name() != "postgresql":
    raise RuntimeError("Managed deployment requires a PostgreSQL DATABASE_URL.")

engine_options = {"pool_pre_ping": True, "hide_parameters": True}
if database_url.get_backend_name() == "sqlite":
    engine_options["connect_args"] = {"check_same_thread": False}
elif settings.RESEARCHOS_MANAGED:
    engine_options["poolclass"] = NullPool
    engine_options["connect_args"] = {"prepare_threshold": None}
engine = create_engine(database_url, **engine_options)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()


def initialize_schema(target_engine=engine):
    if target_engine.dialect.name == "postgresql":
        with target_engine.begin() as connection:
            connection.execute(text("SELECT pg_advisory_xact_lock(:lock)"), {"lock": 183226527})
            Base.metadata.create_all(bind=connection)
    else:
        Base.metadata.create_all(bind=target_engine)
        ensure_schema_migrations(target_engine)


def ensure_schema_migrations(target_engine=engine) -> None:
    """Safely add newly introduced columns on existing SQLite tables without losing user data."""
    if not str(target_engine.url).startswith("sqlite"):
        return

    migrations = {
        "workspaces": [
            ("is_archived", "BOOLEAN NOT NULL DEFAULT 0"),
        ],
        "canvas_edges": [
            ("rationale", "TEXT"),
            ("supporting_evidence", "JSON NOT NULL DEFAULT '[]'"),
            ("approval_status", "VARCHAR(30) NOT NULL DEFAULT 'approved'"),
        ],
        "papers": [
            ("checksum", "VARCHAR(64)"),
            ("page_count", "INTEGER NOT NULL DEFAULT 1"),
            ("document_classification", "VARCHAR(50) NOT NULL DEFAULT 'research_paper'"),
            ("import_status", "VARCHAR(50) NOT NULL DEFAULT 'imported'"),
            ("pages_text", "JSON NOT NULL DEFAULT '[]'"),
        ],
    }

    with target_engine.begin() as conn:
        existing_tables = {
            row[0]
            for row in conn.execute(text("SELECT name FROM sqlite_master WHERE type='table'"))
        }
        for table, columns in migrations.items():
            if table not in existing_tables:
                continue
            existing_cols = {
                row[1]
                for row in conn.execute(text(f"PRAGMA table_info({table})"))
            }
            for col_name, col_def in columns:
                if col_name not in existing_cols:
                    conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {col_name} {col_def}"))


def get_db() -> Generator[Session, None, None]:
    """Dependency that yields a database session and closes it on exit."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
