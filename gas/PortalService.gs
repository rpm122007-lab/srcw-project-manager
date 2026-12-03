/**
 * Core Business Logic & Role-Scoped Endpoints for Google Apps Script (Sections 6, 7, 8, 9, 24)
 */

function getTargetPctForDate_(settings) {
  var evalDate = String(settings.evaluation_date_override || '').trim() || nowIso_().slice(0, 10);
  var target = 0;
  PORTAL_CONFIG.TARGET_CHECKPOINTS.forEach(function (cp) {
    if (evalDate >= cp.date) {
      target = cp.pct;
    }
  });
  return { target_pct: target, evaluation_date: evalDate };
}

function computeStudentProgressSummary_(studentId, settings, allUpdates, allReviews, allStudentMilestones, milestonesTotal) {
  var cfg = settings || getSettingsMap_();
  var targetInfo = getTargetPctForDate_(cfg);
  var onTrackMin = parseFloat(cfg.on_track_min_variance || '-5');
  var attentionMin = parseFloat(cfg.attention_min_variance || '-15');

  var updates = (allUpdates || getTableRows_(TABLES.PROGRESS))
    .filter(function (u) { return u.Student_ID === studentId; })
    .sort(function (a, b) {
      return (Number(b.Week_No) - Number(a.Week_No)) || String(b.Submitted_At).localeCompare(String(a.Submitted_At));
    });

  var reviews = (allReviews || getTableRows_(TABLES.REVIEWS))
    .filter(function (r) { return r.Student_ID === studentId; })
    .sort(function (a, b) {
      return (Number(b.Review_No) - Number(a.Review_No)) || String(b.Reviewed_At).localeCompare(String(a.Reviewed_At));
    });

  var latestUpd = updates[0] || null;
  var latestRev = reviews[0] || null;

  var reportedPct = latestUpd ? Number(latestUpd.Student_Reported_Pct || 0) : 0;
  var verifiedPct = 0;
  if (latestUpd && latestUpd.Guide_Verified_Pct !== '' && latestUpd.Guide_Verified_Pct !== null && latestUpd.Guide_Verified_Pct !== undefined) {
    verifiedPct = Number(latestUpd.Guide_Verified_Pct);
  }
  if (latestRev && latestRev.Verified_Pct !== '' && latestRev.Verified_Pct !== null && latestRev.Verified_Pct !== undefined) {
    verifiedPct = Math.max(verifiedPct, Number(latestRev.Verified_Pct));
  }

  var variance = Math.round((verifiedPct - targetInfo.target_pct) * 100) / 100;
  var trackingStatus = 'Critical';
  var statusColor = 'red';
  if (variance >= onTrackMin) {
    trackingStatus = 'On Track';
    statusColor = 'green';
  } else if (variance >= attentionMin) {
    trackingStatus = 'Attention';
    statusColor = 'amber';
  }

  var sms = (allStudentMilestones || getTableRows_(TABLES.STUDENT_MILESTONES)).filter(function (m) {
    return m.Student_ID === studentId && m.Status === 'Approved';
  });
  var totalMs = milestonesTotal !== undefined ? milestonesTotal : getTableRows_(TABLES.MILESTONES).length;

  return {
    evaluation_date: targetInfo.evaluation_date,
    target_pct: targetInfo.target_pct,
    reported_pct: reportedPct,
    verified_pct: verifiedPct,
    variance: variance,
    tracking_status: trackingStatus,
    status_color: statusColor,
    milestones_approved: sms.length,
    milestones_total: totalMs,
    latest_week: latestUpd ? Number(latestUpd.Week_No) : 0,
    latest_update_at: latestUpd ? latestUpd.Submitted_At : ''
  };
}

