/**
 * SRCW Final-Year Project Monitoring Portal
 * Phase 1: Authentication Proof of Concept (Section 4.1)
 *
 * SECURITY RULE:
 * Never accept or trust an email address supplied by browser JavaScript.
 * Identity MUST come from server-side Session.getActiveUser().getEmail()
 * (or a server-verified Google Identity Services ID token if Domain GAS
 * deployment cannot expose active user email under Execute-as-Me).
 */

const ALLOWED_DOMAIN = 'srcw.ac.in';
const SHEET_USERS = 'User_Master';
const SHEET_AUDIT = 'Audit_Log';

/**
 * Serves the PoC verification screen.
 */
function doGet() {
  const template = HtmlService.createTemplateFromFile('Index');
  template.authResult = JSON.stringify(verifyCurrentUser());
  return template
    .evaluate()
    .setTitle('SRCW Portal — Auth Proof of Concept')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}

/**
 * Server-side RPC callable from client JS (takes NO email argument).
 */
function checkSessionStatus() {
  return verifyCurrentUser();
}

/**
 * Core server-side identity, domain, registration, and active-status verification.
 * Covers Test IDs: AUTH-01, AUTH-02, AUTH-03, AUTH-04.
 */
function verifyCurrentUser() {
  const rawEmail = Session.getActiveUser().getEmail();
  const email = (rawEmail || '').trim().toLowerCase();
  const effectiveEmail = (Session.getEffectiveUser().getEmail() || '').trim().toLowerCase();

  // Case 0: Deployment/Workspace settings did not expose caller identity
  if (!email) {
    logAuthEvent('UNKNOWN', 'AUTH_NO_IDENTITY', 'Session.getActiveUser().getEmail() returned empty string.');
    return {
      authenticated: false,
      code: 'IDENTITY_UNAVAILABLE',
      message:
        'Server could not detect your signed-in Google email. ' +
        'Verify Web App is deployed under @srcw.ac.in with Access = "Anyone within srcw.ac.in" ' +
        'or enable Google Identity Services (GIS) ID-token verification.',
      diagnostics: {
        activeUserPresent: false,
        effectiveUserDomain: effectiveEmail ? effectiveEmail.split('@')[1] : 'unknown',
        timestamp: new Date().toISOString()
      }
    };
  }

  // Case AUTH-02: Non-@srcw.ac.in domain (e.g., personal @gmail.com)
  const parts = email.split('@');
  if (parts.length !== 2 || parts[1] !== ALLOWED_DOMAIN) {
    logAuthEvent(email, 'AUTH_DENIED_DOMAIN', 'External domain rejected: ' + email);
    return {
      authenticated: false,
      code: 'INVALID_DOMAIN',
      email: email,
      message: 'Access denied. Only official @' + ALLOWED_DOMAIN + ' Google Workspace accounts are permitted.'
    };
  }

  // Look up user in private User_Master sheet
  const userRecord = findUserByEmail(email);

  // Case AUTH-03: Valid @srcw.ac.in email, but not registered in User_Master
  if (!userRecord) {
    logAuthEvent(email, 'AUTH_DENIED_UNREGISTERED', 'College account not found in User_Master.');
    return {
      authenticated: false,
      code: 'UNREGISTERED_USER',
      email: email,
      message: 'Access denied. Your @' + ALLOWED_DOMAIN + ' account is not registered in the portal. Contact the Department HoD or Administrator.'
    };
  }

  // Case AUTH-04: Registered user whose account is INACTIVE
  if (String(userRecord.Active_Status).trim().toUpperCase() !== 'ACTIVE') {
    logAuthEvent(email, 'AUTH_DENIED_INACTIVE', 'Inactive account blocked. User_ID=' + userRecord.User_ID);
    return {
      authenticated: false,
      code: 'INACTIVE_USER',
      email: email,
      message: 'Access denied. Your portal account is currently marked INACTIVE.'
    };
  }

  // Case AUTH-01: Active, registered @srcw.ac.in user
  logAuthEvent(email, 'AUTH_SUCCESS', 'Signed in with Role=' + userRecord.Role);
  return {
    authenticated: true,
    code: 'AUTHORIZED',
    user: {
      userId: userRecord.User_ID,
      email: userRecord.College_Email,
      displayName: userRecord.Display_Name,
      role: userRecord.Role,
      departmentId: userRecord.Department_ID,
      activeStatus: userRecord.Active_Status
    },
    message: 'Identity verified on server.'
  };
}

