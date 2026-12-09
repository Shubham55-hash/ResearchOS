from fastapi import APIRouter
from app.api.health import router as health_router
from app.api.workspaces import router as workspaces_router
from app.api.canvas import router as canvas_router
from app.api.papers import router as papers_router
from app.api.agents import router as agents_router
from app.api.experiments import router as experiments_router
from app.api.snapshots import router as snapshots_router
from app.api.intelligence import router as intelligence_router
from app.api.export_share import router as export_share_router
from app.api.research import router as research_router
from app.api.datasets import router as datasets_router

api_router = APIRouter()
from app.api.organization import router as organization_router
api_router.include_router(organization_router)
from app.api.agent_team import router as agent_team_router
api_router.include_router(agent_team_router)
api_router.include_router(health_router)
api_router.include_router(workspaces_router)
api_router.include_router(canvas_router)
api_router.include_router(papers_router)
api_router.include_router(agents_router)
api_router.include_router(experiments_router)
api_router.include_router(snapshots_router)
api_router.include_router(intelligence_router)
api_router.include_router(export_share_router)
api_router.include_router(research_router)
api_router.include_router(datasets_router)

__all__ = ["api_router"]