function buildStudentDossier_(studentId) {
  var students = getTableRows_(TABLES.STUDENTS);
  var stu = students.find(function (s) { return s.Student_ID === studentId; });
  if (!stu) throw new Error('Student not found: ' + studentId);

  var allotment = getTableRows_(TABLES.ALLOTMENTS).find(function (a) {
    return a.Student_ID === studentId && String(a.Active_Status).toUpperCase() === 'ACTIVE';
  });
  var faculty = allotment ? getTableRows_(TABLES.FACULTY).find(function (f) { return f.Faculty_ID === allotment.Faculty_ID; }) : null;

  var studentCopy = Object.assign({}, stu, {
    Faculty_ID: allotment ? allotment.Faculty_ID : '',
    Allotment_Date: allotment ? allotment.Allotment_Date : '',
    Guide_Name: faculty ? faculty.Faculty_Name : '',
    Guide_Email: faculty ? faculty.College_Email : '',
    Guide_Designation: faculty ? faculty.Designation : ''
  });

  var project = getTableRows_(TABLES.PROJECTS).find(function (p) { return p.Student_ID === studentId; }) || null;
  if (project) {
    project.Demo_Ready = (project.Demo_Ready === true || project.Demo_Ready === 1 || String(project.Demo_Ready).toUpperCase() === 'TRUE' || String(project.Demo_Ready) === '1');
  }

  var masterMilestones = getTableRows_(TABLES.MILESTONES).sort(function (a, b) { return Number(a.Sequence_No) - Number(b.Sequence_No); });
  var stuMilestones = getTableRows_(TABLES.STUDENT_MILESTONES).filter(function (sm) { return sm.Student_ID === studentId; });
  var milestones = masterMilestones.map(function (m) {
    var sm = stuMilestones.find(function (x) { return x.Milestone_ID === m.Milestone_ID; }) || {};
    return Object.assign({}, m, {
      Student_Milestone_ID: sm.Student_Milestone_ID || '',
      Submitted_At: sm.Submitted_At || '',
      Evidence_Reference: sm.Evidence_Reference || '',
      Status: sm.Status || 'Pending',
      Guide_Decision: sm.Guide_Decision || '',
      Guide_Remarks: sm.Guide_Remarks || '',
      Reviewed_By: sm.Reviewed_By || '',
      Reviewed_At: sm.Reviewed_At || ''
    });
  });

  var updates = getTableRows_(TABLES.PROGRESS)
    .filter(function (u) { return u.Student_ID === studentId; })
    .sort(function (a, b) { return Number(b.Week_No) - Number(a.Week_No); });

  var reviews = getTableRows_(TABLES.REVIEWS)
    .filter(function (r) { return r.Student_ID === studentId; })
    .sort(function (a, b) { return Number(b.Review_No) - Number(a.Review_No); });

  var documents = getTableRows_(TABLES.DOCUMENTS)
    .filter(function (d) { return d.Student_ID === studentId; })
    .sort(function (a, b) { return String(b.Submitted_At).localeCompare(String(a.Submitted_At)); });

  var presentations = getTableRows_(TABLES.PRESENTATIONS)
    .filter(function (p) { return p.Student_ID === studentId; })
    .sort(function (a, b) { return Number(b.Version_No) - Number(a.Version_No); });

  var reports = getTableRows_(TABLES.REPORTS)
    .filter(function (r) { return r.Student_ID === studentId; })
    .sort(function (a, b) { return String(b.Generated_At).localeCompare(String(a.Generated_At)); })
    .map(function (r) {
      return {
        Report_ID: r.Report_ID,
        Student_ID: r.Student_ID,
        Review_No: r.Review_No,
        Generated_At: r.Generated_At,
        Generated_By: r.Generated_By,
        File_Name: r.File_Name
      };
    });

  var notifications = getTableRows_(TABLES.NOTIFICATIONS)
    .filter(function (n) {
      return String(n.Recipient_Email).toLowerCase() === String(stu.College_Email).toLowerCase() ||
        n.Related_Record_ID === studentId;
    })
    .sort(function (a, b) { return String(b.Sent_At).localeCompare(String(a.Sent_At)); })
    .slice(0, 20);

  var summary = computeStudentProgressSummary_(studentId, null, updates, reviews, stuMilestones, masterMilestones.length);

  return {
    student: studentCopy,
    project: project,
    milestones: milestones,
    progress_updates: updates,
    reviews: reviews,
    documents: documents,
    presentation: presentations[0] || null,
    presentation_history: presentations,
    generated_reports: reports,
    notifications: notifications,
    progress_summary: summary
  };
}

