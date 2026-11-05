import os
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker, declarative_base

# Falls back to SQLite if no DATABASE_URL is set.
DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./iskedeu.db")
IS_SQLITE = DATABASE_URL.startswith("sqlite")

connect_args = {"check_same_thread": False} if IS_SQLITE else {}

# env-tunable pool sizing (not used for SQLite)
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