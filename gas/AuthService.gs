/**
 * Server-Side Authentication & Role-Based Access Control (Sections 3, 4.1, 4.2)
 *
 * SECURITY RULE:
 * Never trust client-supplied email or role. Identity is derived from
 * Session.getActiveUser().getEmail() or a verified Google Identity Services ID token.
 */

function requireAuthenticatedUser_(optionalIdToken) {
  var email = (Session.getActiveUser().getEmail() || '').trim().toLowerCase();

  // Optional GIS ID-Token fallback if configured by IT Admin in Script Properties
  if (!email && optionalIdToken) {
    email = verifyGoogleIdToken_(optionalIdToken);
  }

  if (!email) {
    logAudit_('UNKNOWN', 'AUTH_NO_IDENTITY', 'AUTH', 'UNKNOWN', 'Session.getActiveUser() returned empty email.');
    throw new Error('AUTH_REQUIRED: Server could not verify your Google Workspace identity.');
  }

  var parts = email.split('@');
  if (parts.length !== 2 || parts[1] !== PORTAL_CONFIG.ALLOWED_DOMAIN) {
    logAudit_(email, 'AUTH_DENIED_DOMAIN', 'AUTH', email, 'Rejected non-college domain: ' + email);
    throw new Error('INVALID_DOMAIN: Access restricted to @' + PORTAL_CONFIG.ALLOWED_DOMAIN + ' accounts.');
  }

  var users = getTableRows_(TABLES.USERS);
  var user = users.find(function (u) {
    return String(u.College_Email || '').trim().toLowerCase() === email;
  });
  if (!user) {
    logAudit_(email, 'AUTH_DENIED_UNREGISTERED', 'AUTH', email, 'Unregistered college email.');
    throw new Error('UNREGISTERED_USER: Your account is not registered in the portal.');
  }

  if (String(user.Active_Status).trim().toUpperCase() !== 'ACTIVE') {
    logAudit_(email, 'AUTH_DENIED_INACTIVE', 'AUTH', user.User_ID, 'Inactive user rejected.');
    throw new Error('INACTIVE_USER: Your portal account is marked INACTIVE.');
  }

  var students = getTableRows_(TABLES.STUDENTS);
  var faculty = getTableRows_(TABLES.FACULTY);
  var stu = students.find(function (s) { return String(s.College_Email).trim().toLowerCase() === email; });
  var fac = faculty.find(function (f) { return String(f.College_Email).trim().toLowerCase() === email; });

  return {
    User_ID: user.User_ID,
    College_Email: email,
    Display_Name: user.Display_Name,
    Role: user.Role,
    Department_ID: user.Department_ID,
    Active_Status: user.Active_Status,
    Student_ID: stu ? stu.Student_ID : null,
    Register_No: stu ? stu.Register_No : null,
    Faculty_ID: fac ? fac.Faculty_ID : null
  };
}

function verifyGoogleIdToken_(idToken) {
  var expectedClientId = PropertiesService.getScriptProperties().getProperty('GIS_CLIENT_ID');
  if (!expectedClientId) return '';
  var resp = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(idToken), {
    muteHttpExceptions: true
  });
  if (resp.getResponseCode() !== 200) return '';
  var info = JSON.parse(resp.getContentText());
  if (info.aud !== expectedClientId) return '';
  if (String(info.email_verified) !== 'true') return '';
  if (String(info.hd || '').toLowerCase() !== PORTAL_CONFIG.ALLOWED_DOMAIN) return '';
  return String(info.email || '').trim().toLowerCase();
}

function requireRoles_(user, allowedRoles) {
  if (allowedRoles.indexOf(user.Role) === -1) {
    logAudit_(user.College_Email, 'SEC_DENIED_ROLE', 'RBAC', user.Role, 'Attempted action restricted to: ' + allowedRoles.join(', '));
    throw new Error('FORBIDDEN_ROLE: Role "' + user.Role + '" cannot perform this action.');
  }
}

function assertNotDeanWrite_(user, contextName) {
  if (user.Role === 'Dean') {
    logAudit_(user.College_Email, 'SEC_DENIED_DEAN_WRITE', 'RBAC', contextName, 'Blocked Dean write attempt.');
    throw new Error('DEAN_READ_ONLY: Dean access is strictly read-only in Version 1.');
  }
}

function assertStudentAccess_(user, studentId, requireWrite) {
  if (requireWrite) {
    assertNotDeanWrite_(user, studentId);
  }

  if (user.Role === 'Student') {
    if (user.Student_ID !== studentId) {
      logAudit_(user.College_Email, 'SEC_DENIED_STUDENT', 'Student_Master', studentId, 'Blocked cross-student access.');
      throw new Error('FORBIDDEN_STUDENT: Students may access only their own project record.');
    }
    return;
  }

  if (user.Role === 'Faculty Guide') {
    var allotments = getTableRows_(TABLES.ALLOTMENTS);
    var match = allotments.find(function (a) {
      return a.Student_ID === studentId &&
        a.Faculty_ID === user.Faculty_ID &&
        String(a.Active_Status).toUpperCase() === 'ACTIVE';
    });
    if (!match) {
      logAudit_(user.College_Email, 'SEC_DENIED_GUIDE', 'Student_Master', studentId, 'Blocked access to unallotted student.');
      throw new Error('FORBIDDEN_GUIDE: Faculty Guides may access only allotted students.');
    }
    return;
  }

  if (user.Role === 'HoD') {
    var stu = getTableRows_(TABLES.STUDENTS).find(function (s) { return s.Student_ID === studentId; });
    if (!stu || (stu.Department_ID && stu.Department_ID !== user.Department_ID)) {
      throw new Error('FORBIDDEN_DEPARTMENT: HoD access is limited to own department.');
    }
    return;
  }

  if (user.Role === 'Dean' || user.Role === 'Administrator') {
    return;
  }

  throw new Error('FORBIDDEN: Unrecognized role.');
}