function buildBootstrapPayload_(user, filters) {
  var settings = getSettingsMap_();
  var targetInfo = getTargetPctForDate_(settings);
  var calendar = getTableRows_(TABLES.CALENDAR).sort(function (a, b) { return Number(a.Week_No) - Number(b.Week_No); });
  var milestones = getTableRows_(TABLES.MILESTONES).sort(function (a, b) { return Number(a.Sequence_No) - Number(b.Sequence_No); });

  var payload = {
    user: user,
    settings: settings,
    evaluation_date: targetInfo.evaluation_date,
    current_target_pct: targetInfo.target_pct,
    target_checkpoints: PORTAL_CONFIG.TARGET_CHECKPOINTS.map(function (c) {
      return { date: c.date, target_pct: c.pct, evidence: c.evidence };
    }),
    review_calendar: calendar,
    milestones: milestones
  };

  if (user.Role === 'Student') {
    payload.dossier = buildStudentDossier_(user.Student_ID);
    return payload;
  }

  var allStudents = getTableRows_(TABLES.STUDENTS).filter(function (s) { return s.Active_Status === 'ACTIVE'; });
  var allotments = getTableRows_(TABLES.ALLOTMENTS).filter(function (a) { return String(a.Active_Status).toUpperCase() === 'ACTIVE'; });
  var faculty = getTableRows_(TABLES.FACULTY).filter(function (f) { return f.Active_Status === 'ACTIVE'; });
  var projects = getTableRows_(TABLES.PROJECTS);
  var allUpdates = getTableRows_(TABLES.PROGRESS);
  var allReviews = getTableRows_(TABLES.REVIEWS);
  var allSms = getTableRows_(TABLES.STUDENT_MILESTONES);

  var scopedStudents = allStudents.filter(function (s) {
    if (user.Role === 'Faculty Guide') {
      return allotments.some(function (a) { return a.Student_ID === s.Student_ID && a.Faculty_ID === user.Faculty_ID; });
    }
    if (user.Role === 'HoD') {
      return s.Department_ID === user.Department_ID;
    }
    return true;
  });

  var rows = scopedStudents.map(function (s) {
    var allot = allotments.find(function (a) { return a.Student_ID === s.Student_ID; });
    var guide = allot ? faculty.find(function (f) { return f.Faculty_ID === allot.Faculty_ID; }) : null;
    var prj = projects.find(function (p) { return p.Student_ID === s.Student_ID; });
    var stuRevs = allReviews.filter(function (r) { return r.Student_ID === s.Student_ID; }).sort(function (a, b) { return Number(b.Review_No) - Number(a.Review_No); });
    var prog = computeStudentProgressSummary_(s.Student_ID, settings, allUpdates, allReviews, allSms, milestones.length);

    return Object.assign({}, s, prog, {
      Faculty_ID: guide ? guide.Faculty_ID : '',
      Guide_Name: guide ? guide.Faculty_Name : '',
      Guide_Email: guide ? guide.College_Email : '',
      Project_ID: prj ? prj.Project_ID : '',
      Project_Title: prj ? prj.Project_Title : '',
      Domain: prj ? prj.Domain : '',
      Approval_Status: prj ? prj.Approval_Status : '',
      Demo_Ready: prj ? (prj.Demo_Ready === true || prj.Demo_Ready === 1 || String(prj.Demo_Ready) === '1' || String(prj.Demo_Ready).toUpperCase() === 'TRUE') : false,
      GitHub_URL: prj ? prj.GitHub_URL : '',
      Latest_Review_Status: stuRevs[0] ? stuRevs[0].Status : '',
      Review_Count: stuRevs.length
    });
  });

  var fObj = filters || {};
  var filtered = rows.filter(function (r) {
    if (fObj.guide_id && r.Faculty_ID !== fObj.guide_id) return false;
    if (fObj.status && r.tracking_status !== fObj.status && r.Approval_Status !== fObj.status) return false;
    if (fObj.missing_update === '1' && r.latest_week > 0) return false;
    if (fObj.q) {
      var hay = (r.Register_No + ' ' + r.Student_Name + ' ' + r.Project_Title + ' ' + r.Guide_Name).toLowerCase();
      if (hay.indexOf(String(fObj.q).toLowerCase()) === -1) return false;
    }
    return true;
  });

  var registeredProjects = rows.filter(function (r) { return !!r.Project_ID; }).length;
  var approvedProposals = rows.filter(function (r) { return r.Approval_Status === 'Approved'; }).length;

  payload.students = filtered;
  payload.guides = faculty;
  payload.guide_summaries = faculty
    .filter(function (g) { return user.Role !== 'Faculty Guide' || g.Faculty_ID === user.Faculty_ID; })
    .map(function (g) {
      var gs = rows.filter(function (r) { return r.Faculty_ID === g.Faculty_ID; });
      var avgV = gs.length ? Math.round((gs.reduce(function (acc, x) { return acc + x.verified_pct; }, 0) / gs.length) * 10) / 10 : 0;
      return {
        Faculty_ID: g.Faculty_ID,
        Faculty_Name: g.Faculty_Name,
        College_Email: g.College_Email,
        Designation: g.Designation,
        Student_Count: gs.length,
        Reviews_Completed: gs.filter(function (x) { return x.Review_Count > 0; }).length,
        Avg_Verified_Pct: avgV,
        Delayed_Count: gs.filter(function (x) { return x.tracking_status !== 'On Track'; }).length
      };
    });

  payload.kpis = {
    total_students: rows.length,
    registered_projects: registeredProjects,
    proposals_approved: approvedProposals,
    proposals_pending: rows.filter(function (r) { return r.Approval_Status === 'Submitted' || r.Approval_Status === 'Revision Required'; }).length,
    approval_rate_pct: registeredProjects ? Math.round((approvedProposals / registeredProjects) * 1000) / 10 : 0,
    reviews_completed: rows.filter(function (r) { return r.Review_Count > 0; }).length,
    demo_ready_count: rows.filter(function (r) { return r.Demo_Ready; }).length,
    delayed_count: rows.filter(function (r) { return r.tracking_status !== 'On Track'; }).length,
    updates_received: rows.filter(function (r) { return r.latest_week > 0; }).length,
    overdue_updates: rows.filter(function (r) { return !r.latest_week; }).length
  };

  if (user.Role === 'HoD' || user.Role === 'Administrator') {
    payload.audit_logs = getTableRows_(TABLES.AUDIT).sort(function (a, b) { return String(b.Timestamp).localeCompare(String(a.Timestamp)); }).slice(0, 100);
    payload.notification_logs = getTableRows_(TABLES.NOTIFICATIONS).sort(function (a, b) { return String(b.Sent_At).localeCompare(String(a.Sent_At)); }).slice(0, 100);
  }
  if (user.Role === 'Administrator') {
    payload.users = getTableRows_(TABLES.USERS);
    payload.departments = getTableRows_(TABLES.DEPARTMENTS);
  }

  return payload;
}

