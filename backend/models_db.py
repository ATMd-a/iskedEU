from sqlalchemy import Column, String, Integer, Boolean, DateTime, ForeignKey, JSON, UniqueConstraint
from sqlalchemy.sql import func
from database import Base


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    username = Column(String, unique=True, nullable=False)
    password_hash = Column(String, nullable=False)
    role = Column(String, nullable=False)        # "admin" or "secretary"
    dept_code = Column(String, nullable=True)    # None for admin
    created_at = Column(DateTime, server_default=func.now())


class Program(Base):
    __tablename__ = "programs"

    id = Column(Integer, primary_key=True, index=True)
    dept_code = Column(String, nullable=False)
    program_code = Column(String, nullable=False)
    subjects = Column(JSON, default=[])
    year_levels = Column(JSON, default=[])
    block_counts = Column(JSON, default={})
    updated_at = Column(DateTime, server_default=func.now(), onupdate=func.now())


class FacultyData(Base):
    __tablename__ = "faculty_data"
    __table_args__ = (UniqueConstraint("dept_code", "pool", name="uq_faculty_dept_pool"),)

    id = Column(Integer, primary_key=True, index=True)
    dept_code = Column(String, nullable=False)
    pool = Column(String, nullable=False, default="own")  # "own" or "ge"
    data = Column(JSON, default=[])
    uploaded_at = Column(DateTime, server_default=func.now())


class RoomData(Base):
    __tablename__ = "room_data"

    id = Column(Integer, primary_key=True, index=True)
    dept_code = Column(String, unique=True, nullable=False)
    data = Column(JSON, default=[])
    uploaded_at = Column(DateTime, server_default=func.now())


class BlockData(Base):
    __tablename__ = "block_data"

    id = Column(Integer, primary_key=True, index=True)
    dept_code = Column(String, unique=True, nullable=False)
    data = Column(JSON, default=[])
    uploaded_at = Column(DateTime, server_default=func.now())


class DeptReady(Base):
    __tablename__ = "dept_ready"

    id = Column(Integer, primary_key=True, index=True)
    dept_code = Column(String, unique=True, nullable=False)
    is_ready = Column(Boolean, default=False)
    updated_at = Column(DateTime, server_default=func.now(), onupdate=func.now())


class ScheduleRun(Base):
    __tablename__ = "schedule_runs"

    id = Column(Integer, primary_key=True, index=True)
    label = Column(String, nullable=False)
    semester = Column(Integer, nullable=False)
    created_by = Column(String, nullable=False)
    created_at = Column(DateTime, server_default=func.now())
    reflection = Column(JSON, nullable=True)
    metrics = Column(JSON, nullable=True)
    trace = Column(JSON, nullable=True)
    scheduling_brief = Column(JSON, nullable=True)


class ScheduleRunLock(Base):
    """Single-row table marking whether a schedule run is actively being generated/refined right now."""
    __tablename__ = "schedule_run_lock"

    id = Column(Integer, primary_key=True)
    is_running = Column(Boolean, default=False)
    run_label = Column(String, nullable=True)
    started_at = Column(DateTime, nullable=True)


class ScheduleAssignment(Base):
    __tablename__ = "schedule_assignments"

    id = Column(Integer, primary_key=True, index=True)
    run_id = Column(Integer, ForeignKey("schedule_runs.id"), nullable=False)
    dept_code = Column(String, nullable=False)
    block_code = Column(String)
    subject_code = Column(String)
    faculty_name = Column(String)
    faculty_code = Column(String, nullable=True)  # keyed lookups (double-booking checks) use the code, not the name
    room_name = Column(String)
    room_code = Column(String, nullable=True)  # same reasoning as faculty_code
    time_day = Column(String)
    time_start = Column(String)
    time_end = Column(String)
    is_ge = Column(Boolean, default=False)
    faculty_dept_code = Column(String, nullable=True)
    merged_block_code = Column(String, nullable=True)  # the other block's code, for a GE parent/child merge
    subject_type = Column(String, nullable=True)  # for Schedule Report color-coding
    section_code = Column(String, nullable=True)  # random, secretary-editable; shared by every merged block


class ScheduleConflict(Base):
    __tablename__ = "schedule_conflicts"

    id = Column(Integer, primary_key=True, index=True)
    run_id = Column(Integer, ForeignKey("schedule_runs.id"), nullable=False)
    dept_code = Column(String, nullable=True)
    block_code = Column(String, nullable=True)
    subject_code = Column(String, nullable=True)
    reason = Column(String)
    resolutions = Column(JSON, nullable=True)
    details = Column(JSON, nullable=True)
    is_ge = Column(Boolean, default=False)
    resolved = Column(Boolean, default=False)

class DeptPattern(Base):
    __tablename__ = "dept_patterns"

    id = Column(Integer, primary_key=True)
    dept_code = Column(String, unique=True, nullable=False)
    pattern = Column(String, default="standard")  # "standard" or "lecture_lab_split"
    updated_at = Column(DateTime, server_default=func.now(), onupdate=func.now())


class DeptScheduleConfig(Base):
    __tablename__ = "dept_schedule_configs"

    id = Column(Integer, primary_key=True)
    dept_code = Column(String, unique=True, nullable=False)
    lecture_days = Column(JSON, default=["MW", "TTH", "F"])
    lab_days = Column(JSON, default=["MW", "TTH", "F"])
    saturday_subjects = Column(JSON, default=[])
    sunday_subjects = Column(JSON, default=[])
    updated_at = Column(DateTime, server_default=func.now(), onupdate=func.now())


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id = Column(Integer, primary_key=True, index=True)
    dept_code = Column(String, nullable=True)
    actor = Column(String, nullable=True)
    action_type = Column(String, nullable=True)
    description = Column(String, nullable=True)
    created_at = Column(DateTime, server_default=func.now())