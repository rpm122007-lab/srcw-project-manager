# SRCW Final-Year Project Monitoring Portal — Complete Guidelines Analysis

**Source of Truth:** *SRCW Final-Year Project Monitoring Portal — Complete Step-by-Step Development Guidelines*  
**Department (V1 Pilot):** Department of B.Sc. Computer Science (extensible to other departments)  
**Academic Year / Semester:** 2026–2027 | Sixth Semester  
**Key Dates:**
- **Weekly reviews begin:** Saturday, 5 December 2026
- **Feature freeze (no new features):** After 20 February 2027
- **Project & documentation completion:** 28 February 2027
- **Final project demonstration:** 1 March 2027

---

## 1. Specified Technology Architecture (Section 4)

| Layer | Technology | Purpose |
| :--- | :--- | :--- |
| Web Interface | HTML, CSS, JavaScript | Responsive desktop & mobile dashboards |
| Authentication | Google Workspace Sign-In (`@srcw.ac.in`) | Server-verified identity & domain restriction |
| Application Logic | Google Apps Script | Server-side RBAC, workflows, automation, PDF export |
| Database | Google Sheets (restricted access) | 14 core relational tables + config/snapshot support |
| File Storage | Google Drive (controlled folders) | Uploaded documents, PPTX, evidence, snapshot PDFs |
| PDF Generation | Google Docs template + Apps Script PDF export | Immutable, dated A4 Review Reports |
| Notifications | Authorised Google Workspace mail (`MailApp`/`GmailApp`) | Reminders, summaries, duplicate prevention & logging |
| Optional Analytics | Looker Studio | Additional visual reporting |

---

## 2. Roles & Server-Side Access Control Matrix (Sections 1.1, 3, 6, 7)

> **Non-Negotiable Security Rule:** Enforce access permissions on the server for **every** read, create, update, upload, download, and report operation. Hiding UI buttons is not security. Never trust client-supplied email, role, or record ID.

| Role | Permitted Operations | Strict Restrictions |
| :--- | :--- | :--- |
| **Student** | View own profile & assigned guide; register/update own project proposal (until locked/approved); submit weekly progress & evidence; manage own GitHub/Canva/demo links; upload own documents/PPTX; generate & download own Review PDFs; view own review history & notifications. | Cannot read or modify another student's data; cannot alter guide remarks, decisions, or verified progress %; cannot access unrestricted Drive/Sheet links. |
| **Faculty Guide** | View **only allotted** students (`Guide_Allotment.Active_Status = ACTIVE`); view allotted students' proposals, milestones, progress, files, links; approve/request revision on proposals & milestones; record formal/weekly reviews (remarks, strengths, corrections, decision, next action, next review date); verify completion % & Demo Ready flag; export individual or guide-wise reports. | Cannot view or modify students not allotted to them; cannot change user roles or allotments. |
| **HoD** | View/manage all B.Sc. Computer Science projects, proposals, milestones, progress, reviews, and guide allotments (retaining reassignment history); configure milestone dates, review calendar, and progress thresholds; generate student-wise, guide-wise, and department reports; resend notifications. | All administrative actions (allotments, date/threshold changes, manual notifications) must be written to `Audit_Log`. |
| **Dean** | Read-only consolidated department & academic-year dashboard; filter by academic year, guide, milestone, or status; view proposal approval rate, milestone/review completion, guide-wise overview, delayed projects, and final-demo readiness; download authorised reports. | **Strictly read-only in Version 1.** Every write/edit/delete/approval endpoint must reject Dean requests on the server. |
| **Administrator** | Manage `User_Master` (roles, active status), `Department_Master`, academic year, system configuration, milestone target dates, review calendar, and database backups/maintenance; trigger/inspect notification & audit logs. | Must **not** impersonate Student or Faculty Guide accounts. All admin changes logged in `Audit_Log`. |

---

## 3. Complete Database Schema (Section 5 + Forms & Calendar Fields)

All 14 tables specified in Section 5, using stable unique IDs (never names as primary keys):

