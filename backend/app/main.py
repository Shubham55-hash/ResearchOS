from contextlib import asynccontextmanager
import os
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.database import initialize_schema
import app.models  # Ensure all models are registered with Base.metadata
from app.api import api_router
from app.api.health import router as root_health_router
from app.access import install_managed_access, router as session_router

if not settings.RESEARCHOS_MANAGED:
    initialize_schema()


@asynccontextmanager
async def lifespan(app: FastAPI):
    initialize_schema()
    yield


app = FastAPI(
    title=settings.PROJECT_NAME,
    version=settings.VERSION,
    description="ResearchOS Backend API - Visual AI-powered research workspace.",
    lifespan=lifespan,
)

# CORS middleware for local development
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
if settings.RESEARCHOS_MANAGED:
    if not os.getenv("BLOB_READ_WRITE_TOKEN"):
        raise RuntimeError("Managed deployment requires BLOB_READ_WRITE_TOKEN for a private store.")
    install_managed_access(app)

# Root-level health endpoint and versioned API router
app.include_router(root_health_router, prefix="")
app.include_router(session_router)
app.include_router(api_router, prefix=settings.API_V1_STR)


@app.get("/")
def root():
    return {
        "project": settings.PROJECT_NAME,
        "version": settings.VERSION,
        "docs_url": "/docs",
        "health_check": "/health",
    }
