/**
 * One-Click Production Provisioner (Sheets + Controlled Drive Folders + A4 Docs Template + Synthetic Seed + Triggers)
 * Run initializeProductionPortal() ONCE from the Apps Script Editor under an authorised @srcw.ac.in owner account.
 */

function initializeProductionPortal() {
  var ss = getSpreadsheet_();
  var props = PropertiesService.getScriptProperties();
  props.setProperty('MASTER_SHEET_ID', ss.getId());

  var schema = {};
  schema[TABLES.DEPARTMENTS] = ['Department_ID', 'Department_Name', 'Active_Status'];
  schema[TABLES.USERS] = ['User_ID', 'College_Email', 'Display_Name', 'Role', 'Department_ID', 'Active_Status'];
  schema[TABLES.STUDENTS] = ['Student_ID', 'Register_No', 'Student_Name', 'College_Email', 'Programme', 'Year', 'Section', 'Department_ID', 'Active_Status'];
  schema[TABLES.FACULTY] = ['Faculty_ID', 'Faculty_Name', 'College_Email', 'Designation', 'Department_ID', 'Active_Status'];
  schema[TABLES.ALLOTMENTS] = ['Allotment_ID', 'Student_ID', 'Faculty_ID', 'Allotment_Date', 'Active_Status'];
  schema[TABLES.PROJECTS] = ['Project_ID', 'Student_ID', 'Project_Title', 'Domain', 'Problem_Statement', 'Objectives', 'Existing_System', 'Proposed_Solution', 'Scope', 'Methodology', 'Tech_Stack', 'GitHub_URL', 'Approval_Status', 'Approval_Remarks', 'Demo_Ready', 'Updated_At'];
  schema[TABLES.MILESTONES] = ['Milestone_ID', 'Milestone_Name', 'Description', 'Due_Date', 'Required_Evidence', 'Sequence_No'];
  schema[TABLES.STUDENT_MILESTONES] = ['Student_Milestone_ID', 'Student_ID', 'Milestone_ID', 'Submitted_At', 'Evidence_Reference', 'Status', 'Guide_Decision', 'Guide_Remarks', 'Reviewed_By', 'Reviewed_At'];
  schema[TABLES.PROGRESS] = ['Update_ID', 'Student_ID', 'Week_No', 'Reporting_Date', 'Stage', 'Work_Completed', 'Modules_Completed', 'Challenges', 'Resolution', 'Next_Plan', 'GitHub_URL', 'Evidence_Reference', 'AI_Tools_Used', 'Student_Declaration', 'Student_Reported_Pct', 'Guide_Verified_Pct', 'Verified_By', 'Verified_At', 'Submitted_At'];
  schema[TABLES.REVIEWS] = ['Review_ID', 'Student_ID', 'Review_No', 'Review_Date', 'Status', 'Guide_Remarks', 'Strengths', 'Corrections', 'Next_Action', 'Next_Review_Date', 'Verified_Pct', 'Demo_Ready_Confirmed', 'Reviewed_By', 'Reviewed_At'];
  schema[TABLES.DOCUMENTS] = ['Document_ID', 'Student_ID', 'Document_Type', 'Drive_File_ID', 'File_Name', 'File_Size_Bytes', 'Mime_Type', 'External_URL', 'Version_No', 'Submitted_At', 'Visibility'];
  schema[TABLES.PRESENTATIONS] = ['Presentation_ID', 'Student_ID', 'Canva_URL', 'PPT_Drive_File_ID', 'Demo_URL', 'Video_URL', 'Version_No', 'Updated_At'];
  schema[TABLES.NOTIFICATIONS] = ['Notification_ID', 'Recipient_Email', 'Type', 'Related_Record_ID', 'Period_Key', 'Subject', 'Body', 'Sent_At', 'Delivery_Status', 'Error_Details'];
  schema[TABLES.AUDIT] = ['Audit_ID', 'Actor_Email', 'Action', 'Entity_Type', 'Entity_ID', 'Timestamp', 'Summary'];
  schema[TABLES.REPORTS] = ['Report_ID', 'Student_ID', 'Review_No', 'Generated_At', 'Generated_By', 'Drive_File_ID', 'File_Name', 'Snapshot_JSON'];
  schema[TABLES.CALENDAR] = ['Calendar_ID', 'Week_No', 'Review_Date', 'Review_Type', 'Review_Focus', 'Target_Pct', 'Expected_Evidence', 'Participants'];
  schema[TABLES.SETTINGS] = ['Setting_Key', 'Setting_Value', 'Updated_By', 'Updated_At'];

  Object.keys(schema).forEach(function (name) {
    var sheet = ss.getSheetByName(name);
    if (!sheet) {
      sheet = ss.insertSheet(name);
    }
    if (sheet.getLastRow() === 0) {
      sheet.appendRow(schema[name]);
      sheet.getRange(1, 1, 1, schema[name].length).setFontWeight('bold').setBackground('#173f5f').setFontColor('#ffffff');
      sheet.setFrozenRows(1);
    }
  });

  // Provision private Drive folders
  var rootFolder = getOrCreatePrivateFolder_(DriveApp.getRootFolder(), 'SRCW_Project_Portal_Private');
  var uploadsFolder = getOrCreatePrivateFolder_(rootFolder, 'Student_Uploads');
  var pdfsFolder = getOrCreatePrivateFolder_(rootFolder, 'Review_PDF_Snapshots');
  props.setProperty('DRIVE_UPLOADS_FOLDER_ID', uploadsFolder.getId());
  props.setProperty('DRIVE_PDFS_FOLDER_ID', pdfsFolder.getId());

  // Provision A4 Google Docs Review Template
  if (!props.getProperty('PDF_TEMPLATE_DOC_ID')) {
    var doc = DocumentApp.create('SRCW_Project_Review_A4_Template');
    var body = doc.getBody();
    body.setPageWidth(595.28);
    body.setPageHeight(841.89);
    body.appendParagraph('SRI RAMAKRISHNA COLLEGE OF ARTS & SCIENCE FOR WOMEN (SRCW)').setHeading(DocumentApp.ParagraphHeading.HEADING1);
    body.appendParagraph('Department of B.Sc. Computer Science | Final-Year Project Review Report ({{ACADEMIC_YEAR}})').setHeading(DocumentApp.ParagraphHeading.HEADING2);
    body.appendParagraph('Report ID: {{REPORT_ID}} | Review #{{REVIEW_NO}} | Review Date: {{REVIEW_DATE}} | Generated: {{GENERATED_AT}}');
    body.appendParagraph('1. STUDENT DETAILS').setHeading(DocumentApp.ParagraphHeading.HEADING3);
    body.appendParagraph('Name: {{STUDENT_NAME}} | Register No: {{REGISTER_NO}} | Email: {{COLLEGE_EMAIL}}\nGuide: {{GUIDE_NAME}}');
    body.appendParagraph('2. PROJECT DETAILS').setHeading(DocumentApp.ParagraphHeading.HEADING3);
    body.appendParagraph('Project ID: {{PROJECT_ID}} | Title: {{PROJECT_TITLE}} | Domain: {{DOMAIN}}\nObjectives: {{OBJECTIVES}}');
    body.appendParagraph('3. PREVIOUS REVIEW & PENDING ACTIONS').setHeading(DocumentApp.ParagraphHeading.HEADING3);
    body.appendParagraph('{{PREV_REVIEW}}');
    body.appendParagraph('4. CURRENT PROGRESS & MILESTONES').setHeading(DocumentApp.ParagraphHeading.HEADING3);
    body.appendParagraph('{{PROGRESS_SUMMARY}}\nWork Completed: {{WORK_COMPLETED}}\n{{CHALLENGES_NEXT}}');
    body.appendParagraph('5. TECHNICAL EVIDENCE').setHeading(DocumentApp.ParagraphHeading.HEADING3);
    body.appendParagraph('{{EVIDENCE_LINKS}}');
    body.appendParagraph('6. GUIDE EVALUATION').setHeading(DocumentApp.ParagraphHeading.HEADING3);
    body.appendParagraph('{{GUIDE_EVALUATION}}');
    body.appendParagraph('7. SIGNATURES').setHeading(DocumentApp.ParagraphHeading.HEADING3);
    body.appendParagraph('Student Signature: _______________________   Guide Signature: _______________________   HoD Sign-Off: _______________________');
    doc.saveAndClose();
    var docFile = DriveApp.getFileById(doc.getId());
    docFile.moveTo(rootFolder);
    docFile.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
    props.setProperty('PDF_TEMPLATE_DOC_ID', doc.getId());
  }

  seedSyntheticDataIfEmpty_();
  logAudit_(Session.getEffectiveUser().getEmail(), 'PORTAL_INITIALIZED', 'SYSTEM', ss.getId(), 'Initialized 17 sheets, private Drive folders, and A4 PDF template.');
}

