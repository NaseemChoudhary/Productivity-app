import { DEFAULT_SETTINGS, STORAGE_KEYS } from './config.js';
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
    ]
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
    habits: Array.isArray(saved.habits) ? saved.habits : []
  };
}

const initialSettings = {
  ...DEFAULT_SETTINGS,
  ...loadJson(STORAGE_KEYS.SETTINGS, {})
};

const state = {
  data: loadInitialData(),
  settings: initialSettings,
  pendingOps: loadJson(STORAGE_KEYS.PENDING_OPS, []),
  activeView: 'home',
  kanbanColumn: 'todo',
  taskFilter: 'all',
  taskSearch: '',
  noteSearch: '',
  heatmapScope: 'all',
  selectedHeatmapDate: todayISO(),
  syncStatus: initialSettings.sheetsUrl ? 'synced' : 'local',
  lastSyncError: '',
  lastSyncedAt: ''
};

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
  if (!state.settings.sheetsUrl) {
    state.syncStatus = 'local';
    notify();
    return;
  }
  enqueueOp(op);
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
  if (!state.settings.sheetsUrl) {
    state.syncStatus = 'local';
    state.lastSyncError = '';
  } else if (state.syncStatus === 'local') {
    state.syncStatus = 'synced';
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

/* Full Google Sheets Sync Operations */
export async function syncWithGoogleSheet() {
  const { sheetsUrl, syncToken } = state.settings;
  if (!sheetsUrl) {
    throw new Error('Add your Google Apps Script URL in Settings first.');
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
        habits: Array.isArray(res.data.habits) ? res.data.habits : []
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

export async function pushLocalDataToSheet() {
  const { sheetsUrl, syncToken } = state.settings;
  if (!sheetsUrl) {
    throw new Error('Add your Google Apps Script URL in Settings first.');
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
        habits: Array.isArray(res.data.habits) ? res.data.habits : state.data.habits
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
