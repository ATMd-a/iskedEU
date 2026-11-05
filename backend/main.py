from fastapi import FastAPI
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware
from dotenv import load_dotenv
import os

from database import engine, Base
from models_db import User
from auth import hash_password
from database import SessionLocal
from sqlalchemy import inspect, text

from routers.auth_router import router as auth_router
from routers.dept_router import router as dept_router
from routers.admin_router import router as admin_router
from routers.dev_router import router as dev_router

load_dotenv()

app = FastAPI(title="iSkedEU")

# Dev origins always allowed; real deployment domains come from FRONTEND_ORIGIN (comma-separated).
_extra_origins = [o.strip() for o in os.environ.get("FRONTEND_ORIGIN", "").split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://localhost:5173"] + _extra_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

FRONTEND_DIR = os.environ.get("FRONTEND_DIR", "/frontend")

if os.path.isdir(FRONTEND_DIR):
    app.mount(
        "/ui",
        StaticFiles(directory=FRONTEND_DIR, html=True),
        name="ui"
    )
else:
    print(f"Warning: FRONTEND_DIR '{FRONTEND_DIR}' does not exist. The React UI will not be served by FastAPI. This is normal during local development.")

app.include_router(auth_router)
app.include_router(dept_router)
app.include_router(admin_router)
app.include_router(dev_router)


def _patch_missing_columns():
    """Adds any model columns missing from the live tables, via ALTER TABLE. Safe to run every startup."""
    inspector = inspect(engine)
    existing_tables = set(inspector.get_table_names())

    for table in Base.metadata.sorted_tables:
        if table.name not in existing_tables:
            continue  # brand-new table — create_all already handled it
        existing_cols = {c["name"] for c in inspector.get_columns(table.name)}
        for column in table.columns:
            if column.name in existing_cols:
                continue
            col_type = column.type.compile(dialect=engine.dialect)
            ddl = f'ALTER TABLE "{table.name}" ADD COLUMN "{column.name}" {col_type}'
            print(f"[migration] {table.name}: adding missing column '{column.name}'")
            with engine.begin() as conn:
                conn.execute(text(ddl))


@app.on_event("startup")
def startup():
    Base.metadata.create_all(bind=engine)
    _patch_missing_columns()

    db = SessionLocal()
    try:
        # secretary accounts aren't seeded here — use the "Seed 10 Department Accounts" dev button instead
        admin = db.query(User).filter_by(username="admin").first()
        if not admin:
            admin = User(username="admin", role="admin", dept_code=None)
            db.add(admin)
        admin.password_hash = hash_password("admin")

        db.commit()
        print("Admin account ensured in database.")
    finally:
        db.close()


@app.get("/")
def home():
    return HTMLResponse("<h2>iSkedEU Running</h2><a href='/ui'>Open UI</a>")