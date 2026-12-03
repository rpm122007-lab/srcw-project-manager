"""
SQLite dynamic database layer for the SRCW Final-Year Project Monitoring Portal
(local development & verification mirror of the 14+ Google Sheets tables in Section 5).
"""

from __future__ import annotations

import os
import sqlite3
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Iterator, List, Optional


BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "local-data"
UPLOAD_DIR = BASE_DIR / "local-data" / "uploads"
PDF_DIR = BASE_DIR / "local-data" / "generated-pdfs"
DEFAULT_DB_PATH = DATA_DIR / "srcw_portal.db"

TARGET_CHECKPOINTS = [
    ("2026-12-05", 5, "Topic/domain confirmed; guide discussion started"),
    ("2026-12-19", 15, "Proposal approved; problem statement and objectives"),
    ("2027-01-09", 30, "Literature review and requirements underway"),
    ("2027-01-23", 45, "SRS, design, database and UI prototype"),
    ("2027-02-06", 65, "Core modules developed; repository evidence"),
    ("2027-02-13", 80, "Integrated working application"),
    ("2027-02-20", 92, "Testing, debugging and documentation near completion"),
    ("2027-02-27", 100, "Final corrections and all deliverables ready"),
]


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def make_id(prefix: str) -> str:
    return f"{prefix}-{uuid.uuid4().hex[:8].upper()}"


def ensure_dirs() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    PDF_DIR.mkdir(parents=True, exist_ok=True)


@contextmanager
def get_conn(db_path: Optional[Path] = None) -> Iterator[sqlite3.Connection]:
    path = db_path or Path(os.environ.get("SRCW_DB_PATH", str(DEFAULT_DB_PATH)))
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS Department_Master (
    Department_ID TEXT PRIMARY KEY,
    Department_Name TEXT NOT NULL,
    Active_Status TEXT NOT NULL DEFAULT 'ACTIVE'
);

CREATE TABLE IF NOT EXISTS User_Master (
    User_ID TEXT PRIMARY KEY,
    College_Email TEXT NOT NULL UNIQUE,
    Display_Name TEXT NOT NULL,
    Role TEXT NOT NULL CHECK (Role IN ('Student', 'Faculty Guide', 'HoD', 'Dean', 'Administrator')),
    Department_ID TEXT NOT NULL,
    Active_Status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (Active_Status IN ('ACTIVE', 'INACTIVE'))
);

CREATE TABLE IF NOT EXISTS Student_Master (
    Student_ID TEXT PRIMARY KEY,
    Register_No TEXT NOT NULL UNIQUE,
    Student_Name TEXT NOT NULL,
    College_Email TEXT NOT NULL UNIQUE,
    Programme TEXT NOT NULL,
    Year TEXT NOT NULL,
    Section TEXT NOT NULL,
    Department_ID TEXT NOT NULL DEFAULT 'DEPT-CS',
    Active_Status TEXT NOT NULL DEFAULT 'ACTIVE'
);

CREATE TABLE IF NOT EXISTS Faculty_Master (
    Faculty_ID TEXT PRIMARY KEY,
    Faculty_Name TEXT NOT NULL,
    College_Email TEXT NOT NULL UNIQUE,
    Designation TEXT NOT NULL,
    Department_ID TEXT NOT NULL,
    Active_Status TEXT NOT NULL DEFAULT 'ACTIVE'
);

CREATE TABLE IF NOT EXISTS Guide_Allotment (
    Allotment_ID TEXT PRIMARY KEY,
    Student_ID TEXT NOT NULL,
    Faculty_ID TEXT NOT NULL,
    Allotment_Date TEXT NOT NULL,
    Active_Status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (Active_Status IN ('ACTIVE', 'INACTIVE')),
    FOREIGN KEY (Student_ID) REFERENCES Student_Master(Student_ID),
    FOREIGN KEY (Faculty_ID) REFERENCES Faculty_Master(Faculty_ID)
);

