/**
 * SRCW Final-Year Project Monitoring Portal — Configuration & Constants
 */

const PORTAL_CONFIG = {
  ALLOWED_DOMAIN: 'srcw.ac.in',
  DEFAULT_MAX_UPLOAD_MB: 10,
  ALLOWED_EXTENSIONS: ['.pdf', '.docx', '.doc', '.ppt', '.pptx', '.png', '.jpg', '.jpeg'],
  REVIEW_STATUSES: [
    'Pending',
    'Submitted by student',
    'Reviewed',
    'Revision required',
    'Approved',
    'Not ready / absent'
  ],
  TARGET_CHECKPOINTS: [
    { date: '2026-12-05', pct: 5, evidence: 'Topic/domain confirmed; guide discussion started' },
    { date: '2026-12-19', pct: 15, evidence: 'Proposal approved; problem statement and objectives' },
    { date: '2027-01-09', pct: 30, evidence: 'Literature review and requirements underway' },
    { date: '2027-01-23', pct: 45, evidence: 'SRS, design, database and UI prototype' },
    { date: '2027-02-06', pct: 65, evidence: 'Core modules developed; repository evidence' },
    { date: '2027-02-13', pct: 80, evidence: 'Integrated working application' },
    { date: '2027-02-20', pct: 92, evidence: 'Testing, debugging and documentation near completion' },
    { date: '2027-02-27', pct: 100, evidence: 'Final corrections and all deliverables ready' }
  ]
};

const TABLES = {
  DEPARTMENTS: 'Department_Master',
  USERS: 'User_Master',
  STUDENTS: 'Student_Master',
  FACULTY: 'Faculty_Master',
  ALLOTMENTS: 'Guide_Allotment',
  PROJECTS: 'Project_Master',
  MILESTONES: 'Milestone_Master',
  STUDENT_MILESTONES: 'Student_Milestone',
  PROGRESS: 'Progress_Updates',
  REVIEWS: 'Review_Master',
  DOCUMENTS: 'Document_Master',
  PRESENTATIONS: 'Presentation_Master',
  NOTIFICATIONS: 'Notification_Log',
  AUDIT: 'Audit_Log',
  REPORTS: 'Generated_Reports',
  CALENDAR: 'Review_Calendar',
  SETTINGS: 'System_Settings'
};

function makePortalId_(prefix) {
  return prefix + '-' + Utilities.getUuid().replace(/-/g, '').slice(0, 8).toUpperCase();
}

function nowIso_() {
  return new Date().toISOString();
}