function submitStudentProposal_(user, body) {
  requireRoles_(user, ['Student']);
  var sid = user.Student_ID;
  var required = ['Project_Title', 'Domain', 'Problem_Statement', 'Objectives', 'Scope', 'Methodology', 'Tech_Stack'];
  required.forEach(function (f) {
    if (!String(body[f] || '').trim()) throw new Error('VALIDATION_ERROR: ' + f + ' is required.');
  });

  var now = nowIso_();
  var existing = getTableRows_(TABLES.PROJECTS).find(function (p) { return p.Student_ID === sid; });
  var newStatus = body.save_as_draft ? 'Draft' : 'Submitted';

  if (existing) {
    updateTableRowByKey_(TABLES.PROJECTS, 'Student_ID', sid, {
      Project_Title: String(body.Project_Title).trim(),
      Domain: String(body.Domain).trim(),
      Problem_Statement: String(body.Problem_Statement).trim(),
      Objectives: String(body.Objectives).trim(),
      Existing_System: String(body.Existing_System || '').trim(),
      Proposed_Solution: String(body.Proposed_Solution || '').trim(),
      Scope: String(body.Scope).trim(),
      Methodology: String(body.Methodology).trim(),
      Tech_Stack: String(body.Tech_Stack).trim(),
      GitHub_URL: String(body.GitHub_URL || '').trim(),
      Approval_Status: existing.Approval_Status === 'Approved' ? 'Approved' : newStatus,
      Updated_At: now
    });
    logAudit_(user.College_Email, 'UPDATE_PROPOSAL', TABLES.PROJECTS, existing.Project_ID, 'Updated proposal.');
    return { project_id: existing.Project_ID, status: newStatus };
  }

  var pid = makePortalId_('PRJ');
  appendTableRow_(TABLES.PROJECTS, {
    Project_ID: pid,
    Student_ID: sid,
    Project_Title: String(body.Project_Title).trim(),
    Domain: String(body.Domain).trim(),
    Problem_Statement: String(body.Problem_Statement).trim(),
    Objectives: String(body.Objectives).trim(),
    Existing_System: String(body.Existing_System || '').trim(),
    Proposed_Solution: String(body.Proposed_Solution || '').trim(),
    Scope: String(body.Scope).trim(),
    Methodology: String(body.Methodology).trim(),
    Tech_Stack: String(body.Tech_Stack).trim(),
    GitHub_URL: String(body.GitHub_URL || '').trim(),
    Approval_Status: newStatus,
    Approval_Remarks: '',
    Demo_Ready: 0,
    Updated_At: now
  });
  logAudit_(user.College_Email, 'CREATE_PROPOSAL', TABLES.PROJECTS, pid, 'Created proposal.');
  return { project_id: pid, status: newStatus };
}

