from datetime import datetime, timezone
from sqlalchemy import Column, Integer, DateTime
from app.database import Base


def utc_now():
    return datetime.now(timezone.utc)


class BaseModel(Base):
    """Abstract base model with standard timestamp fields."""
    __abstract__ = True

    id = Column(Integer, primary_key=True, index=True)
    created_at = Column(DateTime, default=utc_now, nullable=False)
    updated_at = Column(DateTime, default=utc_now, onupdate=utc_now, nullable=False)
