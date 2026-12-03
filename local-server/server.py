"""
Localhost HTTP + Dynamic SQLite Backend for the SRCW Final-Year Project Monitoring Portal.
Runs on http://localhost:8000 using Python 3.13 standard library only.
Enforces strict server-side authentication, role-based access control, ownership checks,
append-only history, file validation, immutable A4 PDF snapshots, and audit logging.
"""

from __future__ import annotations

import base64
import csv
import hashlib
import hmac
import http.cookies
import io
import json
import mimetypes
import os
import re
import secrets
import sys
import zipfile
from datetime import date, datetime
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import parse_qs, urlparse

CURRENT_DIR = Path(__file__).resolve().parent
if str(CURRENT_DIR) not in sys.path:
    sys.path.insert(0, str(CURRENT_DIR))

from db import (  # noqa: E402
    BASE_DIR,
    DATA_DIR,
    TARGET_CHECKPOINTS,
    UPLOAD_DIR,
    get_conn,
    init_and_seed,
    log_audit,
    make_id,
    rows_to_dicts,
    utc_now_iso,
)
from notification_service import dispatch_scheduled_notifications, send_notification  # noqa: E402
from pdf_service import create_review_pdf_snapshot  # noqa: E402


WEB_DIR = BASE_DIR / "web"
ALLOWED_DOMAIN = "srcw.ac.in"
ALLOWED_UPLOAD_EXTS = {".pdf", ".docx", ".doc", ".ppt", ".pptx", ".png", ".jpg", ".jpeg"}
REVIEW_STATUSES = {
    "Pending",
    "Submitted by student",
    "Reviewed",
    "Revision required",
    "Approved",
    "Not ready / absent",
}
COOKIE_NAME = "srcw_session"


def _get_session_secret() -> bytes:
    env_secret = os.environ.get("SRCW_SESSION_SECRET", "").strip()
    if env_secret:
        return env_secret.encode("utf-8")
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    secret_file = DATA_DIR / ".session_secret"
    if secret_file.exists():
        return secret_file.read_text(encoding="utf-8").strip().encode("utf-8")
    generated = secrets.token_hex(32)
    secret_file.write_text(generated, encoding="utf-8")
    return generated.encode("utf-8")


def sign_session(payload: Dict[str, Any]) -> str:
    raw = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    b64 = base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")
    sig = hmac.new(_get_session_secret(), b64.encode("ascii"), hashlib.sha256).hexdigest()
    return f"{b64}.{sig}"


