"""
Database configuration - SQLAlchemy engine and session setup.
Uses SQLite for zero-config deployment.
"""

import os
from pathlib import Path
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker, DeclarativeBase

# Resolve database path relative to this file
BACKEND_DIR = Path(__file__).parent.resolve()
DB_DIR = BACKEND_DIR / "db"
DB_DIR.mkdir(exist_ok=True)

# Database URL from env or default
_env_url = os.getenv("DATABASE_URL", "")
# Only use env URL if it looks like a proper SQLAlchemy URL
if _env_url.startswith("sqlite") or _env_url.startswith("postgresql") or _env_url.startswith("mysql"):
    DATABASE_URL = _env_url
else:
    DATABASE_URL = f"sqlite:///{DB_DIR}/bizmind.db"

# SQLite needs check_same_thread=False for multi-threaded access
connect_args = {}
if DATABASE_URL.startswith("sqlite"):
    connect_args["check_same_thread"] = False

engine = create_engine(DATABASE_URL, connect_args=connect_args)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


class Base(DeclarativeBase):
    """Base class for all SQLAlchemy models."""
    pass


def get_db():
    """Dependency injection for database sessions."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()