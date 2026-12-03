/**
 * Google Apps Script Web App Entrypoint & Server-Side RPC Router
 */

function doGet() {
  var template = HtmlService.createTemplateFromFile('Index');
  return template
    .evaluate()
    .setTitle('SRCW Final-Year Project Monitoring Portal')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}

function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

function apiAuthMe(idToken) {
  return { authenticated: true, user: requireAuthenticatedUser_(idToken) };
}

function apiBootstrap(filters, idToken) {
  var user = requireAuthenticatedUser_(idToken);
  return buildBootstrapPayload_(user, filters);
}

function apiGetStudentDossier(studentId, idToken) {
  var user = requireAuthenticatedUser_(idToken);
  assertStudentAccess_(user, studentId, false);
  return buildStudentDossier_(studentId);
}

function apiSubmitProposal(body, idToken) {
  var user = requireAuthenticatedUser_(idToken);
  assertNotDeanWrite_(user, 'submitProposal');
  return submitStudentProposal_(user, body);
}

function apiSubmitProgress(body, idToken) {
  var user = requireAuthenticatedUser_(idToken);
  assertNotDeanWrite_(user, 'submitProgress');
  return submitStudentProgress_(user, body);
}

function apiSubmitMilestone(body, idToken) {
  var user = requireAuthenticatedUser_(idToken);
  assertNotDeanWrite_(user, 'submitMilestone');
  return submitStudentMilestone_(user, body);
}

function apiUpdatePresentation(body, idToken) {
  var user = requireAuthenticatedUser_(idToken);
  assertNotDeanWrite_(user, 'updatePresentation');
  return updateStudentPresentation_(user, body);
}

function apiUploadDocument(body, idToken) {
  var user = requireAuthenticatedUser_(idToken);
  assertNotDeanWrite_(user, 'uploadDocument');
  return uploadDocumentForStudent_(user, body);
}

function apiDownloadDocument(docId, idToken) {
  var user = requireAuthenticatedUser_(idToken);
  return downloadDocumentMediated_(user, docId);
}

function apiGenerateReviewPdf(body, idToken) {
  var user = requireAuthenticatedUser_(idToken);
  var sid = (body && body.student_id) || user.Student_ID;
  return { report: generateReviewPdfSnapshot_(user, sid, body && body.review_no) };
}

function apiDownloadReviewPdf(reportId, idToken) {
  var user = requireAuthenticatedUser_(idToken);
  return downloadReviewPdfMediated_(user, reportId);
}

function apiProposalDecision(body, idToken) {
  var user = requireAuthenticatedUser_(idToken);
  assertNotDeanWrite_(user, 'proposalDecision');
  return recordProposalDecision_(user, body);
}

function apiMilestoneDecision(body, idToken) {
  var user = requireAuthenticatedUser_(idToken);
  assertNotDeanWrite_(user, 'milestoneDecision');
  return recordMilestoneDecision_(user, body);
}

function apiGuideReview(body, idToken) {
  var user = requireAuthenticatedUser_(idToken);
  assertNotDeanWrite_(user, 'guideReview');
  return recordGuideReview_(user, body);
}

function apiAllotment(body, idToken) {
  var user = requireAuthenticatedUser_(idToken);
  assertNotDeanWrite_(user, 'allotment');
  return assignGuideAllotment_(user, body);
}

function apiMilestoneUpdate(body, idToken) {
  var user = requireAuthenticatedUser_(idToken);
  assertNotDeanWrite_(user, 'milestoneUpdate');
  return updateMilestoneDate_(user, body);
}

function apiUpdateSettings(body, idToken) {
  var user = requireAuthenticatedUser_(idToken);
  assertNotDeanWrite_(user, 'updateSettings');
  return updateSystemSettings_(user, body);
}

function apiAdminUser(body, idToken) {
  var user = requireAuthenticatedUser_(idToken);
  assertNotDeanWrite_(user, 'adminUser');
  return saveAdminUser_(user, body);
}

function apiDispatchNotifications(body, idToken) {
  var user = requireAuthenticatedUser_(idToken);
  assertNotDeanWrite_(user, 'dispatchNotifications');
  requireRoles_(user, ['HoD', 'Administrator']);
  return { dispatched: dispatchScheduledNotifications_(user.College_Email, body.trigger_type, body.period_key) };
}

function apiResendNotification(body, idToken) {
  var user = requireAuthenticatedUser_(idToken);
  assertNotDeanWrite_(user, 'resendNotification');
  requireRoles_(user, ['HoD', 'Administrator']);
  var row = getTableRows_(TABLES.NOTIFICATIONS).find(function (n) { return n.Notification_ID === body.notification_id; });
  if (!row) throw new Error('NOTIF_NOT_FOUND: Notification not found.');
  var res = sendPortalNotification_(row.Recipient_Email, row.Type, row.Related_Record_ID, row.Period_Key, row.Subject, row.Body, true);
  logAudit_(user.College_Email, 'RESEND_NOTIFICATION', TABLES.NOTIFICATIONS, row.Notification_ID, 'Manual resend.');
  return { resent: res };
}

function apiExportCsv(idToken) {
  var user = requireAuthenticatedUser_(idToken);
  return exportProgressCsv_(user);
}

function apiExportBackup(idToken) {
  var user = requireAuthenticatedUser_(idToken);
  requireRoles_(user, ['Administrator', 'HoD']);
  var backup = { exported_at: nowIso_(), exported_by: user.College_Email, tables: {} };
  Object.keys(TABLES).forEach(function (k) {
    backup.tables[TABLES[k]] = getTableRows_(TABLES[k]);
  });
  logAudit_(user.College_Email, 'BACKUP_EXPORT', 'SYSTEM', 'ALL_TABLES', 'Exported JSON backup.');
  return { file_name: 'srcw_portal_backup.json', content: JSON.stringify(backup, null, 2) };
}
