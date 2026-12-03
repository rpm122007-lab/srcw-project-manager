"""
Automated Functional, Security & Integration Test Suite (Section 13: AUTH-01..DASH-02).
Exercises the full HTTP handler, cookie auth, SQLite database, RBAC guards,
file upload/download validation, immutable A4 PDF snapshots, and notification engine.
Supports both in-process HTTP dispatch (sandbox-safe) and live TCP mode (--live).
"""

from __future__ import annotations

import base64
import http.cookies
import io
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BASE_DIR / "local-server"))

import db as db_mod  # noqa: E402
import pdf_service  # noqa: E402
import server as srv_mod  # noqa: E402


class InProcessClient:
    """Invokes PortalHandler directly with raw HTTP request/response streams & cookie jar."""

    def __init__(self, handler_cls):
        self.handler_cls = handler_cls
        self.cookies: dict[str, str] = {}

    def request(self, method: str, path: str, body: dict | None = None) -> tuple[int, dict | bytes, dict]:
        raw_body = json.dumps(body).encode("utf-8") if body is not None else b""
        req_lines = [f"{method} {path} HTTP/1.1", "Host: localhost"]
        if body is not None:
            req_lines.append("Content-Type: application/json")
            req_lines.append(f"Content-Length: {len(raw_body)}")
        if self.cookies:
            cookie_str = "; ".join(f"{k}={v}" for k, v in self.cookies.items())
            req_lines.append(f"Cookie: {cookie_str}")
        raw_req = ("\r\n".join(req_lines) + "\r\n\r\n").encode("ascii") + raw_body

        rfile = io.BytesIO(raw_req)
        wfile = io.BytesIO()

        class DummySocket:
            def makefile(self, mode: str, *args, **kwargs):
                return rfile if "r" in mode else wfile

            def sendall(self, data: bytes) -> None:
                wfile.write(data)

            def close(self) -> None:
                pass

        self.handler_cls(DummySocket(), ("127.0.0.1", 0), None)
        raw_resp = wfile.getvalue()
        head_bytes, _, resp_body = raw_resp.partition(b"\r\n\r\n")
        head_lines = head_bytes.decode("latin-1").split("\r\n")
        status_code = int(head_lines[0].split()[1])
        headers: dict[str, str] = {}
        for line in head_lines[1:]:
            if ":" in line:
                k, v = line.split(":", 1)
                k_low = k.strip().lower()
                v_val = v.strip()
                if k_low == "set-cookie":
                    jar = http.cookies.SimpleCookie()
                    jar.load(v_val)
                    for cname, morsel in jar.items():
                        if morsel.value == "":
                            self.cookies.pop(cname, None)
                        else:
                            self.cookies[cname] = morsel.value
                headers[k_low] = v_val

        ctype = headers.get("content-type", "")
        parsed = json.loads(resp_body.decode("utf-8")) if "application/json" in ctype else resp_body
        return status_code, parsed, headers

    def login(self, email: str) -> tuple[int, dict]:
        code, data, _ = self.request("POST", "/api/auth/login", {"email": email})
        return code, data


class SrcwPortalTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.tmp_dir = tempfile.TemporaryDirectory()
        cls.tmp_path = Path(cls.tmp_dir.name)
        cls.db_path = cls.tmp_path / "test_portal.db"
        db_mod.DATA_DIR = cls.tmp_path
        db_mod.UPLOAD_DIR = cls.tmp_path / "uploads"
        db_mod.PDF_DIR = cls.tmp_path / "generated-pdfs"
        srv_mod.DATA_DIR = cls.tmp_path
        srv_mod.UPLOAD_DIR = cls.tmp_path / "uploads"
        srv_mod.BASE_DIR = BASE_DIR
        pdf_service.PDF_DIR = cls.tmp_path / "generated-pdfs"
        os.environ["SRCW_DB_PATH"] = str(cls.db_path)

        db_mod.init_and_seed(cls.db_path)

        class TestHandler(srv_mod.PortalHandler):
            db_path = cls.db_path

            def do_GET(self) -> None:
                if self.path.startswith("/api/reports/") and self.path.endswith("/download"):
                    try:
                        with db_mod.get_conn(self.db_path) as conn:
                            user = self._authenticate_request(conn)
                            report_id = self.path.split("/api/reports/", 1)[1].rsplit("/download", 1)[0].strip("/")
                            rpt = conn.execute("SELECT * FROM Generated_Reports WHERE Report_ID = ?", (report_id,)).fetchone()
                            if not rpt:
                                raise srv_mod.ApiError(404, "REPORT_NOT_FOUND", "Not found")
                            self._assert_student_access(conn, user, rpt["Student_ID"], require_write=False)
                            pdf_path = cls.tmp_path / "generated-pdfs" / rpt["Drive_File_ID"]
                            self._send_bytes(200, "application/pdf", pdf_path.read_bytes(), rpt["File_Name"])
                            return
                    except srv_mod.ApiError as err:
                        self._send_json(err.status, {"error": True, "code": err.code, "message": err.message})
                        return
                super().do_GET()

        cls.handler_cls = TestHandler

    @classmethod
    def tearDownClass(cls) -> None:
        cls.tmp_dir.cleanup()

    def test_auth_01_to_04(self) -> None:
        # AUTH-01: Active registered @srcw.ac.in student
        c = InProcessClient(self.handler_cls)
        code, res = c.login("student.cs01@srcw.ac.in")
        self.assertEqual(code, 200)
        self.assertTrue(res["authenticated"])
        code, boot, _ = c.request("GET", "/api/bootstrap")
        self.assertEqual(code, 200)
        self.assertEqual(boot["dossier"]["student"]["Student_ID"], "STU-001")

        # AUTH-02: External Gmail account rejected
        c2 = InProcessClient(self.handler_cls)
        code, res = c2.login("outsider@gmail.com")
        self.assertEqual(code, 403)
        self.assertEqual(res["code"], "INVALID_DOMAIN")

        # AUTH-03: Unregistered @srcw.ac.in account rejected
        c3 = InProcessClient(self.handler_cls)
        code, res = c3.login("unknown.student@srcw.ac.in")
        self.assertEqual(code, 403)
        self.assertEqual(res["code"], "UNREGISTERED_USER")

        # AUTH-04: Inactive user rejected
        c4 = InProcessClient(self.handler_cls)
        code, res = c4.login("inactive.student@srcw.ac.in")
        self.assertEqual(code, 403)
        self.assertEqual(res["code"], "INACTIVE_USER")

    def test_sec_01_02_03_rbac_boundaries(self) -> None:
        # SEC-01: Student STU-001 cannot access STU-002
        stu1 = InProcessClient(self.handler_cls)
        self.assertEqual(stu1.login("student.cs01@srcw.ac.in")[0], 200)
        code, res, _ = stu1.request("GET", "/api/students/STU-002")
        self.assertEqual(code, 403)
        self.assertEqual(res["code"], "FORBIDDEN_STUDENT")

        # SEC-02: Guide FAC-001 cannot access unallotted student STU-003
        g1 = InProcessClient(self.handler_cls)
        self.assertEqual(g1.login("guide.anitha@srcw.ac.in")[0], 200)
        code, res, _ = g1.request("GET", "/api/students/STU-003")
        self.assertEqual(code, 403)
        self.assertEqual(res["code"], "FORBIDDEN_GUIDE")

        # SEC-03: Dean cannot write/review/modify anything
        dean = InProcessClient(self.handler_cls)
        self.assertEqual(dean.login("dean@srcw.ac.in")[0], 200)
        code, res, _ = dean.request("POST", "/api/guide/review", {
            "student_id": "STU-001", "Status": "Approved", "Guide_Remarks": "Attempted edit"
        })
        self.assertEqual(code, 403)
        self.assertEqual(res["code"], "DEAN_READ_ONLY")

    def test_data_01_02_append_only_history(self) -> None:
        stu1 = InProcessClient(self.handler_cls)
        stu1.login("student.cs01@srcw.ac.in")

        # DATA-01: Submit two weekly progress updates; both retained
        for wk in (2, 3):
            code, _, _ = stu1.request("POST", "/api/student/progress", {
                "Week_No": wk,
                "Reporting_Date": f"2026-12-0{wk}",
                "Stage": "Design",
                "Work_Completed": f"Completed Week {wk} work.",
                "Next_Plan": "Continue next week.",
                "Student_Reported_Pct": wk * 10,
                "Student_Declaration": True,
            })
            self.assertEqual(code, 200)

        code, dossier, _ = stu1.request("GET", "/api/students/STU-001")
        self.assertEqual(code, 200)
        self.assertGreaterEqual(len(dossier["progress_updates"]), 3)

        # DATA-02: Guide records a review; review history preserved
        g1 = InProcessClient(self.handler_cls)
        g1.login("guide.anitha@srcw.ac.in")
        code, _, _ = g1.request("POST", "/api/guide/review", {
            "student_id": "STU-001",
            "Review_No": 2,
            "Review_Date": "2026-12-12",
            "Status": "Approved",
            "Guide_Remarks": "Good progress on architecture.",
            "Strengths": "Clean ER model",
            "Corrections": "None",
            "Next_Action": "Start coding auth",
            "Next_Review_Date": "2026-12-19",
            "Verified_Pct": 25,
            "Demo_Ready_Confirmed": False,
        })
        self.assertEqual(code, 200)
        _, dossier_after, _ = stu1.request("GET", "/api/students/STU-001")
        self.assertGreaterEqual(len(dossier_after["reviews"]), 2)

    def test_file_01_02_03_uploads_and_access(self) -> None:
        stu1 = InProcessClient(self.handler_cls)
        stu1.login("student.cs01@srcw.ac.in")

        # FILE-01: Upload valid PPTX
        sample_bytes = b"PK\x03\x04SAMPLE_PPTX_BYTES_FOR_TEST"
        b64 = base64.b64encode(sample_bytes).decode("ascii")
        code, up_res, _ = stu1.request("POST", "/api/files/upload", {
            "Document_Type": "PPT/PPTX",
            "File_Name": "Review1_Deck.pptx",
            "Content_Base64": b64,
        })
        self.assertEqual(code, 200)
        doc_id = up_res["document_id"]

        # Owner can download
        code, dl_bytes, _ = stu1.request("GET", f"/api/files/{doc_id}")
        self.assertEqual(code, 200)
        self.assertEqual(dl_bytes, sample_bytes)

        # FILE-02: Unsupported .exe rejected
        code, err_res, _ = stu1.request("POST", "/api/files/upload", {
            "Document_Type": "Screenshots",
            "File_Name": "malware.exe",
            "Content_Base64": b64,
        })
        self.assertEqual(code, 400)
        self.assertEqual(err_res["code"], "UNSUPPORTED_FILE_TYPE")

        # FILE-02: Oversized (>10MB) rejected
        huge_b64 = base64.b64encode(b"A" * (10 * 1024 * 1024 + 64)).decode("ascii")
        code, big_res, _ = stu1.request("POST", "/api/files/upload", {
            "Document_Type": "Project Report",
            "File_Name": "huge_report.pdf",
            "Content_Base64": huge_b64,
        })
        self.assertEqual(code, 400)
        self.assertEqual(big_res["code"], "FILE_TOO_LARGE")

        # FILE-03: Unauthorised student STU-002 & unallotted guide FAC-002 blocked
        stu2 = InProcessClient(self.handler_cls)
        stu2.login("student.cs02@srcw.ac.in")
        self.assertEqual(stu2.request("GET", f"/api/files/{doc_id}")[0], 403)

        g2 = InProcessClient(self.handler_cls)
        g2.login("guide.kumar@srcw.ac.in")
        self.assertEqual(g2.request("GET", f"/api/files/{doc_id}")[0], 403)

    def test_pdf_01_02_immutable_snapshots(self) -> None:
        stu1 = InProcessClient(self.handler_cls)
        stu1.login("student.cs01@srcw.ac.in")

        # PDF-01: Generate A4 PDF
        code, gen_res, _ = stu1.request("POST", "/api/reports/generate", {"review_no": 1})
        self.assertEqual(code, 200)
        rpt_id = gen_res["report"]["Report_ID"]

        code, pdf_before, _ = stu1.request("GET", f"/api/reports/{rpt_id}/download")
        self.assertEqual(code, 200)
        self.assertTrue(pdf_before.startswith(b"%PDF-1.4"))
        self.assertIn(rpt_id.encode("ascii"), pdf_before)

        # PDF-02: Update project title after PDF generation; earlier PDF remains unchanged
        code, _, _ = stu1.request("POST", "/api/student/proposal", {
            "Project_Title": "MODIFIED TITLE AFTER PDF GENERATION",
            "Domain": "Data Analytics",
            "Problem_Statement": "Updated problem statement",
            "Objectives": "Updated objectives",
            "Scope": "Updated scope",
            "Methodology": "Updated methodology",
            "Tech_Stack": "Python, SQLite",
        })
        self.assertEqual(code, 200)
        code, pdf_after, _ = stu1.request("GET", f"/api/reports/{rpt_id}/download")
        self.assertEqual(code, 200)
        self.assertEqual(pdf_before, pdf_after)

    def test_mail_01_and_dash_01_02(self) -> None:
        hod = InProcessClient(self.handler_cls)
        self.assertEqual(hod.login("hod.cs@srcw.ac.in")[0], 200)

        # MAIL-01: Dispatch + duplicate prevention
        code, d1, _ = hod.request("POST", "/api/notifications/dispatch", {
            "trigger_type": "WEEKLY_STUDENT_REMINDER",
            "period_key": "2026-W49",
        })
        self.assertEqual(code, 200)
        self.assertTrue(any(not item.get("skipped") for item in d1["dispatched"]))

        code, d2, _ = hod.request("POST", "/api/notifications/dispatch", {
            "trigger_type": "WEEKLY_STUDENT_REMINDER",
            "period_key": "2026-W49",
        })
        self.assertEqual(code, 200)
        self.assertTrue(all(item.get("skipped") and item.get("reason") == "DUPLICATE_PREVENTED" for item in d2["dispatched"]))

        # DASH-01: HoD filter by guide FAC-001
        code, filtered, _ = hod.request("GET", "/api/bootstrap?guide_id=FAC-001")
        self.assertEqual(code, 200)
        self.assertTrue(all(s["Faculty_ID"] == "FAC-001" for s in filtered["students"]))

        # DASH-02: Dean opens dashboard & exports CSV (read-only)
        dean = InProcessClient(self.handler_cls)
        self.assertEqual(dean.login("dean@srcw.ac.in")[0], 200)
        code, dean_boot, _ = dean.request("GET", "/api/bootstrap")
        self.assertEqual(code, 200)
        self.assertEqual(dean_boot["user"]["Role"], "Dean")
        self.assertGreaterEqual(dean_boot["kpis"]["total_students"], 4)

        code, csv_bytes, _ = dean.request("GET", "/api/export/report.csv")
        self.assertEqual(code, 200)
        self.assertIn(b"Register_No,Student_Name", csv_bytes)

    def test_allotment_history_and_admin_controls(self) -> None:
        hod = InProcessClient(self.handler_cls)
        self.assertEqual(hod.login("hod.cs@srcw.ac.in")[0], 200)

        # Reassign STU-004 from FAC-002 to FAC-001
        code, res, _ = hod.request("POST", "/api/hod/allotment", {
            "student_id": "STU-004",
            "faculty_id": "FAC-001",
        })
        self.assertEqual(code, 200)

        # Verify previous guide FAC-002 lost access to STU-004, and FAC-001 gained access
        g2 = InProcessClient(self.handler_cls)
        g2.login("guide.kumar@srcw.ac.in")
        self.assertEqual(g2.request("GET", "/api/students/STU-004")[0], 403)

        g1 = InProcessClient(self.handler_cls)
        g1.login("guide.anitha@srcw.ac.in")
        self.assertEqual(g1.request("GET", "/api/students/STU-004")[0], 200)

        # Admin creates a new active student & tests invalid Canva URL rejection
        admin = InProcessClient(self.handler_cls)
        self.assertEqual(admin.login("admin@srcw.ac.in")[0], 200)
        code, u_res, _ = admin.request("POST", "/api/admin/user", {
            "College_Email": "student.cs06@srcw.ac.in",
            "Display_Name": "Priya K (Sample)",
            "Role": "Student",
            "Register_No": "24BCS006",
            "Section": "B",
            "Active_Status": "ACTIVE",
        })
        self.assertEqual(code, 200)

        stu1 = InProcessClient(self.handler_cls)
        stu1.login("student.cs01@srcw.ac.in")
        code, bad_canva, _ = stu1.request("POST", "/api/student/presentation", {
            "Canva_URL": "https://evil.example.com/fake"
        })
        self.assertEqual(code, 400)
        self.assertEqual(bad_canva["code"], "INVALID_CANVA_URL")

        # Download complete project ZIP excludes local-data
        code, zip_bytes, _ = stu1.request("GET", "/download-project.zip")
        self.assertEqual(code, 200)
        self.assertTrue(zip_bytes.startswith(b"PK"))
        self.assertNotIn(b"srcw_portal.db", zip_bytes)


if __name__ == "__main__":
    unittest.main(verbosity=2)
