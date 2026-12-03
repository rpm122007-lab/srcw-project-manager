# Beginner-Friendly Setup, Localhost, GitHub & Google Workspace Deployment Guide

---

## Part A: Running on Localhost (Dynamic SQLite Database)

### Prerequisites
- Python 3.13 installed (already verified on this machine). No third-party `pip` packages are needed.

### Start the Local Server
1. Open PowerShell or Terminal.
2. Run:
   ```powershell
   cd C:\Users\seeth\.gemini\antigravity\scratch\srcw-project-portal
   python local-server\server.py
   ```
3. Open your browser to: **http://127.0.0.1:8000** (or **http://localhost:8000**).
4. On first launch, `local-data/srcw_portal.db` is automatically created and seeded with synthetic B.Sc. Computer Science (2026–2027) sample data.
5. Sign in using the synthetic test account buttons (Student, Faculty Guide, HoD, Dean, Administrator) or enter test emails like `outsider@gmail.com`, `unknown@srcw.ac.in`, or `inactive.student@srcw.ac.in`.

> **Note:** To reset the local database back to the clean synthetic seed, stop the server and delete `local-data/srcw_portal.db`, then start `server.py` again.

---

## Part B: Uploading the Project Folder to a Private GitHub Repository

1. Sign in to GitHub with your institutional/team account and click **New repository**.
2. Name it `srcw-project-portal` and set visibility to **Private** (Section 12 Step 3 & Section 14.1).
3. **Never** commit `local-data/`, `*.db`, `.env`, or real student records (`.gitignore` already excludes them).
4. From the project folder (`C:\Users\seeth\.gemini\antigravity\scratch\srcw-project-portal`), push to GitHub (using GitHub Desktop, GitHub web upload, or `git` CLI once installed):
   ```powershell
   git init
   git add .
   git commit -m "Initial release: SRCW Final-Year Project Monitoring Portal"
   git branch -M main
   git remote add origin https://github.com/<your-org>/srcw-project-portal.git
   git push -u origin main
   ```

---

## Part C: Deploying to Production on Google Workspace (`@srcw.ac.in`)

> **Important:** Perform Phase 1 (`gas-auth-poc/`) first as instructed in Section 4.1 before loading live student records!

### Step 1: Create the Private Master Google Sheet
1. Sign in to Google Drive using an **official institution-controlled `@srcw.ac.in` account** (not a personal student Gmail, so ownership is not lost when students graduate — Section 18).
2. Create a new blank Google Sheet named `SRCW_Project_Portal_Master_2026_2027`.
3. Keep the spreadsheet **Private** (Restricted — never share it with students or all faculty).

### Step 2: Load the Production Apps Script Files (`gas/`)
1. Inside the Master Google Sheet, open **Extensions &rarr; Apps Script**.
2. Rename the project to `SRCW Final-Year Project Portal`.
3. Click **Project Settings** (gear icon) and enable **"Show `appsscript.json` manifest file in editor"**.
4. Copy every file from the `gas/` folder into the Apps Script Editor:
   - Manifest: `appsscript.json`
   - Script files (`.gs`): `Config`, `DbService`, `AuthService`, `DriveService`, `PdfService`, `NotificationService`, `PortalService`, `Setup`, `Code`
   - HTML files (`.html`): `Index`, `Styles`, `AppJs`
5. Save all files (`Ctrl + S`).

### Step 3: Initialize Database Tabs, Drive Folders & A4 PDF Template
1. In the Apps Script toolbar, select `initializeProductionPortal` and click **Run**.
2. Click **Review permissions &rarr; Choose your `@srcw.ac.in` owner account &rarr; Allow**.
3. Wait for execution to complete. Verify in your Google Sheet that all **17 tables** (`Department_Master` through `System_Settings`) were created with headers and synthetic sample rows.
4. Verify in Google Drive that `SRCW_Project_Portal_Private` (containing `Student_Uploads`, `Review_PDF_Snapshots`, and `SRCW_Project_Review_A4_Template`) was created and kept **Private**.

### Step 4: Install Automated Email Triggers
1. In the Apps Script toolbar, select `installNotificationTriggers` and click **Run**.
2. This schedules:
   - Weekly Student Reminder (Thursdays 9:00 AM)
   - Weekly Guide Summary (Saturdays 6:00 PM)
   - Fortnightly HoD Summary (every 14 days)
   - Monthly Dean Summary (1st of each month)

### Step 5: Deploy the Web App
1. Click **Deploy &rarr; New deployment**.
2. Select type: **Web app**.
3. Set:
   - **Execute as:** `Me (institution-owner@srcw.ac.in)`
   - **Who has access:** `Anyone within srcw.ac.in`
4. Click **Deploy** and copy the Web App URL for authorised users.

### Step 6: Optional Fallback if `Session.getActiveUser()` Returns Blank
If your college Google Workspace policy blocks `Session.getActiveUser().getEmail()` under `Execute as: Me`:
1. Create an OAuth 2.0 Web Client ID in Google Cloud Console restricted to `@srcw.ac.in`.
2. In Apps Script **Project Settings &rarr; Script Properties**, add `GIS_CLIENT_ID = <your-client-id>`.
3. `AuthService.gs` already contains `verifyGoogleIdToken_()` to verify the cryptographic Google ID token server-side!

### Step 7: Backups & Rollback
- **Backups:** Administrators/HoD can click **Download Full JSON Backup** in the portal at any time, or make a dated copy of the Master Google Sheet inside a restricted admin Drive folder weekly.
- **Rollback:** In Apps Script, click **Deploy &rarr; Manage deployments &rarr; Edit &rarr; Version**, select the previous tested version, and click **Deploy**.
