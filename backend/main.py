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

app.mount(
    "/ui",
    StaticFiles(directory=FRONTEND_DIR, html=True),
    name="ui"
)

app.include_router(auth_router)
app.include_router(dept_router)
app.include_router(admin_router)


@app.on_event("startup")
def startup():
    Base.metadata.create_all(bind=engine)

    db = SessionLocal()
    try:
        existing = db.query(User).filter_by(username="admin").first()
        if not existing:
            admin = User(
                username="admin",
                password_hash=hash_password("admin123"),
                role="admin",
                dept_code=None
            )
            db.add(admin)
            db.commit()
            print("Default admin created: admin / admin123")
    finally:
        db.close()


@app.get("/")
def home():
    return HTMLResponse("<h2>iSkedEU Running</h2><a href='/ui'>Open UI</a>")