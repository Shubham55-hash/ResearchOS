from datetime import datetime, timezone
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from sqlalchemy import text

from app.config import settings
from app.database import engine, get_db
from app.schemas.health import HealthResponse, DatabaseHealth

router = APIRouter(tags=["Health"])


@router.get("/health", response_model=HealthResponse)
def check_health(db: Session = Depends(get_db)):
    """Health check endpoint to verify backend service and database connectivity."""
    db_status = "ok"
    details = None
    try:
        db.execute(text("SELECT 1"))
    except Exception:
        db_status = "error"
        details = "Database connectivity check failed."

    return HealthResponse(
        status="ok" if db_status == "ok" else "degraded",
        project=settings.PROJECT_NAME,
        version=settings.VERSION,
        environment=settings.ENVIRONMENT,
        database=DatabaseHealth(
            status=db_status,
            engine=engine.dialect.name,
            details=details,
        ),
        system_time=datetime.now(timezone.utc).isoformat(),
    )