/**
 * Looks up a user row by College_Email inside the bound spreadsheet.
 */
function findUserByEmail(email) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    throw new Error('No bound Google Sheet found. Bind this script to your SRCW Master Sheet.');
  }
  const sheet = ss.getSheetByName(SHEET_USERS);
  if (!sheet) {
    throw new Error('Sheet "' + SHEET_USERS + '" not found. Run setupAuthPocSheet() first.');
  }

  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return null;

  const headers = values[0].map(function (h) { return String(h).trim(); });
  const idxEmail = headers.indexOf('College_Email');
  if (idxEmail === -1) throw new Error('Column College_Email missing in User_Master.');

  for (var r = 1; r < values.length; r++) {
    var rowEmail = String(values[r][idxEmail] || '').trim().toLowerCase();
    if (rowEmail === email) {
      var record = {};
      for (var c = 0; c < headers.length; c++) {
        record[headers[c]] = values[r][c];
      }
      return record;
    }
  }
  return null;
}

/**
 * Appends an authentication audit row.
 */
function logAuthEvent(actorEmail, action, summary) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    if (!ss) return;
    const sheet = ss.getSheetByName(SHEET_AUDIT);
    if (!sheet) return;
    const auditId = 'AUD-' + Utilities.getUuid().slice(0, 8).toUpperCase();
    sheet.appendRow([
      auditId,
      actorEmail,
      action,
      'AUTH_POC',
      actorEmail,
      new Date().toISOString(),
      summary
    ]);
  } catch (err) {
    console.error('Audit log error:', err);
  }
}

/**
 * Run ONCE manually from the Apps Script Editor to initialize User_Master and Audit_Log
 * with synthetic test accounts (never commit real institutional data).
 */
function setupAuthPocSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    throw new Error('Create this script via Extensions -> Apps Script inside a Google Sheet.');
  }

  let usersSheet = ss.getSheetByName(SHEET_USERS);
  if (!usersSheet) {
    usersSheet = ss.insertSheet(SHEET_USERS);
  }
  usersSheet.clearContents();
  usersSheet.appendRow([
    'User_ID',
    'College_Email',
    'Display_Name',
    'Role',
    'Department_ID',
    'Active_Status'
  ]);

  // Replace the synthetic emails below ONLY during your private college Workspace test
  const sampleUsers = [
    ['USR-001', 'student.test1@srcw.ac.in', 'Sample Student One', 'Student', 'DEPT-CS', 'ACTIVE'],
    ['USR-002', 'guide.test1@srcw.ac.in', 'Sample Faculty Guide', 'Faculty Guide', 'DEPT-CS', 'ACTIVE'],
    ['USR-003', 'hod.cs.test@srcw.ac.in', 'Sample HoD CS', 'HoD', 'DEPT-CS', 'ACTIVE'],
    ['USR-004', 'dean.test@srcw.ac.in', 'Sample Dean', 'Dean', 'DEPT-ALL', 'ACTIVE'],
    ['USR-005', 'admin.test@srcw.ac.in', 'Sample Administrator', 'Administrator', 'DEPT-ALL', 'ACTIVE'],
    ['USR-006', 'inactive.test@srcw.ac.in', 'Sample Inactive User', 'Student', 'DEPT-CS', 'INACTIVE']
  ];
  sampleUsers.forEach(function (row) {
    usersSheet.appendRow(row);
  });

  let auditSheet = ss.getSheetByName(SHEET_AUDIT);
  if (!auditSheet) {
    auditSheet = ss.insertSheet(SHEET_AUDIT);
    auditSheet.appendRow([
      'Audit_ID',
      'Actor_Email',
      'Action',
      'Entity_Type',
      'Entity_ID',
      'Timestamp',
      'Summary'
    ]);
  }
}