CREATE TABLE IF NOT EXISTS Project_Master (
    Project_ID TEXT PRIMARY KEY,
    Student_ID TEXT NOT NULL UNIQUE,
    Project_Title TEXT NOT NULL,
    Domain TEXT NOT NULL,
    Problem_Statement TEXT NOT NULL,
    Objectives TEXT NOT NULL,
    Existing_System TEXT DEFAULT '',
    Proposed_Solution TEXT DEFAULT '',
    Scope TEXT NOT NULL,
    Methodology TEXT NOT NULL,
    Tech_Stack TEXT NOT NULL,
    GitHub_URL TEXT DEFAULT '',
    Approval_Status TEXT NOT NULL DEFAULT 'Draft' CHECK (Approval_Status IN ('Draft', 'Submitted', 'Approved', 'Revision Required')),
    Approval_Remarks TEXT DEFAULT '',
    Demo_Ready INTEGER NOT NULL DEFAULT 0,
    Updated_At TEXT NOT NULL,
    FOREIGN KEY (Student_ID) REFERENCES Student_Master(Student_ID)
);

CREATE TABLE IF NOT EXISTS Milestone_Master (
    Milestone_ID TEXT PRIMARY KEY,
    Milestone_Name TEXT NOT NULL,
    Description TEXT NOT NULL,
    Due_Date TEXT NOT NULL,
    Required_Evidence TEXT NOT NULL,
    Sequence_No INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS Student_Milestone (
    Student_Milestone_ID TEXT PRIMARY KEY,
    Student_ID TEXT NOT NULL,
    Milestone_ID TEXT NOT NULL,
    Submitted_At TEXT DEFAULT '',
    Evidence_Reference TEXT DEFAULT '',
    Status TEXT NOT NULL DEFAULT 'Pending' CHECK (Status IN ('Pending', 'Submitted', 'Approved', 'Revision Required')),
    Guide_Decision TEXT DEFAULT '',
    Guide_Remarks TEXT DEFAULT '',
    Reviewed_By TEXT DEFAULT '',
    Reviewed_At TEXT DEFAULT '',
    UNIQUE (Student_ID, Milestone_ID),
    FOREIGN KEY (Student_ID) REFERENCES Student_Master(Student_ID),
    FOREIGN KEY (Milestone_ID) REFERENCES Milestone_Master(Milestone_ID)
);

CREATE TABLE IF NOT EXISTS Progress_Updates (
    Update_ID TEXT PRIMARY KEY,
    Student_ID TEXT NOT NULL,
    Week_No INTEGER NOT NULL,
    Reporting_Date TEXT NOT NULL,
    Stage TEXT NOT NULL,
    Work_Completed TEXT NOT NULL,
    Modules_Completed TEXT DEFAULT '',
    Challenges TEXT DEFAULT '',
    Resolution TEXT DEFAULT '',
    Next_Plan TEXT NOT NULL,
    GitHub_URL TEXT DEFAULT '',
    Evidence_Reference TEXT DEFAULT '',
    AI_Tools_Used TEXT DEFAULT '',
    Student_Declaration INTEGER NOT NULL DEFAULT 1,
    Student_Reported_Pct REAL NOT NULL DEFAULT 0,
    Guide_Verified_Pct REAL,
    Verified_By TEXT DEFAULT '',
    Verified_At TEXT DEFAULT '',
    Submitted_At TEXT NOT NULL,
    FOREIGN KEY (Student_ID) REFERENCES Student_Master(Student_ID)
);

CREATE TABLE IF NOT EXISTS Review_Master (
    Review_ID TEXT PRIMARY KEY,
    Student_ID TEXT NOT NULL,
    Review_No INTEGER NOT NULL,
    Review_Date TEXT NOT NULL,
    Status TEXT NOT NULL CHECK (Status IN ('Pending', 'Submitted by student', 'Reviewed', 'Revision required', 'Approved', 'Not ready / absent')),
    Guide_Remarks TEXT NOT NULL,
    Strengths TEXT DEFAULT '',
    Corrections TEXT DEFAULT '',
    Next_Action TEXT DEFAULT '',
    Next_Review_Date TEXT DEFAULT '',
    Verified_Pct REAL,
    Demo_Ready_Confirmed INTEGER NOT NULL DEFAULT 0,
    Reviewed_By TEXT NOT NULL,
    Reviewed_At TEXT NOT NULL,
    FOREIGN KEY (Student_ID) REFERENCES Student_Master(Student_ID)
);

CREATE TABLE IF NOT EXISTS Document_Master (
    Document_ID TEXT PRIMARY KEY,
    Student_ID TEXT NOT NULL,
    Document_Type TEXT NOT NULL,
    Drive_File_ID TEXT NOT NULL,
    File_Name TEXT NOT NULL,
    File_Size_Bytes INTEGER NOT NULL DEFAULT 0,
    Mime_Type TEXT NOT NULL DEFAULT '',
    External_URL TEXT DEFAULT '',
    Version_No INTEGER NOT NULL DEFAULT 1,
    Submitted_At TEXT NOT NULL,
    Visibility TEXT NOT NULL DEFAULT 'PRIVATE_PORTAL',
    FOREIGN KEY (Student_ID) REFERENCES Student_Master(Student_ID)
);

CREATE TABLE IF NOT EXISTS Presentation_Master (
    Presentation_ID TEXT PRIMARY KEY,
    Student_ID TEXT NOT NULL,
    Canva_URL TEXT DEFAULT '',
    PPT_Drive_File_ID TEXT DEFAULT '',
    Demo_URL TEXT DEFAULT '',
    Video_URL TEXT DEFAULT '',
    Version_No INTEGER NOT NULL DEFAULT 1,
    Updated_At TEXT NOT NULL,
    FOREIGN KEY (Student_ID) REFERENCES Student_Master(Student_ID)
);

CREATE TABLE IF NOT EXISTS Notification_Log (
    Notification_ID TEXT PRIMARY KEY,
    Recipient_Email TEXT NOT NULL,
    Type TEXT NOT NULL,
    Related_Record_ID TEXT DEFAULT '',
    Period_Key TEXT NOT NULL DEFAULT '',
    Subject TEXT NOT NULL DEFAULT '',
    Body TEXT NOT NULL DEFAULT '',
    Sent_At TEXT NOT NULL,
    Delivery_Status TEXT NOT NULL,
    Error_Details TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS Audit_Log (
    Audit_ID TEXT PRIMARY KEY,
    Actor_Email TEXT NOT NULL,
    Action TEXT NOT NULL,
    Entity_Type TEXT NOT NULL,
    Entity_ID TEXT NOT NULL,
    Timestamp TEXT NOT NULL,
    Summary TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS Generated_Reports (
    Report_ID TEXT PRIMARY KEY,
    Student_ID TEXT NOT NULL,
    Review_No INTEGER NOT NULL,
    Generated_At TEXT NOT NULL,
    Generated_By TEXT NOT NULL,
    Drive_File_ID TEXT NOT NULL,
    File_Name TEXT NOT NULL,
    Snapshot_JSON TEXT NOT NULL,
    FOREIGN KEY (Student_ID) REFERENCES Student_Master(Student_ID)
);

CREATE TABLE IF NOT EXISTS Review_Calendar (
    Calendar_ID TEXT PRIMARY KEY,
    Week_No INTEGER NOT NULL UNIQUE,
    Review_Date TEXT NOT NULL,
    Review_Type TEXT NOT NULL,
    Review_Focus TEXT NOT NULL,
    Target_Pct REAL NOT NULL,
    Expected_Evidence TEXT NOT NULL,
    Participants TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS System_Settings (
    Setting_Key TEXT PRIMARY KEY,
    Setting_Value TEXT NOT NULL,
    Updated_By TEXT NOT NULL,
    Updated_At TEXT NOT NULL
);
"""


def init_and_seed(db_path: Optional[Path] = None) -> None:
    ensure_dirs()
    with get_conn(db_path) as conn:
        conn.executescript(SCHEMA_SQL)
        existing = conn.execute("SELECT COUNT(*) FROM Department_Master").fetchone()[0]
        if existing > 0:
            return
        _seed_data(conn)


def _seed_data(conn: sqlite3.Connection) -> None:
    now = utc_now_iso()

    conn.execute(
        "INSERT INTO Department_Master (Department_ID, Department_Name, Active_Status) VALUES (?, ?, ?)",
        ("DEPT-CS", "Department of B.Sc. Computer Science", "ACTIVE"),
    )
    conn.execute(
        "INSERT INTO Department_Master (Department_ID, Department_Name, Active_Status) VALUES (?, ?, ?)",
        ("DEPT-ALL", "Institution / Administration", "ACTIVE"),
    )

    users = [
        ("USR-001", "student.cs01@srcw.ac.in", "Aarthi S (Sample)", "Student", "DEPT-CS", "ACTIVE"),
        ("USR-002", "student.cs02@srcw.ac.in", "Divya R (Sample)", "Student", "DEPT-CS", "ACTIVE"),
        ("USR-003", "student.cs03@srcw.ac.in", "Kavya M (Sample)", "Student", "DEPT-CS", "ACTIVE"),
        ("USR-004", "student.cs04@srcw.ac.in", "Nithya P (Sample)", "Student", "DEPT-CS", "ACTIVE"),
        ("USR-005", "inactive.student@srcw.ac.in", "Inactive Student (Sample)", "Student", "DEPT-CS", "INACTIVE"),
        ("USR-006", "guide.anitha@srcw.ac.in", "Dr. Anitha K (Sample)", "Faculty Guide", "DEPT-CS", "ACTIVE"),
        ("USR-007", "guide.kumar@srcw.ac.in", "Prof. Kumar V (Sample)", "Faculty Guide", "DEPT-CS", "ACTIVE"),
        ("USR-008", "hod.cs@srcw.ac.in", "Dr. Meenakshi T (Sample HoD)", "HoD", "DEPT-CS", "ACTIVE"),
        ("USR-009", "dean@srcw.ac.in", "Dr. Lakshmi N (Sample Dean)", "Dean", "DEPT-ALL", "ACTIVE"),
        ("USR-010", "admin@srcw.ac.in", "Portal Administrator (Sample)", "Administrator", "DEPT-ALL", "ACTIVE"),
    ]
    conn.executemany(
        "INSERT INTO User_Master (User_ID, College_Email, Display_Name, Role, Department_ID, Active_Status) VALUES (?, ?, ?, ?, ?, ?)",
        users,
    )

    students = [
        ("STU-001", "24BCS001", "Aarthi S (Sample)", "student.cs01@srcw.ac.in", "B.Sc. Computer Science", "III Year (Sem VI)", "A", "DEPT-CS", "ACTIVE"),
        ("STU-002", "24BCS002", "Divya R (Sample)", "student.cs02@srcw.ac.in", "B.Sc. Computer Science", "III Year (Sem VI)", "A", "DEPT-CS", "ACTIVE"),
        ("STU-003", "24BCS003", "Kavya M (Sample)", "student.cs03@srcw.ac.in", "B.Sc. Computer Science", "III Year (Sem VI)", "B", "DEPT-CS", "ACTIVE"),
        ("STU-004", "24BCS004", "Nithya P (Sample)", "student.cs04@srcw.ac.in", "B.Sc. Computer Science", "III Year (Sem VI)", "B", "DEPT-CS", "ACTIVE"),
        ("STU-005", "24BCS005", "Inactive Student (Sample)", "inactive.student@srcw.ac.in", "B.Sc. Computer Science", "III Year (Sem VI)", "A", "DEPT-CS", "INACTIVE"),
    ]
    conn.executemany(
        "INSERT INTO Student_Master (Student_ID, Register_No, Student_Name, College_Email, Programme, Year, Section, Department_ID, Active_Status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        students,
    )

    faculty = [
        ("FAC-001", "Dr. Anitha K (Sample)", "guide.anitha@srcw.ac.in", "Assistant Professor", "DEPT-CS", "ACTIVE"),
        ("FAC-002", "Prof. Kumar V (Sample)", "guide.kumar@srcw.ac.in", "Assistant Professor", "DEPT-CS", "ACTIVE"),
        ("FAC-003", "Dr. Meenakshi T (Sample HoD)", "hod.cs@srcw.ac.in", "Head of Department", "DEPT-CS", "ACTIVE"),
        ("FAC-004", "Dr. Lakshmi N (Sample Dean)", "dean@srcw.ac.in", "Dean of Sciences", "DEPT-ALL", "ACTIVE"),
    ]
    conn.executemany(
        "INSERT INTO Faculty_Master (Faculty_ID, Faculty_Name, College_Email, Designation, Department_ID, Active_Status) VALUES (?, ?, ?, ?, ?, ?)",
        faculty,
    )

    allotments = [
        ("ALL-001", "STU-001", "FAC-001", "2026-12-01", "ACTIVE"),
        ("ALL-002", "STU-002", "FAC-001", "2026-12-01", "ACTIVE"),
        ("ALL-003", "STU-003", "FAC-002", "2026-12-01", "ACTIVE"),
        ("ALL-004", "STU-004", "FAC-002", "2026-12-01", "ACTIVE"),
    ]
    conn.executemany(
        "INSERT INTO Guide_Allotment (Allotment_ID, Student_ID, Faculty_ID, Allotment_Date, Active_Status) VALUES (?, ?, ?, ?, ?)",
        allotments,
    )

    # 12 Project Milestones from Section 10
    milestones = [
        ("MS-01", "Topic, Domain & Guide Discussion", "Project title, domain and guide discussion.", "2026-12-12", "Title & domain confirmation note", 1),
        ("MS-02", "Initial Literature Survey", "Initial literature survey and existing-system study.", "2026-12-19", "Literature summary PDF (min 5 papers)", 2),
        ("MS-03", "Proposal Approval", "Problem statement, objectives and proposal approval.", "2026-12-24", "Approved proposal form in portal", 3),
        ("MS-04", "Literature Survey Completion", "Literature survey completion.", "2027-01-19", "Complete literature review chapter", 4),
        ("MS-05", "Requirement Analysis / SRS", "Requirement analysis / SRS.", "2027-01-23", "Signed SRS document PDF/DOCX", 5),
        ("MS-06", "System Design & Initial Repo", "System design, prototype and initial GitHub repository.", "2027-01-30", "Architecture diagrams + GitHub URL", 6),
        ("MS-07", "Development Phase I", "Development Phase I - core modules.", "2027-02-07", "GitHub commits + module screenshots", 7),
        ("MS-08", "Integrated Working Application", "Integrated working application.", "2027-02-14", "Working build + demo link/video", 8),
        ("MS-09", "Testing & Debugging Report", "Testing and debugging report.", "2027-02-20", "Test cases & defect resolution report", 9),
        ("MS-10", "Final Internal Review & Docs", "Final internal review and documentation completion.", "2027-02-26", "Draft final report + Review 3 sign-off", 10),
        ("MS-11", "Final Code, Report & PPT Ready", "Final source code, report and presentation ready.", "2027-02-28", "Final GitHub tag + PDF report + PPTX/Canva", 11),
        ("MS-12", "Final Project Demonstration", "Final project demonstration.", "2027-03-01", "Printed Review PDF + live demo", 12),
    ]
    conn.executemany(
        "INSERT INTO Milestone_Master (Milestone_ID, Milestone_Name, Description, Due_Date, Required_Evidence, Sequence_No) VALUES (?, ?, ?, ?, ?, ?)",
        milestones,
    )

    # 13 Weekly Saturday Reviews + Monthly Formal markers (Section 24 & 24.1 & 24.3)
    calendar_rows = [
        ("CAL-01", 1, "2026-12-05", "Weekly", "Topic finalisation, literature survey, problem statement and proposal", 5, "Topic/domain confirmed; guide discussion started", "Student + Guide"),
        ("CAL-02", 2, "2026-12-12", "Weekly", "Topic finalisation, literature survey, problem statement and proposal", 10, "Initial domain & title notes", "Student + Guide"),
        ("CAL-03", 3, "2026-12-19", "Monthly Formal (Review 1)", "Proposal, problem statement, objectives, literature survey plan", 15, "Proposal approved; problem statement and objectives", "Student + Guide"),
        ("CAL-04", 4, "2026-12-26", "Weekly", "SRS, requirements, use cases and system design", 20, "Proposal finalized & SRS outline", "Student + Guide"),
        ("CAL-05", 5, "2027-01-02", "Weekly", "SRS, requirements, use cases and system design", 25, "Requirement gathering & use cases", "Student + Guide"),
        ("CAL-06", 6, "2027-01-09", "Weekly", "SRS, requirements, use cases and system design", 30, "Literature review and requirements underway", "Student + Guide"),
        ("CAL-07", 7, "2027-01-16", "Weekly", "Database, UI prototype, architecture and initial implementation", 38, "ER diagram & initial UI wireframes", "Student + Guide"),
        ("CAL-08", 8, "2027-01-23", "Monthly Formal (Review 2)", "SRS, system design, database, UI prototype and initial repository", 45, "SRS, design, database and UI prototype", "Student + Guide"),
        ("CAL-09", 9, "2027-01-30", "Weekly", "Core module development and GitHub commits", 55, "Initial GitHub repository & core setup", "Student + Guide"),
        ("CAL-10", 10, "2027-02-06", "Weekly", "Core module development and GitHub commits", 65, "Core modules developed; repository evidence", "Student + Guide"),
        ("CAL-11", 11, "2027-02-13", "Weekly", "Integration and working application", 80, "Integrated working application", "Student + Guide"),
        ("CAL-12", 12, "2027-02-20", "Monthly Formal (Review 3)", "Working application, testing evidence, report and presentation readiness", 92, "Testing, debugging and documentation near completion", "Student + Guide"),
        ("CAL-13", 13, "2027-02-27", "Weekly", "Final corrections, report, PPT and demo readiness", 100, "Final corrections and all deliverables ready", "Student + Guide"),
    ]
    conn.executemany(
        "INSERT INTO Review_Calendar (Calendar_ID, Week_No, Review_Date, Review_Type, Review_Focus, Target_Pct, Expected_Evidence, Participants) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        calendar_rows,
    )

    settings = [
        ("academic_year", "2026-2027", "admin@srcw.ac.in", now),
        ("semester", "Sixth Semester", "admin@srcw.ac.in", now),
        ("feature_freeze_date", "2027-02-20", "admin@srcw.ac.in", now),
        ("completion_deadline", "2027-02-28", "admin@srcw.ac.in", now),
        ("final_demo_date", "2027-03-01", "admin@srcw.ac.in", now),
        ("on_track_min_variance", "-5", "hod.cs@srcw.ac.in", now),
        ("attention_min_variance", "-15", "hod.cs@srcw.ac.in", now),
        ("max_upload_mb", "10", "admin@srcw.ac.in", now),
        ("evaluation_date_override", "", "admin@srcw.ac.in", now),
    ]
    conn.executemany(
        "INSERT INTO System_Settings (Setting_Key, Setting_Value, Updated_By, Updated_At) VALUES (?, ?, ?, ?)",
        settings,
    )

    # Synthetic sample projects
    projects = [
        (
            "PRJ-001", "STU-001",
            "Smart Campus Attendance & Anomaly Analytics",
            "Data Analytics",
            "Manual attendance registers cause delays and lack trend alerts for advisors.",
            "1. Automate daily attendance capture. 2. Flag below-75% trends early. 3. Export department summaries.",
            "Paper registers and standalone Excel sheets without automated alerts.",
            "Web portal with role-based dashboards and weekly absentee analytics.",
            "Covers B.Sc. CS classes; excludes biometric hardware integration.",
            "Agile iterative sprints with weekly guide verification.",
            "HTML, CSS, JavaScript, Python, SQLite",
            "https://github.com/srcw-sample/smart-attendance",
            "Approved", "Clear problem definition and realistic scope.", 0, now,
        ),
        (
            "PRJ-002", "STU-002",
            "Automated Lab Equipment Inventory Tracker",
            "Web Application",
            "Computer lab hardware issues and software license renewals are tracked informally.",
            "1. Catalogue lab assets by QR ID. 2. Track repair tickets. 3. Generate audit summaries.",
            "Physical logbook maintained by lab assistants.",
            "QR-indexed inventory tracker with ticket status workflow.",
            "Covers CS Department labs; excludes procurement billing.",
            "Iterative prototyping with schema-first backend.",
            "HTML, CSS, JavaScript, Apps Script, Google Sheets",
            "https://github.com/srcw-sample/lab-inventory",
            "Submitted", "", 0, now,
        ),
        (
            "PRJ-003", "STU-003",
            "Phishing URL Classifier Using Lightweight NLP",
            "Cybersecurity / ML",
            "Students frequently encounter spoofed links via messaging apps without warning.",
            "1. Extract lexical URL features. 2. Train lightweight classifier. 3. Provide browser check UI.",
            "Static blocklists that miss newly created lookalike domains.",
            "Feature-based classifier returning risk score and explanation.",
            "URL lexical analysis only; no deep packet inspection.",
            "Dataset curation, feature engineering, cross-validation, UI integration.",
            "Python, Scikit-Learn, HTML, JavaScript",
            "https://github.com/srcw-sample/phishing-url-check",
            "Revision Required", "Specify dataset size and evaluation metrics in Objectives.", 0, now,
        ),
    ]
    conn.executemany(
        """INSERT INTO Project_Master (
            Project_ID, Student_ID, Project_Title, Domain, Problem_Statement, Objectives,
            Existing_System, Proposed_Solution, Scope, Methodology, Tech_Stack, GitHub_URL,
            Approval_Status, Approval_Remarks, Demo_Ready, Updated_At
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        projects,
    )

    # Synthetic sample progress updates
    updates = [
        (
            "UPD-001", "STU-001", 1, "2026-12-03", "Topic & Proposal",
            "Finalized project title, domain, and initial literature references with guide.",
            "Proposal draft, problem statement",
            "Refining scope boundaries for single-semester timeline.",
            "Excluded hardware biometrics to stay within web scope.",
            "Begin literature survey of 6 papers and draft SRS outline.",
            "https://github.com/srcw-sample/smart-attendance",
            "Initial repo README + proposal",
            "Used AI assistant to brainstorm test edge cases; all logic authored manually.",
            1, 8.0, 5.0, "guide.anitha@srcw.ac.in", "2026-12-03T09:00:00Z", "2026-12-03T08:30:00Z",
        ),
        (
            "UPD-002", "STU-003", 1, "2026-12-03", "Proposal Drafting",
            "Submitted initial proposal and URL feature list.",
            "Proposal draft",
            "Need benchmark phishing dataset citation.",
            "Shortlisted UCI & PhishTank public datasets.",
            "Update objectives with target F1-score and submit for re-review.",
            "https://github.com/srcw-sample/phishing-url-check",
            "Proposal PDF draft",
            "None",
            1, 5.0, 4.0, "guide.kumar@srcw.ac.in", "2026-12-03T09:10:00Z", "2026-12-03T08:45:00Z",
        ),
    ]
    conn.executemany(
        """INSERT INTO Progress_Updates (
            Update_ID, Student_ID, Week_No, Reporting_Date, Stage, Work_Completed, Modules_Completed,
            Challenges, Resolution, Next_Plan, GitHub_URL, Evidence_Reference, AI_Tools_Used,
            Student_Declaration, Student_Reported_Pct, Guide_Verified_Pct, Verified_By, Verified_At, Submitted_At
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        updates,
    )

    # Synthetic sample review
    conn.execute(
        """INSERT INTO Review_Master (
            Review_ID, Student_ID, Review_No, Review_Date, Status, Guide_Remarks, Strengths,
            Corrections, Next_Action, Next_Review_Date, Verified_Pct, Demo_Ready_Confirmed, Reviewed_By, Reviewed_At
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        (
            "REV-001", "STU-001", 1, "2026-12-03", "Approved",
            "Proposal scope and objectives are well-defined for the Feb 28 deadline.",
            "Clear problem framing and structured GitHub repository.",
            "Add data dictionary draft before Week 3 review.",
            "Complete initial literature survey (5+ papers) by 19 Dec 2026.",
            "2026-12-12", 5.0, 0, "guide.anitha@srcw.ac.in", "2026-12-03T09:15:00Z",
        ),
    )

    # Synthetic student milestone progress
    conn.execute(
        """INSERT INTO Student_Milestone (
            Student_Milestone_ID, Student_ID, Milestone_ID, Submitted_At, Evidence_Reference,
            Status, Guide_Decision, Guide_Remarks, Reviewed_By, Reviewed_At
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        (
            "SMS-001", "STU-001", "MS-01", "2026-12-03T08:30:00Z",
            "Approved proposal + GitHub repo initialized",
            "Approved", "Approved", "Milestone 1 completed on schedule.",
            "guide.anitha@srcw.ac.in", "2026-12-03T09:15:00Z",
        ),
    )

    conn.execute(
        """INSERT INTO Presentation_Master (
            Presentation_ID, Student_ID, Canva_URL, PPT_Drive_File_ID, Demo_URL, Video_URL, Version_No, Updated_At
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
        (
            "PRS-001", "STU-001", "https://www.canva.com/design/SAMPLE_VIEW_ONLY/view", "", "", "", 1, now
        ),
    )

    conn.execute(
        "INSERT INTO Audit_Log (Audit_ID, Actor_Email, Action, Entity_Type, Entity_ID, Timestamp, Summary) VALUES (?, ?, ?, ?, ?, ?, ?)",
        ("AUD-001", "system@srcw.ac.in", "DB_SEED", "SYSTEM", "SRCW_PORTAL", now, "Initialized database with synthetic B.Sc. CS 2026-2027 dataset."),
    )


def rows_to_dicts(rows: List[sqlite3.Row]) -> List[Dict[str, Any]]:
    return [dict(r) for r in rows]


def log_audit(conn: sqlite3.Connection, actor_email: str, action: str, entity_type: str, entity_id: str, summary: str) -> None:
    conn.execute(
        "INSERT INTO Audit_Log (Audit_ID, Actor_Email, Action, Entity_Type, Entity_ID, Timestamp, Summary) VALUES (?, ?, ?, ?, ?, ?, ?)",
        (make_id("AUD"), actor_email, action, entity_type, entity_id, utc_now_iso(), summary),
    )