function getOrCreatePrivateFolder_(parent, name) {
  var it = parent.getFoldersByName(name);
  var folder = it.hasNext() ? it.next() : parent.createFolder(name);
  folder.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
  return folder;
}

function seedSyntheticDataIfEmpty_() {
  if (getTableRows_(TABLES.DEPARTMENTS).length > 0) return;
  var now = nowIso_();
  appendTableRow_(TABLES.DEPARTMENTS, { Department_ID: 'DEPT-CS', Department_Name: 'Department of B.Sc. Computer Science', Active_Status: 'ACTIVE' });
  appendTableRow_(TABLES.DEPARTMENTS, { Department_ID: 'DEPT-ALL', Department_Name: 'Institution / Administration', Active_Status: 'ACTIVE' });

  [
    ['USR-001', 'student.cs01@srcw.ac.in', 'Aarthi S (Sample)', 'Student', 'DEPT-CS', 'ACTIVE'],
    ['USR-002', 'guide.anitha@srcw.ac.in', 'Dr. Anitha K (Sample)', 'Faculty Guide', 'DEPT-CS', 'ACTIVE'],
    ['USR-003', 'hod.cs@srcw.ac.in', 'Dr. Meenakshi T (Sample HoD)', 'HoD', 'DEPT-CS', 'ACTIVE'],
    ['USR-004', 'dean@srcw.ac.in', 'Dr. Lakshmi N (Sample Dean)', 'Dean', 'DEPT-ALL', 'ACTIVE'],
    ['USR-005', 'admin@srcw.ac.in', 'Portal Administrator (Sample)', 'Administrator', 'DEPT-ALL', 'ACTIVE']
  ].forEach(function (u) {
    appendTableRow_(TABLES.USERS, { User_ID: u[0], College_Email: u[1], Display_Name: u[2], Role: u[3], Department_ID: u[4], Active_Status: u[5] });
  });

  appendTableRow_(TABLES.STUDENTS, { Student_ID: 'STU-001', Register_No: '24BCS001', Student_Name: 'Aarthi S (Sample)', College_Email: 'student.cs01@srcw.ac.in', Programme: 'B.Sc. Computer Science', Year: 'III Year (Sem VI)', Section: 'A', Department_ID: 'DEPT-CS', Active_Status: 'ACTIVE' });
  appendTableRow_(TABLES.FACULTY, { Faculty_ID: 'FAC-001', Faculty_Name: 'Dr. Anitha K (Sample)', College_Email: 'guide.anitha@srcw.ac.in', Designation: 'Assistant Professor', Department_ID: 'DEPT-CS', Active_Status: 'ACTIVE' });
  appendTableRow_(TABLES.ALLOTMENTS, { Allotment_ID: 'ALL-001', Student_ID: 'STU-001', Faculty_ID: 'FAC-001', Allotment_Date: '2026-12-01', Active_Status: 'ACTIVE' });

  [
    ['MS-01', 'Topic, Domain & Guide Discussion', 'Project title, domain and guide discussion.', '2026-12-12', 'Title & domain confirmation note', 1],
    ['MS-02', 'Initial Literature Survey', 'Initial literature survey and existing-system study.', '2026-12-19', 'Literature summary PDF', 2],
    ['MS-03', 'Proposal Approval', 'Problem statement, objectives and proposal approval.', '2026-12-24', 'Approved proposal form', 3],
    ['MS-04', 'Literature Survey Completion', 'Literature survey completion.', '2027-01-19', 'Complete literature chapter', 4],
    ['MS-05', 'Requirement Analysis / SRS', 'Requirement analysis / SRS.', '2027-01-23', 'Signed SRS document', 5],
    ['MS-06', 'System Design & Initial Repo', 'System design, prototype and initial GitHub repository.', '2027-01-30', 'Diagrams + GitHub URL', 6],
    ['MS-07', 'Development Phase I', 'Development Phase I - core modules.', '2027-02-07', 'Commits + module screenshots', 7],
    ['MS-08', 'Integrated Working Application', 'Integrated working application.', '2027-02-14', 'Working build + demo', 8],
    ['MS-09', 'Testing & Debugging Report', 'Testing and debugging report.', '2027-02-20', 'Test & defect report', 9],
    ['MS-10', 'Final Internal Review & Docs', 'Final internal review and documentation completion.', '2027-02-26', 'Draft final report', 10],
    ['MS-11', 'Final Code, Report & PPT Ready', 'Final source code, report and presentation ready.', '2027-02-28', 'Final repo + PDF + PPTX', 11],
    ['MS-12', 'Final Project Demonstration', 'Final project demonstration.', '2027-03-01', 'Printed Review PDF + live demo', 12]
  ].forEach(function (m) {
    appendTableRow_(TABLES.MILESTONES, { Milestone_ID: m[0], Milestone_Name: m[1], Description: m[2], Due_Date: m[3], Required_Evidence: m[4], Sequence_No: m[5] });
  });

  [
    ['CAL-01', 1, '2026-12-05', 'Weekly', 'Topic finalisation, literature survey, problem statement and proposal', 5, 'Topic/domain confirmed', 'Student + Guide'],
    ['CAL-03', 3, '2026-12-19', 'Monthly Formal (Review 1)', 'Proposal, problem statement, objectives, literature survey plan', 15, 'Proposal approved', 'Student + Guide'],
    ['CAL-08', 8, '2027-01-23', 'Monthly Formal (Review 2)', 'SRS, system design, database, UI prototype and initial repository', 45, 'SRS + UI prototype', 'Student + Guide'],
    ['CAL-12', 12, '2027-02-20', 'Monthly Formal (Review 3)', 'Working application, testing evidence, report and presentation readiness', 92, 'Testing + report near completion', 'Student + Guide'],
    ['CAL-13', 13, '2027-02-27', 'Weekly', 'Final corrections, report, PPT and demo readiness', 100, 'All deliverables ready', 'Student + Guide']
  ].forEach(function (c) {
    appendTableRow_(TABLES.CALENDAR, { Calendar_ID: c[0], Week_No: c[1], Review_Date: c[2], Review_Type: c[3], Review_Focus: c[4], Target_Pct: c[5], Expected_Evidence: c[6], Participants: c[7] });
  });

  [
    ['academic_year', '2026-2027'],
    ['semester', 'Sixth Semester'],
    ['feature_freeze_date', '2027-02-20'],
    ['completion_deadline', '2027-02-28'],
    ['final_demo_date', '2027-03-01'],
    ['on_track_min_variance', '-5'],
    ['attention_min_variance', '-15'],
    ['max_upload_mb', '10'],
    ['evaluation_date_override', '']
  ].forEach(function (kv) {
    appendTableRow_(TABLES.SETTINGS, { Setting_Key: kv[0], Setting_Value: kv[1], Updated_By: 'system@srcw.ac.in', Updated_At: now });
  });
}

function installNotificationTriggers() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('runWeeklyStudentReminderTrigger').timeBased().onWeekDay(ScriptApp.WeekDay.THURSDAY).atHour(9).create();
  ScriptApp.newTrigger('runWeeklyGuideSummaryTrigger').timeBased().onWeekDay(ScriptApp.WeekDay.SATURDAY).atHour(18).create();
  ScriptApp.newTrigger('runFortnightlyHodSummaryTrigger').timeBased().everyDays(14).atHour(9).create();
  ScriptApp.newTrigger('runMonthlyDeanSummaryTrigger').timeBased().onMonthDay(1).atHour(9).create();
}
