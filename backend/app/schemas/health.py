from typing import Optional, Dict
from pydantic import BaseModel


class DatabaseHealth(BaseModel):
    status: str
    engine: str
    details: Optional[str] = None


class HealthResponse(BaseModel):
    status: str
    project: str
    version: str
    environment: str
    database: DatabaseHealth
    system_time: str
