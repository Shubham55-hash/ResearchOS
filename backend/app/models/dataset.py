from datetime import datetime, timezone
from sqlalchemy import Column, String, Integer, JSON, ForeignKey, DateTime
from sqlalchemy.orm import relationship
from app.database import Base


def utc_now():
    return datetime.now(timezone.utc)


class Dataset(Base):
    """Persisted workspace dataset with schema, missing value stats, checksum, and preview."""
    __tablename__ = "datasets"

    id = Column(String(100), primary_key=True, index=True)
    workspace_id = Column(String(100), ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(255), nullable=False)
    file_path = Column(String(1024), nullable=False)
    checksum = Column(String(128), nullable=False, index=True)
    version = Column(Integer, default=1, nullable=False)
    row_count = Column(Integer, default=0, nullable=False)
    column_count = Column(Integer, default=0, nullable=False)
    columns = Column(JSON, default=list, nullable=False)
    default_target = Column(String(255), nullable=True)
    default_features = Column(JSON, default=list, nullable=False)
    preview_rows = Column(JSON, default=list, nullable=False)
    is_builtin = Column(Integer, default=0, nullable=False)
    created_at = Column(DateTime, default=utc_now, nullable=False)
    updated_at = Column(DateTime, default=utc_now, onupdate=utc_now, nullable=False)

    workspace = relationship("Workspace", back_populates="datasets")