def verify_session(token: str) -> Optional[Dict[str, Any]]:
    if not token or "." not in token:
        return None
    b64, sig = token.split(".", 1)
    expected = hmac.new(_get_session_secret(), b64.encode("ascii"), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(sig, expected):
        return None
    padded = b64 + "=" * (-len(b64) % 4)
    try:
        return json.loads(base64.urlsafe_b64decode(padded).decode("utf-8"))
    except Exception:
        return None


def sanitize_filename(name: str) -> str:
    base = Path(name or "file").name
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", base).strip("._")
    return cleaned or "upload"


def validate_url(url: str, allow_empty: bool = True) -> bool:
    u = (url or "").strip()
    if not u:
        return allow_empty
    parsed = urlparse(u)
    return parsed.scheme in ("http", "https") and bool(parsed.netloc)


def get_settings_map(conn) -> Dict[str, str]:
    rows = conn.execute("SELECT Setting_Key, Setting_Value FROM System_Settings").fetchall()
    return {r["Setting_Key"]: r["Setting_Value"] for r in rows}


def get_target_pct_for_date(settings: Dict[str, str]) -> Tuple[float, str]:
    eval_date = (settings.get("evaluation_date_override") or "").strip() or date.today().isoformat()
    target = 0.0
    for cp_date, pct, _desc in TARGET_CHECKPOINTS:
        if eval_date >= cp_date:
            target = float(pct)
    return target, eval_date


def compute_student_progress_summary(conn, student_id: str, settings: Optional[Dict[str, str]] = None) -> Dict[str, Any]:
    cfg = settings or get_settings_map(conn)
    target_pct, eval_date = get_target_pct_for_date(cfg)
    on_track_min = float(cfg.get("on_track_min_variance", "-5"))
    attention_min = float(cfg.get("attention_min_variance", "-15"))

    latest_upd = conn.execute(
        "SELECT * FROM Progress_Updates WHERE Student_ID = ? ORDER BY Week_No DESC, Submitted_At DESC LIMIT 1",
        (student_id,),
    ).fetchone()
    latest_rev = conn.execute(
        "SELECT * FROM Review_Master WHERE Student_ID = ? ORDER BY Review_No DESC, Reviewed_At DESC LIMIT 1",
        (student_id,),
    ).fetchone()

    reported_pct = float(latest_upd["Student_Reported_Pct"]) if latest_upd else 0.0
    verified_pct = 0.0
    if latest_upd and latest_upd["Guide_Verified_Pct"] is not None:
        verified_pct = float(latest_upd["Guide_Verified_Pct"])
    if latest_rev and latest_rev["Verified_Pct"] is not None:
        verified_pct = max(verified_pct, float(latest_rev["Verified_Pct"]))

    variance = round(verified_pct - target_pct, 2)
    if variance >= on_track_min:
        status_label = "On Track"
        status_color = "green"
    elif variance >= attention_min:
        status_label = "Attention"
        status_color = "amber"
    else:
        status_label = "Critical"
        status_color = "red"

    milestones_total = conn.execute("SELECT COUNT(*) FROM Milestone_Master").fetchone()[0]
    milestones_approved = conn.execute(
        "SELECT COUNT(*) FROM Student_Milestone WHERE Student_ID = ? AND Status = 'Approved'",
        (student_id,),
    ).fetchone()[0]

    return {
        "evaluation_date": eval_date,
        "target_pct": target_pct,
        "reported_pct": reported_pct,
        "verified_pct": verified_pct,
        "variance": variance,
        "tracking_status": status_label,
        "status_color": status_color,
        "milestones_approved": milestones_approved,
        "milestones_total": milestones_total,
        "latest_week": latest_upd["Week_No"] if latest_upd else 0,
        "latest_update_at": latest_upd["Submitted_At"] if latest_upd else "",
    }


def get_student_dossier(conn, student_id: str, settings: Optional[Dict[str, str]] = None) -> Dict[str, Any]:
    stu_row = conn.execute(
        """SELECT s.*, ga.Faculty_ID, ga.Allotment_Date,
                  f.Faculty_Name AS Guide_Name, f.College_Email AS Guide_Email, f.Designation AS Guide_Designation
           FROM Student_Master s
           LEFT JOIN Guide_Allotment ga ON ga.Student_ID = s.Student_ID AND ga.Active_Status = 'ACTIVE'
           LEFT JOIN Faculty_Master f ON f.Faculty_ID = ga.Faculty_ID
           WHERE s.Student_ID = ?""",
        (student_id,),
    ).fetchone()
    if not stu_row:
        raise ValueError("Student record not found.")
    student = dict(stu_row)

    prj_row = conn.execute("SELECT * FROM Project_Master WHERE Student_ID = ?", (student_id,)).fetchone()
    project = dict(prj_row) if prj_row else None

    milestones = rows_to_dicts(
        conn.execute(
            """SELECT m.*, sm.Student_Milestone_ID, sm.Submitted_At, sm.Evidence_Reference,
                      COALESCE(sm.Status, 'Pending') AS Status,
                      COALESCE(sm.Guide_Decision, '') AS Guide_Decision,
                      COALESCE(sm.Guide_Remarks, '') AS Guide_Remarks,
                      COALESCE(sm.Reviewed_By, '') AS Reviewed_By,
                      COALESCE(sm.Reviewed_At, '') AS Reviewed_At
               FROM Milestone_Master m
               LEFT JOIN Student_Milestone sm ON sm.Milestone_ID = m.Milestone_ID AND sm.Student_ID = ?
               ORDER BY m.Sequence_No ASC""",
            (student_id,),
        ).fetchall()
    )

    progress_updates = rows_to_dicts(
        conn.execute(
            "SELECT * FROM Progress_Updates WHERE Student_ID = ? ORDER BY Week_No DESC, Submitted_At DESC",
            (student_id,),
        ).fetchall()
    )

    reviews = rows_to_dicts(
        conn.execute(
            "SELECT * FROM Review_Master WHERE Student_ID = ? ORDER BY Review_No DESC, Reviewed_At DESC",
            (student_id,),
        ).fetchall()
    )

    documents = rows_to_dicts(
        conn.execute(
            "SELECT * FROM Document_Master WHERE Student_ID = ? ORDER BY Submitted_At DESC",
            (student_id,),
        ).fetchall()
    )

    presentations = rows_to_dicts(
        conn.execute(
            "SELECT * FROM Presentation_Master WHERE Student_ID = ? ORDER BY Version_No DESC",
            (student_id,),
        ).fetchall()
    )

    reports = rows_to_dicts(
        conn.execute(
            "SELECT Report_ID, Student_ID, Review_No, Generated_At, Generated_By, File_Name FROM Generated_Reports WHERE Student_ID = ? ORDER BY Generated_At DESC",
            (student_id,),
        ).fetchall()
    )

    notifications = rows_to_dicts(
        conn.execute(
            "SELECT Notification_ID, Recipient_Email, Type, Related_Record_ID, Period_Key, Subject, Sent_At, Delivery_Status FROM Notification_Log WHERE LOWER(Recipient_Email) = LOWER(?) OR Related_Record_ID = ? ORDER BY Sent_At DESC LIMIT 20",
            (student["College_Email"], student_id),
        ).fetchall()
    )

    summary = compute_student_progress_summary(conn, student_id, settings)

    return {
        "student": student,
        "project": project,
        "milestones": milestones,
        "progress_updates": progress_updates,
        "reviews": reviews,
        "documents": documents,
        "presentation": presentations[0] if presentations else None,
        "presentation_history": presentations,
        "generated_reports": reports,
        "notifications": notifications,
        "progress_summary": summary,
    }


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


class PortalHandler(BaseHTTPRequestHandler):
    db_path: Optional[Path] = None

    def log_message(self, format: str, *args: Any) -> None:
        # Keep console output clean unless debugging
        pass

    def _send_json(self, status: int, payload: Any, headers: Optional[Dict[str, str]] = None) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        if headers:
            for k, v in headers.items():
                self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def _send_bytes(self, status: int, content_type: str, data: bytes, filename: Optional[str] = None) -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        if filename:
            self.send_header("Content-Disposition", f'attachment; filename="{sanitize_filename(filename)}"')
        self.end_headers()
        self.wfile.write(data)

    def _read_json_body(self) -> Dict[str, Any]:
        length = int(self.headers.get("Content-Length", "0") or "0")
        if length <= 0:
            return {}
        if length > 20 * 1024 * 1024:
            raise ApiError(413, "PAYLOAD_TOO_LARGE", "Request body exceeds maximum allowed size.")
        raw = self.rfile.read(length)
        try:
            return json.loads(raw.decode("utf-8"))
        except Exception:
            raise ApiError(400, "INVALID_JSON", "Malformed JSON request body.")

    def _authenticate_request(self, conn) -> Dict[str, Any]:
        cookie_header = self.headers.get("Cookie", "")
        jar = http.cookies.SimpleCookie()
        jar.load(cookie_header)
        morsel = jar.get(COOKIE_NAME)
        if not morsel:
            raise ApiError(401, "UNAUTHENTICATED", "Sign in with your @srcw.ac.in account first.")
        session_data = verify_session(morsel.value)
        if not session_data:
            raise ApiError(401, "INVALID_SESSION", "Session expired or invalid.")

        email = (session_data.get("email") or "").strip().lower()
        if not email.endswith(f"@{ALLOWED_DOMAIN}"):
            raise ApiError(403, "INVALID_DOMAIN", f"Only @{ALLOWED_DOMAIN} accounts are allowed.")

        user = conn.execute("SELECT * FROM User_Master WHERE LOWER(College_Email) = ?", (email,)).fetchone()
        if not user:
            raise ApiError(403, "UNREGISTERED_USER", "Account is not registered in User_Master.")
        if user["Active_Status"] != "ACTIVE":
            raise ApiError(403, "INACTIVE_USER", "Account is inactive.")

        user_dict = dict(user)
        stu = conn.execute("SELECT Student_ID, Register_No FROM Student_Master WHERE LOWER(College_Email) = ?", (email,)).fetchone()
        fac = conn.execute("SELECT Faculty_ID, Designation FROM Faculty_Master WHERE LOWER(College_Email) = ?", (email,)).fetchone()
        user_dict["Student_ID"] = stu["Student_ID"] if stu else None
        user_dict["Register_No"] = stu["Register_No"] if stu else None
        user_dict["Faculty_ID"] = fac["Faculty_ID"] if fac else None
        return user_dict

    def _assert_student_access(self, conn, user: Dict[str, Any], student_id: str, require_write: bool = False) -> None:
        role = user["Role"]
        if require_write and role == "Dean":
            raise ApiError(403, "DEAN_READ_ONLY", "Dean access is strictly read-only in Version 1.")

        if role == "Student":
            if user.get("Student_ID") != student_id:
                log_audit(conn, user["College_Email"], "SEC_DENIED_STUDENT", "Student_Master", student_id, f"Blocked student {user.get('Student_ID')} from accessing {student_id}.")
                raise ApiError(403, "FORBIDDEN_STUDENT", "Students can only access their own project record.")
            return

        if role == "Faculty Guide":
            allotted = conn.execute(
                "SELECT Allotment_ID FROM Guide_Allotment WHERE Student_ID = ? AND Faculty_ID = ? AND Active_Status = 'ACTIVE'",
                (student_id, user.get("Faculty_ID")),
            ).fetchone()
            if not allotted:
                log_audit(conn, user["College_Email"], "SEC_DENIED_GUIDE", "Student_Master", student_id, f"Blocked guide {user.get('Faculty_ID')} from accessing unallotted student {student_id}.")
                raise ApiError(403, "FORBIDDEN_GUIDE", "Faculty Guides can only access students allotted to them.")
            return

        if role in ("HoD", "Dean", "Administrator"):
            if role == "HoD":
                stu = conn.execute("SELECT Department_ID FROM Student_Master WHERE Student_ID = ?", (student_id,)).fetchone()
                if not stu or stu["Department_ID"] != user["Department_ID"]:
                    raise ApiError(403, "FORBIDDEN_DEPARTMENT", "HoD access is scoped to own department.")
            return

        raise ApiError(403, "FORBIDDEN", "Unknown or unauthorized role.")

    def _require_roles(self, user: Dict[str, Any], allowed_roles: Tuple[str, ...]) -> None:
        if user["Role"] not in allowed_roles:
            raise ApiError(403, "FORBIDDEN_ROLE", f"Role '{user['Role']}' is not authorized for this action.")

    # ---------------- HTTP Routing ----------------

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path

        if path == "/download-project.zip":
            self._serve_project_zip()
            return

        if not path.startswith("/api/"):
            self._serve_static(path)
            return

        try:
            with get_conn(self.db_path) as conn:
                if path == "/api/auth/test-accounts":
                    rows = rows_to_dicts(
                        conn.execute(
                            "SELECT College_Email, Display_Name, Role, Active_Status FROM User_Master ORDER BY User_ID"
                        ).fetchall()
                    )
                    self._send_json(200, {"accounts": rows, "domain": ALLOWED_DOMAIN})
                    return

                if path == "/api/auth/me":
                    user = self._authenticate_request(conn)
                    self._send_json(200, {"authenticated": True, "user": user})
                    return

                user = self._authenticate_request(conn)

                if path == "/api/bootstrap":
                    self._handle_bootstrap(conn, user, parse_qs(parsed.query))
                    return

                if path.startswith("/api/students/"):
                    student_id = path.split("/api/students/", 1)[1].strip("/")
                    self._assert_student_access(conn, user, student_id, require_write=False)
                    dossier = get_student_dossier(conn, student_id)
                    self._send_json(200, dossier)
                    return

                if path.startswith("/api/files/"):
                    doc_id = path.split("/api/files/", 1)[1].strip("/")
                    doc = conn.execute("SELECT * FROM Document_Master WHERE Document_ID = ?", (doc_id,)).fetchone()
                    if not doc:
                        raise ApiError(404, "FILE_NOT_FOUND", "Document record not found.")
                    self._assert_student_access(conn, user, doc["Student_ID"], require_write=False)
                    file_path = UPLOAD_DIR / doc["Drive_File_ID"]
                    if not file_path.exists():
                        raise ApiError(404, "FILE_MISSING", "Stored file not found on server.")
                    log_audit(conn, user["College_Email"], "DOWNLOAD_FILE", "Document_Master", doc_id, f"Downloaded {doc['File_Name']} ({doc['Student_ID']}).")
                    mime = doc["Mime_Type"] or mimetypes.guess_type(doc["File_Name"])[0] or "application/octet-stream"
                    self._send_bytes(200, mime, file_path.read_bytes(), doc["File_Name"])
                    return

                if path.startswith("/api/reports/") and path.endswith("/download"):
                    report_id = path.split("/api/reports/", 1)[1].rsplit("/download", 1)[0].strip("/")
                    rpt = conn.execute("SELECT * FROM Generated_Reports WHERE Report_ID = ?", (report_id,)).fetchone()
                    if not rpt:
                        raise ApiError(404, "REPORT_NOT_FOUND", "Review report snapshot not found.")
                    self._assert_student_access(conn, user, rpt["Student_ID"], require_write=False)
                    pdf_path = (BASE_DIR / "local-data" / "generated-pdfs" / rpt["Drive_File_ID"])
                    if not pdf_path.exists():
                        raise ApiError(404, "PDF_MISSING", "Generated PDF file missing.")
                    log_audit(conn, user["College_Email"], "DOWNLOAD_PDF", "Generated_Reports", report_id, f"Downloaded immutable Review PDF {report_id}.")
                    self._send_bytes(200, "application/pdf", pdf_path.read_bytes(), rpt["File_Name"])
                    return

                if path == "/api/export/report.csv":
                    self._require_roles(user, ("Faculty Guide", "HoD", "Dean", "Administrator"))
                    self._handle_csv_export(conn, user, parse_qs(parsed.query))
                    return

                if path == "/api/admin/backup":
                    self._require_roles(user, ("Administrator", "HoD"))
                    self._handle_backup(conn, user)
                    return

                raise ApiError(404, "NOT_FOUND", f"Unknown endpoint: {path}")

        except ApiError as err:
            self._send_json(err.status, {"error": True, "code": err.code, "message": err.message})
        except Exception as exc:
            self._send_json(500, {"error": True, "code": "SERVER_ERROR", "message": str(exc)})

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path

        try:
            body = self._read_json_body()
            with get_conn(self.db_path) as conn:
                if path == "/api/auth/login":
                    self._handle_login(conn, body)
                    return

                if path == "/api/auth/logout":
                    self._send_json(
                        200,
                        {"ok": True},
                        headers={"Set-Cookie": f"{COOKIE_NAME}=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax"},
                    )
                    return

                user = self._authenticate_request(conn)

                # Explicit server-side Read-Only guard for Dean on all mutating endpoints (SEC-03)
                if user["Role"] == "Dean":
                    log_audit(conn, user["College_Email"], "SEC_DENIED_DEAN_WRITE", "API", path, f"Blocked Dean write attempt on {path}.")
                    raise ApiError(403, "DEAN_READ_ONLY", "Dean access is strictly read-only in Version 1.")

                if path == "/api/student/proposal":
                    self._require_roles(user, ("Student",))
                    self._handle_student_proposal(conn, user, body)
                    return

                if path == "/api/student/progress":
                    self._require_roles(user, ("Student",))
                    self._handle_student_progress(conn, user, body)
                    return

                if path == "/api/student/milestone":
                    self._require_roles(user, ("Student",))
                    self._handle_student_milestone(conn, user, body)
                    return

                if path == "/api/student/presentation":
                    self._require_roles(user, ("Student",))
                    self._handle_student_presentation(conn, user, body)
                    return

                if path == "/api/files/upload":
                    self._require_roles(user, ("Student",))
                    self._handle_file_upload(conn, user, body)
                    return

                if path == "/api/reports/generate":
                    self._require_roles(user, ("Student", "Faculty Guide", "HoD", "Administrator"))
                    target_sid = body.get("student_id") or user.get("Student_ID")
                    if not target_sid:
                        raise ApiError(400, "MISSING_STUDENT_ID", "student_id is required.")
                    self._assert_student_access(conn, user, target_sid, require_write=True)
                    summary = compute_student_progress_summary(conn, target_sid)
                    rpt = create_review_pdf_snapshot(conn, target_sid, user["College_Email"], body.get("review_no"), summary)
                    self._send_json(200, {"report": rpt})
                    return

                if path == "/api/guide/proposal-decision":
                    self._require_roles(user, ("Faculty Guide", "HoD"))
                    self._handle_proposal_decision(conn, user, body)
                    return

                if path == "/api/guide/milestone-decision":
                    self._require_roles(user, ("Faculty Guide", "HoD"))
                    self._handle_milestone_decision(conn, user, body)
                    return

                if path == "/api/guide/review":
                    self._require_roles(user, ("Faculty Guide", "HoD"))
                    self._handle_guide_review(conn, user, body)
                    return

                if path == "/api/hod/allotment":
                    self._require_roles(user, ("HoD", "Administrator"))
                    self._handle_allotment(conn, user, body)
                    return

                if path == "/api/hod/milestone-update":
                    self._require_roles(user, ("HoD", "Administrator"))
                    self._handle_milestone_update(conn, user, body)
                    return

                if path == "/api/hod/settings":
                    self._require_roles(user, ("HoD", "Administrator"))
                    self._handle_settings_update(conn, user, body)
                    return

                if path == "/api/admin/user":
                    self._require_roles(user, ("Administrator",))
                    self._handle_admin_user(conn, user, body)
                    return

                if path == "/api/notifications/dispatch":
                    self._require_roles(user, ("HoD", "Administrator"))
                    trigger_type = (body.get("trigger_type") or "").strip()
                    period_key = (body.get("period_key") or "").strip()
                    res = dispatch_scheduled_notifications(conn, trigger_type, user["College_Email"], period_key)
                    self._send_json(200, {"dispatched": res})
                    return

                if path == "/api/notifications/resend":
                    self._require_roles(user, ("HoD", "Administrator"))
                    notif_id = (body.get("notification_id") or "").strip()
                    row = conn.execute("SELECT * FROM Notification_Log WHERE Notification_ID = ?", (notif_id,)).fetchone()
                    if not row:
                        raise ApiError(404, "NOTIF_NOT_FOUND", "Notification log record not found.")
                    res = send_notification(
                        conn,
                        row["Recipient_Email"],
                        row["Type"],
                        row["Related_Record_ID"],
                        row["Period_Key"],
                        row["Subject"],
                        row["Body"],
                        force_resend=True,
                    )
                    log_audit(conn, user["College_Email"], "RESEND_NOTIFICATION", "Notification_Log", notif_id, f"Manually resent {notif_id} to {row['Recipient_Email']}.")
                    self._send_json(200, {"resent": res})
                    return

                raise ApiError(404, "NOT_FOUND", f"Unknown endpoint: {path}")

        except ApiError as err:
            self._send_json(err.status, {"error": True, "code": err.code, "message": err.message})
        except Exception as exc:
            self._send_json(500, {"error": True, "code": "SERVER_ERROR", "message": str(exc)})

    # ---------------- Auth & Bootstrap ----------------

    def _handle_login(self, conn, body: Dict[str, Any]) -> None:
        email = (body.get("email") or "").strip().lower()
        if not email or "@" not in email:
            raise ApiError(400, "INVALID_EMAIL", "Enter a valid @srcw.ac.in email address.")

        domain = email.split("@", 1)[1]
        if domain != ALLOWED_DOMAIN:
            log_audit(conn, email, "AUTH_DENIED_DOMAIN", "AUTH", email, f"External domain rejected: {email}")
            raise ApiError(403, "INVALID_DOMAIN", f"Access denied. Only official @{ALLOWED_DOMAIN} Google Workspace accounts are allowed.")

        user = conn.execute("SELECT * FROM User_Master WHERE LOWER(College_Email) = ?", (email,)).fetchone()
        if not user:
            log_audit(conn, email, "AUTH_DENIED_UNREGISTERED", "AUTH", email, "Unregistered @srcw.ac.in email rejected.")
            raise ApiError(403, "UNREGISTERED_USER", f"Access denied. {email} is not registered in the portal.")

        if user["Active_Status"] != "ACTIVE":
            log_audit(conn, email, "AUTH_DENIED_INACTIVE", "AUTH", user["User_ID"], "Inactive user blocked.")
            raise ApiError(403, "INACTIVE_USER", "Access denied. Your portal account is currently marked INACTIVE.")

        log_audit(conn, email, "AUTH_SUCCESS", "AUTH", user["User_ID"], f"Signed in as {user['Role']}.")
        token = sign_session({"user_id": user["User_ID"], "email": email, "role": user["Role"], "iat": utc_now_iso()})
        self._send_json(
            200,
            {"authenticated": True, "email": email, "role": user["Role"]},
            headers={"Set-Cookie": f"{COOKIE_NAME}={token}; HttpOnly; Path=/; SameSite=Lax"},
        )

    def _handle_bootstrap(self, conn, user: Dict[str, Any], query: Dict[str, List[str]]) -> None:
        settings = get_settings_map(conn)
        calendar = rows_to_dicts(conn.execute("SELECT * FROM Review_Calendar ORDER BY Week_No ASC").fetchall())
        milestones = rows_to_dicts(conn.execute("SELECT * FROM Milestone_Master ORDER BY Sequence_No ASC").fetchall())
        target_pct, eval_date = get_target_pct_for_date(settings)

        payload: Dict[str, Any] = {
            "user": user,
            "settings": settings,
            "evaluation_date": eval_date,
            "current_target_pct": target_pct,
            "target_checkpoints": [{"date": d, "target_pct": p, "evidence": e} for d, p, e in TARGET_CHECKPOINTS],
            "review_calendar": calendar,
            "milestones": milestones,
        }

        role = user["Role"]
        if role == "Student":
            sid = user.get("Student_ID")
            if not sid:
                raise ApiError(404, "STUDENT_PROFILE_MISSING", "No Student_Master profile linked to this account.")
            payload["dossier"] = get_student_dossier(conn, sid, settings)
            self._send_json(200, payload)
            return

        # Faculty Guide / HoD / Dean / Admin overview rows
        guide_filter = (query.get("guide_id") or [""])[0].strip()
        status_filter = (query.get("status") or [""])[0].strip()
        search_q = (query.get("q") or [""])[0].strip().lower()
        missing_update_only = (query.get("missing_update") or [""])[0].strip() == "1"

        sql = """
            SELECT s.*, ga.Faculty_ID, f.Faculty_Name AS Guide_Name, f.College_Email AS Guide_Email,
                   p.Project_ID, p.Project_Title, p.Domain, p.Approval_Status, p.Demo_Ready, p.GitHub_URL,
                   (SELECT MAX(Week_No) FROM Progress_Updates pu WHERE pu.Student_ID = s.Student_ID) AS Latest_Week,
                   (SELECT MAX(Submitted_At) FROM Progress_Updates pu WHERE pu.Student_ID = s.Student_ID) AS Last_Update_At,
                   (SELECT Status FROM Review_Master rm WHERE rm.Student_ID = s.Student_ID ORDER BY Review_No DESC, Reviewed_At DESC LIMIT 1) AS Latest_Review_Status,
                   (SELECT COUNT(*) FROM Review_Master rm WHERE rm.Student_ID = s.Student_ID) AS Review_Count
            FROM Student_Master s
            LEFT JOIN Guide_Allotment ga ON ga.Student_ID = s.Student_ID AND ga.Active_Status = 'ACTIVE'
            LEFT JOIN Faculty_Master f ON f.Faculty_ID = ga.Faculty_ID
            LEFT JOIN Project_Master p ON p.Student_ID = s.Student_ID
            WHERE s.Active_Status = 'ACTIVE'
        """
        params: List[Any] = []
        if role == "Faculty Guide":
            sql += " AND ga.Faculty_ID = ?"
            params.append(user.get("Faculty_ID"))
        elif role == "HoD":
            sql += " AND s.Department_ID = ?"
            params.append(user["Department_ID"])

        sql += " ORDER BY s.Register_No ASC"
        raw_students = rows_to_dicts(conn.execute(sql, params).fetchall())

        enriched: List[Dict[str, Any]] = []
        for row in raw_students:
            prog = compute_student_progress_summary(conn, row["Student_ID"], settings)
            row.update(prog)

            if guide_filter and row.get("Faculty_ID") != guide_filter:
                continue
            if status_filter and row.get("tracking_status") != status_filter and row.get("Approval_Status") != status_filter:
                continue
            if missing_update_only and row.get("Latest_Week"):
                continue
            if search_q:
                hay = f"{row['Register_No']} {row['Student_Name']} {row.get('Project_Title') or ''} {row.get('Guide_Name') or ''}".lower()
                if search_q not in hay:
                    continue
            enriched.append(row)

        # Compute dynamic KPIs from filtered/all rows
        total_students = len(raw_students)
        registered_projects = sum(1 for r in raw_students if r.get("Project_ID"))
        proposals_approved = sum(1 for r in raw_students if r.get("Approval_Status") == "Approved")
        proposals_pending = sum(1 for r in raw_students if r.get("Approval_Status") in ("Submitted", "Revision Required"))
        demo_ready_count = sum(1 for r in raw_students if r.get("Demo_Ready"))
        delayed_count = sum(1 for r in raw_students if compute_student_progress_summary(conn, r["Student_ID"], settings)["tracking_status"] != "On Track")
        reviews_completed_count = sum(1 for r in raw_students if (r.get("Review_Count") or 0) > 0)

        guides = rows_to_dicts(conn.execute("SELECT * FROM Faculty_Master WHERE Active_Status = 'ACTIVE' ORDER BY Faculty_Name").fetchall())
        guide_summaries = []
        for g in guides:
            if role == "Faculty Guide" and g["Faculty_ID"] != user.get("Faculty_ID"):
                continue
            g_students = [r for r in raw_students if r.get("Faculty_ID") == g["Faculty_ID"]]
            if not g_students and role == "Dean":
                continue
            avg_verified = round(
                sum(compute_student_progress_summary(conn, gs["Student_ID"], settings)["verified_pct"] for gs in g_students) / len(g_students), 1
            ) if g_students else 0.0
            guide_summaries.append({
                "Faculty_ID": g["Faculty_ID"],
                "Faculty_Name": g["Faculty_Name"],
                "College_Email": g["College_Email"],
                "Designation": g["Designation"],
                "Student_Count": len(g_students),
                "Reviews_Completed": sum(1 for gs in g_students if (gs.get("Review_Count") or 0) > 0),
                "Avg_Verified_Pct": avg_verified,
                "Delayed_Count": sum(1 for gs in g_students if compute_student_progress_summary(conn, gs["Student_ID"], settings)["tracking_status"] != "On Track"),
            })

        payload["students"] = enriched
        payload["guides"] = guides
        payload["guide_summaries"] = guide_summaries
        payload["kpis"] = {
            "total_students": total_students,
            "registered_projects": registered_projects,
            "proposals_approved": proposals_approved,
            "proposals_pending": proposals_pending,
            "approval_rate_pct": round((proposals_approved / registered_projects * 100), 1) if registered_projects else 0.0,
            "reviews_completed": reviews_completed_count,
            "demo_ready_count": demo_ready_count,
            "delayed_count": delayed_count,
            "updates_received": sum(1 for r in raw_students if (r.get("Latest_Week") or 0) > 0),
            "overdue_updates": sum(1 for r in raw_students if not r.get("Latest_Week")),
        }

        if role in ("HoD", "Administrator"):
            payload["audit_logs"] = rows_to_dicts(conn.execute("SELECT * FROM Audit_Log ORDER BY Timestamp DESC LIMIT 100").fetchall())
            payload["notification_logs"] = rows_to_dicts(conn.execute("SELECT * FROM Notification_Log ORDER BY Sent_At DESC LIMIT 100").fetchall())
        if role == "Administrator":
            payload["users"] = rows_to_dicts(conn.execute("SELECT * FROM User_Master ORDER BY User_ID").fetchall())
            payload["departments"] = rows_to_dicts(conn.execute("SELECT * FROM Department_Master ORDER BY Department_ID").fetchall())

        self._send_json(200, payload)

    # ---------------- Student Handlers ----------------

    def _handle_student_proposal(self, conn, user: Dict[str, Any], body: Dict[str, Any]) -> None:
        sid = user["Student_ID"]
        required = ["Project_Title", "Domain", "Problem_Statement", "Objectives", "Scope", "Methodology", "Tech_Stack"]
        for field in required:
            if not str(body.get(field) or "").strip():
                raise ApiError(400, "VALIDATION_ERROR", f"Field '{field}' is required.")

        github_url = (body.get("GitHub_URL") or "").strip()
        if not validate_url(github_url, allow_empty=True):
            raise ApiError(400, "INVALID_URL", "GitHub_URL must be a valid http/https URL.")

        now = utc_now_iso()
        existing = conn.execute("SELECT * FROM Project_Master WHERE Student_ID = ?", (sid,)).fetchone()
        new_status = "Draft" if body.get("save_as_draft") else "Submitted"

        if existing:
            conn.execute(
                """UPDATE Project_Master SET
                   Project_Title=?, Domain=?, Problem_Statement=?, Objectives=?, Existing_System=?,
                   Proposed_Solution=?, Scope=?, Methodology=?, Tech_Stack=?, GitHub_URL=?,
                   Approval_Status=?, Updated_At=?
                   WHERE Student_ID=?""",
                (
                    body["Project_Title"].strip(),
                    body["Domain"].strip(),
                    body["Problem_Statement"].strip(),
                    body["Objectives"].strip(),
                    (body.get("Existing_System") or "").strip(),
                    (body.get("Proposed_Solution") or "").strip(),
                    body["Scope"].strip(),
                    body["Methodology"].strip(),
                    body["Tech_Stack"].strip(),
                    github_url,
                    new_status if existing["Approval_Status"] != "Approved" else "Approved",
                    now,
                    sid,
                ),
            )
            pid = existing["Project_ID"]
            action = "UPDATE_PROPOSAL"
        else:
            pid = make_id("PRJ")
            conn.execute(
                """INSERT INTO Project_Master (
                    Project_ID, Student_ID, Project_Title, Domain, Problem_Statement, Objectives,
                    Existing_System, Proposed_Solution, Scope, Methodology, Tech_Stack, GitHub_URL,
                    Approval_Status, Approval_Remarks, Demo_Ready, Updated_At
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', 0, ?)""",
                (
                    pid, sid,
                    body["Project_Title"].strip(),
                    body["Domain"].strip(),
                    body["Problem_Statement"].strip(),
                    body["Objectives"].strip(),
                    (body.get("Existing_System") or "").strip(),
                    (body.get("Proposed_Solution") or "").strip(),
                    body["Scope"].strip(),
                    body["Methodology"].strip(),
                    body["Tech_Stack"].strip(),
                    github_url,
                    new_status,
                    now,
                ),
            )
            action = "CREATE_PROPOSAL"

        log_audit(conn, user["College_Email"], action, "Project_Master", pid, f"Proposal {new_status} by {sid}.")
        self._send_json(200, {"project_id": pid, "status": new_status})

    def _handle_student_progress(self, conn, user: Dict[str, Any], body: Dict[str, Any]) -> None:
        sid = user["Student_ID"]
        week_no = int(body.get("Week_No") or 0)
        if week_no < 1 or week_no > 20:
            raise ApiError(400, "VALIDATION_ERROR", "Week_No must be between 1 and 20.")
        for f in ("Reporting_Date", "Stage", "Work_Completed", "Next_Plan"):
            if not str(body.get(f) or "").strip():
                raise ApiError(400, "VALIDATION_ERROR", f"Field '{f}' is required.")
        if not body.get("Student_Declaration"):
            raise ApiError(400, "VALIDATION_ERROR", "You must confirm the accuracy declaration before submitting.")

        reported_pct = float(body.get("Student_Reported_Pct") or 0)
        if reported_pct < 0 or reported_pct > 100:
            raise ApiError(400, "VALIDATION_ERROR", "Completion percentage must be between 0 and 100.")

        github_url = (body.get("GitHub_URL") or "").strip()
        if not validate_url(github_url, allow_empty=True):
            raise ApiError(400, "INVALID_URL", "GitHub_URL must be a valid http/https URL.")

        uid = make_id("UPD")
        now = utc_now_iso()
        # Append-only: never overwrite prior weekly updates (DATA-01)
        conn.execute(
            """INSERT INTO Progress_Updates (
                Update_ID, Student_ID, Week_No, Reporting_Date, Stage, Work_Completed, Modules_Completed,
                Challenges, Resolution, Next_Plan, GitHub_URL, Evidence_Reference, AI_Tools_Used,
                Student_Declaration, Student_Reported_Pct, Guide_Verified_Pct, Verified_By, Verified_At, Submitted_At
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, NULL, '', '', ?)""",
            (
                uid, sid, week_no,
                body["Reporting_Date"].strip(),
                body["Stage"].strip(),
                body["Work_Completed"].strip(),
                (body.get("Modules_Completed") or "").strip(),
                (body.get("Challenges") or "").strip(),
                (body.get("Resolution") or "").strip(),
                body["Next_Plan"].strip(),
                github_url,
                (body.get("Evidence_Reference") or "").strip(),
                (body.get("AI_Tools_Used") or "None").strip(),
                reported_pct,
                now,
            ),
        )
        log_audit(conn, user["College_Email"], "SUBMIT_PROGRESS", "Progress_Updates", uid, f"Submitted Week {week_no} progress ({reported_pct}%).")

        # Section 11: Notify assigned guide after student submission
        guide_row = conn.execute(
            """SELECT f.College_Email, f.Faculty_Name, s.Student_Name, s.Register_No
               FROM Student_Master s
               JOIN Guide_Allotment ga ON ga.Student_ID = s.Student_ID AND ga.Active_Status = 'ACTIVE'
               JOIN Faculty_Master f ON f.Faculty_ID = ga.Faculty_ID
               WHERE s.Student_ID = ?""",
            (sid,),
        ).fetchone()
        if guide_row:
            send_notification(
                conn,
                guide_row["College_Email"],
                "SUBMISSION_GUIDE_ALERT",
                uid,
                f"WEEK-{week_no}",
                f"SRCW Project Portal: Week {week_no} Update from {guide_row['Student_Name']} ({guide_row['Register_No']})",
                f"Dear {guide_row['Faculty_Name']},\n\n{guide_row['Student_Name']} submitted Week {week_no} progress ({reported_pct}% reported).\nWork Completed: {body['Work_Completed'].strip()}\n",
            )

        self._send_json(200, {"update_id": uid})

    def _handle_student_milestone(self, conn, user: Dict[str, Any], body: Dict[str, Any]) -> None:
        sid = user["Student_ID"]
        mid = (body.get("Milestone_ID") or "").strip()
        evidence = (body.get("Evidence_Reference") or "").strip()
        if not mid or not evidence:
            raise ApiError(400, "VALIDATION_ERROR", "Milestone_ID and Evidence_Reference are required.")

        ms = conn.execute("SELECT Milestone_ID FROM Milestone_Master WHERE Milestone_ID = ?", (mid,)).fetchone()
        if not ms:
            raise ApiError(404, "NOT_FOUND", "Milestone not found.")

        now = utc_now_iso()
        existing = conn.execute("SELECT * FROM Student_Milestone WHERE Student_ID = ? AND Milestone_ID = ?", (sid, mid)).fetchone()
        if existing:
            conn.execute(
                "UPDATE Student_Milestone SET Submitted_At=?, Evidence_Reference=?, Status='Submitted' WHERE Student_Milestone_ID=?",
                (now, evidence, existing["Student_Milestone_ID"]),
            )
            sm_id = existing["Student_Milestone_ID"]
        else:
            sm_id = make_id("SMS")
            conn.execute(
                "INSERT INTO Student_Milestone (Student_Milestone_ID, Student_ID, Milestone_ID, Submitted_At, Evidence_Reference, Status) VALUES (?, ?, ?, ?, ?, 'Submitted')",
                (sm_id, sid, mid, now, evidence),
            )

        log_audit(conn, user["College_Email"], "SUBMIT_MILESTONE", "Student_Milestone", sm_id, f"Submitted evidence for {mid}.")
        self._send_json(200, {"student_milestone_id": sm_id, "status": "Submitted"})

    def _handle_student_presentation(self, conn, user: Dict[str, Any], body: Dict[str, Any]) -> None:
        sid = user["Student_ID"]
        canva_url = (body.get("Canva_URL") or "").strip()
        demo_url = (body.get("Demo_URL") or "").strip()
        video_url = (body.get("Video_URL") or "").strip()

        if canva_url:
            parsed = urlparse(canva_url)
            if parsed.scheme != "https" or "canva.com" not in parsed.netloc.lower():
                raise ApiError(400, "INVALID_CANVA_URL", "Canva_URL must be a valid https://...canva.com link.")
        if not validate_url(demo_url, True) or not validate_url(video_url, True):
            raise ApiError(400, "INVALID_URL", "Demo and Video URLs must be valid http/https links.")

        prev = conn.execute(
            "SELECT * FROM Presentation_Master WHERE Student_ID = ? ORDER BY Version_No DESC LIMIT 1",
            (sid,),
        ).fetchone()
        version = (prev["Version_No"] + 1) if prev else 1
        ppt_file_id = prev["PPT_Drive_File_ID"] if prev else ""
        pid = make_id("PRS")
        now = utc_now_iso()
        conn.execute(
            "INSERT INTO Presentation_Master (Presentation_ID, Student_ID, Canva_URL, PPT_Drive_File_ID, Demo_URL, Video_URL, Version_No, Updated_At) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            (pid, sid, canva_url, ppt_file_id, demo_url, video_url, version, now),
        )
        log_audit(conn, user["College_Email"], "UPDATE_PRESENTATION", "Presentation_Master", pid, f"Updated presentation links (v{version}).")
        self._send_json(200, {"presentation_id": pid, "version_no": version})

    def _handle_file_upload(self, conn, user: Dict[str, Any], body: Dict[str, Any]) -> None:
        sid = user["Student_ID"]
        doc_type = (body.get("Document_Type") or "").strip()
        orig_name = (body.get("File_Name") or "").strip()
        content_b64 = (body.get("Content_Base64") or "").strip()
        if not doc_type or not orig_name or not content_b64:
            raise ApiError(400, "VALIDATION_ERROR", "Document_Type, File_Name, and Content_Base64 are required.")

        ext = Path(orig_name).suffix.lower()
        if ext not in ALLOWED_UPLOAD_EXTS:
            raise ApiError(400, "UNSUPPORTED_FILE_TYPE", f"File type '{ext}' is not allowed. Permitted: {', '.join(sorted(ALLOWED_UPLOAD_EXTS))}")

        try:
            if "," in content_b64 and content_b64.startswith("data:"):
                content_b64 = content_b64.split(",", 1)[1]
            file_bytes = base64.b64decode(content_b64, validate=True)
        except Exception:
            raise ApiError(400, "INVALID_BASE64", "Uploaded file payload is not valid base64.")

        cfg = get_settings_map(conn)
        max_bytes = int(float(cfg.get("max_upload_mb", "10")) * 1024 * 1024)
        if len(file_bytes) > max_bytes:
            raise ApiError(400, "FILE_TOO_LARGE", f"File size ({len(file_bytes)} bytes) exceeds {cfg.get('max_upload_mb', '10')} MB limit.")
        if len(file_bytes) == 0:
            raise ApiError(400, "EMPTY_FILE", "Empty files cannot be uploaded.")

        UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
        prev_ver = conn.execute(
            "SELECT COALESCE(MAX(Version_No), 0) FROM Document_Master WHERE Student_ID = ? AND Document_Type = ?",
            (sid, doc_type),
        ).fetchone()[0]
        version_no = int(prev_ver) + 1
        safe_orig = sanitize_filename(orig_name)
        stored_name = f"{sid}_{sanitize_filename(doc_type)}_v{version_no}_{make_id('F')}_{safe_orig}"
        (UPLOAD_DIR / stored_name).write_bytes(file_bytes)

        doc_id = make_id("DOC")
        now = utc_now_iso()
        mime = mimetypes.guess_type(safe_orig)[0] or "application/octet-stream"
        conn.execute(
            """INSERT INTO Document_Master
               (Document_ID, Student_ID, Document_Type, Drive_File_ID, File_Name, File_Size_Bytes, Mime_Type, External_URL, Version_No, Submitted_At, Visibility)
               VALUES (?, ?, ?, ?, ?, ?, ?, '', ?, ?, 'PRIVATE_PORTAL')""",
            (doc_id, sid, doc_type, stored_name, safe_orig, len(file_bytes), mime, version_no, now),
        )

        if doc_type == "PPT/PPTX":
            prev_pres = conn.execute("SELECT * FROM Presentation_Master WHERE Student_ID = ? ORDER BY Version_No DESC LIMIT 1", (sid,)).fetchone()
            pres_ver = (prev_pres["Version_No"] + 1) if prev_pres else 1
            conn.execute(
                "INSERT INTO Presentation_Master (Presentation_ID, Student_ID, Canva_URL, PPT_Drive_File_ID, Demo_URL, Video_URL, Version_No, Updated_At) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    make_id("PRS"), sid,
                    prev_pres["Canva_URL"] if prev_pres else "",
                    doc_id,
                    prev_pres["Demo_URL"] if prev_pres else "",
                    prev_pres["Video_URL"] if prev_pres else "",
                    pres_ver, now,
                ),
            )

        log_audit(conn, user["College_Email"], "UPLOAD_DOCUMENT", "Document_Master", doc_id, f"Uploaded {safe_orig} ({doc_type}, v{version_no}).")
        self._send_json(200, {"document_id": doc_id, "version_no": version_no, "file_name": safe_orig})

    # ---------------- Guide / HoD / Admin Handlers ----------------

    def _handle_proposal_decision(self, conn, user: Dict[str, Any], body: Dict[str, Any]) -> None:
        sid = (body.get("student_id") or "").strip()
        decision = (body.get("decision") or "").strip()
        remarks = (body.get("remarks") or "").strip()
        if decision not in ("Approved", "Revision Required"):
            raise ApiError(400, "VALIDATION_ERROR", "Decision must be 'Approved' or 'Revision Required'.")
        self._assert_student_access(conn, user, sid, require_write=True)

        prj = conn.execute("SELECT Project_ID FROM Project_Master WHERE Student_ID = ?", (sid,)).fetchone()
        if not prj:
            raise ApiError(404, "NOT_FOUND", "Student has not registered a project proposal yet.")

        conn.execute(
            "UPDATE Project_Master SET Approval_Status=?, Approval_Remarks=?, Updated_At=? WHERE Student_ID=?",
            (decision, remarks, utc_now_iso(), sid),
        )
        log_audit(conn, user["College_Email"], "PROPOSAL_DECISION", "Project_Master", prj["Project_ID"], f"Proposal marked {decision}: {remarks}")
        self._send_json(200, {"ok": True, "decision": decision})

    def _handle_milestone_decision(self, conn, user: Dict[str, Any], body: Dict[str, Any]) -> None:
        sid = (body.get("student_id") or "").strip()
        mid = (body.get("milestone_id") or "").strip()
        decision = (body.get("decision") or "").strip()
        remarks = (body.get("remarks") or "").strip()
        if decision not in ("Approved", "Revision Required"):
            raise ApiError(400, "VALIDATION_ERROR", "Decision must be 'Approved' or 'Revision Required'.")
        self._assert_student_access(conn, user, sid, require_write=True)

        now = utc_now_iso()
        existing = conn.execute("SELECT * FROM Student_Milestone WHERE Student_ID = ? AND Milestone_ID = ?", (sid, mid)).fetchone()
        if existing:
            conn.execute(
                "UPDATE Student_Milestone SET Status=?, Guide_Decision=?, Guide_Remarks=?, Reviewed_By=?, Reviewed_At=? WHERE Student_Milestone_ID=?",
                (decision, decision, remarks, user["College_Email"], now, existing["Student_Milestone_ID"]),
            )
            sm_id = existing["Student_Milestone_ID"]
        else:
            sm_id = make_id("SMS")
            conn.execute(
                "INSERT INTO Student_Milestone (Student_Milestone_ID, Student_ID, Milestone_ID, Submitted_At, Evidence_Reference, Status, Guide_Decision, Guide_Remarks, Reviewed_By, Reviewed_At) VALUES (?, ?, ?, '', 'Guide direct evaluation', ?, ?, ?, ?, ?)",
                (sm_id, sid, mid, decision, decision, remarks, user["College_Email"], now),
            )
        log_audit(conn, user["College_Email"], "MILESTONE_DECISION", "Student_Milestone", sm_id, f"Milestone {mid} for {sid}: {decision}")
        self._send_json(200, {"ok": True, "student_milestone_id": sm_id})

    def _handle_guide_review(self, conn, user: Dict[str, Any], body: Dict[str, Any]) -> None:
        sid = (body.get("student_id") or "").strip()
        self._assert_student_access(conn, user, sid, require_write=True)

        status = (body.get("Status") or "").strip()
        if status not in REVIEW_STATUSES:
            raise ApiError(400, "VALIDATION_ERROR", f"Invalid Review Status '{status}'.")
        remarks = (body.get("Guide_Remarks") or "").strip()
        if not remarks:
            raise ApiError(400, "VALIDATION_ERROR", "Guide_Remarks are required.")

        review_no = int(body.get("Review_No") or 0)
        if review_no < 1:
            max_no = conn.execute("SELECT COALESCE(MAX(Review_No), 0) FROM Review_Master WHERE Student_ID = ?", (sid,)).fetchone()[0]
            review_no = int(max_no) + 1

        review_date = (body.get("Review_Date") or utc_now_iso()[:10]).strip()
        verified_pct = body.get("Verified_Pct")
        if verified_pct is not None and verified_pct != "":
            verified_pct = float(verified_pct)
            if verified_pct < 0 or verified_pct > 100:
                raise ApiError(400, "VALIDATION_ERROR", "Verified_Pct must be 0..100.")
        else:
            verified_pct = None

        demo_ready = 1 if body.get("Demo_Ready_Confirmed") else 0
        now = utc_now_iso()
        rid = make_id("REV")

        # Append-only review history (DATA-02)
        conn.execute(
            """INSERT INTO Review_Master (
                Review_ID, Student_ID, Review_No, Review_Date, Status, Guide_Remarks, Strengths,
                Corrections, Next_Action, Next_Review_Date, Verified_Pct, Demo_Ready_Confirmed, Reviewed_By, Reviewed_At
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                rid, sid, review_no, review_date, status, remarks,
                (body.get("Strengths") or "").strip(),
                (body.get("Corrections") or "").strip(),
                (body.get("Next_Action") or "").strip(),
                (body.get("Next_Review_Date") or "").strip(),
                verified_pct, demo_ready, user["College_Email"], now,
            ),
        )

        if verified_pct is not None:
            latest_upd = conn.execute(
                "SELECT Update_ID FROM Progress_Updates WHERE Student_ID = ? ORDER BY Week_No DESC, Submitted_At DESC LIMIT 1",
                (sid,),
            ).fetchone()
            if latest_upd:
                conn.execute(
                    "UPDATE Progress_Updates SET Guide_Verified_Pct=?, Verified_By=?, Verified_At=? WHERE Update_ID=?",
                    (verified_pct, user["College_Email"], now, latest_upd["Update_ID"]),
                )

        if demo_ready:
            conn.execute("UPDATE Project_Master SET Demo_Ready=1, Updated_At=? WHERE Student_ID=?", (now, sid))
        elif body.get("Demo_Ready_Confirmed") is False:
            conn.execute("UPDATE Project_Master SET Demo_Ready=0, Updated_At=? WHERE Student_ID=?", (now, sid))

        log_audit(conn, user["College_Email"], "RECORD_REVIEW", "Review_Master", rid, f"Recorded Review #{review_no} ({status}) for {sid}.")

        # Section 11: Notify student and HoD after review
        stu = conn.execute("SELECT Student_Name, Register_No, College_Email, Department_ID FROM Student_Master WHERE Student_ID = ?", (sid,)).fetchone()
        if stu:
            send_notification(
                conn,
                stu["College_Email"],
                "POST_REVIEW_STUDENT",
                rid,
                f"REV-{review_no}",
                f"SRCW Project Portal: Review #{review_no} Feedback ({status})",
                f"Dear {stu['Student_Name']},\n\nYour guide recorded Review #{review_no} ({status}).\nRemarks: {remarks}\nCorrections: {body.get('Corrections') or '-'}\nNext Action: {body.get('Next_Action') or '-'}\nNext Review Date: {body.get('Next_Review_Date') or '-'}",
            )
            hod = conn.execute("SELECT College_Email FROM User_Master WHERE Role = 'HoD' AND Department_ID = ? AND Active_Status = 'ACTIVE' LIMIT 1", (stu["Department_ID"],)).fetchone()
            if hod:
                send_notification(
                    conn,
                    hod["College_Email"],
                    "POST_REVIEW_HOD",
                    rid,
                    f"REV-{review_no}",
                    f"SRCW Project Portal: Review #{review_no} Completed for {stu['Register_No']}",
                    f"Student {stu['Student_Name']} ({stu['Register_No']}) reviewed by {user['College_Email']}. Status: {status}.",
                )

        self._send_json(200, {"review_id": rid, "review_no": review_no})

    def _handle_allotment(self, conn, user: Dict[str, Any], body: Dict[str, Any]) -> None:
        sid = (body.get("student_id") or "").strip()
        fid = (body.get("faculty_id") or "").strip()
        if not sid or not fid:
            raise ApiError(400, "VALIDATION_ERROR", "student_id and faculty_id are required.")

        if not conn.execute("SELECT 1 FROM Student_Master WHERE Student_ID=?", (sid,)).fetchone():
            raise ApiError(404, "NOT_FOUND", "Student not found.")
        if not conn.execute("SELECT 1 FROM Faculty_Master WHERE Faculty_ID=?", (fid,)).fetchone():
            raise ApiError(404, "NOT_FOUND", "Faculty guide not found.")

        # Retain reassignment history by marking prior active allotment INACTIVE (Section 5.1)
        conn.execute("UPDATE Guide_Allotment SET Active_Status='INACTIVE' WHERE Student_ID=? AND Active_Status='ACTIVE'", (sid,))
        aid = make_id("ALL")
        conn.execute(
            "INSERT INTO Guide_Allotment (Allotment_ID, Student_ID, Faculty_ID, Allotment_Date, Active_Status) VALUES (?, ?, ?, ?, 'ACTIVE')",
            (aid, sid, fid, utc_now_iso()[:10]),
        )
        log_audit(conn, user["College_Email"], "GUIDE_ALLOTMENT", "Guide_Allotment", aid, f"Allotted student {sid} to faculty {fid}.")
        self._send_json(200, {"allotment_id": aid})

    def _handle_milestone_update(self, conn, user: Dict[str, Any], body: Dict[str, Any]) -> None:
        mid = (body.get("milestone_id") or "").strip()
        due_date = (body.get("due_date") or "").strip()
        if not mid or not due_date:
            raise ApiError(400, "VALIDATION_ERROR", "milestone_id and due_date are required.")
        conn.execute("UPDATE Milestone_Master SET Due_Date=? WHERE Milestone_ID=?", (due_date, mid))
        log_audit(conn, user["College_Email"], "UPDATE_MILESTONE_DATE", "Milestone_Master", mid, f"Updated {mid} due date to {due_date}.")
        self._send_json(200, {"ok": True})

    def _handle_settings_update(self, conn, user: Dict[str, Any], body: Dict[str, Any]) -> None:
        allowed_hod = {"on_track_min_variance", "attention_min_variance", "evaluation_date_override"}
        allowed_admin = allowed_hod | {"academic_year", "semester", "feature_freeze_date", "completion_deadline", "final_demo_date", "max_upload_mb"}
        permitted = allowed_admin if user["Role"] == "Administrator" else allowed_hod

        now = utc_now_iso()
        updated: List[str] = []
        for k, v in body.items():
            if k in permitted:
                conn.execute(
                    "INSERT INTO System_Settings (Setting_Key, Setting_Value, Updated_By, Updated_At) VALUES (?, ?, ?, ?) ON CONFLICT(Setting_Key) DO UPDATE SET Setting_Value=excluded.Setting_Value, Updated_By=excluded.Updated_By, Updated_At=excluded.Updated_At",
                    (k, str(v).strip(), user["College_Email"], now),
                )
                updated.append(k)
        if not updated:
            raise ApiError(400, "NO_PERMITTED_SETTINGS", "No permitted settings keys provided.")
        log_audit(conn, user["College_Email"], "UPDATE_SETTINGS", "System_Settings", ",".join(updated), f"Updated settings: {updated}")
        self._send_json(200, {"updated": updated})

    def _handle_admin_user(self, conn, user: Dict[str, Any], body: Dict[str, Any]) -> None:
        email = (body.get("College_Email") or "").strip().lower()
        name = (body.get("Display_Name") or "").strip()
        role = (body.get("Role") or "").strip()
        dept = (body.get("Department_ID") or "DEPT-CS").strip()
        status = (body.get("Active_Status") or "ACTIVE").strip().upper()
        if not email.endswith(f"@{ALLOWED_DOMAIN}") or not name or role not in ("Student", "Faculty Guide", "HoD", "Dean", "Administrator"):
            raise ApiError(400, "VALIDATION_ERROR", "Valid @srcw.ac.in email, Display_Name, and Role are required.")

        existing = conn.execute("SELECT User_ID FROM User_Master WHERE LOWER(College_Email) = ?", (email,)).fetchone()
        if existing:
            uid = existing["User_ID"]
            conn.execute(
                "UPDATE User_Master SET Display_Name=?, Role=?, Department_ID=?, Active_Status=? WHERE User_ID=?",
                (name, role, dept, status, uid),
            )
            action = "UPDATE_USER"
        else:
            uid = make_id("USR")
            conn.execute(
                "INSERT INTO User_Master (User_ID, College_Email, Display_Name, Role, Department_ID, Active_Status) VALUES (?, ?, ?, ?, ?, ?)",
                (uid, email, name, role, dept, status),
            )
            if role == "Student" and body.get("Register_No"):
                conn.execute(
                    "INSERT OR IGNORE INTO Student_Master (Student_ID, Register_No, Student_Name, College_Email, Programme, Year, Section, Department_ID, Active_Status) VALUES (?, ?, ?, ?, 'B.Sc. Computer Science', 'III Year (Sem VI)', ?, ?, ?)",
                    (make_id("STU"), body["Register_No"].strip(), name, email, (body.get("Section") or "A").strip(), dept, status),
                )
            elif role in ("Faculty Guide", "HoD"):
                conn.execute(
                    "INSERT OR IGNORE INTO Faculty_Master (Faculty_ID, Faculty_Name, College_Email, Designation, Department_ID, Active_Status) VALUES (?, ?, ?, ?, ?, ?)",
                    (make_id("FAC"), name, email, role, dept, status),
                )
            action = "CREATE_USER"

        log_audit(conn, user["College_Email"], action, "User_Master", uid, f"{action} {email} ({role}, {status}).")
        self._send_json(200, {"user_id": uid, "action": action})

    def _handle_csv_export(self, conn, user: Dict[str, Any], query: Dict[str, List[str]]) -> None:
        settings = get_settings_map(conn)
        sql = """
            SELECT s.Student_ID, s.Register_No, s.Student_Name, s.College_Email, s.Section,
                   f.Faculty_Name AS Guide_Name, p.Project_Title, p.Domain, p.Approval_Status, p.Demo_Ready
            FROM Student_Master s
            LEFT JOIN Guide_Allotment ga ON ga.Student_ID = s.Student_ID AND ga.Active_Status = 'ACTIVE'
            LEFT JOIN Faculty_Master f ON f.Faculty_ID = ga.Faculty_ID
            LEFT JOIN Project_Master p ON p.Student_ID = s.Student_ID
            WHERE s.Active_Status = 'ACTIVE'
        """
        params: List[Any] = []
        if user["Role"] == "Faculty Guide":
            sql += " AND ga.Faculty_ID = ?"
            params.append(user.get("Faculty_ID"))
        rows = rows_to_dicts(conn.execute(sql + " ORDER BY s.Register_No", params).fetchall())

        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(["Register_No", "Student_Name", "Email", "Section", "Guide", "Project_Title", "Domain", "Proposal_Status", "Target_%", "Verified_%", "Variance", "Tracking_Status", "Milestones_Approved", "Demo_Ready"])
        for r in rows:
            prog = compute_student_progress_summary(conn, r["Student_ID"], settings)
            writer.writerow([
                r["Register_No"], r["Student_Name"], r["College_Email"], r["Section"],
                r["Guide_Name"] or "Unassigned", r["Project_Title"] or "Not Registered",
                r["Domain"] or "-", r["Approval_Status"] or "-",
                prog["target_pct"], prog["verified_pct"], prog["variance"], prog["tracking_status"],
                f"{prog['milestones_approved']}/{prog['milestones_total']}", "Yes" if r["Demo_Ready"] else "No",
            ])

        log_audit(conn, user["College_Email"], "EXPORT_CSV", "Report", user["Role"], f"Exported {len(rows)} student progress rows.")
        self._send_bytes(200, "text/csv; charset=utf-8", buf.getvalue().encode("utf-8"), "srcw_project_progress_report.csv")

    def _handle_backup(self, conn, user: Dict[str, Any]) -> None:
        tables = [
            "Department_Master", "User_Master", "Student_Master", "Faculty_Master",
            "Guide_Allotment", "Project_Master", "Milestone_Master", "Student_Milestone",
            "Progress_Updates", "Review_Master", "Document_Master", "Presentation_Master",
            "Notification_Log", "Audit_Log", "Generated_Reports", "Review_Calendar", "System_Settings",
        ]
        backup = {"exported_at": utc_now_iso(), "exported_by": user["College_Email"], "tables": {}}
        for tbl in tables:
            backup["tables"][tbl] = rows_to_dicts(conn.execute(f"SELECT * FROM {tbl}").fetchall())
        log_audit(conn, user["College_Email"], "BACKUP_EXPORT", "SYSTEM", "ALL_TABLES", "Exported full JSON database backup.")
        self._send_bytes(200, "application/json; charset=utf-8", json.dumps(backup, indent=2).encode("utf-8"), "srcw_portal_backup.json")

    def _serve_project_zip(self) -> None:
        buf = io.BytesIO()
        skip_parts = {"local-data", "__pycache__", ".git"}
        with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            for item in sorted(BASE_DIR.rglob("*")):
                if not item.is_file():
                    continue
                rel = item.relative_to(BASE_DIR)
                if any(part in skip_parts for part in rel.parts) or item.suffix in (".db", ".pyc"):
                    continue
                zf.write(item, arcname=f"srcw-project-portal/{rel.as_posix()}")
        self._send_bytes(200, "application/zip", buf.getvalue(), "srcw-project-portal.zip")

    def _serve_static(self, path: str) -> None:
        rel = "index.html" if path in ("", "/") else path.lstrip("/")
        target = (WEB_DIR / rel).resolve()
        if not str(target).startswith(str(WEB_DIR.resolve())) or not target.is_file():
            self.send_error(HTTPStatus.NOT_FOUND, "File not found")
            return
        mime = mimetypes.guess_type(str(target))[0] or "application/octet-stream"
        self._send_bytes(200, mime, target.read_bytes())


def run_server(port: int = 8000) -> None:
    init_and_seed()
    server = ThreadingHTTPServer(("127.0.0.1", port), PortalHandler)
    print(f"SRCW Project Monitoring Portal running at http://127.0.0.1:{port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down server.")
        server.server_close()


if __name__ == "__main__":
    run_server(int(os.environ.get("PORT", "8000")))
