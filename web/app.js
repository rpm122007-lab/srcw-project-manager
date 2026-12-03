/**
 * SRCW Final-Year Project Monitoring Portal — Unified Frontend Controller
 * Works natively against BOTH:
 *   1) Localhost Python + SQLite REST API (/api/*)
 *   2) Google Apps Script HtmlService RPC (google.script.run)
 */

const IS_GAS = typeof google !== 'undefined' && google.script && google.script.run;

const state = {
  user: null,
  bootstrap: null,
  activeTab: '',
  filters: { guide_id: '', status: '', missing_update: '', q: '' }
};

function esc(str) {
  return String(str === null || str === undefined ? '' : str).replace(/[&<>"']/g, function (m) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m];
  });
}

function showToast(msg, kind) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = 'toast ' + (kind || 'ok');
  el.classList.remove('hidden');
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(function () { el.classList.add('hidden'); }, 4000);
}

function statusBadge(text) {
  const t = String(text || 'Pending');
  let cls = 'neutral';
  if (t === 'Approved' || t === 'On Track' || t === 'ACTIVE' || t === 'SENT' || t === 'LOGGED_LOCAL') cls = 'green';
  else if (t === 'Submitted' || t === 'Submitted by student' || t === 'Attention' || t === 'Reviewed') cls = 'amber';
  else if (t === 'Revision Required' || t === 'Revision required' || t === 'Critical' || t === 'Not ready / absent' || t === 'INACTIVE' || t === 'FAILED') cls = 'red';
  return '<span class="badge ' + cls + '">' + esc(t) + '</span>';
}

/* ---------------- API Bridge (GAS or Localhost REST) ---------------- */

function gasCall(fnName, ...args) {
  return new Promise(function (resolve, reject) {
    google.script.run
      .withSuccessHandler(resolve)
      .withFailureHandler(function (err) { reject(new Error(err && err.message ? err.message : String(err))); })[fnName](...args);
  });
}

async function apiFetch(url, options) {
  const resp = await fetch(url, Object.assign({ credentials: 'same-origin' }, options || {}));
  const ctype = resp.headers.get('Content-Type') || '';
  if (ctype.includes('application/json')) {
    const data = await resp.json();
    if (!resp.ok || data.error) {
      throw new Error(data.message || 'Request failed (' + resp.status + ')');
    }
    return data;
  }
  if (!resp.ok) {
    throw new Error('Request failed (' + resp.status + ')');
  }
  return resp;
}