1. **`Department_Master`**: `Department_ID`, `Department_Name`, `Active_Status`
2. **`User_Master`**: `User_ID`, `College_Email`, `Display_Name`, `Role` (`Student|Faculty Guide|HoD|Dean|Administrator`), `Department_ID`, `Active_Status`
3. **`Student_Master`**: `Student_ID`, `Register_No`, `Student_Name`, `College_Email`, `Programme`, `Year`, `Section`, `Active_Status`
4. **`Faculty_Master`**: `Faculty_ID`, `Faculty_Name`, `College_Email`, `Designation`, `Department_ID`, `Active_Status`
5. **`Guide_Allotment`**: `Allotment_ID`, `Student_ID`, `Faculty_ID`, `Allotment_Date`, `Active_Status` *(one active allotment per student; old rows marked inactive to retain reassignment history)*
6. **`Project_Master`**: `Project_ID`, `Student_ID`, `Project_Title`, `Domain`, `Problem_Statement`, `Objectives`, `Existing_System`, `Proposed_Solution`, `Scope`, `Methodology`, `Tech_Stack`, `GitHub_URL`, `Approval_Status` (`Draft|Submitted|Approved|Revision Required`), `Demo_Ready`, `Updated_At`
7. **`Milestone_Master`**: `Milestone_ID`, `Milestone_Name`, `Description`, `Due_Date`, `Required_Evidence`, `Sequence_No`
8. **`Student_Milestone`**: `Student_Milestone_ID`, `Student_ID`, `Milestone_ID`, `Submitted_At`, `Evidence_Reference`, `Status` (`Pending|Submitted|Approved|Revision Required`), `Guide_Decision`, `Guide_Remarks`, `Reviewed_By`, `Reviewed_At`
9. **`Progress_Updates`**: `Update_ID`, `Student_ID`, `Week_No`, `Reporting_Date`, `Stage`, `Work_Completed`, `Modules_Completed`, `Challenges`, `Resolution`, `Next_Plan`, `GitHub_URL`, `Evidence_Reference`, `AI_Tools_Used`, `Student_Declaration`, `Student_Reported_Pct`, `Guide_Verified_Pct`, `Verified_By`, `Verified_At`, `Submitted_At` *(append-only; never overwrite prior weeks)*
10. **`Review_Master`**: `Review_ID`, `Student_ID`, `Review_No`, `Review_Date`, `Status` (`Pending|Submitted by student|Reviewed|Revision required|Approved|Not ready / absent`), `Guide_Remarks`, `Strengths`, `Corrections`, `Next_Action`, `Next_Review_Date`, `Verified_Pct`, `Demo_Ready_Confirmed`, `Reviewed_By`, `Reviewed_At` *(append-only; preserve review history)*
11. **`Document_Master`**: `Document_ID`, `Student_ID`, `Document_Type` (`PPT/PPTX|Project Report|SRS|Diagrams|Test Report|Screenshots|Demo/Video Link`), `Drive_File_ID`, `File_Name`, `File_Size_Bytes`, `Mime_Type`, `External_URL`, `Version_No`, `Submitted_At`, `Visibility`
12. **`Presentation_Master`**: `Presentation_ID`, `Student_ID`, `Canva_URL`, `PPT_Drive_File_ID`, `Demo_URL`, `Video_URL`, `Version_No`, `Updated_At`
13. **`Notification_Log`**: `Notification_ID`, `Recipient_Email`, `Type`, `Related_Record_ID`, `Period_Key`, `Sent_At`, `Delivery_Status`, `Error_Details` *(Period_Key enables duplicate prevention)*
14. **`Audit_Log`**: `Audit_ID`, `Actor_Email`, `Action`, `Entity_Type`, `Entity_ID`, `Timestamp`, `Summary`
15. **Supporting Tables (for immutable PDFs & configurable dates/thresholds per Sections 9, 10, 24.4)**:
    - **`Generated_Reports`**: `Report_ID`, `Student_ID`, `Review_No`, `Generated_At`, `Generated_By`, `Drive_File_ID`, `Snapshot_JSON` *(ensures earlier PDFs are never altered by later edits)*
    - **`Review_Calendar`**: `Calendar_ID`, `Week_No`, `Review_Date`, `Review_Type` (`Weekly|Monthly Formal`), `Review_Focus`, `Target_Pct`, `Expected_Evidence`, `Participants`
    - **`System_Settings`**: `Setting_Key`, `Setting_Value`, `Updated_By`, `Updated_At` *(Academic Year, On Track/Attention/Critical thresholds, Completion & Demo dates)*

