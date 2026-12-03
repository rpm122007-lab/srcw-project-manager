# Phase 1: Beginner-Friendly Setup & Testing Guide for `@srcw.ac.in` Auth Proof of Concept

Follow these exact steps inside an official **`@srcw.ac.in`** Google Workspace account (per Section 4.1 of the Guidelines):

## Step 1: Create a Private Test Google Sheet
1. Sign in to Google Drive using your **`@srcw.ac.in`** account.
2. Click **New &rarr; Google Sheets &rarr; Blank spreadsheet**.
3. Rename the spreadsheet to `SRCW_Portal_Auth_PoC_Test`.
4. Keep the spreadsheet **Private** (do not share it with students).

## Step 2: Open Google Apps Script
1. Inside the new Google Sheet, click **Extensions &rarr; Apps Script** in the top menu.
2. In the Apps Script Editor, rename the project to `SRCW Auth PoC`.
3. Click **Project Settings** (gear icon on the left) and check **"Show `appsscript.json` manifest file in editor"**.

## Step 3: Paste the PoC Files
1. Open `appsscript.json` in the editor and replace its contents with `gas-auth-poc/appsscript.json`.
2. Open `Code.gs` in the editor and replace its contents with `gas-auth-poc/Code.gs`.
3. Click the **+** icon next to **Files &rarr; HTML**, name it `Index`, and replace its contents with `gas-auth-poc/Index.html`.
4. Edit `sampleUsers` in `setupAuthPocSheet()` inside `Code.gs` to put **your own test `@srcw.ac.in` email** as one of the `ACTIVE` rows, and another test `@srcw.ac.in` email (if available) as `INACTIVE`.
5. Save all files (`Ctrl + S`).

## Step 4: Initialize the Test Database Tabs
1. At the top toolbar of the Apps Script Editor, select `setupAuthPocSheet` in the function dropdown.
2. Click **Run**.
3. When prompted for permissions, click **Review permissions &rarr; Choose your `@srcw.ac.in` account &rarr; Allow**.
4. Switch back to your Google Sheet and confirm `User_Master` and `Audit_Log` tabs were created.

## Step 5: Deploy as a Web App
1. In the Apps Script Editor, click **Deploy &rarr; New deployment**.
2. Click the gear icon next to "Select type" and pick **Web app**.
3. Set:
   - **Description:** `Auth PoC v1`
   - **Execute as:** `Me (your@srcw.ac.in)`
   - **Who has access:** `Anyone within srcw.ac.in` *(or your Workspace domain name)*
4. Click **Deploy** and copy the **Web app URL**.

## Step 6: Run the 4 Required PoC Tests (Section 4.1 & Section 13)
Open the Web app URL in an **Incognito/Private window** for each test:
1. **`AUTH-01` (Active registered `@srcw.ac.in`):** Sign in with your registered active `@srcw.ac.in` account &rarr; Should show **AUTHORIZED** with your mapped role.
2. **`AUTH-02` (External `@gmail.com`):** Sign in with a personal `@gmail.com` account &rarr; Should be rejected by Google Workspace access control (or show `INVALID_DOMAIN`).
3. **`AUTH-03` (Unregistered `@srcw.ac.in`):** Sign in with an `@srcw.ac.in` account that is NOT in `User_Master` &rarr; Should show **ACCESS DENIED (`UNREGISTERED_USER`)**.
4. **`AUTH-04` (Inactive account):** Sign in with the `@srcw.ac.in` account marked `INACTIVE` in `User_Master` &rarr; Should show **ACCESS DENIED (`INACTIVE_USER`)**.

## Important Check — What if `AUTH-01` shows `IDENTITY_UNAVAILABLE`?
If `Session.getActiveUser().getEmail()` returns blank (`""`) even when logged in as `@srcw.ac.in`, your college Workspace admin policy restricts `Session.getActiveUser()` under `Execute as: Me`. Per Section 4.1, **report that result** so we can switch to **Google Identity Services (Sign in with Google ID Token verified on server)** while keeping the Master Sheet private!