function submitStudentProgress_(user, body) {
  requireRoles_(user, ['Student']);
  var sid = user.Student_ID;
  var weekNo = Number(body.Week_No || 0);
  if (weekNo < 1 || weekNo > 20) throw new Error('VALIDATION_ERROR: Week_No must be 1..20.');
  if (!body.Student_Declaration) throw new Error('VALIDATION_ERROR: Accuracy declaration must be checked.');

  var uid = makePortalId_('UPD');
  var now = nowIso_();
  appendTableRow_(TABLES.PROGRESS, {
    Update_ID: uid,
    Student_ID: sid,
    Week_No: weekNo,
    Reporting_Date: String(body.Reporting_Date || now.slice(0, 10)).trim(),
    Stage: String(body.Stage || '').trim(),
    Work_Completed: String(body.Work_Completed || '').trim(),
    Modules_Completed: String(body.Modules_Completed || '').trim(),
    Challenges: String(body.Challenges || '').trim(),
    Resolution: String(body.Resolution || '').trim(),
    Next_Plan: String(body.Next_Plan || '').trim(),
    GitHub_URL: String(body.GitHub_URL || '').trim(),
    Evidence_Reference: String(body.Evidence_Reference || '').trim(),
    AI_Tools_Used: String(body.AI_Tools_Used || 'None').trim(),
    Student_Declaration: 1,
    Student_Reported_Pct: Number(body.Student_Reported_Pct || 0),
    Guide_Verified_Pct: '',
    Verified_By: '',
    Verified_At: '',
    Submitted_At: now
  });
  logAudit_(user.College_Email, 'SUBMIT_PROGRESS', TABLES.PROGRESS, uid, 'Submitted Week ' + weekNo);

  var allot = getTableRows_(TABLES.ALLOTMENTS).find(function (a) { return a.Student_ID === sid && a.Active_Status === 'ACTIVE'; });
  if (allot) {
    var guide = getTableRows_(TABLES.FACULTY).find(function (f) { return f.Faculty_ID === allot.Faculty_ID; });
    if (guide) {
      sendPortalNotification_(
        guide.College_Email,
        'SUBMISSION_GUIDE_ALERT',
        uid,
        'WEEK-' + weekNo,
        'SRCW Project Portal: Week ' + weekNo + ' Progress Submitted',
        'Student ' + user.Display_Name + ' (' + user.Register_No + ') submitted Week ' + weekNo + ' progress.\nWork: ' + body.Work_Completed,
        false
      );
    }
  }
  return { update_id: uid };
}

function submitStudentMilestone_(user, body) {
  requireRoles_(user, ['Student']);
  var sid = user.Student_ID;
  var mid = String(body.Milestone_ID || '').trim();
  var evidence = String(body.Evidence_Reference || '').trim();
  if (!mid || !evidence) throw new Error('VALIDATION_ERROR: Milestone_ID and Evidence_Reference required.');

  var now = nowIso_();
  var existing = getTableRows_(TABLES.STUDENT_MILESTONES).find(function (sm) {
    return sm.Student_ID === sid && sm.Milestone_ID === mid;
  });
  if (existing) {
    updateTableRowByKey_(TABLES.STUDENT_MILESTONES, 'Student_Milestone_ID', existing.Student_Milestone_ID, {
      Submitted_At: now,
      Evidence_Reference: evidence,
      Status: 'Submitted'
    });
    logAudit_(user.College_Email, 'SUBMIT_MILESTONE', TABLES.STUDENT_MILESTONES, existing.Student_Milestone_ID, 'Updated milestone ' + mid);
    return { student_milestone_id: existing.Student_Milestone_ID, status: 'Submitted' };
  }

  var smId = makePortalId_('SMS');
  appendTableRow_(TABLES.STUDENT_MILESTONES, {
    Student_Milestone_ID: smId,
    Student_ID: sid,
    Milestone_ID: mid,
    Submitted_At: now,
    Evidence_Reference: evidence,
    Status: 'Submitted',
    Guide_Decision: '',
    Guide_Remarks: '',
    Reviewed_By: '',
    Reviewed_At: ''
  });
  logAudit_(user.College_Email, 'SUBMIT_MILESTONE', TABLES.STUDENT_MILESTONES, smId, 'Submitted milestone ' + mid);
  return { student_milestone_id: smId, status: 'Submitted' };
}