---

## 4. Milestones, Weekly Calendar & Target Progress Curve (Sections 10 & 24)

### 4.1 12 Department Milestones (Section 10)
1. `12 Dec 2026` — Project title, domain and guide discussion
2. `19 Dec 2026` — Initial literature survey and existing-system study
3. `24 Dec 2026` — Problem statement, objectives and proposal approval
4. `19 Jan 2027` — Literature survey completion
5. `23 Jan 2027` — Requirement analysis / SRS
6. `30 Jan 2027` — System design, prototype and initial GitHub repository
7. `07 Feb 2027` — Development Phase I – core modules
8. `14 Feb 2027` — Integrated working application
9. `20 Feb 2027` — Testing and debugging report
10. `26 Feb 2027` — Final internal review and documentation completion
11. `28 Feb 2027` — Final source code, report and presentation ready
12. `01 Mar 2027` — Final project demonstration

### 4.2 Weekly Saturday Reviews (Weeks 1–13, Section 24) & Monthly Formal Reviews (24.1)
- **Weekly:** Every Saturday from `05 Dec 2026` (Week 1) through `27 Feb 2027` (Week 13).
- **Monthly Formal Reviews:**
  - Review 1: `19 Dec 2026` (Proposal, problem statement, objectives, literature survey plan)
  - Review 2: `23 Jan 2027` (SRS, system design, database, UI prototype, initial repository)
  - Review 3: `20 Feb 2027` (Working application, testing evidence, report & presentation readiness)

### 4.3 Target Progress Curve & Status Rules (Sections 24.3 & 24.4)
- **Checkpoints:** `05 Dec (5%)`, `19 Dec (15%)`, `09 Jan (30%)`, `23 Jan (45%)`, `06 Feb (65%)`, `13 Feb (80%)`, `20 Feb (92%)`, `27 Feb (100%)`.
- **Variance:** `Actual_Verified_Pct - Target_Pct`.
- **Status Colours (HoD-configurable):**
  - **On Track:** `variance >= -5`
  - **Attention:** `-15 <= variance <= -6`
  - **Critical:** `variance < -15`
- **Demo Ready:** Confirmed only by the assigned Guide once application, testing evidence, final report, and presentation are complete.

---

## 5. Review PDF Snapshot Specification (Section 9)
- A4 Google Docs template exported to PDF via Apps Script, saved to controlled Drive folder, recorded in `Generated_Reports` with unique `Report_ID` and timestamp.
- Sections: (1) Header (SRCW, Department, Academic Year, Project Review Report), (2) Student details, (3) Project details, (4) Review details (number, date, generated timestamp, unique Report ID), (5) Previous review remarks & pending action items, (6) Current progress (milestones completed, work completed, challenges, next plan), (7) Technical evidence (GitHub, Canva, demo links, file references), (8) Guide evaluation (remarks, corrections, decision, next review date), (9) Signatures (Student, Guide, optional HoD sign-off).

---

## 6. Automated Notifications (Section 11)
1. Weekly -> Student (reminder to submit progress)
2. After student submission -> Guide (new progress update received)
3. Weekly -> Guide (summary of received & pending updates)
4. Fortnightly -> HoD (department progress & exceptions)
5. Monthly -> Dean (department-level progress summary)
6. Before review -> Student & Guide (review reminder & PDF preparation reminder)
7. After review -> Student (guide remarks, decision, action items)
8. After review -> HoD (review completion status & exceptions)
- Every send logged to `Notification_Log`; duplicates prevented per `(Recipient_Email, Type, Period_Key / Related_Record_ID)`; manual resend available to HoD/Admin.

---

## 7. Non-Goals in Version 1 (Section 2.1)
- No in-portal Canva editor (Canva viewable URL + PPT/PPTX upload only)
- Not replacing GitHub (stores repo URL & evidence)
- No native Android/iOS app (responsive web app)
- No automatic AI grading of source code
- No cross-department rollout before B.Sc. CS pilot approval
