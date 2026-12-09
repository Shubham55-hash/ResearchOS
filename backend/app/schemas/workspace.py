from typing import Optional
from datetime import datetime
from pydantic import BaseModel, Field, ConfigDict


class WorkspaceBase(BaseModel):
    name: str = Field(..., max_length=255)
    description: Optional[str] = None
    domain: str = Field(default="General Research", max_length=100)


class WorkspaceCreate(WorkspaceBase):
    id: Optional[str] = None


class WorkspaceUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    domain: Optional[str] = None
    is_archived: Optional[bool] = None


class WorkspaceResponse(WorkspaceBase):
    model_config = ConfigDict(from_attributes=True)

    id: str
    is_archived: bool = False
    nodes_count: int = 0
    experiments_count: int = 0
    created_at: datetime
    updated_at: datetime
