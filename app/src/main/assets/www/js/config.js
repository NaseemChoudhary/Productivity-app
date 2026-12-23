export const STORAGE_KEYS = {
  DATA: 'flowsheet.data.v1',
  SETTINGS: 'flowsheet.settings.v1',
  PENDING_OPS: 'flowsheet.pendingOps.v1',
  INITIALIZED: 'flowsheet.initialized.v1'
};

export const DEFAULT_SETTINGS = {
  sheetsUrl: '',
  syncToken: '',
  theme: 'light',
  profileName: 'Workspace',
  profileBio: 'Daily tasks, deep focus, and steady streaks',
  notionToken: '',
  notionTasksDbId: '',
  notionNotesDbId: '',
  notionHabitsDbId: ''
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
