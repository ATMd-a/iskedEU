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

from routers.auth_router import router as auth_router
from routers.dept_router import router as dept_router
from routers.admin_router import router as admin_router

load_dotenv()

app = FastAPI(title="iSkedEU")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://localhost:5173"],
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


@app.on_event("startup")
def startup():
    Base.metadata.create_all(bind=engine)

    db = SessionLocal()
    try:
        # Create or update prototype ADMIN
        admin = db.query(User).filter_by(username="admin").first()
        if not admin:
            admin = User(username="admin", role="admin", dept_code=None)
            db.add(admin)
        admin.password_hash = hash_password("admin")

        # Create or update prototype CCMS (Secretary)
        ccms = db.query(User).filter_by(username="ccms").first()
        if not ccms:
            ccms = User(username="ccms", role="secretary", dept_code="CCMS")
            db.add(ccms)
        ccms.password_hash = hash_password("ccms")

        # Create or update prototype CAS/CED (Secretary)
        casced = db.query(User).filter_by(username="casced").first()
        if not casced:
            casced = User(username="casced", role="secretary", dept_code="CASCED")
            db.add(casced)
        casced.password_hash = hash_password("casced")

        db.commit()
        print("Prototype accounts ensured in database.")
    finally:
        db.close()


@app.get("/")
def home():
    return HTMLResponse("<h2>iSkedEU Running</h2><a href='/ui'>Open UI</a>")