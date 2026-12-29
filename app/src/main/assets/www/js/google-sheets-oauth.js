import { normalizeNamaazStatus, SHEET_SCHEMA } from './config.js';

const OAUTH_SCOPES = 'https://www.googleapis.com/auth/drive.file openid email';
const SHEETS_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';
const DRIVE_BASE = 'https://www.googleapis.com/drive/v3/files';
const SPREADSHEET_TITLE = 'FlowSheet Workspace';
const APP_PROP_KEY = 'flowsheetApp';

const SHEET_TO_DATA_KEY = {
  Tasks: 'tasks',
  Notes: 'notes',
  Habits: 'habits',
  Namaaz: 'namaaz'
};

const BOOLEAN_KEYS = new Set(['pinned', 'excused']);
const NAMAAZ_STATUS_KEYS = new Set(['fajr', 'dhuhr', 'asr', 'maghrib', 'isha']);

let tokenClient = null;
let cachedClientId = '';
let accessToken = '';
let tokenExpiresAt = 0;

export function isNativeAndroidAuth() {
  return Boolean(window.FlowSheetNative?.requestGoogleToken);
}

export function isGsiLoaded() {
  return isNativeAndroidAuth() || Boolean(window.google?.accounts?.oauth2?.initTokenClient);
}

export function hasValidToken() {
  return Boolean(accessToken && Date.now() < tokenExpiresAt - 60_000);
}

export function getCachedToken() {
  return hasValidToken() ? accessToken : '';
}

function createApiError(message, status) {
  const err = new Error(message);
  err.status = status;
  return err;
}

async function apiFetch(url, token, options = {}) {
  const headers = {
    Authorization: `Bearer ${token}`,
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers || {})
  };

  const res = await fetch(url, { ...options, headers });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = null;
  }

  if (!res.ok) {
    const msg = json?.error?.message || `Google API request failed (${res.status})`;
    if (res.status === 401) {
      accessToken = '';
      tokenExpiresAt = 0;
    }
    throw createApiError(msg, res.status);
  }

  return json ?? {};
}

export function requestAccessToken(clientId, { prompt = '' } = {}) {
  // Native Android WebView bridge (bypasses Google's embedded WebView OAuth block)
  if (isNativeAndroidAuth()) {
    return new Promise((resolve, reject) => {
      let settled = false;
      window.__resolveNativeGoogleToken = (token, expiresInSec) => {
        if (settled) return;
        settled = true;
        delete window.__resolveNativeGoogleToken;
        delete window.__rejectNativeGoogleToken;
        if (!token) {
          reject(new Error('Google sign-in returned an empty token'));
          return;
        }
        accessToken = String(token);
        const ttl = Number(expiresInSec) || 3500;
        tokenExpiresAt = Date.now() + ttl * 1000;
        cachedClientId = 'native-android';
        resolve(accessToken);
      };
      window.__rejectNativeGoogleToken = (message) => {
        if (settled) return;
        settled = true;
        delete window.__resolveNativeGoogleToken;
        delete window.__rejectNativeGoogleToken;
        reject(new Error(message || 'Google sign-in cancelled or failed'));
      };
      try {
        window.FlowSheetNative.requestGoogleToken();
      } catch (err) {
        if (!settled) {
          settled = true;
          delete window.__resolveNativeGoogleToken;
          delete window.__rejectNativeGoogleToken;
          reject(new Error(err?.message || 'Could not launch native Google sign-in'));
        }
      }
    });
  }

  const cleanId = String(clientId || '').trim();
  if (!cleanId) {
    return Promise.reject(
      new Error('Add your Google OAuth Client ID in Settings or js/config.js first.')
    );
  }
  if (!isGsiLoaded()) {
    return Promise.reject(
      new Error('Google Sign-In library not loaded yet. Check your internet connection and retry.')
    );
  }

  return new Promise((resolve, reject) => {
    const handleResponse = (resp) => {
      if (resp.error) {
        reject(new Error(resp.error_description || resp.error || 'Google sign-in failed'));
        return;
      }
      accessToken = resp.access_token;
      const expiresInSec = Number(resp.expires_in) || 3500;
      tokenExpiresAt = Date.now() + expiresInSec * 1000;
      resolve(accessToken);
    };

    if (!tokenClient || cachedClientId !== cleanId) {
      cachedClientId = cleanId;
      tokenClient = window.google.accounts.oauth2.initTokenClient({
        client_id: cleanId,
        scope: OAUTH_SCOPES,
        callback: handleResponse,
        error_callback: (err) => {
          reject(new Error(err?.message || 'Google sign-in popup was closed or blocked'));
        }
      });
    } else {
      tokenClient.callback = handleResponse;
    }

    tokenClient.requestAccessToken({ prompt });
  });
}

