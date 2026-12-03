/**
 * Controlled Google Drive File Upload & Server-Mediated Download (Section 4.2, FILE-01..03)
 * Never exposes public Drive sharing links; validates extension, size (10 MB default), and safe filenames.
 */

function sanitizeFileName_(name) {
  var base = String(name || 'upload').split(/[\\/]/).pop();
  return base.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^[._]+|[._]+$/g, '') || 'upload';
}

function getFileExtension_(name) {
  var idx = name.lastIndexOf('.');
  return idx === -1 ? '' : name.slice(idx).toLowerCase();
}

function uploadDocumentForStudent_(user, payload) {
  requireRoles_(user, ['Student']);
  var studentId = user.Student_ID;
  var docType = String(payload.Document_Type || '').trim();
  var origName = String(payload.File_Name || '').trim();
  var b64 = String(payload.Content_Base64 || '').trim();
  if (!docType || !origName || !b64) {
    throw new Error('VALIDATION_ERROR: Document_Type, File_Name, and Content_Base64 are required.');
  }

  var ext = getFileExtension_(origName);
  if (PORTAL_CONFIG.ALLOWED_EXTENSIONS.indexOf(ext) === -1) {
    throw new Error('UNSUPPORTED_FILE_TYPE: Extension "' + ext + '" is not permitted.');
  }

  if (b64.indexOf('data:') === 0 && b64.indexOf(',') !== -1) {
    b64 = b64.split(',')[1];
  }
  var decoded = Utilities.base64Decode(b64);
  var settings = getSettingsMap_();
  var maxMb = parseFloat(settings.max_upload_mb || String(PORTAL_CONFIG.DEFAULT_MAX_UPLOAD_MB));
  if (decoded.length > maxMb * 1024 * 1024) {
    throw new Error('FILE_TOO_LARGE: File exceeds ' + maxMb + ' MB limit.');
  }
  if (decoded.length === 0) {
    throw new Error('EMPTY_FILE: Uploaded file is empty.');
  }

  var uploadsFolderId = PropertiesService.getScriptProperties().getProperty('DRIVE_UPLOADS_FOLDER_ID');
  if (!uploadsFolderId) {
    throw new Error('SETUP_REQUIRED: Run initializeProductionPortal() first to create Drive folders.');
  }

  var existingDocs = getTableRows_(TABLES.DOCUMENTS).filter(function (d) {
    return d.Student_ID === studentId && d.Document_Type === docType;
  });
  var nextVer = existingDocs.reduce(function (mx, d) {
    return Math.max(mx, Number(d.Version_No || 0));
  }, 0) + 1;

  var safeOrig = sanitizeFileName_(origName);
  var storedName = studentId + '_' + sanitizeFileName_(docType) + '_v' + nextVer + '_' + safeOrig;
  var blob = Utilities.newBlob(decoded, null, storedName);
  var file = DriveApp.getFolderById(uploadsFolderId).createFile(blob);
  // Keep strictly private (no public sharing)
  file.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);

  var docId = makePortalId_('DOC');
  var now = nowIso_();
  appendTableRow_(TABLES.DOCUMENTS, {
    Document_ID: docId,
    Student_ID: studentId,
    Document_Type: docType,
    Drive_File_ID: file.getId(),
    File_Name: safeOrig,
    File_Size_Bytes: decoded.length,
    Mime_Type: file.getMimeType(),
    External_URL: '',
    Version_No: nextVer,
    Submitted_At: now,
    Visibility: 'PRIVATE_PORTAL'
  });

  if (docType === 'PPT/PPTX') {
    var prevPres = getTableRows_(TABLES.PRESENTATIONS)
      .filter(function (p) { return p.Student_ID === studentId; })
      .sort(function (a, b) { return Number(b.Version_No) - Number(a.Version_No); })[0];
    appendTableRow_(TABLES.PRESENTATIONS, {
      Presentation_ID: makePortalId_('PRS'),
      Student_ID: studentId,
      Canva_URL: prevPres ? prevPres.Canva_URL : '',
      PPT_Drive_File_ID: docId,
      Demo_URL: prevPres ? prevPres.Demo_URL : '',
      Video_URL: prevPres ? prevPres.Video_URL : '',
      Version_No: (prevPres ? Number(prevPres.Version_No) : 0) + 1,
      Updated_At: now
    });
  }

  logAudit_(user.College_Email, 'UPLOAD_DOCUMENT', TABLES.DOCUMENTS, docId, 'Uploaded ' + safeOrig + ' (' + docType + ' v' + nextVer + ').');
  return { document_id: docId, version_no: nextVer, file_name: safeOrig };
}

function downloadDocumentMediated_(user, docId) {
  var doc = getTableRows_(TABLES.DOCUMENTS).find(function (d) { return d.Document_ID === docId; });
  if (!doc) {
    throw new Error('FILE_NOT_FOUND: Document not found.');
  }
  assertStudentAccess_(user, doc.Student_ID, false);

  var file = DriveApp.getFileById(doc.Drive_File_ID);
  var blob = file.getBlob();
  logAudit_(user.College_Email, 'DOWNLOAD_FILE', TABLES.DOCUMENTS, docId, 'Mediated download of ' + doc.File_Name);
  return {
    file_name: doc.File_Name,
    mime_type: blob.getContentType(),
    content_base64: Utilities.base64Encode(blob.getBytes())
  };
}
