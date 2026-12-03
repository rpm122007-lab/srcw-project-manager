# SRCW Final-Year Project Monitoring Portal — User Manuals & Demo Script

---

## 1. Student Manual
1. **Sign In:** Open the portal URL and sign in using your official `@srcw.ac.in` Google account.
2. **Profile & Guide:** On **Dashboard & Calendar**, verify your Register Number, Programme, and Assigned Faculty Guide.
3. **Register Proposal:** Open **Project Proposal**, fill all 10 required fields (Title, Domain, Problem Statement, Objectives, Existing System, Proposed Solution, Scope, Methodology, Tech Stack, GitHub URL), and click **Submit Proposal for Guide Approval**.
4. **Weekly Progress:** Before each Saturday review, open **Weekly Progress**, enter your Week No, Stage, Work Completed, Challenges/Resolution, Next Plan, GitHub link, AI tools disclosure, and self-reported %, tick the accuracy declaration, and submit. Prior submissions remain permanently archived.
5. **Milestones:** Open **Milestones (12)** to view due dates (`12 Dec 2026` to `01 Mar 2027`) and submit evidence references for each deliverable.
6. **Canva, PPT & Documents:** Open **Canva, PPT & Documents** to save your viewable Canva URL (`https://www.canva.com/...`) and upload PPTX, Project Report (PDF/DOCX), SRS, Diagrams, Test Report, or Screenshots (max 10 MB).
7. **Review PDF:** Before every weekly/monthly review, open **Reviews & Review PDF**, click **Generate & Save Review PDF**, download the A4 PDF with its unique `Report_ID`, print it, and bring it to your review.

---

## 2. Faculty Guide Manual
1. **Allotted Students:** Sign in to view only the students allotted to you, along with KPIs (Allotted, Updates Received, Overdue, Reviews Completed, Demo Ready).
2. **Search & Export:** Search by student name, register number, or title; click **Export CSV Report** for a guide-wise progress sheet.
3. **Inspect & Review:** Click **Inspect & Review** on any allotted student to:
   - Approve or Request Revision on their **Project Proposal**.
   - Approve or Request Revision on individual **Milestones**.
   - Download uploaded documents and open GitHub/Canva links.
   - Fill out the **Record Guide Review** form (Review No, Date, Status, Guide Verified %, Remarks, Strengths, Corrections, Next Action, Next Review Date, Demo Ready confirmation). Saving automatically notifies the Student and HoD.

---

## 3. HoD, Dean & Administrator Manual
- **HoD:** Monitor all department projects, filter by Guide/Status, reassign guides under **Guide Allotments** (retaining historical rows), update milestone due dates and tracking thresholds (`On Track >= -5%`, `Attention >= -15%`, `Critical < -15%`), trigger or resend email notifications, and inspect `Audit_Log`.
- **Dean (Read-Only):** View consolidated department KPIs, approval rates, delayed project counts, guide-wise averages, and download CSV/PDF reports. All editing controls are disabled on both UI and server.
- **Administrator:** Add/update `@srcw.ac.in` accounts and roles (`User_Master`), configure academic year / deadline / upload limits (`System_Settings`), dispatch/resend notifications, inspect logs, and export full JSON backups.

---

## 4. Final Demonstration Script (Section 17 Checklist)
1. Sign in as synthetic test student (`student.cs01@srcw.ac.in`) — confirm only own project is visible.
2. Submit a new weekly progress update with GitHub link — confirm append-only history & guide notification log.
3. Add a Canva presentation URL and upload a `.pptx` file — confirm versioned entry in `Document_Master`.
4. Click **Generate & Save Review PDF** and download the A4 PDF (`PDF-01`).
5. Sign in as assigned guide (`guide.anitha@srcw.ac.in`) and open the student dossier.
6. Record remarks, request a correction / update verified %, and set next review date.
7. Return to student view — confirm guide feedback appears in Review History.
8. Sign in as HoD (`hod.cs@srcw.ac.in`) — show department KPIs, guide filter (`DASH-01`), and delayed projects.
9. Sign in as Dean (`dean@srcw.ac.in`) — demonstrate read-only dashboard & CSV export (`DASH-02`, `SEC-03`).
10. Attempt unauthorised access (`SEC-01`, `SEC-02`, `AUTH-02`, `FILE-02`, `FILE-03`) — show server rejection.
11. Show `Audit_Log`, `Notification_Log`, and private GitHub repository.
