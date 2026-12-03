# Software Requirements & System Design Document

## 1. Architecture Overview
The SRCW Final-Year Project Monitoring Portal implements a **dual-target architecture** sharing one unified HTML/CSS/JS frontend (`web/` and `gas/{Index,Styles,AppJs}.html`):

1. **Production Target (`gas/`)**:
   - **Frontend:** Google Apps Script `HtmlService` (`Index.html`, `Styles.html`, `AppJs.html`).
   - **Authentication:** Google Workspace `@srcw.ac.in` via `Session.getActiveUser().getEmail()` (with optional Google Identity Services ID-token verification via `tokeninfo`).
   - **Backend & RBAC:** Google Apps Script (`Code.gs`, `AuthService.gs`, `PortalService.gs`).
   - **Database:** Private Google Sheets spreadsheet (17 tables) locked via `LockService.getScriptLock()`.
   - **File Storage:** Private Google Drive folders (`Student_Uploads`, `Review_PDF_Snapshots`), mediated strictly through `DriveService.gs`.
   - **PDF Reports:** Google Docs A4 Template copied, populated from frozen `Snapshot_JSON`, exported to PDF, and recorded in `Generated_Reports`.
   - **Notifications:** `MailApp.sendEmail` + `Notification_Log` + `Period_Key` duplicate prevention + time-driven triggers.

2. **Localhost Development & Verification Target (`local-server/`)**:
   - **Backend:** Python 3.13 `ThreadingHTTPServer` (`server.py`) with HMAC-SHA256 `HttpOnly` signed session cookies.
   - **Database:** Dynamic SQLite database (`local-data/srcw_portal.db`) mirroring all 17 tables and constraints.
   - **File Storage & PDFs:** Controlled local storage (`local-data/uploads/`, `local-data/generated-pdfs/`) with pure-Python multi-page A4 PDF generator (`pdf_service.py`).

## 2. Entity-Relationship Summary
- `Department_Master` (1) -> (N) `User_Master`, `Faculty_Master`, `Student_Master`
- `Student_Master` (1) -> (N) `Guide_Allotment` (at most 1 `ACTIVE` row; old rows kept as `INACTIVE` history)
- `Faculty_Master` (1) -> (N) `Guide_Allotment`
- `Student_Master` (1) -> (1) `Project_Master`
- `Milestone_Master` (1) -> (N) `Student_Milestone` <- (N) `Student_Master`
- `Student_Master` (1) -> (N) `Progress_Updates` (append-only)
- `Student_Master` (1) -> (N) `Review_Master` (append-only)
- `Student_Master` (1) -> (N) `Document_Master` (versioned) & `Presentation_Master` (versioned)
- `Student_Master` (1) -> (N) `Generated_Reports` (immutable `Snapshot_JSON` + stored PDF)
- `Audit_Log` & `Notification_Log` track every security, admin, file, review, and email event.

## 3. Server-Side Security Model
- **Identity:** Never accepted from request body/query; read from `Session.getActiveUser()` (GAS) or HMAC-verified session cookie (localhost).
- **Ownership Guard (`assertStudentAccess`):**
  - `Student`: `caller.Student_ID === targetStudentId`
  - `Faculty Guide`: active row in `Guide_Allotment` matching `(targetStudentId, caller.Faculty_ID)`
  - `HoD`: `targetStudent.Department_ID === caller.Department_ID`
  - `Dean`: read-only (`requireWrite === true` -> immediate `403 DEAN_READ_ONLY`)
  - `Administrator`: user/config/backup management only; zero account impersonation endpoints.