export async function ensureAccessToken(clientId, { interactive = false, prompt = '' } = {}) {
  if (isNativeAndroidAuth()) {
    if (hasValidToken() && cachedClientId === 'native-android') return accessToken;
    if (!interactive) return '';
    return requestAccessToken('', { prompt });
  }
  if (hasValidToken() && (!clientId || cachedClientId === String(clientId).trim())) {
    return accessToken;
  }
  if (!interactive) return '';
  return requestAccessToken(clientId, { prompt });
}

export function revokeAccessToken() {
  const tok = accessToken;
  accessToken = '';
  tokenExpiresAt = 0;
  if (isNativeAndroidAuth() && window.FlowSheetNative?.clearGoogleToken) {
    try {
      window.FlowSheetNative.clearGoogleToken(tok || '');
    } catch {
      // Ignore bridge cleanup errors
    }
    return;
  }
  if (tok && window.google?.accounts?.oauth2?.revoke) {
    window.google.accounts.oauth2.revoke(tok, () => {});
  }
}

export async function fetchUserEmail(token) {
  try {
    const info = await apiFetch('https://www.googleapis.com/oauth2/v3/userinfo', token);
    return info.email || '';
  } catch {
    return '';
  }
}

function serializeRecord(headers, record) {
  return headers.map((key) => {
    const val = record[key];
    if (val === undefined || val === null) return '';
    if (Array.isArray(val) || typeof val === 'object') {
      return JSON.stringify(val);
    }
    if (typeof val === 'boolean') {
      return val ? 'true' : 'false';
    }
    return String(val);
  });
}

function deserializeRow(sheetHeaders, row) {
  const obj = {};
  sheetHeaders.forEach((rawKey, idx) => {
    const key = String(rawKey || '').trim();
    if (!key) return;
    const val = row[idx];
    if (BOOLEAN_KEYS.has(key)) {
      obj[key] = val === true || String(val).toLowerCase() === 'true';
    } else if (NAMAAZ_STATUS_KEYS.has(key)) {
      obj[key] = normalizeNamaazStatus(val);
    } else if (key === 'targetPerWeek') {
      obj[key] = Number(val) || 5;
    } else if (key === 'completedDates') {
      if (typeof val === 'string' && val.trim()) {
        try {
          obj[key] = JSON.parse(val);
        } catch {
          obj[key] = [];
        }
      } else {
        obj[key] = Array.isArray(val) ? val : [];
      }
    } else {
      obj[key] = val === undefined || val === null ? '' : String(val);
    }
  });
  return obj;
}