function updateStudentPresentation_(user, body) {
  requireRoles_(user, ['Student']);
  var sid = user.Student_ID;
  var canva = String(body.Canva_URL || '').trim();
  if (canva && canva.toLowerCase().indexOf('canva.com') === -1) {
    throw new Error('INVALID_CANVA_URL: Enter a valid Canva URL.');
  }
  var prev = getTableRows_(TABLES.PRESENTATIONS)
    .filter(function (p) { return p.Student_ID === sid; })
    .sort(function (a, b) { return Number(b.Version_No) - Number(a.Version_No); })[0];
  var ver = (prev ? Number(prev.Version_No) : 0) + 1;
  var pid = makePortalId_('PRS');
  appendTableRow_(TABLES.PRESENTATIONS, {
    Presentation_ID: pid,
    Student_ID: sid,
    Canva_URL: canva,
    PPT_Drive_File_ID: prev ? prev.PPT_Drive_File_ID : '',
    Demo_URL: String(body.Demo_URL || '').trim(),
    Video_URL: String(body.Video_URL || '').trim(),
    Version_No: ver,
    Updated_At: nowIso_()
  });
  logAudit_(user.College_Email, 'UPDATE_PRESENTATION', TABLES.PRESENTATIONS, pid, 'Updated presentation v' + ver);
  return { presentation_id: pid, version_no: ver };
}

function recordProposalDecision_(user, body) {
  requireRoles_(user, ['Faculty Guide', 'HoD']);
  assertStudentAccess_(user, body.student_id, true);
  if (body.decision !== 'Approved' && body.decision !== 'Revision Required') {
    throw new Error('VALIDATION_ERROR: Invalid decision.');
  }
  updateTableRowByKey_(TABLES.PROJECTS, 'Student_ID', body.student_id, {
    Approval_Status: body.decision,
    Approval_Remarks: String(body.remarks || '').trim(),
    Updated_At: nowIso_()
  });
  logAudit_(user.College_Email, 'PROPOSAL_DECISION', TABLES.PROJECTS, body.student_id, body.decision);
  return { ok: true };
}

function recordMilestoneDecision_(user, body) {
  requireRoles_(user, ['Faculty Guide', 'HoD']);
  assertStudentAccess_(user, body.student_id, true);
  var now = nowIso_();
  var existing = getTableRows_(TABLES.STUDENT_MILESTONES).find(function (sm) {
    return sm.Student_ID === body.student_id && sm.Milestone_ID === body.milestone_id;
  });
  if (existing) {
    updateTableRowByKey_(TABLES.STUDENT_MILESTONES, 'Student_Milestone_ID', existing.Student_Milestone_ID, {
      Status: body.decision,
      Guide_Decision: body.decision,
      Guide_Remarks: String(body.remarks || '').trim(),
      Reviewed_By: user.College_Email,
      Reviewed_At: now
    });
  } else {
    appendTableRow_(TABLES.STUDENT_MILESTONES, {
      Student_Milestone_ID: makePortalId_('SMS'),
      Student_ID: body.student_id,
      Milestone_ID: body.milestone_id,
      Submitted_At: '',
      Evidence_Reference: 'Guide direct evaluation',
      Status: body.decision,
      Guide_Decision: body.decision,
      Guide_Remarks: String(body.remarks || '').trim(),
      Reviewed_By: user.College_Email,
      Reviewed_At: now
    });
  }
  logAudit_(user.College_Email, 'MILESTONE_DECISION', TABLES.STUDENT_MILESTONES, body.student_id + ':' + body.milestone_id, body.decision);
  return { ok: true };
}

