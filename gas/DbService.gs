/**
 * Google Sheets Database Abstraction Layer with ScriptLock concurrency protection.
 */

function getSpreadsheet_() {
  const propId = PropertiesService.getScriptProperties().getProperty('MASTER_SHEET_ID');
  if (propId) {
    return SpreadsheetApp.openById(propId);
  }
  const active = SpreadsheetApp.getActiveSpreadsheet();
  if (!active) {
    throw new Error('MASTER_SHEET_ID Script Property not set and no bound spreadsheet found.');
  }
  return active;
}

function getTableRows_(sheetName) {
  const ss = getSpreadsheet_();
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet) return [];
  const data = sheet.getDataRange().getValues();
  if (data.length < 2) return [];
  const headers = data[0].map(function (h) { return String(h).trim(); });
  const rows = [];
  for (var i = 1; i < data.length; i++) {
    var rowObj = { _rowIndex: i + 1 };
    var hasValue = false;
    for (var c = 0; c < headers.length; c++) {
      var val = data[i][c];
      if (val instanceof Date) {
        val = val.toISOString();
      }
      if (val !== '' && val !== null && val !== undefined) {
        hasValue = true;
      }
      rowObj[headers[c]] = val;
    }
    if (hasValue) rows.push(rowObj);
  }
  return rows;
}

function appendTableRow_(sheetName, recordObj) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const ss = getSpreadsheet_();
    const sheet = ss.getSheetByName(sheetName);
    if (!sheet) throw new Error('Missing table sheet: ' + sheetName);
    const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0]
      .map(function (h) { return String(h).trim(); });
    const row = headers.map(function (h) {
      return recordObj[h] !== undefined && recordObj[h] !== null ? recordObj[h] : '';
    });
    sheet.appendRow(row);
    return recordObj;
  } finally {
    lock.releaseLock();
  }
}

function updateTableRowByKey_(sheetName, keyCol, keyVal, updatesObj) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const ss = getSpreadsheet_();
    const sheet = ss.getSheetByName(sheetName);
    if (!sheet) throw new Error('Missing table sheet: ' + sheetName);
    const data = sheet.getDataRange().getValues();
    if (data.length < 2) return false;
    const headers = data[0].map(function (h) { return String(h).trim(); });
    const keyIdx = headers.indexOf(keyCol);
    if (keyIdx === -1) throw new Error('Key column not found: ' + keyCol);

    var updated = false;
    for (var r = 1; r < data.length; r++) {
      if (String(data[r][keyIdx]) === String(keyVal)) {
        Object.keys(updatesObj).forEach(function (col) {
          var cIdx = headers.indexOf(col);
          if (cIdx !== -1) {
            sheet.getRange(r + 1, cIdx + 1).setValue(updatesObj[col]);
          }
        });
        updated = true;
      }
    }
    return updated;
  } finally {
    lock.releaseLock();
  }
}

function upsertSetting_(key, value, actorEmail) {
  const rows = getTableRows_(TABLES.SETTINGS);
  const existing = rows.find(function (r) { return r.Setting_Key === key; });
  const now = nowIso_();
  if (existing) {
    updateTableRowByKey_(TABLES.SETTINGS, 'Setting_Key', key, {
      Setting_Value: String(value),
      Updated_By: actorEmail,
      Updated_At: now
    });
  } else {
    appendTableRow_(TABLES.SETTINGS, {
      Setting_Key: key,
      Setting_Value: String(value),
      Updated_By: actorEmail,
      Updated_At: now
    });
  }
}

function getSettingsMap_() {
  const map = {};
  getTableRows_(TABLES.SETTINGS).forEach(function (r) {
    map[r.Setting_Key] = String(r.Setting_Value || '');
  });
  return map;
}

function logAudit_(actorEmail, action, entityType, entityId, summary) {
  try {
    appendTableRow_(TABLES.AUDIT, {
      Audit_ID: makePortalId_('AUD'),
      Actor_Email: actorEmail,
      Action: action,
      Entity_Type: entityType,
      Entity_ID: entityId,
      Timestamp: nowIso_(),
      Summary: summary
    });
  } catch (e) {
    console.error('Audit log write failed:', e);
  }
}