const API = {
  async me() {
    return IS_GAS ? gasCall('apiAuthMe', null) : apiFetch('/api/auth/me');
  },
  async testAccounts() {
    return apiFetch('/api/auth/test-accounts');
  },
  async login(email) {
    return apiFetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email })
    });
  },
  async logout() {
    return apiFetch('/api/auth/logout', { method: 'POST', body: '{}' });
  },
  async bootstrap(filters) {
    if (IS_GAS) return gasCall('apiBootstrap', filters || {}, null);
    const qs = new URLSearchParams(filters || {}).toString();
    return apiFetch('/api/bootstrap' + (qs ? '?' + qs : ''));
  },
  async getStudentDossier(sid) {
    return IS_GAS ? gasCall('apiGetStudentDossier', sid, null) : apiFetch('/api/students/' + encodeURIComponent(sid));
  },
  async submitProposal(body) {
    return IS_GAS ? gasCall('apiSubmitProposal', body, null) : apiFetch('/api/student/proposal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  },
  async submitProgress(body) {
    return IS_GAS ? gasCall('apiSubmitProgress', body, null) : apiFetch('/api/student/progress', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  },
  async submitMilestone(body) {
    return IS_GAS ? gasCall('apiSubmitMilestone', body, null) : apiFetch('/api/student/milestone', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  },
  async updatePresentation(body) {
    return IS_GAS ? gasCall('apiUpdatePresentation', body, null) : apiFetch('/api/student/presentation', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  },
  async uploadFile(body) {
    return IS_GAS ? gasCall('apiUploadDocument', body, null) : apiFetch('/api/files/upload', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  },
  async generatePdf(body) {
    return IS_GAS ? gasCall('apiGenerateReviewPdf', body, null) : apiFetch('/api/reports/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  },
  async proposalDecision(body) {
    return IS_GAS ? gasCall('apiProposalDecision', body, null) : apiFetch('/api/guide/proposal-decision', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  },
  async milestoneDecision(body) {
    return IS_GAS ? gasCall('apiMilestoneDecision', body, null) : apiFetch('/api/guide/milestone-decision', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  },
  async recordReview(body) {
    return IS_GAS ? gasCall('apiGuideReview', body, null) : apiFetch('/api/guide/review', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  },
  async assignAllotment(body) {
    return IS_GAS ? gasCall('apiAllotment', body, null) : apiFetch('/api/hod/allotment', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  },
  async updateMilestoneDate(body) {
    return IS_GAS ? gasCall('apiMilestoneUpdate', body, null) : apiFetch('/api/hod/milestone-update', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  },
  async updateSettings(body) {
    return IS_GAS ? gasCall('apiUpdateSettings', body, null) : apiFetch('/api/hod/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  },
  async saveUser(body) {
    return IS_GAS ? gasCall('apiAdminUser', body, null) : apiFetch('/api/admin/user', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  },
  async dispatchNotifications(body) {
    return IS_GAS ? gasCall('apiDispatchNotifications', body, null) : apiFetch('/api/notifications/dispatch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  },
  async resendNotification(body) {
    return IS_GAS ? gasCall('apiResendNotification', body, null) : apiFetch('/api/notifications/resend', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  },
  async downloadDocument(docId) {
    if (IS_GAS) {
      const f = await gasCall('apiDownloadDocument', docId, null);
      triggerBase64Download(f.file_name, f.mime_type, f.content_base64);
    } else {
      window.location.href = '/api/files/' + encodeURIComponent(docId);
    }
  },
  async downloadReportPdf(reportId) {
    if (IS_GAS) {
      const f = await gasCall('apiDownloadReviewPdf', reportId, null);
      triggerBase64Download(f.file_name, f.mime_type, f.content_base64);
    } else {
      window.location.href = '/api/reports/' + encodeURIComponent(reportId) + '/download';
    }
  },
  async downloadCsv() {
    if (IS_GAS) {
      const res = await gasCall('apiExportCsv', null);
      triggerTextDownload(res.file_name, 'text/csv', res.content);
    } else {
      window.location.href = '/api/export/report.csv';
    }
  },
  async downloadBackup() {
    if (IS_GAS) {
      const res = await gasCall('apiExportBackup', null);
      triggerTextDownload(res.file_name, 'application/json', res.content);
    } else {
      window.location.href = '/api/admin/backup';
    }
  }
};

function triggerBase64Download(filename, mime, b64) {
  const link = document.createElement('a');
  link.href = 'data:' + (mime || 'application/octet-stream') + ';base64,' + b64;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

function triggerTextDownload(filename, mime, text) {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/* ---------------- Initialization & Auth ---------------- */

async function initApp() {
  if (!IS_GAS) {
    document.getElementById('envBadge').classList.remove('hidden');
    document.getElementById('localAuthBox').classList.remove('hidden');
    loadLocalTestAccounts();
  }
  try {
    const auth = await API.me();
    state.user = auth.user;
    await enterPortal();
  } catch (err) {
    showLogin(err.message);
  }
}

async function loadLocalTestAccounts() {
  try {
    const res = await API.testAccounts();
    const box = document.getElementById('quickAccounts');
    box.innerHTML = (res.accounts || []).map(function (a) {
      return '<button type="button" class="acct-btn" onclick="quickSignIn(\'' + esc(a.College_Email) + '\')">' +
        '<strong>' + esc(a.Role) + (a.Active_Status !== 'ACTIVE' ? ' [INACTIVE]' : '') + '</strong>' +
        '<span>' + esc(a.Display_Name) + '<br>' + esc(a.College_Email) + '</span></button>';
    }).join('');
  } catch (e) { /* ignore */ }
}

function showLogin(msg) {
  document.getElementById('loginView').classList.remove('hidden');
  document.getElementById('appView').classList.add('hidden');
  document.getElementById('userPill').classList.add('hidden');
  document.getElementById('logoutBtn').classList.add('hidden');
  const box = document.getElementById('authMessage');
  if (msg && !msg.includes('Sign in with your @srcw.ac.in')) {
    box.className = 'alert err';
    box.textContent = msg;
  } else {
    box.className = 'alert info';
    box.textContent = IS_GAS
      ? 'Verifying Google Workspace identity...'
      : 'Choose a synthetic test account or enter any email to test server authentication.';
  }
}

async function quickSignIn(email) {
  document.getElementById('loginEmailInput').value = email;
  await performLocalLogin(email);
}

async function handleLocalLogin(e) {
  e.preventDefault();
  await performLocalLogin(document.getElementById('loginEmailInput').value.trim());
}

async function performLocalLogin(email) {
  try {
    await API.login(email);
    const auth = await API.me();
    state.user = auth.user;
    await enterPortal();
    showToast('Signed in as ' + state.user.Display_Name + ' (' + state.user.Role + ')');
  } catch (err) {
    showLogin(err.message);
    showToast(err.message, 'err');
  }
}

async function logoutPortal() {
  if (!IS_GAS) {
    await API.logout();
  }
  state.user = null;
  state.bootstrap = null;
  showLogin('Signed out.');
}

async function enterPortal() {
  document.getElementById('loginView').classList.add('hidden');
  document.getElementById('appView').classList.remove('hidden');
  const pill = document.getElementById('userPill');
  pill.textContent = state.user.Display_Name + ' | ' + state.user.Role;
  pill.classList.remove('hidden');
  if (!IS_GAS) document.getElementById('logoutBtn').classList.remove('hidden');
  await refreshBootstrap();
}

async function refreshBootstrap() {
  state.bootstrap = await API.bootstrap(state.filters);
  renderPortal();
}

/* ---------------- Role Shell & Tabs ---------------- */

function getTabsForRole(role) {
  if (role === 'Student') {
    return [
      { id: 'overview', label: 'Dashboard & Calendar' },
      { id: 'proposal', label: 'Project Proposal' },
      { id: 'progress', label: 'Weekly Progress' },
      { id: 'milestones', label: 'Milestones (12)' },
      { id: 'files', label: 'Canva, PPT & Documents' },
      { id: 'reviews', label: 'Reviews & Review PDF' }
    ];
  }
  if (role === 'Faculty Guide') {
    return [
      { id: 'guide_students', label: 'Allotted Students' },
      { id: 'calendar', label: 'Review Calendar & Milestones' }
    ];
  }
  if (role === 'HoD') {
    return [
      { id: 'hod_overview', label: 'Department Monitoring' },
      { id: 'allotments', label: 'Guide Allotments' },
      { id: 'calendar', label: 'Milestones & Thresholds' },
      { id: 'notifications', label: 'Notifications & Audit' }
    ];
  }
  if (role === 'Dean') {
    return [
      { id: 'dean_overview', label: 'Dean Read-Only Dashboard' },
      { id: 'calendar', label: 'Review Calendar & Milestones' }
    ];
  }
  if (role === 'Administrator') {
    return [
      { id: 'admin_users', label: 'Users & Roles' },
      { id: 'hod_overview', label: 'Department Projects' },
      { id: 'allotments', label: 'Guide Allotments' },
      { id: 'calendar', label: 'Settings & Milestones' },
      { id: 'notifications', label: 'Notifications, Audit & Backup' }
    ];
  }
  return [];
}

function renderPortal() {
  const role = state.user.Role;
  const tabs = getTabsForRole(role);
  if (!tabs.some(function (t) { return t.id === state.activeTab; })) {
    state.activeTab = tabs[0] ? tabs[0].id : '';
  }

  const banner = document.getElementById('roleBanner');
  if (role === 'Dean') {
    banner.innerHTML = '<div class="alert info"><strong>Dean Read-Only View (Version 1):</strong> Consolidated department summary and authorised report downloads only. Editing is enforced disabled on the server.</div>';
  } else {
    banner.innerHTML = '';
  }

  document.getElementById('appTabs').innerHTML = tabs.map(function (t) {
    return '<button type="button" class="tab-btn ' + (t.id === state.activeTab ? 'active' : '') + '" onclick="switchTab(\'' + t.id + '\')">' + esc(t.label) + '</button>';
  }).join('');

  const content = document.getElementById('appContent');
  if (role === 'Student') {
    renderStudentTab(content, state.activeTab);
  } else if (state.activeTab === 'guide_students' || state.activeTab === 'hod_overview' || state.activeTab === 'dean_overview') {
    renderMonitorDashboard(content, role);
  } else if (state.activeTab === 'allotments') {
    renderAllotmentsTab(content);
  } else if (state.activeTab === 'calendar') {
    renderCalendarAndSettingsTab(content, role);
  } else if (state.activeTab === 'notifications') {
    renderNotificationsAndAuditTab(content, role);
  } else if (state.activeTab === 'admin_users') {
    renderAdminUsersTab(content);
  }
}

function switchTab(tabId) {
  state.activeTab = tabId;
  renderPortal();
}

/* ---------------- Target vs Actual SVG Chart (Section 24.3 & 24.5) ---------------- */

function buildProgressChartSvg(checkpoints, verifiedPct, reportedPct) {
  const w = 640, h = 210, padL = 42, padR = 20, padT = 18, padB = 34;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const n = checkpoints.length;
  function xOf(i) { return padL + (i / Math.max(1, n - 1)) * plotW; }
  function yOf(pct) { return padT + (1 - Math.min(100, Math.max(0, pct)) / 100) * plotH; }

  const targetPts = checkpoints.map(function (c, i) { return xOf(i).toFixed(1) + ',' + yOf(c.target_pct).toFixed(1); }).join(' ');
  const grid = [0, 25, 50, 75, 100].map(function (v) {
    const y = yOf(v).toFixed(1);
    return '<line x1="' + padL + '" y1="' + y + '" x2="' + (w - padR) + '" y2="' + y + '" stroke="#e2e8f0" />' +
      '<text x="' + (padL - 8) + '" y="' + (Number(y) + 4) + '" font-size="10" fill="#52677a" text-anchor="end">' + v + '%</text>';
  }).join('');

  const labels = checkpoints.map(function (c, i) {
    const x = xOf(i).toFixed(1);
    const y = yOf(c.target_pct).toFixed(1);
    return '<circle cx="' + x + '" cy="' + y + '" r="4" fill="#1f5f99" />' +
      '<text x="' + x + '" y="' + (h - 10) + '" font-size="10" fill="#334e68" text-anchor="middle">' + esc(c.date.slice(5)) + '</text>';
  }).join('');

  const verifiedY = yOf(verifiedPct).toFixed(1);
  const reportedY = yOf(reportedPct).toFixed(1);

  return '<svg viewBox="0 0 ' + w + ' ' + h + '" style="width:100%;max-width:680px;height:auto;background:#fbfdff;border:1px solid #d8e2ec;border-radius:8px;">' +
    grid +
    '<polyline fill="none" stroke="#1f5f99" stroke-width="2.5" points="' + targetPts + '" />' +
    '<line x1="' + padL + '" y1="' + verifiedY + '" x2="' + (w - padR) + '" y2="' + verifiedY + '" stroke="#137333" stroke-width="2" stroke-dasharray="5,4" />' +
    '<line x1="' + padL + '" y1="' + reportedY + '" x2="' + (w - padR) + '" y2="' + reportedY + '" stroke="#b06000" stroke-width="1.5" stroke-dasharray="2,3" />' +
    labels +
    '<text x="' + (w - padR) + '" y="14" font-size="10.5" fill="#1f5f99" text-anchor="end">Blue: Target Curve | Green: Guide Verified (' + verifiedPct + '%) | Amber: Reported (' + reportedPct + '%)</text>' +
    '</svg>';
}

/* ---------------- STUDENT VIEWS ---------------- */

function renderStudentTab(el, tab) {
  const d = state.bootstrap.dossier;
  const s = d.student;
  const p = d.project;
  const sum = d.progress_summary;

  if (tab === 'overview') {
    const latestRev = d.reviews[0];
    el.innerHTML =
      '<div class="kpi-grid">' +
        '<div class="kpi ' + sum.status_color + '"><div class="kpi-label">Tracking Status</div><div class="kpi-val">' + esc(sum.tracking_status) + '</div><div class="kpi-sub">Variance: ' + (sum.variance >= 0 ? '+' : '') + sum.variance + '% (Eval: ' + esc(sum.evaluation_date) + ')</div></div>' +
        '<div class="kpi"><div class="kpi-label">Guide Verified %</div><div class="kpi-val">' + sum.verified_pct + '%</div><div class="kpi-sub">Target: ' + sum.target_pct + '% | Reported: ' + sum.reported_pct + '%</div></div>' +
        '<div class="kpi"><div class="kpi-label">Milestones Approved</div><div class="kpi-val">' + sum.milestones_approved + ' / ' + sum.milestones_total + '</div><div class="kpi-sub">Target deadline: 28 Feb 2027</div></div>' +
        '<div class="kpi"><div class="kpi-label">Proposal Status</div><div class="kpi-val" style="font-size:18px;">' + statusBadge(p ? p.Approval_Status : 'Not Started') + '</div><div class="kpi-sub">' + (p && p.Demo_Ready ? 'Demo Ready Confirmed' : 'Final Demo: 1 Mar 2027') + '</div></div>' +
      '</div>' +
      '<div class="grid-2">' +
        '<div class="card"><h3>Student Profile &amp; Assigned Guide</h3>' +
          '<p><strong>Register No:</strong> ' + esc(s.Register_No) + ' (' + esc(s.Student_ID) + ')<br>' +
          '<strong>Name:</strong> ' + esc(s.Student_Name) + '<br>' +
          '<strong>College Email:</strong> ' + esc(s.College_Email) + '<br>' +
          '<strong>Programme:</strong> ' + esc(s.Programme) + ' — ' + esc(s.Year) + ' (Sec ' + esc(s.Section) + ')<br>' +
          '<strong>Assigned Guide:</strong> ' + esc(s.Guide_Name || 'Unassigned') + (s.Guide_Email ? ' (<code>' + esc(s.Guide_Email) + '</code>)' : '') + '</p>' +
          '<div style="display:flex;gap:8px;flex-wrap:wrap;">' +
            '<button class="btn sm" onclick="switchTab(\'progress\')">Update Weekly Progress</button>' +
            '<button class="btn sm teal" onclick="generateMyPdf()">Generate Review PDF</button>' +
            '<button class="btn sm secondary" onclick="switchTab(\'files\')">Canva / PPT / Files</button>' +
          '</div>' +
        '</div>' +
        '<div class="card"><h3>Project Summary &amp; Latest Guide Feedback</h3>' +
          (p ? '<p><strong>' + esc(p.Project_Title) + '</strong> (' + esc(p.Domain) + ')<br>' +
            '<strong>GitHub:</strong> ' + (p.GitHub_URL ? '<a href="' + esc(p.GitHub_URL) + '" target="_blank" rel="noopener">' + esc(p.GitHub_URL) + '</a>' : 'Not added') + '</p>'
            : '<div class="alert warn">No project proposal registered yet. Go to <strong>Project Proposal</strong> tab.</div>') +
          (latestRev ? '<div class="alert info"><strong>Review #' + latestRev.Review_No + ' (' + esc(latestRev.Status) + '):</strong> ' + esc(latestRev.Guide_Remarks) +
            '<br><strong>Action Items:</strong> ' + esc(latestRev.Next_Action || latestRev.Corrections || '-') +
            '<br><strong>Next Review:</strong> ' + esc(latestRev.Next_Review_Date || '-') + '</div>' : '<p style="color:var(--muted);">No formal review recorded yet.</p>') +
        '</div>' +
      '</div>' +
      '<div class="card"><h3>Cumulative Progress Trend (Actual vs Target Curve)</h3>' +
        buildProgressChartSvg(state.bootstrap.target_checkpoints, sum.verified_pct, sum.reported_pct) +
      '</div>' +
      '<div class="card"><h3>Review Calendar (2026–2027)</h3>' + renderCalendarTableHtml(state.bootstrap.review_calendar) + '</div>';
    return;
  }

  if (tab === 'proposal') {
    const val = function (k) { return p ? (p[k] || '') : ''; };
    el.innerHTML = '<div class="card"><h3>Project Registration &amp; Proposal Form (Section 8.1)</h3>' +
      (p && p.Approval_Remarks ? '<div class="alert info"><strong>Guide Remarks (' + esc(p.Approval_Status) + '):</strong> ' + esc(p.Approval_Remarks) + '</div>' : '') +
      '<form onsubmit="handleProposalSubmit(event)">' +
        '<div class="form-row">' +
          '<div><label>Project Title *</label><input name="Project_Title" type="text" required value="' + esc(val('Project_Title')) + '" /></div>' +
          '<div><label>Domain *</label><input name="Domain" type="text" placeholder="e.g. Web, AI/ML, Data Analytics, Cybersecurity" required value="' + esc(val('Domain')) + '" /></div>' +
        '</div>' +
        '<div class="form-group"><label>Problem Statement &amp; Intended Users *</label><textarea name="Problem_Statement" required>' + esc(val('Problem_Statement')) + '</textarea></div>' +
        '<div class="form-group"><label>Measurable Objectives *</label><textarea name="Objectives" required>' + esc(val('Objectives')) + '</textarea></div>' +
        '<div class="form-row">' +
          '<div><label>Existing System / Literature Limitations</label><textarea name="Existing_System">' + esc(val('Existing_System')) + '</textarea></div>' +
          '<div><label>Proposed Solution</label><textarea name="Proposed_Solution">' + esc(val('Proposed_Solution')) + '</textarea></div>' +
        '</div>' +
        '<div class="form-row">' +
          '<div><label>Scope &amp; Limitations *</label><textarea name="Scope" required>' + esc(val('Scope')) + '</textarea></div>' +
          '<div><label>Methodology / Major Modules *</label><textarea name="Methodology" required>' + esc(val('Methodology')) + '</textarea></div>' +
        '</div>' +
        '<div class="form-row">' +
          '<div><label>Technology Stack *</label><input name="Tech_Stack" type="text" required value="' + esc(val('Tech_Stack')) + '" /></div>' +
          '<div><label>GitHub Repository URL</label><input name="GitHub_URL" type="url" placeholder="https://github.com/..." value="' + esc(val('GitHub_URL')) + '" /></div>' +
        '</div>' +
        '<button class="btn" type="submit">Submit Proposal for Guide Approval</button>' +
      '</form></div>';
    return;
  }

  if (tab === 'progress') {
    const nextWeek = (d.progress_updates[0] ? Number(d.progress_updates[0].Week_No) + 1 : 1);
    const today = new Date().toISOString().slice(0, 10);
    el.innerHTML =
      '<div class="card"><h3>Submit Weekly Progress Update (Section 8.2 — Append-Only History)</h3>' +
        '<form onsubmit="handleProgressSubmit(event)">' +
          '<div class="form-row">' +
            '<div><label>Week Number *</label><input name="Week_No" type="number" min="1" max="20" required value="' + nextWeek + '" /></div>' +
            '<div><label>Reporting Date *</label><input name="Reporting_Date" type="date" required value="' + today + '" /></div>' +
            '<div><label>Development Stage *</label><input name="Stage" type="text" placeholder="e.g. SRS / Core Modules / Testing" required /></div>' +
            '<div><label>Self-Reported Completion (%) *</label><input name="Student_Reported_Pct" type="number" min="0" max="100" step="0.5" required value="' + (sum.reported_pct || 5) + '" /></div>' +
          '</div>' +
          '<div class="form-group"><label>Work Completed Since Previous Update *</label><textarea name="Work_Completed" required></textarea></div>' +
          '<div class="form-row">' +
            '<div><label>Modules / Features Completed or Modified</label><input name="Modules_Completed" type="text" /></div>' +
            '<div><label>Evidence (Screenshots, Commit, Demo Ref)</label><input name="Evidence_Reference" type="text" /></div>' +
          '</div>' +
          '<div class="form-row">' +
            '<div><label>Challenges Faced</label><textarea name="Challenges"></textarea></div>' +
            '<div><label>Actions Taken to Resolve</label><textarea name="Resolution"></textarea></div>' +
          '</div>' +
          '<div class="form-row">' +
            '<div><label>Plan for Next Week *</label><input name="Next_Plan" type="text" required /></div>' +
            '<div><label>GitHub Repository / Commit URL</label><input name="GitHub_URL" type="url" value="' + esc(p ? p.GitHub_URL : '') + '" /></div>' +
          '</div>' +
          '<div class="form-group"><label>AI / No-Code / Low-Code Tools Used &amp; How Used</label><input name="AI_Tools_Used" type="text" placeholder="e.g. None, or specify assistance used" value="None" /></div>' +
          '<div class="form-group"><label style="display:flex;align-items:center;gap:8px;font-weight:500;"><input name="Student_Declaration" type="checkbox" style="width:auto;" required /> I declare that this weekly progress update and evidence accurately represent my individual project work.</label></div>' +
          '<button class="btn" type="submit">Submit Weekly Update</button>' +
        '</form>' +
      '</div>' +
      '<div class="card"><h3>Submitted Weekly Progress History (' + d.progress_updates.length + ')</h3>' +
        renderProgressTableHtml(d.progress_updates) +
      '</div>';
    return;
  }

  if (tab === 'milestones') {
    el.innerHTML = '<div class="card"><h3>Department Project Milestones (Section 10)</h3>' +
      '<div class="table-wrap"><table><thead><tr><th>Seq</th><th>Deliverable</th><th>Due Date</th><th>Required Evidence</th><th>Status</th><th>Guide Remarks</th><th>Submit Evidence</th></tr></thead><tbody>' +
      d.milestones.map(function (m) {
        return '<tr><td>' + m.Sequence_No + '</td>' +
          '<td><strong>' + esc(m.Milestone_Name) + '</strong><br><small>' + esc(m.Description) + '</small></td>' +
          '<td>' + esc(m.Due_Date) + '</td>' +
          '<td>' + esc(m.Required_Evidence) + '</td>' +
          '<td>' + statusBadge(m.Status) + '</td>' +
          '<td>' + esc(m.Guide_Remarks || '-') + '</td>' +
          '<td><form onsubmit="handleMilestoneSubmit(event, \'' + esc(m.Milestone_ID) + '\')" style="display:flex;gap:6px;">' +
            '<input name="ev" type="text" placeholder="Commit / doc ref" value="' + esc(m.Evidence_Reference) + '" required style="min-width:140px;" />' +
            '<button class="btn sm" type="submit">Submit</button></form></td></tr>';
      }).join('') +
      '</tbody></table></div></div>';
    return;
  }

  if (tab === 'files') {
    const pres = d.presentation || {};
    el.innerHTML =
      '<div class="grid-2">' +
        '<div class="card"><h3>Canva Presentation &amp; Demo Links (Section 8.3)</h3>' +
          '<form onsubmit="handlePresentationSubmit(event)">' +
            '<div class="form-group"><label>Canva Viewable Presentation URL</label><input name="Canva_URL" type="url" placeholder="https://www.canva.com/design/.../view" value="' + esc(pres.Canva_URL || '') + '" /></div>' +
            '<div class="form-group"><label>Application / Live Demo URL (Optional)</label><input name="Demo_URL" type="url" value="' + esc(pres.Demo_URL || '') + '" /></div>' +
            '<div class="form-group"><label>Demo Video URL (Optional)</label><input name="Video_URL" type="url" value="' + esc(pres.Video_URL || '') + '" /></div>' +
            '<button class="btn" type="submit">Save Presentation &amp; Links (New Version)</button>' +
          '</form>' +
        '</div>' +
        '<div class="card"><h3>Upload Documents &amp; PPTX (Max ' + esc(state.bootstrap.settings.max_upload_mb || '10') + ' MB)</h3>' +
          '<p style="font-size:12.5px;color:var(--muted);">Allowed types: <code>.pdf, .docx, .doc, .ppt, .pptx, .png, .jpg, .jpeg</code>. Stored privately; accessible only to you, your guide, HoD, and Dean.</p>' +
          '<form onsubmit="handleFileUpload(event)">' +
            '<div class="form-group"><label>Document Category</label><select name="Document_Type" required>' +
              '<option value="PPT/PPTX">Presentation (PPT / PPTX)</option>' +
              '<option value="Project Report">Project Report (PDF / DOCX)</option>' +
              '<option value="SRS">Requirement Analysis / SRS</option>' +
              '<option value="Diagrams">System Design / Diagrams</option>' +
              '<option value="Test Report">Testing &amp; Debugging Report</option>' +
              '<option value="Screenshots">Screenshots / Evidence</option>' +
            '</select></div>' +
            '<div class="form-group"><label>Choose File</label><input id="uploadFileInput" type="file" required /></div>' +
            '<button class="btn teal" type="submit">Upload Protected File</button>' +
          '</form>' +
        '</div>' +
      '</div>' +
      '<div class="card"><h3>Uploaded Documents &amp; Versions</h3>' + renderDocumentsTableHtml(d.documents) + '</div>';
    return;
  }

  if (tab === 'reviews') {
    el.innerHTML =
      '<div class="card"><h3>Generate Printable A4 Review PDF Snapshot (Section 9)</h3>' +
        '<p style="font-size:13.5px;color:var(--muted);">Every generated Review PDF is an immutable dated snapshot with a unique <code>Report_ID</code>. Subsequent edits will never alter earlier snapshots.</p>' +
        '<div style="display:flex;gap:10px;align-items:end;flex-wrap:wrap;">' +
          '<div style="width:160px;"><label>Review Number</label><input id="pdfReviewNo" type="number" min="1" max="15" value="' + ((d.reviews[0] ? Number(d.reviews[0].Review_No) : 0) + 1) + '" /></div>' +
          '<button class="btn teal" type="button" onclick="generateMyPdf()">Generate &amp; Save Review PDF</button>' +
        '</div>' +
      '</div>' +
      '<div class="card"><h3>Generated Immutable Review PDF Snapshots</h3>' + renderReportsTableHtml(d.generated_reports) + '</div>' +
      '<div class="card"><h3>Guide Review History</h3>' + renderReviewsTableHtml(d.reviews) + '</div>';
  }
}

/* ---------------- GUIDE / HoD / DEAN MONITOR DASHBOARD ---------------- */

function renderMonitorDashboard(el, role) {
  const b = state.bootstrap;
  const k = b.kpis;
  const canEdit = role !== 'Dean';

  const kpiCards =
    '<div class="kpi-grid">' +
      '<div class="kpi"><div class="kpi-label">Active Students</div><div class="kpi-val">' + k.total_students + '</div><div class="kpi-sub">Registered Projects: ' + k.registered_projects + '</div></div>' +
      '<div class="kpi green"><div class="kpi-label">Proposals Approved</div><div class="kpi-val">' + k.proposals_approved + '</div><div class="kpi-sub">Approval Rate: ' + k.approval_rate_pct + '% | Pending: ' + k.proposals_pending + '</div></div>' +
      '<div class="kpi"><div class="kpi-label">Reviews Completed</div><div class="kpi-val">' + k.reviews_completed + ' / ' + k.total_students + '</div><div class="kpi-sub">Updates Received: ' + k.updates_received + ' | Overdue: ' + k.overdue_updates + '</div></div>' +
      '<div class="kpi ' + (k.delayed_count > 0 ? 'red' : 'green') + '"><div class="kpi-label">Delayed / Attention</div><div class="kpi-val">' + k.delayed_count + '</div><div class="kpi-sub">Target at ' + esc(b.evaluation_date) + ': ' + b.current_target_pct + '%</div></div>' +
      '<div class="kpi green"><div class="kpi-label">Demo Ready</div><div class="kpi-val">' + k.demo_ready_count + '</div><div class="kpi-sub">Final Demo: ' + esc(b.settings.final_demo_date || '2027-03-01') + '</div></div>' +
    '</div>';

  const filterBar =
    '<div class="card"><div class="form-row" style="align-items:end;">' +
      '<div><label>Search Student / Register No / Title</label><input id="fltQ" type="text" value="' + esc(state.filters.q) + '" placeholder="Search..." /></div>' +
      (role !== 'Faculty Guide' ? '<div><label>Filter by Guide</label><select id="fltGuide"><option value="">All Guides</option>' +
        b.guides.map(function (g) { return '<option value="' + esc(g.Faculty_ID) + '" ' + (state.filters.guide_id === g.Faculty_ID ? 'selected' : '') + '>' + esc(g.Faculty_Name) + '</option>'; }).join('') +
      '</select></div>' : '') +
      '<div><label>Filter by Status</label><select id="fltStatus"><option value="">All Statuses</option>' +
        ['On Track', 'Attention', 'Critical', 'Approved', 'Submitted', 'Revision Required'].map(function (st) {
          return '<option value="' + st + '" ' + (state.filters.status === st ? 'selected' : '') + '>' + st + '</option>';
        }).join('') +
      '</select></div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;">' +
        '<button class="btn sm" type="button" onclick="applyMonitorFilters()">Apply Filters</button>' +
        '<button class="btn sm secondary" type="button" onclick="clearMonitorFilters()">Reset</button>' +
        '<button class="btn sm teal" type="button" onclick="API.downloadCsv()">Export CSV Report</button>' +
      '</div>' +
    '</div></div>';

  const studentsTable =
    '<div class="card"><h3>' + (role === 'Faculty Guide' ? 'My Allotted Students' : 'Department Projects & Progress') + ' (' + b.students.length + ')</h3>' +
      '<div class="table-wrap"><table><thead><tr>' +
        '<th>Reg No</th><th>Student</th><th>Guide</th><th>Project &amp; Domain</th><th>Proposal</th><th>Verified vs Target</th><th>Status</th><th>Milestones</th><th>Demo Ready</th><th>Action</th>' +
      '</tr></thead><tbody>' +
      (b.students.length ? b.students.map(function (r) {
        return '<tr>' +
          '<td><code>' + esc(r.Register_No) + '</code></td>' +
          '<td><strong>' + esc(r.Student_Name) + '</strong><br><small>' + esc(r.College_Email) + '</small></td>' +
          '<td>' + esc(r.Guide_Name || 'Unassigned') + '</td>' +
          '<td>' + esc(r.Project_Title || 'Not Registered') + '<br><small>' + esc(r.Domain || '-') + '</small></td>' +
          '<td>' + statusBadge(r.Approval_Status || 'None') + '</td>' +
          '<td><strong>' + r.verified_pct + '%</strong> / ' + r.target_pct + '%<br><small>Reported: ' + r.reported_pct + '% (Var: ' + (r.variance >= 0 ? '+' : '') + r.variance + '%)</small></td>' +
          '<td>' + statusBadge(r.tracking_status) + '</td>' +
          '<td>' + r.milestones_approved + ' / ' + r.milestones_total + '</td>' +
          '<td>' + (r.Demo_Ready ? statusBadge('Approved') : '<span class="badge neutral">No</span>') + '</td>' +
          '<td><button class="btn sm" type="button" onclick="openStudentDossier(\'' + esc(r.Student_ID) + '\', ' + (canEdit ? 'true' : 'false') + ')">' + (canEdit ? 'Inspect &amp; Review' : 'View Dossier') + '</button></td>' +
        '</tr>';
      }).join('') : '<tr><td colspan="10">No students match the selected filters.</td></tr>') +
      '</tbody></table></div></div>';

  const guideSummaryCard =
    '<div class="card"><h3>Guide-Wise Workload &amp; Progress Summary</h3>' +
      '<div class="table-wrap"><table><thead><tr><th>Guide Name</th><th>Designation</th><th>Allotted Students</th><th>Reviews Done</th><th>Avg Verified %</th><th>Delayed Projects</th></tr></thead><tbody>' +
      b.guide_summaries.map(function (gs) {
        return '<tr><td><strong>' + esc(gs.Faculty_Name) + '</strong><br><small>' + esc(gs.College_Email) + '</small></td>' +
          '<td>' + esc(gs.Designation) + '</td><td>' + gs.Student_Count + '</td><td>' + gs.Reviews_Completed + '</td>' +
          '<td>' + gs.Avg_Verified_Pct + '%</td><td>' + (gs.Delayed_Count > 0 ? '<span class="badge red">' + gs.Delayed_Count + '</span>' : '<span class="badge green">0</span>') + '</td></tr>';
      }).join('') +
      '</tbody></table></div></div>';

  el.innerHTML = kpiCards + filterBar + studentsTable + guideSummaryCard;
}

function applyMonitorFilters() {
  state.filters.q = document.getElementById('fltQ').value.trim();
  const gEl = document.getElementById('fltGuide');
  state.filters.guide_id = gEl ? gEl.value : '';
  state.filters.status = document.getElementById('fltStatus').value;
  refreshBootstrap();
}

function clearMonitorFilters() {
  state.filters = { guide_id: '', status: '', missing_update: '', q: '' };
  refreshBootstrap();
}

/* ---------------- STUDENT DOSSIER MODAL (Guide/HoD Review + Dean Read-Only) ---------------- */

async function openStudentDossier(studentId, allowReviewControls) {
  try {
    const d = await API.getStudentDossier(studentId);
    const s = d.student;
    const p = d.project;
    const sum = d.progress_summary;
    const canEdit = allowReviewControls && (state.user.Role === 'Faculty Guide' || state.user.Role === 'HoD');

    document.getElementById('modalTitle').textContent = s.Register_No + ' — ' + s.Student_Name + (canEdit ? '' : ' (Read-Only)');

    const proposalActions = (canEdit && p) ? (
      '<div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap;align-items:center;">' +
        '<input id="propRemarksInput" type="text" placeholder="Proposal review remarks..." style="max-width:340px;" value="' + esc(p.Approval_Remarks || '') + '" />' +
        '<button class="btn sm" onclick="decideProposal(\'' + esc(s.Student_ID) + '\', \'Approved\')">Approve Proposal</button>' +
        '<button class="btn sm danger" onclick="decideProposal(\'' + esc(s.Student_ID) + '\', \'Revision Required\')">Request Revision</button>' +
      '</div>'
    ) : '';

    const reviewForm = canEdit ? (
      '<div class="card" style="background:#f8fbff;"><h3>Record Guide Review &amp; Verification (Section 9.2–9.3)</h3>' +
        '<form onsubmit="handleGuideReviewSubmit(event, \'' + esc(s.Student_ID) + '\')">' +
          '<div class="form-row">' +
            '<div><label>Review Number</label><input name="Review_No" type="number" min="1" value="' + ((d.reviews[0] ? Number(d.reviews[0].Review_No) : 0) + 1) + '" required /></div>' +
            '<div><label>Review Date</label><input name="Review_Date" type="date" value="' + new Date().toISOString().slice(0, 10) + '" required /></div>' +
            '<div><label>Review Status *</label><select name="Status" required>' +
              ['Approved', 'Reviewed', 'Revision required', 'Pending', 'Not ready / absent'].map(function (st) { return '<option value="' + st + '">' + st + '</option>'; }).join('') +
            '</select></div>' +
            '<div><label>Verified Progress (%)</label><input name="Verified_Pct" type="number" min="0" max="100" step="0.5" value="' + sum.verified_pct + '" required /></div>' +
          '</div>' +
          '<div class="form-group"><label>Guide Remarks &amp; Technical Understanding *</label><textarea name="Guide_Remarks" required></textarea></div>' +
          '<div class="form-row">' +
            '<div><label>Strengths</label><input name="Strengths" type="text" /></div>' +
            '<div><label>Corrections / Action Items</label><input name="Corrections" type="text" /></div>' +
          '</div>' +
          '<div class="form-row">' +
            '<div><label>Next Action Target</label><input name="Next_Action" type="text" /></div>' +
            '<div><label>Next Review Date</label><input name="Next_Review_Date" type="date" /></div>' +
          '</div>' +
          '<div class="form-group"><label style="display:flex;align-items:center;gap:8px;"><input name="Demo_Ready_Confirmed" type="checkbox" style="width:auto;" ' + (p && p.Demo_Ready ? 'checked' : '') + ' /> Confirm Project is Demo Ready (application, tests, report &amp; PPT complete)</label></div>' +
          '<button class="btn" type="submit">Save Review &amp; Notify Student/HoD</button>' +
        '</form></div>'
    ) : '';

    const msRows = d.milestones.map(function (m) {
      return '<tr><td>' + m.Sequence_No + '. ' + esc(m.Milestone_Name) + '<br><small>Due: ' + esc(m.Due_Date) + '</small></td>' +
        '<td>' + esc(m.Evidence_Reference || '-') + '</td><td>' + statusBadge(m.Status) + '</td>' +
        '<td>' + (canEdit
          ? '<button class="btn sm" onclick="decideMilestone(\'' + esc(s.Student_ID) + '\', \'' + esc(m.Milestone_ID) + '\', \'Approved\')">Approve</button> ' +
            '<button class="btn sm danger" onclick="decideMilestone(\'' + esc(s.Student_ID) + '\', \'' + esc(m.Milestone_ID) + '\', \'Revision Required\')">Revision</button>'
          : esc(m.Guide_Remarks || '-')) +
        '</td></tr>';
    }).join('');

    document.getElementById('modalBody').innerHTML =
      '<div class="alert info"><strong>Guide:</strong> ' + esc(s.Guide_Name || 'Unassigned') +
      ' | <strong>Target:</strong> ' + sum.target_pct + '% | <strong>Verified:</strong> ' + sum.verified_pct + '% (' + statusBadge(sum.tracking_status) + ')' +
      ' | <strong>Canva:</strong> ' + (d.presentation && d.presentation.Canva_URL ? '<a href="' + esc(d.presentation.Canva_URL) + '" target="_blank" rel="noopener">Open Canva</a>' : 'None') + '</div>' +
      '<div class="card"><h4>Project Proposal</h4>' +
        (p ? '<p><strong>' + esc(p.Project_Title) + '</strong> (' + esc(p.Domain) + ') ' + statusBadge(p.Approval_Status) + '<br>' +
          '<strong>Problem:</strong> ' + esc(p.Problem_Statement) + '<br><strong>Objectives:</strong> ' + esc(p.Objectives) + '<br><strong>Tech Stack:</strong> ' + esc(p.Tech_Stack) + '</p>' + proposalActions
          : '<p>No proposal submitted yet.</p>') +
      '</div>' +
      reviewForm +
      '<div class="card"><h4>Milestones</h4><div class="table-wrap"><table><thead><tr><th>Milestone</th><th>Evidence</th><th>Status</th><th>' + (canEdit ? 'Decision' : 'Remarks') + '</th></tr></thead><tbody>' + msRows + '</tbody></table></div></div>' +
      '<div class="card"><h4>Weekly Progress History</h4>' + renderProgressTableHtml(d.progress_updates) + '</div>' +
      '<div class="card"><h4>Documents &amp; Generated PDF Snapshots</h4>' + renderDocumentsTableHtml(d.documents) + '<hr>' + renderReportsTableHtml(d.generated_reports) + '</div>' +
      '<div class="card"><h4>Review History</h4>' + renderReviewsTableHtml(d.reviews) + '</div>';

    document.getElementById('dossierModal').classList.remove('hidden');
  } catch (err) {
    showToast(err.message, 'err');
  }
}

function closeModal() {
  document.getElementById('dossierModal').classList.add('hidden');
}

/* ---------------- HoD / ADMIN TABS ---------------- */

function renderAllotmentsTab(el) {
  const b = state.bootstrap;
  el.innerHTML = '<div class="card"><h3>Guide Allotment Management (Retains Reassignment History)</h3>' +
    '<form onsubmit="handleAllotmentSubmit(event)" class="form-row" style="align-items:end;">' +
      '<div><label>Student</label><select name="student_id" required>' +
        b.students.map(function (s) { return '<option value="' + esc(s.Student_ID) + '">' + esc(s.Register_No) + ' — ' + esc(s.Student_Name) + ' (Current: ' + esc(s.Guide_Name || 'None') + ')</option>'; }).join('') +
      '</select></div>' +
      '<div><label>Assign Faculty Guide</label><select name="faculty_id" required>' +
        b.guides.map(function (g) { return '<option value="' + esc(g.Faculty_ID) + '">' + esc(g.Faculty_Name) + ' (' + esc(g.Designation) + ')</option>'; }).join('') +
      '</select></div>' +
      '<div><button class="btn" type="submit">Save Guide Allotment</button></div>' +
    '</form></div>' +
    '<div class="card"><h3>Current Active Allotments</h3><div class="table-wrap"><table><thead><tr><th>Reg No</th><th>Student</th><th>Assigned Guide</th><th>Proposal</th></tr></thead><tbody>' +
    b.students.map(function (s) { return '<tr><td>' + esc(s.Register_No) + '</td><td>' + esc(s.Student_Name) + '</td><td>' + esc(s.Guide_Name || 'Unassigned') + '</td><td>' + statusBadge(s.Approval_Status || 'None') + '</td></tr>'; }).join('') +
    '</tbody></table></div></div>';
}

function renderCalendarAndSettingsTab(el, role) {
  const b = state.bootstrap;
  const cfg = b.settings;
  const canEdit = role === 'HoD' || role === 'Administrator';
  const isAdmin = role === 'Administrator';

  const settingsCard = canEdit ? (
    '<div class="card"><h3>Portal Thresholds &amp; Academic Configuration</h3>' +
      '<form onsubmit="handleSettingsSubmit(event)" class="form-row" style="align-items:end;">' +
        '<div><label>On Track Min Variance (%)</label><input name="on_track_min_variance" type="number" value="' + esc(cfg.on_track_min_variance || '-5') + '" /></div>' +
        '<div><label>Attention Min Variance (%)</label><input name="attention_min_variance" type="number" value="' + esc(cfg.attention_min_variance || '-15') + '" /></div>' +
        '<div><label>Evaluation Date Override (Blank = Today)</label><input name="evaluation_date_override" type="date" value="' + esc(cfg.evaluation_date_override || '') + '" /></div>' +
        (isAdmin ? '<div><label>Academic Year</label><input name="academic_year" type="text" value="' + esc(cfg.academic_year || '2026-2027') + '" /></div>' : '') +
        (isAdmin ? '<div><label>Completion Deadline</label><input name="completion_deadline" type="date" value="' + esc(cfg.completion_deadline || '2027-02-28') + '" /></div>' : '') +
        (isAdmin ? '<div><label>Final Demo Date</label><input name="final_demo_date" type="date" value="' + esc(cfg.final_demo_date || '2027-03-01') + '" /></div>' : '') +
        (isAdmin ? '<div><label>Max Upload Size (MB)</label><input name="max_upload_mb" type="number" min="1" max="50" value="' + esc(cfg.max_upload_mb || '10') + '" /></div>' : '') +
        '<div><button class="btn" type="submit">Save Configuration</button></div>' +
      '</form></div>'
  ) : '';

  const msHtml = '<div class="card"><h3>Project Milestones (Section 10)</h3><div class="table-wrap"><table><thead><tr><th>Seq</th><th>Deliverable</th><th>Target Date</th><th>Required Evidence</th>' + (canEdit ? '<th>Update Date</th>' : '') + '</tr></thead><tbody>' +
    b.milestones.map(function (m) {
      return '<tr><td>' + m.Sequence_No + '</td><td><strong>' + esc(m.Milestone_Name) + '</strong></td><td>' + esc(m.Due_Date) + '</td><td>' + esc(m.Required_Evidence) + '</td>' +
        (canEdit ? '<td><form onsubmit="handleMilestoneDateUpdate(event, \'' + esc(m.Milestone_ID) + '\')" style="display:flex;gap:6px;"><input name="due_date" type="date" value="' + esc(m.Due_Date) + '" /><button class="btn sm" type="submit">Save</button></form></td>' : '') +
        '</tr>';
    }).join('') +
    '</tbody></table></div></div>';

  el.innerHTML = settingsCard + msHtml + '<div class="card"><h3>Weekly &amp; Monthly Review Calendar (Section 24)</h3>' + renderCalendarTableHtml(b.review_calendar) + '</div>';
}

function renderNotificationsAndAuditTab(el, role) {
  const b = state.bootstrap;
  el.innerHTML =
    '<div class="card"><h3>Automated Notification Dispatch &amp; Backup (Section 11)</h3>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;">' +
        '<button class="btn sm" onclick="triggerNotif(\'WEEKLY_STUDENT_REMINDER\')">Send Weekly Student Reminder</button>' +
        '<button class="btn sm" onclick="triggerNotif(\'WEEKLY_GUIDE_SUMMARY\')">Send Weekly Guide Summary</button>' +
        '<button class="btn sm" onclick="triggerNotif(\'FORTNIGHTLY_HOD_SUMMARY\')">Send Fortnightly HoD Summary</button>' +
        '<button class="btn sm" onclick="triggerNotif(\'MONTHLY_DEAN_SUMMARY\')">Send Monthly Dean Summary</button>' +
        '<button class="btn sm teal" onclick="triggerNotif(\'PRE_REVIEW_REMINDER\')">Send Pre-Review PDF Reminder</button>' +
        '<button class="btn sm secondary" onclick="API.downloadBackup()">Download Full JSON Backup</button>' +
      '</div>' +
    '</div>' +
    '<div class="card"><h3>Notification Log (' + (b.notification_logs || []).length + ')</h3><div class="table-wrap"><table><thead><tr><th>Sent At</th><th>Recipient</th><th>Type</th><th>Period</th><th>Status</th><th>Action</th></tr></thead><tbody>' +
      (b.notification_logs || []).map(function (n) {
        return '<tr><td>' + esc(n.Sent_At) + '</td><td>' + esc(n.Recipient_Email) + '</td><td>' + esc(n.Type) + '</td><td>' + esc(n.Period_Key) + '</td><td>' + statusBadge(n.Delivery_Status) + '</td>' +
          '<td><button class="btn sm outline" onclick="resendNotif(\'' + esc(n.Notification_ID) + '\')">Manual Resend</button></td></tr>';
      }).join('') +
    '</tbody></table></div></div>' +
    '<div class="card"><h3>Audit Trail (' + (b.audit_logs || []).length + ')</h3><div class="table-wrap"><table><thead><tr><th>Timestamp</th><th>Actor</th><th>Action</th><th>Entity</th><th>Summary</th></tr></thead><tbody>' +
      (b.audit_logs || []).map(function (a) {
        return '<tr><td>' + esc(a.Timestamp) + '</td><td>' + esc(a.Actor_Email) + '</td><td><code>' + esc(a.Action) + '</code></td><td>' + esc(a.Entity_Type + ':' + a.Entity_ID) + '</td><td>' + esc(a.Summary) + '</td></tr>';
      }).join('') +
    '</tbody></table></div></div>';
}

function renderAdminUsersTab(el) {
  const b = state.bootstrap;
  el.innerHTML =
    '<div class="card"><h3>Manage Portal Users &amp; Roles (Administrator Console)</h3>' +
      '<p style="font-size:12.5px;color:var(--muted);">Note: Administrators manage accounts, roles, and active status. Account impersonation is strictly prohibited.</p>' +
      '<form onsubmit="handleAdminUserSubmit(event)" class="form-row" style="align-items:end;">' +
        '<div><label>College Email (@srcw.ac.in)</label><input name="College_Email" type="email" required placeholder="user@srcw.ac.in" /></div>' +
        '<div><label>Display Name</label><input name="Display_Name" type="text" required /></div>' +
        '<div><label>Role</label><select name="Role"><option>Student</option><option>Faculty Guide</option><option>HoD</option><option>Dean</option><option>Administrator</option></select></div>' +
        '<div><label>Register No (for new Student)</label><input name="Register_No" type="text" placeholder="e.g. 24BCS006" /></div>' +
        '<div><label>Status</label><select name="Active_Status"><option>ACTIVE</option><option>INACTIVE</option></select></div>' +
        '<div><button class="btn" type="submit">Create / Update User</button></div>' +
      '</form></div>' +
    '<div class="card"><h3>Registered Users (' + (b.users || []).length + ')</h3><div class="table-wrap"><table><thead><tr><th>User ID</th><th>Email</th><th>Name</th><th>Role</th><th>Dept</th><th>Status</th></tr></thead><tbody>' +
      (b.users || []).map(function (u) {
        return '<tr><td><code>' + esc(u.User_ID) + '</code></td><td>' + esc(u.College_Email) + '</td><td>' + esc(u.Display_Name) + '</td><td>' + esc(u.Role) + '</td><td>' + esc(u.Department_ID) + '</td><td>' + statusBadge(u.Active_Status) + '</td></tr>';
      }).join('') +
    '</tbody></table></div></div>';
}

/* ---------------- SHARED TABLE RENDERERS ---------------- */

function renderCalendarTableHtml(rows) {
  return '<div class="table-wrap"><table><thead><tr><th>Week</th><th>Date</th><th>Type</th><th>Focus</th><th>Target %</th><th>Expected Evidence</th></tr></thead><tbody>' +
    (rows || []).map(function (c) {
      return '<tr><td>Week ' + c.Week_No + '</td><td>' + esc(c.Review_Date) + '</td><td>' + esc(c.Review_Type) + '</td><td>' + esc(c.Review_Focus) + '</td><td><strong>' + c.Target_Pct + '%</strong></td><td>' + esc(c.Expected_Evidence) + '</td></tr>';
    }).join('') +
    '</tbody></table></div>';
}

function renderProgressTableHtml(rows) {
  if (!rows || !rows.length) return '<p style="color:var(--muted);">No weekly updates submitted yet.</p>';
  return '<div class="table-wrap"><table><thead><tr><th>Week</th><th>Date</th><th>Stage</th><th>Work Completed</th><th>Reported / Verified</th><th>Next Plan</th></tr></thead><tbody>' +
    rows.map(function (u) {
      return '<tr><td>Week ' + u.Week_No + '</td><td>' + esc(u.Reporting_Date) + '</td><td>' + esc(u.Stage) + '</td>' +
        '<td>' + esc(u.Work_Completed) + '<br><small>AI Tools: ' + esc(u.AI_Tools_Used || 'None') + '</small></td>' +
        '<td>' + u.Student_Reported_Pct + '% / ' + (u.Guide_Verified_Pct !== null && u.Guide_Verified_Pct !== '' ? '<strong>' + u.Guide_Verified_Pct + '%</strong>' : 'Pending') + '</td>' +
        '<td>' + esc(u.Next_Plan) + '</td></tr>';
    }).join('') +
    '</tbody></table></div>';
}

function renderReviewsTableHtml(rows) {
  if (!rows || !rows.length) return '<p style="color:var(--muted);">No guide reviews recorded yet.</p>';
  return '<div class="table-wrap"><table><thead><tr><th>Review #</th><th>Date</th><th>Status</th><th>Guide Remarks</th><th>Corrections / Next Action</th><th>Next Review</th><th>Reviewer</th></tr></thead><tbody>' +
    rows.map(function (r) {
      return '<tr><td>#' + r.Review_No + '</td><td>' + esc(r.Review_Date) + '</td><td>' + statusBadge(r.Status) + '</td>' +
        '<td>' + esc(r.Guide_Remarks) + '<br><small>Strengths: ' + esc(r.Strengths || '-') + '</small></td>' +
        '<td>' + esc(r.Corrections || '-') + '<br><small>Next: ' + esc(r.Next_Action || '-') + '</small></td>' +
        '<td>' + esc(r.Next_Review_Date || '-') + '</td><td>' + esc(r.Reviewed_By) + '</td></tr>';
    }).join('') +
    '</tbody></table></div>';
}

function renderDocumentsTableHtml(rows) {
  if (!rows || !rows.length) return '<p style="color:var(--muted);">No documents uploaded yet.</p>';
  return '<div class="table-wrap"><table><thead><tr><th>Type</th><th>File Name</th><th>Version</th><th>Size</th><th>Submitted</th><th>Download</th></tr></thead><tbody>' +
    rows.map(function (doc) {
      return '<tr><td>' + esc(doc.Document_Type) + '</td><td>' + esc(doc.File_Name) + '</td><td>v' + doc.Version_No + '</td>' +
        '<td>' + Math.round((doc.File_Size_Bytes || 0) / 1024) + ' KB</td><td>' + esc(doc.Submitted_At) + '</td>' +
        '<td><button class="btn sm outline" type="button" onclick="API.downloadDocument(\'' + esc(doc.Document_ID) + '\')">Download</button></td></tr>';
    }).join('') +
    '</tbody></table></div>';
}

function renderReportsTableHtml(rows) {
  if (!rows || !rows.length) return '<p style="color:var(--muted);">No Review PDF snapshots generated yet.</p>';
  return '<div class="table-wrap"><table><thead><tr><th>Report ID</th><th>Review #</th><th>Generated At</th><th>Generated By</th><th>File</th></tr></thead><tbody>' +
    rows.map(function (r) {
      return '<tr><td><code>' + esc(r.Report_ID) + '</code></td><td>Review #' + r.Review_No + '</td><td>' + esc(r.Generated_At) + '</td><td>' + esc(r.Generated_By) + '</td>' +
        '<td><button class="btn sm teal" type="button" onclick="API.downloadReportPdf(\'' + esc(r.Report_ID) + '\')">Download A4 PDF</button></td></tr>';
    }).join('') +
    '</tbody></table></div>';
}

/* ---------------- FORM HANDLERS ---------------- */

function formToObj(form) {
  const fd = new FormData(form);
  const obj = {};
  fd.forEach(function (val, key) { obj[key] = val; });
  return obj;
}

async function handleProposalSubmit(e) {
  e.preventDefault();
  try {
    await API.submitProposal(formToObj(e.target));
    await refreshBootstrap();
    showToast('Project proposal submitted for guide approval.');
  } catch (err) { showToast(err.message, 'err'); }
}

async function handleProgressSubmit(e) {
  e.preventDefault();
  try {
    const obj = formToObj(e.target);
    obj.Student_Declaration = !!e.target.querySelector('[name="Student_Declaration"]').checked;
    await API.submitProgress(obj);
    await refreshBootstrap();
    showToast('Weekly progress submitted and guide notified.');
  } catch (err) { showToast(err.message, 'err'); }
}

async function handleMilestoneSubmit(e, milestoneId) {
  e.preventDefault();
  try {
    const ev = e.target.querySelector('[name="ev"]').value.trim();
    await API.submitMilestone({ Milestone_ID: milestoneId, Evidence_Reference: ev });
    await refreshBootstrap();
    showToast('Milestone evidence submitted.');
  } catch (err) { showToast(err.message, 'err'); }
}

async function handlePresentationSubmit(e) {
  e.preventDefault();
  try {
    await API.updatePresentation(formToObj(e.target));
    await refreshBootstrap();
    showToast('Presentation links saved (new version).');
  } catch (err) { showToast(err.message, 'err'); }
}

async function handleFileUpload(e) {
  e.preventDefault();
  const file = document.getElementById('uploadFileInput').files[0];
  if (!file) return;
  const docType = e.target.querySelector('[name="Document_Type"]').value;
  const reader = new FileReader();
  reader.onload = async function () {
    try {
      await API.uploadFile({
        Document_Type: docType,
        File_Name: file.name,
        Content_Base64: reader.result
      });
      await refreshBootstrap();
      showToast('File uploaded securely: ' + file.name);
    } catch (err) { showToast(err.message, 'err'); }
  };
  reader.readAsDataURL(file);
}

async function generateMyPdf() {
  try {
    const inp = document.getElementById('pdfReviewNo');
    const revNo = inp ? Number(inp.value) : null;
    const res = await API.generatePdf({ review_no: revNo });
    await refreshBootstrap();
    showToast('Generated immutable PDF: ' + res.report.Report_ID);
    API.downloadReportPdf(res.report.Report_ID);
  } catch (err) { showToast(err.message, 'err'); }
}

async function decideProposal(studentId, decision) {
  try {
    const remarks = document.getElementById('propRemarksInput').value.trim();
    await API.proposalDecision({ student_id: studentId, decision: decision, remarks: remarks });
    await refreshBootstrap();
    await openStudentDossier(studentId, true);
    showToast('Proposal marked ' + decision);
  } catch (err) { showToast(err.message, 'err'); }
}

async function decideMilestone(studentId, milestoneId, decision) {
  try {
    await API.milestoneDecision({ student_id: studentId, milestone_id: milestoneId, decision: decision, remarks: decision + ' by guide.' });
    await refreshBootstrap();
    await openStudentDossier(studentId, true);
    showToast('Milestone ' + decision);
  } catch (err) { showToast(err.message, 'err'); }
}

async function handleGuideReviewSubmit(e, studentId) {
  e.preventDefault();
  try {
    const obj = formToObj(e.target);
    obj.student_id = studentId;
    obj.Demo_Ready_Confirmed = !!e.target.querySelector('[name="Demo_Ready_Confirmed"]').checked;
    await API.recordReview(obj);
    await refreshBootstrap();
    await openStudentDossier(studentId, true);
    showToast('Review recorded and notifications sent.');
  } catch (err) { showToast(err.message, 'err'); }
}

async function handleAllotmentSubmit(e) {
  e.preventDefault();
  try {
    await API.assignAllotment(formToObj(e.target));
    await refreshBootstrap();
    showToast('Guide allotment updated (previous allotment retained in history).');
  } catch (err) { showToast(err.message, 'err'); }
}

async function handleMilestoneDateUpdate(e, milestoneId) {
  e.preventDefault();
  try {
    const due = e.target.querySelector('[name="due_date"]').value;
    await API.updateMilestoneDate({ milestone_id: milestoneId, due_date: due });
    await refreshBootstrap();
    showToast('Milestone target date updated.');
  } catch (err) { showToast(err.message, 'err'); }
}

async function handleSettingsSubmit(e) {
  e.preventDefault();
  try {
    await API.updateSettings(formToObj(e.target));
    await refreshBootstrap();
    showToast('System settings saved.');
  } catch (err) { showToast(err.message, 'err'); }
}

async function handleAdminUserSubmit(e) {
  e.preventDefault();
  try {
    await API.saveUser(formToObj(e.target));
    await refreshBootstrap();
    showToast('User account saved.');
  } catch (err) { showToast(err.message, 'err'); }
}

async function triggerNotif(triggerType) {
  try {
    const res = await API.dispatchNotifications({ trigger_type: triggerType });
    await refreshBootstrap();
    showToast('Dispatched ' + triggerType + ' (' + res.dispatched.length + ' processed).');
  } catch (err) { showToast(err.message, 'err'); }
}

async function resendNotif(notifId) {
  try {
    await API.resendNotification({ notification_id: notifId });
    await refreshBootstrap();
    showToast('Notification resent.');
  } catch (err) { showToast(err.message, 'err'); }
}

window.addEventListener('DOMContentLoaded', initApp);