function recordGuideReview_(user, body) {
  requireRoles_(user, ['Faculty Guide', 'HoD']);
  assertStudentAccess_(user, body.student_id, true);
  if (PORTAL_CONFIG.REVIEW_STATUSES.indexOf(body.Status) === -1) {
    throw new Error('VALIDATION_ERROR: Invalid review status.');
  }

  var existingRevs = getTableRows_(TABLES.REVIEWS).filter(function (r) { return r.Student_ID === body.student_id; });
  var reviewNo = Number(body.Review_No || 0);
  if (reviewNo < 1) {
    reviewNo = existingRevs.reduce(function (mx, r) { return Math.max(mx, Number(r.Review_No || 0)); }, 0) + 1;
  }

  var now = nowIso_();
  var rid = makePortalId_('REV');
  var verifiedPct = (body.Verified_Pct !== '' && body.Verified_Pct !== null && body.Verified_Pct !== undefined) ? Number(body.Verified_Pct) : '';
  var demoReady = body.Demo_Ready_Confirmed ? 1 : 0;

  appendTableRow_(TABLES.REVIEWS, {
    Review_ID: rid,
    Student_ID: body.student_id,
    Review_No: reviewNo,
    Review_Date: String(body.Review_Date || now.slice(0, 10)).trim(),
    Status: body.Status,
    Guide_Remarks: String(body.Guide_Remarks || '').trim(),
    Strengths: String(body.Strengths || '').trim(),
    Corrections: String(body.Corrections || '').trim(),
    Next_Action: String(body.Next_Action || '').trim(),
    Next_Review_Date: String(body.Next_Review_Date || '').trim(),
    Verified_Pct: verifiedPct,
    Demo_Ready_Confirmed: demoReady,
    Reviewed_By: user.College_Email,
    Reviewed_At: now
  });

  if (verifiedPct !== '') {
    var latestUpd = getTableRows_(TABLES.PROGRESS)
      .filter(function (u) { return u.Student_ID === body.student_id; })
      .sort(function (a, b) { return Number(b.Week_No) - Number(a.Week_No); })[0];
    if (latestUpd) {
      updateTableRowByKey_(TABLES.PROGRESS, 'Update_ID', latestUpd.Update_ID, {
        Guide_Verified_Pct: verifiedPct,
        Verified_By: user.College_Email,
        Verified_At: now
      });
    }
  }

  updateTableRowByKey_(TABLES.PROJECTS, 'Student_ID', body.student_id, {
    Demo_Ready: demoReady,
    Updated_At: now
  });

  logAudit_(user.College_Email, 'RECORD_REVIEW', TABLES.REVIEWS, rid, 'Review #' + reviewNo + ' (' + body.Status + ') for ' + body.student_id);

  var stu = getTableRows_(TABLES.STUDENTS).find(function (s) { return s.Student_ID === body.student_id; });
  if (stu) {
    sendPortalNotification_(
      stu.College_Email,
      'POST_REVIEW_STUDENT',
      rid,
      'REV-' + reviewNo,
      'SRCW Project Portal: Review #' + reviewNo + ' Feedback (' + body.Status + ')',
      'Dear ' + stu.Student_Name + ',\n\nRemarks: ' + body.Guide_Remarks + '\nCorrections: ' + (body.Corrections || '-') + '\nNext Action: ' + (body.Next_Action || '-'),
      false
    );
    var hod = getTableRows_(TABLES.USERS).find(function (u) { return u.Role === 'HoD' && u.Active_Status === 'ACTIVE'; });
    if (hod) {
      sendPortalNotification_(
        hod.College_Email,
        'POST_REVIEW_HOD',
        rid,
        'REV-' + reviewNo,
        'SRCW Project Portal: Review #' + reviewNo + ' Completed (' + stu.Register_No + ')',
        'Student: ' + stu.Student_Name + '\nStatus: ' + body.Status + '\nReviewed by: ' + user.College_Email,
        false
      );
    }
  }
  return { review_id: rid, review_no: reviewNo };
}

function assignGuideAllotment_(user, body) {
  requireRoles_(user, ['HoD', 'Administrator']);
  var activeAllot = getTableRows_(TABLES.ALLOTMENTS).find(function (a) {
    return a.Student_ID === body.student_id && String(a.Active_Status).toUpperCase() === 'ACTIVE';
  });
  if (activeAllot) {
    updateTableRowByKey_(TABLES.ALLOTMENTS, 'Allotment_ID', activeAllot.Allotment_ID, { Active_Status: 'INACTIVE' });
  }
  var aid = makePortalId_('ALL');
  appendTableRow_(TABLES.ALLOTMENTS, {
    Allotment_ID: aid,
    Student_ID: body.student_id,
    Faculty_ID: body.faculty_id,
    Allotment_Date: nowIso_().slice(0, 10),
    Active_Status: 'ACTIVE'
  });
  logAudit_(user.College_Email, 'GUIDE_ALLOTMENT', TABLES.ALLOTMENTS, aid, 'Allotted ' + body.student_id + ' -> ' + body.faculty_id);
  return { allotment_id: aid };
}

function updateMilestoneDate_(user, body) {
  requireRoles_(user, ['HoD', 'Administrator']);
  updateTableRowByKey_(TABLES.MILESTONES, 'Milestone_ID', body.milestone_id, { Due_Date: body.due_date });
  logAudit_(user.College_Email, 'UPDATE_MILESTONE_DATE', TABLES.MILESTONES, body.milestone_id, 'Updated due date to ' + body.due_date);
  return { ok: true };
}

