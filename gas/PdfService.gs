/**
 * Immutable A4 Review PDF Snapshot Generator using Google Docs Template (Section 9, PDF-01..02)
 */

function generateReviewPdfSnapshot_(user, studentId, reviewNo) {
  requireRoles_(user, ['Student', 'Faculty Guide', 'HoD', 'Administrator']);
  assertStudentAccess_(user, studentId, true);

  var props = PropertiesService.getScriptProperties();
  var templateId = props.getProperty('PDF_TEMPLATE_DOC_ID');
  var pdfFolderId = props.getProperty('DRIVE_PDFS_FOLDER_ID');
  if (!templateId || !pdfFolderId) {
    throw new Error('SETUP_REQUIRED: Run initializeProductionPortal() to provision Docs template and PDF folder.');
  }

  var dossier = buildStudentDossier_(studentId);
  var settings = getSettingsMap_();
  var now = nowIso_();
  var reportId = makePortalId_('RPT');
  var latestRev = dossier.reviews[0] || {};
  var prevRev = dossier.reviews[1] || null;
  var latestUpd = dossier.progress_updates[0] || {};
  var resolvedReviewNo = Number(reviewNo || latestRev.Review_No || 1);

  var snapshot = {
    header: {
      institution: 'Sri Ramakrishna College of Arts & Science for Women (SRCW)',
      department: 'Department of B.Sc. Computer Science',
      academic_year: settings.academic_year || '2026-2027',
      semester: settings.semester || 'Sixth Semester',
      completion_deadline: settings.completion_deadline || '2027-02-28',
      final_demo_date: settings.final_demo_date || '2027-03-01'
    },
    student: dossier.student,
    project: dossier.project || {},
    review_details: {
      Report_ID: reportId,
      Review_No: resolvedReviewNo,
      Review_Date: latestRev.Review_Date || now.slice(0, 10),
      Generated_At: now,
      Generated_By: user.College_Email
    },
    previous_review: prevRev,
    current_progress: dossier.progress_summary,
    latest_update: latestUpd,
    technical_evidence: {
      github_url: (dossier.project && dossier.project.GitHub_URL) || latestUpd.GitHub_URL || '-',
      canva_url: (dossier.presentation && dossier.presentation.Canva_URL) || '-',
      demo_url: (dossier.presentation && dossier.presentation.Demo_URL) || '-',
      documents: dossier.documents
    },
    guide_evaluation: latestRev
  };

  var docCopy = DriveApp.getFileById(templateId).makeCopy(reportId + '_TEMP', DriveApp.getFolderById(pdfFolderId));
  var doc = DocumentApp.openById(docCopy.getId());
  var body = doc.getBody();

  var docsListText = dossier.documents.length
    ? dossier.documents.map(function (d) { return '- [' + d.Document_Type + '] ' + d.File_Name + ' (v' + d.Version_No + ')'; }).join('\n')
    : 'No uploaded documents recorded.';

  var replacements = {
    '{{ACADEMIC_YEAR}}': snapshot.header.academic_year + ' (' + snapshot.header.semester + ')',
    '{{REPORT_ID}}': reportId,
    '{{REVIEW_NO}}': String(resolvedReviewNo),
    '{{REVIEW_DATE}}': snapshot.review_details.Review_Date,
    '{{GENERATED_AT}}': now,
    '{{STUDENT_NAME}}': dossier.student.Student_Name || '-',
    '{{REGISTER_NO}}': dossier.student.Register_No || '-',
    '{{COLLEGE_EMAIL}}': dossier.student.College_Email || '-',
    '{{GUIDE_NAME}}': (dossier.student.Guide_Name || 'Unassigned') + ' (' + (dossier.student.Guide_Email || '-') + ')',
    '{{PROJECT_ID}}': snapshot.project.Project_ID || 'Not Registered',
    '{{PROJECT_TITLE}}': snapshot.project.Project_Title || 'Not Registered',
    '{{DOMAIN}}': snapshot.project.Domain || '-',
    '{{OBJECTIVES}}': snapshot.project.Objectives || '-',
    '{{PREV_REVIEW}}': prevRev
      ? ('Review #' + prevRev.Review_No + ' (' + prevRev.Status + '): ' + prevRev.Guide_Remarks + ' | Action: ' + (prevRev.Next_Action || prevRev.Corrections || '-'))
      : 'No earlier formal review recorded.',
    '{{PROGRESS_SUMMARY}}':
      'Target: ' + snapshot.current_progress.target_pct + '% | Reported: ' + snapshot.current_progress.reported_pct +
      '% | Guide Verified: ' + snapshot.current_progress.verified_pct + '% (' + snapshot.current_progress.tracking_status + ')' +
      ' | Milestones Approved: ' + snapshot.current_progress.milestones_approved + '/' + snapshot.current_progress.milestones_total,
    '{{WORK_COMPLETED}}': latestUpd.Work_Completed || 'No weekly update submitted yet.',
    '{{CHALLENGES_NEXT}}': 'Challenges: ' + (latestUpd.Challenges || '-') + '\nNext Plan: ' + (latestUpd.Next_Plan || '-'),
    '{{EVIDENCE_LINKS}}': 'GitHub: ' + snapshot.technical_evidence.github_url + '\nCanva: ' + snapshot.technical_evidence.canva_url + '\nDocuments:\n' + docsListText,
    '{{GUIDE_EVALUATION}}':
      'Decision: ' + (latestRev.Status || 'Pending') +
      '\nRemarks: ' + (latestRev.Guide_Remarks || 'Awaiting guide evaluation') +
      '\nCorrections: ' + (latestRev.Corrections || '-') +
      '\nNext Action: ' + (latestRev.Next_Action || '-') +
      '\nNext Review Date: ' + (latestRev.Next_Review_Date || '-')
  };

  Object.keys(replacements).forEach(function (tag) {
    body.replaceText(tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), String(replacements[tag] || '-'));
  });
  doc.saveAndClose();

  var pdfBlob = docCopy.getAs('application/pdf');
  var fileName = reportId + '_' + dossier.student.Register_No + '_Review' + resolvedReviewNo + '.pdf';
  pdfBlob.setName(fileName);
  var pdfFile = DriveApp.getFolderById(pdfFolderId).createFile(pdfBlob);
  pdfFile.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
  docCopy.setTrashed(true);

  appendTableRow_(TABLES.REPORTS, {
    Report_ID: reportId,
    Student_ID: studentId,
    Review_No: resolvedReviewNo,
    Generated_At: now,
    Generated_By: user.College_Email,
    Drive_File_ID: pdfFile.getId(),
    File_Name: fileName,
    Snapshot_JSON: JSON.stringify(snapshot)
  });

  logAudit_(user.College_Email, 'GENERATE_REVIEW_PDF', TABLES.REPORTS, reportId, 'Generated immutable A4 PDF ' + fileName);
  return {
    Report_ID: reportId,
    Student_ID: studentId,
    Review_No: resolvedReviewNo,
    Generated_At: now,
    File_Name: fileName
  };
}

function downloadReviewPdfMediated_(user, reportId) {
  var rpt = getTableRows_(TABLES.REPORTS).find(function (r) { return r.Report_ID === reportId; });
  if (!rpt) throw new Error('REPORT_NOT_FOUND: Report snapshot not found.');
  assertStudentAccess_(user, rpt.Student_ID, false);

  var file = DriveApp.getFileById(rpt.Drive_File_ID);
  var blob = file.getBlob();
  logAudit_(user.College_Email, 'DOWNLOAD_PDF', TABLES.REPORTS, reportId, 'Downloaded immutable PDF ' + reportId);
  return {
    file_name: rpt.File_Name,
    mime_type: 'application/pdf',
    content_base64: Utilities.base64Encode(blob.getBytes())
  };
}
