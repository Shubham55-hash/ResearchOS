from typing import Generator
from sqlalchemy import create_engine, text
from sqlalchemy.orm import declarative_base, sessionmaker, Session
from app.config import settings

connect_args = {}
if settings.DATABASE_URL.startswith("sqlite"):
    connect_args["check_same_thread"] = False

engine = create_engine(
    settings.DATABASE_URL,
    connect_args=connect_args,
    echo=False
)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()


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