function buildSheetUrl(spreadsheetId) {
  return `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;
}

function buildHeaderFormatRequest(sheetId, colCount) {
  return {
    repeatCell: {
      range: {
        sheetId,
        startRowIndex: 0,
        endRowIndex: 1,
        startColumnIndex: 0,
        endColumnIndex: colCount
      },
      cell: {
        userEnteredFormat: {
          textFormat: { bold: true }
        }
      },
      fields: 'userEnteredFormat.textFormat.bold'
    }
  };
}

function buildFreezeHeaderRequest(sheetId) {
  return {
    updateSheetProperties: {
      properties: {
        sheetId,
        gridProperties: { frozenRowCount: 1 }
      },
      fields: 'gridProperties.frozenRowCount'
    }
  };
}

async function ensureSheetTabsAndHeaders(token, spreadsheetId, existingSheets = []) {
  const existingTitles = new Set(existingSheets.map((s) => s.properties?.title));
  const missingNames = Object.keys(SHEET_SCHEMA).filter((name) => !existingTitles.has(name));

  let sheetList = existingSheets;
  if (missingNames.length) {
    const addRes = await apiFetch(`${SHEETS_BASE}/${spreadsheetId}:batchUpdate`, token, {
      method: 'POST',
      body: JSON.stringify({
        requests: missingNames.map((title) => ({
          addSheet: {
            properties: {
              title,
              gridProperties: { frozenRowCount: 1 }
            }
          }
        }))
      })
    });
    const addedSheets = (addRes.replies || [])
      .map((r) => r.addSheet)
      .filter(Boolean);
    sheetList = [...existingSheets, ...addedSheets];
  }

  // Verify header rows exist on all schema tabs
  const ranges = Object.keys(SHEET_SCHEMA).map((name) => `${encodeURIComponent(name)}!1:1`);
  const headerRes = await apiFetch(
    `${SHEETS_BASE}/${spreadsheetId}/values:batchGet?ranges=${ranges.join('&ranges=')}`,
    token
  );

  const valueUpdates = [];
  const formatRequests = [];
  const sheetByTitle = new Map(sheetList.map((s) => [s.properties?.title, s.properties?.sheetId]));

  Object.keys(SHEET_SCHEMA).forEach((name, idx) => {
    const vr = headerRes.valueRanges?.[idx];
    const row = vr?.values?.[0] || [];
    const isEmpty = row.every((cell) => String(cell || '').trim() === '');
    if (isEmpty) {
      valueUpdates.push({
        range: `${name}!A1`,
        values: [SHEET_SCHEMA[name]]
      });
      const sheetId = sheetByTitle.get(name);
      if (typeof sheetId === 'number') {
        formatRequests.push(buildHeaderFormatRequest(sheetId, SHEET_SCHEMA[name].length));
        formatRequests.push(buildFreezeHeaderRequest(sheetId));
      }
    }
  });

  if (valueUpdates.length) {
    await apiFetch(`${SHEETS_BASE}/${spreadsheetId}/values:batchUpdate`, token, {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'RAW',
        data: valueUpdates
      })
    });
  }

  if (formatRequests.length) {
    await apiFetch(`${SHEETS_BASE}/${spreadsheetId}:batchUpdate`, token, {
      method: 'POST',
      body: JSON.stringify({ requests: formatRequests })
    });
  }
}

async function createFlowSheet(token) {
  const sheetNames = Object.keys(SHEET_SCHEMA);
  const createBody = {
    properties: { title: SPREADSHEET_TITLE },
    sheets: sheetNames.map((title) => ({
      properties: {
        title,
        gridProperties: { frozenRowCount: 1 }
      }
    }))
  };

  const created = await apiFetch(SHEETS_BASE, token, {
    method: 'POST',
    body: JSON.stringify(createBody)
  });

  const spreadsheetId = created.spreadsheetId;
  const spreadsheetUrl = created.spreadsheetUrl || buildSheetUrl(spreadsheetId);
  const sheets = created.sheets || [];

  // Write headers
  await apiFetch(`${SHEETS_BASE}/${spreadsheetId}/values:batchUpdate`, token, {
    method: 'POST',
    body: JSON.stringify({
      valueInputOption: 'RAW',
      data: sheetNames.map((name) => ({
        range: `${name}!A1`,
        values: [SHEET_SCHEMA[name]]
      }))
    })
  });

  // Bold header rows
  const formatRequests = sheets
    .filter((s) => typeof s.properties?.sheetId === 'number' && SHEET_SCHEMA[s.properties.title])
    .map((s) =>
      buildHeaderFormatRequest(s.properties.sheetId, SHEET_SCHEMA[s.properties.title].length)
    );
  if (formatRequests.length) {
    await apiFetch(`${SHEETS_BASE}/${spreadsheetId}:batchUpdate`, token, {
      method: 'POST',
      body: JSON.stringify({ requests: formatRequests })
    });
  }

  // Tag file with appProperties so it can be rediscovered on other devices
  await apiFetch(`${DRIVE_BASE}/${spreadsheetId}?fields=id`, token, {
    method: 'PATCH',
    body: JSON.stringify({
      appProperties: { [APP_PROP_KEY]: 'true' }
    })
  });

  return {
    spreadsheetId,
    spreadsheetUrl,
    title: created.properties?.title || SPREADSHEET_TITLE,
    created: true
  };
}

async function findExistingFlowSheetOnDrive(token) {
  const q = `mimeType='application/vnd.google-apps.spreadsheet' and trashed=false and appProperties has { key='${APP_PROP_KEY}' and value='true' }`;
  const url = `${DRIVE_BASE}?q=${encodeURIComponent(q)}&fields=files(id,name,webViewLink)&orderBy=modifiedTime desc&pageSize=1`;
  const res = await apiFetch(url, token);
  return res.files?.[0] || null;
}

export async function findOrCreateFlowSheet(token, preferredSheetId = '') {
  // 1. Check cached sheet ID first
  if (preferredSheetId) {
    try {
      const meta = await apiFetch(
        `${SHEETS_BASE}/${preferredSheetId}?fields=spreadsheetId,spreadsheetUrl,properties.title,sheets.properties`,
        token
      );
      await ensureSheetTabsAndHeaders(token, meta.spreadsheetId, meta.sheets || []);
      return {
        spreadsheetId: meta.spreadsheetId,
        spreadsheetUrl: meta.spreadsheetUrl || buildSheetUrl(meta.spreadsheetId),
        title: meta.properties?.title || SPREADSHEET_TITLE,
        created: false
      };
    } catch (err) {
      if (err.status !== 404 && err.status !== 403) throw err;
    }
  }

  // 2. Search Drive for an existing FlowSheet spreadsheet created by this app
  const existing = await findExistingFlowSheetOnDrive(token);
  if (existing?.id) {
    const meta = await apiFetch(
      `${SHEETS_BASE}/${existing.id}?fields=spreadsheetId,spreadsheetUrl,properties.title,sheets.properties`,
      token
    );
    await ensureSheetTabsAndHeaders(token, meta.spreadsheetId, meta.sheets || []);
    return {
      spreadsheetId: meta.spreadsheetId,
      spreadsheetUrl: meta.spreadsheetUrl || existing.webViewLink || buildSheetUrl(meta.spreadsheetId),
      title: meta.properties?.title || existing.name || SPREADSHEET_TITLE,
      created: false
    };
  }

  // 3. Otherwise create a brand-new Sheet with all tabs & headers
  return createFlowSheet(token);
}

export async function readAllFromGoogleSheet(token, spreadsheetId) {
  const sheetNames = Object.keys(SHEET_SCHEMA);
  const ranges = sheetNames.map((name) => `${encodeURIComponent(name)}!A1:Z`);
  const res = await apiFetch(
    `${SHEETS_BASE}/${spreadsheetId}/values:batchGet?ranges=${ranges.join('&ranges=')}`,
    token
  );

  const data = { tasks: [], notes: [], habits: [], namaaz: [] };
  sheetNames.forEach((sheetName, idx) => {
    const allRows = res.valueRanges?.[idx]?.values || [];
    const headerRow = allRows.length ? allRows[0] : SHEET_SCHEMA[sheetName];
    const dataRows = allRows.length > 1 ? allRows.slice(1) : [];
    const dataKey = SHEET_TO_DATA_KEY[sheetName];
    data[dataKey] = dataRows
      .filter((row) => row && String(row[0] || '').trim() !== '')
      .map((row) => deserializeRow(headerRow, row));
  });

  return data;
}

export async function writeAllToGoogleSheet(token, spreadsheetId, data) {
  const sheetNames = Object.keys(SHEET_SCHEMA);

  await apiFetch(`${SHEETS_BASE}/${spreadsheetId}/values:batchClear`, token, {
    method: 'POST',
    body: JSON.stringify({
      ranges: sheetNames.map((name) => `${name}!A2:Z`)
    })
  });

  const updates = sheetNames.map((sheetName) => {
    const headers = SHEET_SCHEMA[sheetName];
    const records = Array.isArray(data[SHEET_TO_DATA_KEY[sheetName]])
      ? data[SHEET_TO_DATA_KEY[sheetName]]
      : [];
    const values = [headers, ...records.map((rec) => serializeRecord(headers, rec))];
    return {
      range: `${sheetName}!A1`,
      values
    };
  });

  await apiFetch(`${SHEETS_BASE}/${spreadsheetId}/values:batchUpdate`, token, {
    method: 'POST',
    body: JSON.stringify({
      valueInputOption: 'RAW',
      data: updates
    })
  });
}

function recordTimestamp(record) {
  const stamp = record?.updatedAt || record?.createdAt || '';
  const ms = stamp ? Date.parse(stamp) : 0;
  return Number.isNaN(ms) ? 0 : ms;
}

export function mergeDataWithRemote(localData, remoteData, pendingOps = []) {
  const deletedBySheet = {};
  const pendingUpserts = {};

  pendingOps.forEach((op) => {
    if (!op?.sheet) return;
    if (op.type === 'delete' && op.id) {
      if (!deletedBySheet[op.sheet]) deletedBySheet[op.sheet] = new Set();
      deletedBySheet[op.sheet].add(String(op.id));
    } else if (op.type === 'upsert' && op.record?.id) {
      if (!pendingUpserts[op.sheet]) pendingUpserts[op.sheet] = new Map();
      pendingUpserts[op.sheet].set(String(op.record.id), op.record);
    }
  });

  const merged = {};
  Object.entries(SHEET_TO_DATA_KEY).forEach(([sheetName, dataKey]) => {
    const localList = Array.isArray(localData?.[dataKey]) ? localData[dataKey] : [];
    const remoteList = Array.isArray(remoteData?.[dataKey]) ? remoteData[dataKey] : [];
    const deletedSet = deletedBySheet[sheetName] || new Set();
    const upsertMap = pendingUpserts[sheetName] || new Map();

    const byId = new Map();

    remoteList.forEach((rec) => {
      if (!rec?.id) return;
      const id = String(rec.id);
      if (deletedSet.has(id)) return;
      byId.set(id, rec);
    });

    localList.forEach((rec) => {
      if (!rec?.id) return;
      const id = String(rec.id);
      if (deletedSet.has(id)) return;
      const remoteRec = byId.get(id);
      if (!remoteRec || upsertMap.has(id) || recordTimestamp(rec) >= recordTimestamp(remoteRec)) {
        byId.set(id, rec);
      }
    });

    merged[dataKey] = Array.from(byId.values());
  });

  return merged;
}
