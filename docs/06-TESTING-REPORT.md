# Test Plan & Verification Report (Section 13)

**Test Suite:** [`tests/test_portal.py`](../tests/test_portal.py)  
**Target Tested:** Localhost HTTP Handler + Dynamic SQLite Database (`local-server/`)  
**Execution Command:** `python tests/test_portal.py`  
**Observed Result:** **7/7 test methods PASSED (0 errors, 0 failures)**

---

## 1. Test Case Matrix (Section 13)

| Test ID | Scenario | Expected Result | Automated Status | Notes |
| :--- | :--- | :--- | :--- | :--- |
| `AUTH-01` | Registered active `@srcw.ac.in` student signs in | Student dashboard; own profile only | **PASSED** | Verified via `test_auth_01_to_04` |
| `AUTH-02` | External `@gmail.com` account attempts access | Access denied (`403 INVALID_DOMAIN`) | **PASSED** | Verified via `test_auth_01_to_04` |
| `AUTH-03` | Unregistered `@srcw.ac.in` account attempts access | Access denied (`403 UNREGISTERED_USER`) | **PASSED** | Verified via `test_auth_01_to_04` |
| `AUTH-04` | Inactive user attempts access | Access denied (`403 INACTIVE_USER`) | **PASSED** | Verified via `test_auth_01_to_04` |
| `SEC-01` | Student requests another student's `Student_ID` | Server denies (`403 FORBIDDEN_STUDENT`) | **PASSED** | Verified via `test_sec_01_02_03_rbac_boundaries` |
| `SEC-02` | Guide requests unallotted student | Server denies (`403 FORBIDDEN_GUIDE`) | **PASSED** | Verified via `test_sec_01_02_03_rbac_boundaries` |
| `SEC-03` | Dean attempts to edit review | Edit denied (`403 DEAN_READ_ONLY`) | **PASSED** | Verified via `test_sec_01_02_03_rbac_boundaries` |
| `DATA-01` | Student submits two weekly updates | Both dated records retained | **PASSED** | Verified via `test_data_01_02_append_only_history` |
| `DATA-02` | Guide records a review | Review history retained | **PASSED** | Verified via `test_data_01_02_append_only_history` |
| `FILE-01` | Student uploads allowed `.pptx` | Stored, versioned & downloadable | **PASSED** | Verified via `test_file_01_02_03_uploads_and_access` |
| `FILE-02` | Unsupported (`.exe`) / oversized (>10 MB) upload | Rejected (`400`) with clear error | **PASSED** | Verified via `test_file_01_02_03_uploads_and_access` |
| `FILE-03` | Unauthorised user opens file reference | Access denied (`403`) | **PASSED** | Verified via `test_file_01_02_03_uploads_and_access` |
| `PDF-01` | Student generates review PDF | Valid A4 `%PDF-1.4` with `Report_ID` | **PASSED** | Verified via `test_pdf_01_02_immutable_snapshots` |
| `PDF-02` | Project title changed after PDF generation | Earlier PDF bytes remain identical | **PASSED** | Verified via `test_pdf_01_02_immutable_snapshots` |
| `MAIL-01` | Reminder dispatch & duplicate prevention | Logged; duplicate period skipped | **PASSED** | Verified via `test_mail_01_and_dash_01_02` |
| `DASH-01` | HoD filters by guide/status | Rows & counts match underlying DB | **PASSED** | Verified via `test_mail_01_and_dash_01_02` |
| `DASH-02` | Dean opens dashboard & exports CSV | Summary accurate; read-only | **PASSED** | Verified via `test_mail_01_and_dash_01_02` |

---

## 2. Live Google Workspace Acceptance Checklist (To Run in `@srcw.ac.in`)
Because Google Apps Script executes on Google Cloud under an `@srcw.ac.in` Workspace account, perform these manual verification checks after following [`docs/04-DEPLOYMENT-GUIDE.md`](04-DEPLOYMENT-GUIDE.md):
- [ ] Run `gas-auth-poc/` in `@srcw.ac.in` and verify live Google Workspace `AUTH-01..04`.
- [ ] Run `initializeProductionPortal()` in `gas/` and confirm 17 Google Sheets tabs + private Drive folders + A4 Docs template.
- [ ] Confirm `MailApp.sendEmail` delivers live college email alerts and logs `SENT` in `Notification_Log`.
