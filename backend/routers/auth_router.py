from fastapi import APIRouter, Depends, HTTPException
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy.orm import Session
from database import get_db
from models_db import User, DeptPattern
from auth import verify_password, create_access_token

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/login")
def login(form_data: OAuth2PasswordRequestForm = Depends(), db: Session = Depends(get_db)):
    user = db.query(User).filter(User.username == form_data.username).first()
    if not user or not verify_password(form_data.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid username or password")

    token = create_access_token({
        "sub": user.username,
        "role": user.role,
        "dept_code": user.dept_code
    })

    is_ge_provider = False
    if user.dept_code:
        pattern_row = db.query(DeptPattern).filter_by(dept_code=user.dept_code).first()
        is_ge_provider = pattern_row.is_ge_provider if pattern_row else False

    return {
        "access_token": token,
        "token_type": "bearer",
        "role": user.role,
        "dept_code": user.dept_code,
        "username": user.username,
        "is_ge_provider": is_ge_provider
    }