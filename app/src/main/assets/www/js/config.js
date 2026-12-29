export const STORAGE_KEYS = {
  DATA: 'flowsheet.data.v1',
  SETTINGS: 'flowsheet.settings.v1',
  PENDING_OPS: 'flowsheet.pendingOps.v1',
  INITIALIZED: 'flowsheet.initialized.v1'
};

/**
 * Optional: paste your Google Cloud OAuth 2.0 Web Client ID here once so
 * every user of your hosted app can click "Connect Google Sheet" with zero setup.
 * Users can also enter/override it inside Settings.
 */
export const GOOGLE_OAUTH_CLIENT_ID ="405694908772-cqmih6noi2v80dtpjqhtgm1q4i0h211d.apps.googleusercontent.com";

export const SHEET_SCHEMA = {
  Tasks: ['id', 'title', 'notes', 'status', 'priority', 'dueDate', 'createdAt', 'updatedAt'],
  Notes: ['id', 'title', 'content', 'color', 'pinned', 'createdAt', 'updatedAt'],
  Habits: ['id', 'name', 'targetPerWeek', 'completedDates', 'createdAt', 'updatedAt'],
  Namaaz: ['id', 'date', 'fajr', 'dhuhr', 'asr', 'maghrib', 'isha', 'excused', 'notes', 'createdAt', 'updatedAt']
};

export const DEFAULT_PRAYER_SETTINGS = {
  lat: null,
  lng: null,
  city: '',
  method: 'karachi',
  asrMethod: 'hanafi',
  adjustments: { fajr: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0 },
  reminders: {
    fajr: { enabled: false, offsetMin: 0 },
    dhuhr: { enabled: false, offsetMin: 0 },
    asr: { enabled: false, offsetMin: 0 },
    maghrib: { enabled: false, offsetMin: 0 },
    isha: { enabled: false, offsetMin: 0 }
  }
};

export const DEFAULT_QAZA_COUNTS = {
  fajr: 0,
  dhuhr: 0,
  asr: 0,
  maghrib: 0,
  isha: 0
};

export const DEFAULT_SETTINGS = {
  googleClientId: '',
  googleSheetId: '',
  googleSheetUrl: '',
  googleEmail: '',
  sheetsUrl: '',
  syncToken: '',
  theme: 'system',
  profileName: 'Workspace',
  profileBio: 'Daily tasks, deep focus, and steady streaks',
  notionToken: '',
  notionTasksDbId: '',
  notionNotesDbId: '',
  notionHabitsDbId: '',
  prayerSettings: DEFAULT_PRAYER_SETTINGS,
  qazaBacklog: DEFAULT_QAZA_COUNTS,
  qazaMadeUp: DEFAULT_QAZA_COUNTS
};

export const NOTE_COLORS = [
  { id: 'default', label: 'Default', swatch: '#ffffff' },
  { id: 'amber', label: 'Warm Amber', swatch: '#fef08a' },
  { id: 'mint', label: 'Mint', swatch: '#bbf7d0' },
  { id: 'sky', label: 'Sky', swatch: '#bae6fd' },
  { id: 'lavender', label: 'Lavender', swatch: '#e9d5ff' }
];

export const TASK_STATUSES = [
  { id: 'todo', label: 'To Do' },
  { id: 'in-progress', label: 'In Progress' },
  { id: 'done', label: 'Done' }
];

export const NAMAAZ_LIST = [
  { id: 'fajr', label: 'Fajr', arabic: 'فجر' },
  { id: 'dhuhr', label: 'Dhuhr', arabic: 'ظهر' },
  { id: 'asr', label: 'Asr', arabic: 'عصر' },
  { id: 'maghrib', label: 'Maghrib', arabic: 'مغرب' },
  { id: 'isha', label: 'Isha', arabic: 'عشاء' }
];

export const NAMAAZ_STATUSES = [
  { id: 'on-time', label: 'On Time', short: 'On Time' },
  { id: 'late', label: 'Late', short: 'Late' },
  { id: 'missed', label: 'Missed', short: 'Missed' },
  { id: 'qaza', label: 'Qaza', short: 'Qaza' }
];

export const NAMAAZ_PRAYED_STATUSES = new Set(['on-time', 'late', 'qaza']);

export function normalizeNamaazStatus(value) {
  if (value === true || String(value).toLowerCase() === 'true') return 'on-time';
  if (value === false || value === null || value === undefined) return '';
  const s = String(value).trim().toLowerCase();
  if (s === 'on-time' || s === 'ontime' || s === 'on time') return 'on-time';
  if (s === 'late') return 'late';
  if (s === 'missed') return 'missed';
  if (s === 'qaza' || s === 'qada') return 'qaza';
  return '';
}
