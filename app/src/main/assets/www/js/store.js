import {
  DEFAULT_PRAYER_SETTINGS,
  DEFAULT_QAZA_COUNTS,
  DEFAULT_SETTINGS,
  GOOGLE_OAUTH_CLIENT_ID,
  NAMAAZ_LIST,
  normalizeNamaazStatus,
  STORAGE_KEYS
} from './config.js';
import {
  ensureAccessToken,
  fetchUserEmail,
  findOrCreateFlowSheet,
  hasValidToken,
  isNativeAndroidAuth,
  mergeDataWithRemote,
  readAllFromGoogleSheet,
  requestAccessToken,
  revokeAccessToken,
  writeAllToGoogleSheet
} from './google-sheets-oauth.js';
import {
  deleteSheetRecord,
  fetchAllFromSheet,
  replaceAllInSheet,
  syncNotionData,
  upsertSheetRecord
} from './sheets-api.js';
import { offsetISO, todayISO, uid } from './utils.js';

const listeners = new Set();

function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function saveJson(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function createStarterData() {
  const now = new Date().toISOString();
  const today = todayISO();
  return {
    tasks: [
      {
        id: uid(),
        title: 'Connect Google Sheet in Settings',
        notes: 'Paste your Apps Script Web App URL to sync across phone and desktop.',
        status: 'todo',
        priority: 'high',
        dueDate: today,
        createdAt: now,
        updatedAt: now
      },
      {
        id: uid(),
        title: 'Plan top 3 priorities for today',
        notes: 'Keep your focus list realistic and actionable.',
        status: 'in-progress',
        priority: 'medium',
        dueDate: today,
        createdAt: now,
        updatedAt: now
      },
      {
        id: uid(),
        title: 'Review completed tasks',
        notes: 'Switch to Board view to drag or tap tasks across columns.',
        status: 'done',
        priority: 'low',
        dueDate: '',
        createdAt: now,
        updatedAt: now
      }
    ],
    notes: [
      {
        id: uid(),
        title: 'Daily Scratchpad',
        content: 'Jot down quick ideas, meeting notes, or reminders here.',
        color: 'amber',
        pinned: true,
        createdAt: now,
        updatedAt: now
      }
    ],
    habits: [
      {
        id: uid(),
        name: 'Deep Work (45 min)',
        targetPerWeek: 5,
        completedDates: [
          offsetISO(12),
          offsetISO(11),
          offsetISO(9),
          offsetISO(7),
          offsetISO(6),
          offsetISO(4),
          offsetISO(3),
          offsetISO(2),
          offsetISO(1),
          today
        ],
        createdAt: now,
        updatedAt: now
      },
      {
        id: uid(),
        name: 'Evening Walk / Stretch',
        targetPerWeek: 6,
        completedDates: [offsetISO(10), offsetISO(8), offsetISO(5), offsetISO(3), offsetISO(1)],
        createdAt: now,
        updatedAt: now
      }
    ],
    namaaz: []
  };
}

function normalizeNamaazRecord(record) {
  if (!record || typeof record !== 'object') return record;
  const dateStr = record.date || record.id || '';
  return {
    ...record,
    id: dateStr,
    date: dateStr,
    fajr: normalizeNamaazStatus(record.fajr),
    dhuhr: normalizeNamaazStatus(record.dhuhr),
    asr: normalizeNamaazStatus(record.asr),
    maghrib: normalizeNamaazStatus(record.maghrib),
    isha: normalizeNamaazStatus(record.isha),
    excused: Boolean(record.excused),
    notes: String(record.notes || '').trim()
  };
}

function loadInitialData() {
  if (!localStorage.getItem(STORAGE_KEYS.INITIALIZED)) {
    const starter = createStarterData();
    saveJson(STORAGE_KEYS.DATA, starter);
    localStorage.setItem(STORAGE_KEYS.INITIALIZED, '1');
    return starter;
  }
  const saved = loadJson(STORAGE_KEYS.DATA, {});
  return {
    tasks: Array.isArray(saved.tasks) ? saved.tasks : [],
    notes: Array.isArray(saved.notes) ? saved.notes : [],
    habits: Array.isArray(saved.habits) ? saved.habits : [],
    namaaz: Array.isArray(saved.namaaz) ? saved.namaaz.map(normalizeNamaazRecord) : []
  };
}

const savedSettingsRaw = loadJson(STORAGE_KEYS.SETTINGS, {});
const initialSettings = {
  ...DEFAULT_SETTINGS,
  ...savedSettingsRaw,
  prayerSettings: {
    ...DEFAULT_PRAYER_SETTINGS,
    ...(savedSettingsRaw.prayerSettings || {}),
    adjustments: {
      ...DEFAULT_PRAYER_SETTINGS.adjustments,
      ...(savedSettingsRaw.prayerSettings?.adjustments || {})
    },
    reminders: {
      ...DEFAULT_PRAYER_SETTINGS.reminders,
      ...(savedSettingsRaw.prayerSettings?.reminders || {})
    }
  },
  qazaBacklog: {
    ...DEFAULT_QAZA_COUNTS,
    ...(savedSettingsRaw.qazaBacklog || {})
  },
  qazaMadeUp: {
    ...DEFAULT_QAZA_COUNTS,
    ...(savedSettingsRaw.qazaMadeUp || {})
  }
};

const initialPendingOps = loadJson(STORAGE_KEYS.PENDING_OPS, []);

function computeInitialSyncStatus(settings, pendingOps) {
  if (pendingOps.length && (settings.googleSheetId || settings.sheetsUrl)) {
    return 'pending';
  }
  if (settings.googleSheetId) return 'ready';
  if (settings.sheetsUrl) return 'synced';
  return 'local';
}

const state = {
  data: loadInitialData(),
  settings: initialSettings,
  pendingOps: initialPendingOps,
  activeView: 'home',
  kanbanColumn: 'todo',
  taskFilter: 'all',
  taskSearch: '',
  noteSearch: '',
  heatmapScope: 'all',
  selectedHeatmapDate: todayISO(),
  selectedNamaazDate: todayISO(),
  namaazTab: 'today',
  namaazCalendarMonth: todayISO().slice(0, 7),
  syncStatus: computeInitialSyncStatus(initialSettings, initialPendingOps),
  lastSyncError: '',
  lastSyncedAt: ''
};

let oauthAutoSyncTimer = null;
let oauthSyncInFlight = null;

export function getEffectiveGoogleClientId() {
  return String(state.settings.googleClientId || GOOGLE_OAUTH_CLIENT_ID || '').trim();
}

export function getActiveSyncProvider() {
  if (state.settings.googleSheetId) return 'oauth';
  if (state.settings.sheetsUrl) return 'apps-script';
  return 'none';
}

function notify() {
  listeners.forEach((fn) => fn(state));
}

function persistData() {
  saveJson(STORAGE_KEYS.DATA, state.data);
}

function persistPendingOps() {
  saveJson(STORAGE_KEYS.PENDING_OPS, state.pendingOps);
}

function enqueueOp(op) {
  // Collapse older ops on the same sheet+id to keep queue minimal
  const id = op.id || op.record?.id;
  state.pendingOps = state.pendingOps.filter(
    (item) => !(item.sheet === op.sheet && (item.id || item.record?.id) === id)
  );
  state.pendingOps.push(op);
  persistPendingOps();
}

async function flushPendingOps() {
  const { sheetsUrl, syncToken } = state.settings;
  if (!sheetsUrl) {
    state.syncStatus = 'local';
    notify();
    return;
  }
  if (!state.pendingOps.length) return;

  state.syncStatus = 'syncing';
  state.lastSyncError = '';
  notify();

  const queue = [...state.pendingOps];
  for (let i = 0; i < queue.length; i++) {
    const op = queue[i];
    try {
      if (op.type === 'upsert') {
        await upsertSheetRecord(sheetsUrl, syncToken, op.sheet, op.record);
      } else if (op.type === 'delete') {
        await deleteSheetRecord(sheetsUrl, syncToken, op.sheet, op.id);
      }
      state.pendingOps.shift();
      persistPendingOps();
    } catch (err) {
      state.syncStatus = 'error';
      state.lastSyncError = err.message || 'Sync failed';
      notify();
      throw err;
    }
  }

  state.syncStatus = 'synced';
  state.lastSyncedAt = new Date().toISOString();
  notify();
}

function scheduleRemoteSync(op) {
  const provider = getActiveSyncProvider();
  if (provider === 'none') {
    state.syncStatus = 'local';
    notify();
    return;
  }

  enqueueOp(op);

  if (provider === 'oauth') {
    if (hasValidToken()) {
      clearTimeout(oauthAutoSyncTimer);
      oauthAutoSyncTimer = setTimeout(() => {
        syncWithGoogleOAuth({ interactive: false }).catch(() => {
          // Error status already captured in state for the UI indicator
        });
      }, 650);
    } else {
      state.syncStatus = 'pending';
      notify();
    }
    return;
  }

  flushPendingOps().catch(() => {
    // Error status already captured in state for the UI indicator
  });
}

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getState() {
  return state;
}

export function setUiState(patch) {
  Object.assign(state, patch);
  notify();
}

export function updateSettings(patch) {
  state.settings = { ...state.settings, ...patch };
  saveJson(STORAGE_KEYS.SETTINGS, state.settings);
  const provider = getActiveSyncProvider();
  if (provider === 'none') {
    state.syncStatus = 'local';
    state.lastSyncError = '';
  } else if (state.syncStatus === 'local') {
    state.syncStatus = state.pendingOps.length ? 'pending' : provider === 'oauth' ? 'ready' : 'synced';
  }
  notify();
}

/* Tasks CRUD */
export function saveTask(input) {
  const now = new Date().toISOString();
  const existingIdx = input.id ? state.data.tasks.findIndex((t) => t.id === input.id) : -1;
  let record;

  if (existingIdx >= 0) {
    record = { ...state.data.tasks[existingIdx], ...input, updatedAt: now };
    state.data.tasks[existingIdx] = record;
  } else {
    record = {
      id: uid(),
      title: input.title.trim(),
      notes: (input.notes || '').trim(),
      status: input.status || 'todo',
      priority: input.priority || 'medium',
      dueDate: input.dueDate || '',
      createdAt: now,
      updatedAt: now
    };
    state.data.tasks.unshift(record);
  }

  persistData();
  notify();
  scheduleRemoteSync({ type: 'upsert', sheet: 'Tasks', record });
  return record;
}

export function setTaskStatus(taskId, status) {
  const task = state.data.tasks.find((t) => t.id === taskId);
  if (!task || task.status === status) return;
  saveTask({ ...task, status });
}

export function toggleTaskDone(taskId) {
  const task = state.data.tasks.find((t) => t.id === taskId);
  if (!task) return;
  const nextStatus = task.status === 'done' ? 'todo' : 'done';
  saveTask({ ...task, status: nextStatus });
}

export function deleteTask(taskId) {
  state.data.tasks = state.data.tasks.filter((t) => t.id !== taskId);
  persistData();
  notify();
  scheduleRemoteSync({ type: 'delete', sheet: 'Tasks', id: taskId });
}

/* Notes CRUD */
export function saveNote(input) {
  const now = new Date().toISOString();
  const existingIdx = input.id ? state.data.notes.findIndex((n) => n.id === input.id) : -1;
  let record;

  if (existingIdx >= 0) {
    record = { ...state.data.notes[existingIdx], ...input, updatedAt: now };
    state.data.notes[existingIdx] = record;
  } else {
    record = {
      id: uid(),
      title: input.title.trim() || 'Untitled Note',
      content: (input.content || '').trim(),
      color: input.color || 'default',
      pinned: Boolean(input.pinned),
      createdAt: now,
      updatedAt: now
    };
    state.data.notes.unshift(record);
  }

  persistData();
  notify();
  scheduleRemoteSync({ type: 'upsert', sheet: 'Notes', record });
  return record;
}

export function toggleNotePin(noteId) {
  const note = state.data.notes.find((n) => n.id === noteId);
  if (!note) return;
  saveNote({ ...note, pinned: !note.pinned });
}

export function deleteNote(noteId) {
  state.data.notes = state.data.notes.filter((n) => n.id !== noteId);
  persistData();
  notify();
  scheduleRemoteSync({ type: 'delete', sheet: 'Notes', id: noteId });
}

/* Habits CRUD */
export function saveHabit(input) {
  const now = new Date().toISOString();
  const existingIdx = input.id ? state.data.habits.findIndex((h) => h.id === input.id) : -1;
  let record;

  if (existingIdx >= 0) {
    record = { ...state.data.habits[existingIdx], ...input, updatedAt: now };
    state.data.habits[existingIdx] = record;
  } else {
    record = {
      id: uid(),
      name: input.name.trim(),
      targetPerWeek: Number(input.targetPerWeek) || 5,
      completedDates: [],
      createdAt: now,
      updatedAt: now
    };
    state.data.habits.unshift(record);
  }

  persistData();
  notify();
  scheduleRemoteSync({ type: 'upsert', sheet: 'Habits', record });
  return record;
}

/**
 * Habits can ONLY be marked done/undone for today's local date.
 */
export function toggleHabitToday(habitId) {
  const habit = state.data.habits.find((h) => h.id === habitId);
  if (!habit) return false;
  const today = todayISO();
  const set = new Set(habit.completedDates || []);
  const markedDone = !set.has(today);
  if (markedDone) {
    set.add(today);
  } else {
    set.delete(today);
  }
  const completedDates = Array.from(set).sort();
  saveHabit({ ...habit, completedDates });
  return markedDone;
}

export function toggleHabitDate(habitId, dateStr) {
  if (dateStr !== todayISO()) return false;
  return toggleHabitToday(habitId);
}

export function deleteHabit(habitId) {
  state.data.habits = state.data.habits.filter((h) => h.id !== habitId);
  persistData();
  notify();
  scheduleRemoteSync({ type: 'delete', sheet: 'Habits', id: habitId });
}

/* Namaaz Tracker CRUD */
export function getNamaazRecord(dateStr) {
  const target = dateStr || todayISO();
  const found = state.data.namaaz.find((r) => r.date === target || r.id === target);
  if (found) return normalizeNamaazRecord(found);
  return {
    id: target,
    date: target,
    fajr: '',
    dhuhr: '',
    asr: '',
    maghrib: '',
    isha: '',
    excused: false,
    notes: ''
  };
}

function saveNamaazRecord(input) {
  const now = new Date().toISOString();
  const dateStr = input.date || input.id || todayISO();
  const existingIdx = state.data.namaaz.findIndex(
    (r) => r.date === dateStr || r.id === dateStr
  );
  const base = existingIdx >= 0 ? normalizeNamaazRecord(state.data.namaaz[existingIdx]) : { createdAt: now };
  const record = {
    id: dateStr,
    date: dateStr,
    fajr: normalizeNamaazStatus(input.fajr !== undefined ? input.fajr : base.fajr),
    dhuhr: normalizeNamaazStatus(input.dhuhr !== undefined ? input.dhuhr : base.dhuhr),
    asr: normalizeNamaazStatus(input.asr !== undefined ? input.asr : base.asr),
    maghrib: normalizeNamaazStatus(input.maghrib !== undefined ? input.maghrib : base.maghrib),
    isha: normalizeNamaazStatus(input.isha !== undefined ? input.isha : base.isha),
    excused: Boolean(input.excused !== undefined ? input.excused : base.excused),
    notes: String(input.notes ?? base.notes ?? '').trim(),
    createdAt: base.createdAt || now,
    updatedAt: now
  };

  if (existingIdx >= 0) {
    state.data.namaaz[existingIdx] = record;
  } else {
    state.data.namaaz.unshift(record);
  }

  persistData();
  notify();
  scheduleRemoteSync({ type: 'upsert', sheet: 'Namaaz', record });
  return record;
}

export function setNamaazPrayerStatus(dateStr, prayerId, status) {
  const valid = NAMAAZ_LIST.some((p) => p.id === prayerId);
  if (!valid) return '';
  const target = dateStr || todayISO();
  if (target > todayISO()) return '';

  const normalized = normalizeNamaazStatus(status);
  const current = getNamaazRecord(target);
  const nextStatus = current[prayerId] === normalized ? '' : normalized;
  saveNamaazRecord({ ...current, date: target, excused: false, [prayerId]: nextStatus });
  return nextStatus;
}

export function toggleNamaazPrayer(dateStr, prayerId) {
  const valid = NAMAAZ_LIST.some((p) => p.id === prayerId);
  if (!valid) return false;
  const target = dateStr || todayISO();
  if (target > todayISO()) return false;

  const current = getNamaazRecord(target);
  const isAlreadyPrayed = Boolean(current[prayerId] && current[prayerId] !== 'missed');
  const nextStatus = isAlreadyPrayed ? '' : 'on-time';
  saveNamaazRecord({ ...current, date: target, excused: false, [prayerId]: nextStatus });
  return Boolean(nextStatus);
}

export function setAllNamaazForDate(dateStr, status = 'on-time') {
  const target = dateStr || todayISO();
  if (target > todayISO()) return;

  const normalized =
    status === true ? 'on-time' : status === false ? '' : normalizeNamaazStatus(status);
  const current = getNamaazRecord(target);
  const patch = { ...current, date: target, excused: false };
  NAMAAZ_LIST.forEach((p) => {
    patch[p.id] = normalized;
  });
  saveNamaazRecord(patch);
}

export function toggleNamaazExcusedDay(dateStr) {
  const target = dateStr || todayISO();
  if (target > todayISO()) return false;
  const current = getNamaazRecord(target);
  const nextExcused = !current.excused;
  saveNamaazRecord({ ...current, date: target, excused: nextExcused });
  return nextExcused;
}

export function updatePrayerSettings(patch) {
  const prev = state.settings.prayerSettings || DEFAULT_PRAYER_SETTINGS;
  const next = {
    ...prev,
    ...patch,
    adjustments: {
      ...DEFAULT_PRAYER_SETTINGS.adjustments,
      ...(prev.adjustments || {}),
      ...(patch.adjustments || {})
    },
    reminders: {
      ...DEFAULT_PRAYER_SETTINGS.reminders,
      ...(prev.reminders || {}),
      ...(patch.reminders || {})
    }
  };
  updateSettings({ prayerSettings: next });
  return next;
}

export function updateQazaBacklog(backlogPatch) {
  const next = { ...DEFAULT_QAZA_COUNTS, ...(state.settings.qazaBacklog || {}) };
  NAMAAZ_LIST.forEach((p) => {
    if (backlogPatch[p.id] !== undefined) {
      next[p.id] = Math.max(0, Math.floor(Number(backlogPatch[p.id]) || 0));
    }
  });
  updateSettings({ qazaBacklog: next });
  return next;
}

export function adjustQazaMadeUp(prayerId, delta = 1) {
  if (!NAMAAZ_LIST.some((p) => p.id === prayerId)) return 0;
  const current = { ...DEFAULT_QAZA_COUNTS, ...(state.settings.qazaMadeUp || {}) };
  const nextVal = Math.max(0, Math.floor(Number(current[prayerId] || 0) + delta));
  current[prayerId] = nextVal;
  updateSettings({ qazaMadeUp: current });
  return nextVal;
}

export function getQazaSummary() {
  const backlog = { ...DEFAULT_QAZA_COUNTS, ...(state.settings.qazaBacklog || {}) };
  const madeUp = { ...DEFAULT_QAZA_COUNTS, ...(state.settings.qazaMadeUp || {}) };
  const missedLogged = { ...DEFAULT_QAZA_COUNTS };
  const pending = { ...DEFAULT_QAZA_COUNTS };
  let totalPending = 0;

  (state.data.namaaz || []).forEach((raw) => {
    const r = normalizeNamaazRecord(raw);
    if (!r || r.excused) return;
    NAMAAZ_LIST.forEach((p) => {
      if (r[p.id] === 'missed') missedLogged[p.id] += 1;
    });
  });

  NAMAAZ_LIST.forEach((p) => {
    const count = Math.max(0, Number(backlog[p.id] || 0) + missedLogged[p.id] - Number(madeUp[p.id] || 0));
    pending[p.id] = count;
    totalPending += count;
  });

  return { backlog, missedLogged, madeUp, pending, totalPending };
}

/* Google OAuth + Sheets API Sync Operations (Option B) */
export async function connectGoogleSheet(clientIdOverride) {
  const nativeAuth = isNativeAndroidAuth();
  const clientId = nativeAuth ? '' : String(clientIdOverride ?? getEffectiveGoogleClientId()).trim();
  if (!nativeAuth && !clientId) {
    throw new Error('Enter your Google OAuth Client ID first (or set GOOGLE_OAUTH_CLIENT_ID in js/config.js).');
  }

  state.syncStatus = 'syncing';
  state.lastSyncError = '';
  notify();

  try {
    const token = await requestAccessToken(clientId, {
      prompt: state.settings.googleSheetId ? '' : 'select_account'
    });
    const [email, sheet] = await Promise.all([
      fetchUserEmail(token),
      findOrCreateFlowSheet(token, state.settings.googleSheetId)
    ]);

    updateSettings({
      googleClientId: String(clientIdOverride ?? state.settings.googleClientId ?? '').trim(),
      googleEmail: email || state.settings.googleEmail || '',
      googleSheetId: sheet.spreadsheetId,
      googleSheetUrl: sheet.spreadsheetUrl
    });

    await syncWithGoogleOAuth({ interactive: false });
    return {
      email: state.settings.googleEmail,
      sheetId: sheet.spreadsheetId,
      sheetUrl: sheet.spreadsheetUrl,
      title: sheet.title,
      created: sheet.created
    };
  } catch (err) {
    state.syncStatus = 'error';
    state.lastSyncError = err.message || 'Failed to connect Google Sheet';
    notify();
    throw err;
  }
}

export function disconnectGoogleSheet() {
  clearTimeout(oauthAutoSyncTimer);
  revokeAccessToken();
  updateSettings({
    googleEmail: '',
    googleSheetId: '',
    googleSheetUrl: ''
  });
  state.pendingOps = [];
  persistPendingOps();
  state.syncStatus = state.settings.sheetsUrl ? 'synced' : 'local';
  state.lastSyncError = '';
  notify();
}

export async function syncWithGoogleOAuth({ interactive = true } = {}) {
  if (oauthSyncInFlight) return oauthSyncInFlight;

  const nativeAuth = isNativeAndroidAuth();
  const clientId = nativeAuth ? '' : getEffectiveGoogleClientId();
  if (!nativeAuth && !clientId) {
    throw new Error('Add your Google OAuth Client ID in Settings first.');
  }

  const run = async () => {
    const token = await ensureAccessToken(clientId, { interactive });
    if (!token) {
      state.syncStatus = state.pendingOps.length ? 'pending' : 'ready';
      notify();
      return null;
    }

    state.syncStatus = 'syncing';
    state.lastSyncError = '';
    notify();

    const sheet = await findOrCreateFlowSheet(token, state.settings.googleSheetId);
    if (
      sheet.spreadsheetId !== state.settings.googleSheetId ||
      sheet.spreadsheetUrl !== state.settings.googleSheetUrl
    ) {
      updateSettings({
        googleSheetId: sheet.spreadsheetId,
        googleSheetUrl: sheet.spreadsheetUrl
      });
    }

    const remoteData = await readAllFromGoogleSheet(token, sheet.spreadsheetId);
    const mergedData = mergeDataWithRemote(state.data, remoteData, state.pendingOps);
    await writeAllToGoogleSheet(token, sheet.spreadsheetId, mergedData);

    state.data = mergedData;
    persistData();
    state.pendingOps = [];
    persistPendingOps();
    state.syncStatus = 'synced';
    state.lastSyncedAt = new Date().toISOString();
    notify();

    return { ok: true, serverTime: state.lastSyncedAt, sheetUrl: sheet.spreadsheetUrl };
  };

  oauthSyncInFlight = run()
    .catch((err) => {
      state.syncStatus = 'error';
      state.lastSyncError = err.message || 'Failed to sync with Google Sheet';
      notify();
      throw err;
    })
    .finally(() => {
      oauthSyncInFlight = null;
    });

  return oauthSyncInFlight;
}

/* Full Google Sheets Sync Operations */
export async function syncWithGoogleSheet({ provider } = {}) {
  const target = provider || getActiveSyncProvider();
  if (target === 'oauth') {
    return syncWithGoogleOAuth({ interactive: true });
  }

  const { sheetsUrl, syncToken } = state.settings;
  if (!sheetsUrl) {
    throw new Error('Connect Google Sheet in Settings (or add an Apps Script URL) first.');
  }

  await flushPendingOps();

  state.syncStatus = 'syncing';
  state.lastSyncError = '';
  notify();

  try {
    const res = await fetchAllFromSheet(sheetsUrl, syncToken);
    if (res.data) {
      state.data = {
        tasks: Array.isArray(res.data.tasks) ? res.data.tasks : [],
        notes: Array.isArray(res.data.notes) ? res.data.notes : [],
        habits: Array.isArray(res.data.habits) ? res.data.habits : [],
        namaaz: Array.isArray(res.data.namaaz) ? res.data.namaaz : state.data.namaaz
      };
      persistData();
    }
    state.syncStatus = 'synced';
    state.lastSyncedAt = res.serverTime || new Date().toISOString();
    notify();
    return res;
  } catch (err) {
    state.syncStatus = 'error';
    state.lastSyncError = err.message || 'Failed to sync with Google Sheet';
    notify();
    throw err;
  }
}

export async function pushLocalDataToSheet({ provider } = {}) {
  const target = provider || getActiveSyncProvider();
  if (target === 'oauth') {
    const clientId = getEffectiveGoogleClientId();
    const token = await ensureAccessToken(clientId, { interactive: true });
    state.syncStatus = 'syncing';
    state.lastSyncError = '';
    notify();

    try {
      const sheet = await findOrCreateFlowSheet(token, state.settings.googleSheetId);
      await writeAllToGoogleSheet(token, sheet.spreadsheetId, state.data);
      updateSettings({
        googleSheetId: sheet.spreadsheetId,
        googleSheetUrl: sheet.spreadsheetUrl
      });
      state.pendingOps = [];
      persistPendingOps();
      state.syncStatus = 'synced';
      state.lastSyncedAt = new Date().toISOString();
      notify();
      return { ok: true, serverTime: state.lastSyncedAt, sheetUrl: sheet.spreadsheetUrl };
    } catch (err) {
      state.syncStatus = 'error';
      state.lastSyncError = err.message || 'Failed to push data to Google Sheet';
      notify();
      throw err;
    }
  }

  const { sheetsUrl, syncToken } = state.settings;
  if (!sheetsUrl) {
    throw new Error('Connect Google Sheet in Settings (or add an Apps Script URL) first.');
  }

  state.syncStatus = 'syncing';
  state.lastSyncError = '';
  notify();

  try {
    const res = await replaceAllInSheet(sheetsUrl, syncToken, state.data);
    state.pendingOps = [];
    persistPendingOps();
    state.syncStatus = 'synced';
    state.lastSyncedAt = res.serverTime || new Date().toISOString();
    notify();
    return res;
  } catch (err) {
    state.syncStatus = 'error';
    state.lastSyncError = err.message || 'Failed to push data to Google Sheet';
    notify();
    throw err;
  }
}

export async function syncNotion() {
  const { sheetsUrl, syncToken, notionToken, notionTasksDbId, notionNotesDbId, notionHabitsDbId } = state.settings;
  const notionConfig = { notionToken, notionTasksDbId, notionNotesDbId, notionHabitsDbId };
  if (!sheetsUrl) {
    throw new Error('Add your Google Apps Script URL in Settings first.');
  }
  if (!notionToken || (!notionTasksDbId && !notionNotesDbId && !notionHabitsDbId)) {
    throw new Error('Configure Notion Token and at least one Database ID in Settings.');
  }

  try {
    const res = await syncNotionData(sheetsUrl, syncToken, notionConfig, state.data);
    if (res.data) {
      state.data = {
        tasks: Array.isArray(res.data.tasks) ? res.data.tasks : state.data.tasks,
        notes: Array.isArray(res.data.notes) ? res.data.notes : state.data.notes,
        habits: Array.isArray(res.data.habits) ? res.data.habits : state.data.habits,
        namaaz: Array.isArray(res.data.namaaz) ? res.data.namaaz : state.data.namaaz
      };
      persistData();
    }
    state.lastSyncedAt = res.serverTime || new Date().toISOString();
    notify();
    return res;
  } catch (err) {
    state.syncStatus = 'error';
    state.lastSyncError = err.message || 'Failed to sync with Notion';
    notify();
    throw err;
  }
}
