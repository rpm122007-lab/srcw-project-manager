# SRCW Final-Year Project Monitoring Portal

Role-based web portal for managing individual **B.Sc. Computer Science** final-year student projects (**Academic Year 2026–2027, Sixth Semester**), from registration through final demonstration (**Completion: 28 February 2027 | Final Demo: 1 March 2027**).

## Key Features
- **Five Server-Enforced Roles:** Student (own record only), Faculty Guide (allotted students only), HoD (department management & allotments), Dean (strictly read-only summary), Administrator (users, settings, logs & backups — no impersonation).
- **Dynamic Database & Append-Only History:** 17 structured tables (`Department_Master`, `User_Master`, `Student_Master`, `Faculty_Master`, `Guide_Allotment`, `Project_Master`, `Milestone_Master`, `Student_Milestone`, `Progress_Updates`, `Review_Master`, `Document_Master`, `Presentation_Master`, `Notification_Log`, `Audit_Log`, `Generated_Reports`, `Review_Calendar`, `System_Settings`).
- **Complete Workflows:** 10-field Project Proposal, 10-field Weekly Progress, 12 Department Milestones, 13-Week Saturday & Monthly Review Calendar, Canva URL + PPTX/PDF/DOCX/image uploads (10 MB max, mediated downloads), Immutable A4 Review PDF Snapshots, Target-vs-Actual SVG Progress Chart (`On Track`, `Attention`, `Critical`), and Automated Email Notifications with duplicate prevention.

## Project Folder Structure (Ready for Private GitHub Upload)

```text
srcw-project-portal/
├── README.md
├── .gitignore
├── docs/
│   ├── 01-DOCUMENT-ANALYSIS.md        # Complete requirements & calendar analysis
│   ├── 02-IMPLEMENTATION-CHECKLIST.md # Phased checklist & verification status
│   ├── 03-SRS-AND-SYSTEM-DESIGN.md    # Architecture, ER model & RBAC design
│   ├── 04-DEPLOYMENT-GUIDE.md         # Localhost, GitHub & Google Workspace deployment
│   ├── 05-USER-MANUALS.md             # Student, Guide, HoD/Dean/Admin manuals & Demo script
│   └── 06-TESTING-REPORT.md           # Automated & manual test report (AUTH-01..DASH-02)
├── gas-auth-poc/                      # Phase 1: @srcw.ac.in Auth Proof of Concept
│   ├── appsscript.json
│   ├── Code.gs
│   ├── Index.html
│   └── SETUP-AUTH-POC.md
├── gas/                               # Production Google Apps Script + Sheets + Drive + Docs + Gmail
│   ├── appsscript.json
│   ├── Config.gs
│   ├── DbService.gs
│   ├── AuthService.gs
│   ├── DriveService.gs
│   ├── PdfService.gs
│   ├── NotificationService.gs
│   ├── PortalService.gs
│   ├── Setup.gs
│   ├── Code.gs
│   ├── Index.html
│   ├── Styles.html
│   └── AppJs.html
├── web/                               # Shared HTML, CSS & JS UI (served by local-server/)
│   ├── index.html
│   ├── styles.css
│   └── app.js
├── local-server/                      # Localhost Python 3.13 + SQLite dynamic DB backend
│   ├── db.py
│   ├── pdf_service.py
│   ├── notification_service.py
│   └── server.py
├── scripts/
│   └── sync_gas_ui.py                 # Syncs web/* into gas/{Index,Styles,AppJs}.html
└── tests/
    └── test_portal.py                 # Automated suite covering AUTH-01..DASH-02
```

## Quick Start (Localhost Dynamic Database)
```powershell
python local-server\server.py
```
Then open **http://127.0.0.1:8000** in your browser.

## Run Automated Security & Functional Tests
```powershell
python tests\test_portal.py
```

## Deploy to Google Workspace (`@srcw.ac.in`)
1. Complete the Phase 1 Auth PoC in [`gas-auth-poc/SETUP-AUTH-POC.md`](gas-auth-poc/SETUP-AUTH-POC.md).
2. Follow [`docs/04-DEPLOYMENT-GUIDE.md`](docs/04-DEPLOYMENT-GUIDE.md) to load `gas/` into your private institution Google Sheet and run `initializeProductionPortal()` and `installNotificationTriggers()`.
