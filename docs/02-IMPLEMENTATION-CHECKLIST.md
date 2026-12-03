# SRCW Final-Year Project Monitoring Portal — Implementation Checklist

Maps directly to Sections 4.1, 12 (Steps 1–17), 13 (Test Cases AUTH-01..DASH-02), and 16 (Handover Deliverables).

## Phase 1: Project Setup & Authentication Proof of Concept
- [x] Read and analyse complete guidelines document (`docs/01-DOCUMENT-ANALYSIS.md`)
- [x] Create repository structure & `.gitignore` (no secrets, keys, or real student data)
- [x] Build Google Apps Script Authentication PoC (`gas-auth-poc/`)
- [ ] **Pending Institutional Verification:** Deploy `gas-auth-poc` under an `@srcw.ac.in` Workspace account and verify `AUTH-01..04` live.

## Phase 2: Database Design & Server-Side RBAC
- [x] Implement Google Sheets auto-provisioner (`gas/Setup.gs`) creating all 17 tables, headers, and synthetic seed data
- [x] Implement local dynamic SQLite mirror (`local-server/db.py`) for `localhost` testing
- [x] Implement central `AuthService` & `RbacGuard` (`gas/AuthService.gs`, `local-server/server.py`) enforcing server-side identity, active status, role, department, and record ownership
- [x] Verify `SEC-01`, `SEC-02`, `SEC-03` via automated tests

## Phase 3: Student Module
- [x] Profile card (Register No, Name, Email, Assigned Guide, Department)
- [x] Project Proposal form (10 fields per Section 8.1) & submission workflow
- [x] Weekly Progress form (10 fields per Section 8.2 + student-reported %) — append-only (`DATA-01`)
- [x] Milestone tracker & evidence submission against the 12 milestones (Section 10)
- [x] Presentation & File submission (Canva URL validation, PPTX/PDF/DOCX/image upload, version history)

## Phase 4: Faculty Guide Module
- [x] Guide dashboard KPIs (allotted count, updates received, overdue updates, pending reviews)
- [x] Search & filter allotted students (Register No, Name, Title, Status)
- [x] Proposal approval / revision decision & Milestone verification
- [x] Progress verification (`Guide_Verified_Pct`) & `Demo_Ready` confirmation
- [x] Formal & Weekly Review form (`Review_Master` append-only — `DATA-02`) + CSV export

## Phase 5: HoD, Dean & Administrator Modules
- [x] **HoD Dashboard:** Department KPIs, guide-wise summary, filters, guide allotment management (preserving history), milestone/threshold config, notifications & audit logs
- [x] **Dean Dashboard:** Strictly read-only department summary, approval rate, delayed projects, demo readiness, authorised report downloads (`DASH-02`)
- [x] **Administrator Console:** User & role management (no impersonation), system settings, milestone dates, notification dispatch/resend, JSON backup export, audit log viewer

## Phase 6: Integrations (Drive Files, A4 PDF Snapshots, Automated Emails)
- [x] Controlled Google Drive & local file storage (`gas/DriveService.gs`, `local-server/server.py`) with 10 MB limit, extension allowlist & server-mediated downloads (`FILE-01..03`)
- [x] A4 Review Report template & immutable snapshot PDF generator (`gas/PdfService.gs`, `local-server/pdf_service.py`) (`PDF-01..02`)
- [x] Automated email notification engine (`gas/NotificationService.gs`, `local-server/notification_service.py`) covering all 8 triggers, `Notification_Log`, duplicate prevention & manual resend (`MAIL-01`)
- [x] Audit trail (`Audit_Log`) covering auth, allotments, approvals, reviews, uploads, PDF generation, and settings updates

## Phase 7: Testing, Security Verification & Handover Documentation
- [x] Automated test suite (`tests/test_portal.py`) passing all 7 suites (`AUTH-01..DASH-02`)
- [x] Handover documentation (`docs/03-SRS-AND-SYSTEM-DESIGN.md`, `docs/04-DEPLOYMENT-GUIDE.md`, `docs/05-USER-MANUALS.md`, `docs/06-TESTING-REPORT.md`)