function updateSystemSettings_(user, body) {
  requireRoles_(user, ['HoD', 'Administrator']);
  var hodKeys = ['on_track_min_variance', 'attention_min_variance', 'evaluation_date_override'];
  var adminKeys = hodKeys.concat(['academic_year', 'semester', 'feature_freeze_date', 'completion_deadline', 'final_demo_date', 'max_upload_mb']);
  var allowed = user.Role === 'Administrator' ? adminKeys : hodKeys;
  var updated = [];
  Object.keys(body || {}).forEach(function (k) {
    if (allowed.indexOf(k) !== -1) {
      upsertSetting_(k, body[k], user.College_Email);
      updated.push(k);
    }
  });
  logAudit_(user.College_Email, 'UPDATE_SETTINGS', TABLES.SETTINGS, updated.join(','), 'Updated settings');
  return { updated: updated };
}

function saveAdminUser_(user, body) {
  requireRoles_(user, ['Administrator']);
  var email = String(body.College_Email || '').trim().toLowerCase();
  if (email.split('@')[1] !== PORTAL_CONFIG.ALLOWED_DOMAIN) {
    throw new Error('VALIDATION_ERROR: College_Email must belong to @' + PORTAL_CONFIG.ALLOWED_DOMAIN);
  }
  var existing = getTableRows_(TABLES.USERS).find(function (u) {
    return String(u.College_Email).toLowerCase() === email;
  });
  if (existing) {
    updateTableRowByKey_(TABLES.USERS, 'User_ID', existing.User_ID, {
      Display_Name: body.Display_Name,
      Role: body.Role,
      Department_ID: body.Department_ID || 'DEPT-CS',
      Active_Status: body.Active_Status || 'ACTIVE'
    });
    logAudit_(user.College_Email, 'UPDATE_USER', TABLES.USERS, existing.User_ID, 'Updated ' + email);
    return { user_id: existing.User_ID, action: 'UPDATE_USER' };
  }
  var uid = makePortalId_('USR');
  appendTableRow_(TABLES.USERS, {
    User_ID: uid,
    College_Email: email,
    Display_Name: body.Display_Name,
    Role: body.Role,
    Department_ID: body.Department_ID || 'DEPT-CS',
    Active_Status: body.Active_Status || 'ACTIVE'
  });
  if (body.Role === 'Student' && body.Register_No) {
    appendTableRow_(TABLES.STUDENTS, {
      Student_ID: makePortalId_('STU'),
      Register_No: body.Register_No,
      Student_Name: body.Display_Name,
      College_Email: email,
      Programme: 'B.Sc. Computer Science',
      Year: 'III Year (Sem VI)',
      Section: body.Section || 'A',
      Department_ID: body.Department_ID || 'DEPT-CS',
      Active_Status: body.Active_Status || 'ACTIVE'
    });
  } else if (body.Role === 'Faculty Guide' || body.Role === 'HoD') {
    appendTableRow_(TABLES.FACULTY, {
      Faculty_ID: makePortalId_('FAC'),
      Faculty_Name: body.Display_Name,
      College_Email: email,
      Designation: body.Role,
      Department_ID: body.Department_ID || 'DEPT-CS',
      Active_Status: body.Active_Status || 'ACTIVE'
    });
  }
  logAudit_(user.College_Email, 'CREATE_USER', TABLES.USERS, uid, 'Created ' + email + ' (' + body.Role + ')');
  return { user_id: uid, action: 'CREATE_USER' };
}

function exportProgressCsv_(user) {
  requireRoles_(user, ['Faculty Guide', 'HoD', 'Dean', 'Administrator']);
  var data = buildBootstrapPayload_(user, {});
  var lines = ['Register_No,Student_Name,Email,Section,Guide,Project_Title,Domain,Proposal_Status,Target_%,Verified_%,Variance,Tracking_Status,Milestones_Approved,Demo_Ready'];
  data.students.forEach(function (r) {
    var cols = [
      r.Register_No, r.Student_Name, r.College_Email, r.Section, r.Guide_Name || 'Unassigned',
      r.Project_Title || 'Not Registered', r.Domain || '-', r.Approval_Status || '-',
      r.target_pct, r.verified_pct, r.variance, r.tracking_status,
      r.milestones_approved + '/' + r.milestones_total, r.Demo_Ready ? 'Yes' : 'No'
    ].map(function (c) {
      return '"' + String(c).replace(/"/g, '""') + '"';
    });
    lines.push(cols.join(','));
  });
  logAudit_(user.College_Email, 'EXPORT_CSV', 'Report', user.Role, 'Exported CSV progress summary.');
  return { file_name: 'srcw_project_progress_report.csv', content: lines.join('\n') };
}
