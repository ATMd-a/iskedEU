import os
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker, declarative_base

# Fallback to SQLite if no DATABASE_URL is provided in the environment
DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./iskedeu.db")
IS_SQLITE = DATABASE_URL.startswith("sqlite")

# Add connect_args for SQLite to prevent thread issues
connect_args = {"check_same_thread": False} if IS_SQLITE else {}

# Explicit, env-tunable pool sizing instead of SQLAlchemy's untested
# defaults (pool_size=5, max_overflow=10) -- with several department
# secretaries and admins using the system at once, each live request
# holding a connection for its duration, this should be sized for real
# expected concurrency rather than left to chance. SQLite (dev fallback)
# doesn't use a connection pool in the same way, so these are skipped there.
pool_kwargs = {} if IS_SQLITE else {
    "pool_size": int(os.getenv("DB_POOL_SIZE", "15")),
    "max_overflow": int(os.getenv("DB_MAX_OVERFLOW", "15")),
    "pool_timeout": int(os.getenv("DB_POOL_TIMEOUT", "30")),
    "pool_pre_ping": True,
}

engine = create_engine(DATABASE_URL, connect_args=connect_args, **pool_kwargs)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()