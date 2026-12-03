/**
 * Automated Google Workspace Email Notifications with Duplicate Prevention (Section 11, MAIL-01)
 */

function sendPortalNotification_(recipientEmail, type, relatedRecordId, periodKey, subject, body, forceResend) {
  var recipient = String(recipientEmail || '').trim().toLowerCase();
  if (!recipient) return { skipped: true, reason: 'EMPTY_RECIPIENT' };

  if (!forceResend) {
    var existing = getTableRows_(TABLES.NOTIFICATIONS).find(function (n) {
      return String(n.Recipient_Email).trim().toLowerCase() === recipient &&
        n.Type === type &&
        String(n.Period_Key) === String(periodKey) &&
        String(n.Related_Record_ID) === String(relatedRecordId) &&
        n.Delivery_Status === 'SENT';
    });
    if (existing) {
      return { skipped: true, reason: 'DUPLICATE_PREVENTED', existing_id: existing.Notification_ID };
    }
  }

  var notifId = makePortalId_('NTF');
  var now = nowIso_();
  var status = 'SENT';
  var errMsg = '';
  try {
    MailApp.sendEmail({
      to: recipient,
      subject: subject,
      body: body
    });
  } catch (e) {
    status = 'FAILED';
    errMsg = e.message || String(e);
  }

  appendTableRow_(TABLES.NOTIFICATIONS, {
    Notification_ID: notifId,
    Recipient_Email: recipient,
    Type: type,
    Related_Record_ID: relatedRecordId,
    Period_Key: periodKey,
    Subject: subject,
    Body: body,
    Sent_At: now,
    Delivery_Status: status,
    Error_Details: errMsg
  });

  return { skipped: false, Notification_ID: notifId, Delivery_Status: status, Error_Details: errMsg };
}

function dispatchScheduledNotifications_(actorEmail, triggerType, periodKey) {
  var period = periodKey || nowIso_().slice(0, 10);
  var students = getTableRows_(TABLES.STUDENTS).filter(function (s) { return s.Active_Status === 'ACTIVE'; });
  var faculty = getTableRows_(TABLES.FACULTY).filter(function (f) { return f.Active_Status === 'ACTIVE'; });
  var allotments = getTableRows_(TABLES.ALLOTMENTS).filter(function (a) { return a.Active_Status === 'ACTIVE'; });
  var users = getTableRows_(TABLES.USERS).filter(function (u) { return u.Active_Status === 'ACTIVE'; });
  var results = [];

  if (triggerType === 'WEEKLY_STUDENT_REMINDER') {
    students.forEach(function (s) {
      results.push(sendPortalNotification_(
        s.College_Email,
        triggerType,
        s.Student_ID,
        period,
        'SRCW Project Portal: Weekly Progress Reminder',
        'Dear ' + s.Student_Name + ',\n\nPlease submit your weekly progress update, GitHub commits, and evidence in the SRCW Project Portal.',
        false
      ));
    });
  } else if (triggerType === 'WEEKLY_GUIDE_SUMMARY') {
    faculty.forEach(function (g) {
      var myAllot = allotments.filter(function (a) { return a.Faculty_ID === g.Faculty_ID; });
      if (!myAllot.length) return;
      results.push(sendPortalNotification_(
        g.College_Email,
        triggerType,
        g.Faculty_ID,
        period,
        'SRCW Project Portal: Weekly Allotted Student Summary',
        'Dear ' + g.Faculty_Name + ',\n\nYou have ' + myAllot.length + ' active allotted students. Please review submitted weekly updates in the Guide Dashboard.',
        false
      ));
    });
  } else if (triggerType === 'FORTNIGHTLY_HOD_SUMMARY') {
    users.filter(function (u) { return u.Role === 'HoD'; }).forEach(function (h) {
      results.push(sendPortalNotification_(
        h.College_Email,
        triggerType,
        h.Department_ID,
        period,
        'SRCW Project Portal: Fortnightly Department Summary',
        'Dear ' + h.Display_Name + ',\n\nActive CS students: ' + students.length + '. Open your HoD Dashboard for exceptions and delayed projects.',
        false
      ));
    });
  } else if (triggerType === 'MONTHLY_DEAN_SUMMARY') {
    users.filter(function (u) { return u.Role === 'Dean'; }).forEach(function (d) {
      results.push(sendPortalNotification_(
        d.College_Email,
        triggerType,
        'DEPT-CS',
        period,
        'SRCW Project Portal: Monthly Department Progress Summary',
        'Dear ' + d.Display_Name + ',\n\nMonthly consolidated report for B.Sc. Computer Science is ready on your Dean Dashboard.',
        false
      ));
    });
  } else if (triggerType === 'PRE_REVIEW_REMINDER') {
    students.forEach(function (s) {
      results.push(sendPortalNotification_(
        s.College_Email,
        triggerType,
        s.Student_ID,
        period,
        'SRCW Project Portal: Review & PDF Preparation Reminder',
        'Dear ' + s.Student_Name + ',\n\nUpdate your project portal records and generate/print your Review PDF before the upcoming review.',
        false
      ));
    });
  } else {
    throw new Error('Unsupported triggerType: ' + triggerType);
  }

  logAudit_(actorEmail, 'DISPATCH_NOTIFICATIONS', TABLES.NOTIFICATIONS, triggerType, 'Dispatched ' + triggerType + ' (' + results.length + ' items)');
  return results;
}

// Time-driven trigger entrypoints (installed via Setup.gs)
function runWeeklyStudentReminderTrigger() { dispatchScheduledNotifications_('system-trigger@srcw.ac.in', 'WEEKLY_STUDENT_REMINDER'); }
function runWeeklyGuideSummaryTrigger() { dispatchScheduledNotifications_('system-trigger@srcw.ac.in', 'WEEKLY_GUIDE_SUMMARY'); }
function runFortnightlyHodSummaryTrigger() { dispatchScheduledNotifications_('system-trigger@srcw.ac.in', 'FORTNIGHTLY_HOD_SUMMARY'); }
function runMonthlyDeanSummaryTrigger() { dispatchScheduledNotifications_('system-trigger@srcw.ac.in', 'MONTHLY_DEAN_SUMMARY'); }
