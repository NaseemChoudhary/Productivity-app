import { initModalEvents } from './modal.js';
import { syncPrayerReminders } from './prayer-reminders.js';
import {
  getActiveSyncProvider,
  getState,
  setUiState,
  subscribe,
  syncWithGoogleSheet
} from './store.js';
import { showToast } from './utils.js';
import { initHabitsView, openHabitModal, renderHabitsView } from './views/habits.js';
import { initHomeView, renderHomeView } from './views/home.js';
import { initNamaazView, renderNamaazView } from './views/namaaz.js';
import { initNotesView, openNoteModal, renderNotesView } from './views/notes.js';
import { openSettingsModal } from './views/settings.js';
import { initTasksView, openTaskModal, renderTasksView } from './views/tasks.js';

const VIEW_META = {
  home: { title: 'Dashboard', fabLabel: 'Task' },
  tasks: { title: 'Tasks', fabLabel: 'Task' },
  notes: { title: 'Quick Notes', fabLabel: 'Note' },
  habits: { title: 'Habits', fabLabel: 'Habit' },
  namaaz: { title: 'Namaaz Tracker', fabLabel: '', hideFab: true }
};

const SYNC_LABELS = {
  local: 'Local',
  ready: 'Connected',
  pending: 'Unsynced',
  syncing: 'Syncing...',
  synced: 'Synced',
  error: 'Sync Error'
};

const viewContainers = {
  home: document.getElementById('view-home'),
  tasks: document.getElementById('view-tasks'),
  notes: document.getElementById('view-notes'),
  habits: document.getElementById('view-habits'),
  namaaz: document.getElementById('view-namaaz')
};

const systemDarkQuery = window.matchMedia
  ? window.matchMedia('(prefers-color-scheme: dark)')
  : null;

function resolveTheme(theme) {
  if (theme === 'dark' || theme === 'light') return theme;
  return systemDarkQuery?.matches ? 'dark' : 'light';
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', resolveTheme(theme));
}

function renderShell(state) {
  applyTheme(state.settings.theme);

  const meta = VIEW_META[state.activeView] || VIEW_META.tasks;
  document.getElementById('header-view-title').textContent = meta.title;
  const fabEl = document.getElementById('fab-add');
  fabEl.style.display = meta.hideFab ? 'none' : '';
  document.getElementById('fab-label').textContent = meta.fabLabel;

  document.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.nav === state.activeView);
  });

  Object.entries(viewContainers).forEach(([name, el]) => {
    el.classList.toggle('is-active', name === state.activeView);
  });

  const pill = document.getElementById('sync-status-pill');
  pill.dataset.status = state.syncStatus;
  document.getElementById('sync-status-label').textContent =
    SYNC_LABELS[state.syncStatus] || 'Local';
}

function renderActiveView(state) {
  if (state.activeView === 'home') {
    renderHomeView(viewContainers.home, state);
  } else if (state.activeView === 'tasks') {
    renderTasksView(viewContainers.tasks, state);
  } else if (state.activeView === 'notes') {
    renderNotesView(viewContainers.notes, state);
  } else if (state.activeView === 'habits') {
    renderHabitsView(viewContainers.habits, state);
  } else if (state.activeView === 'namaaz') {
    renderNamaazView(viewContainers.namaaz, state);
  }
}

function handleFabAction() {
  const { activeView } = getState();
  if (activeView === 'home' || activeView === 'tasks') {
    openTaskModal(null, 'todo');
  } else if (activeView === 'notes') {
    openNoteModal();
  } else if (activeView === 'habits') {
    openHabitModal();
  }
}

async function handleManualSync() {
  const provider = getActiveSyncProvider();
  if (provider === 'none') {
    openSettingsModal();
    return;
  }
  try {
    await syncWithGoogleSheet();
    showToast('Synced with Google Sheet');
  } catch (err) {
    showToast(err.message || 'Sync failed');
  }
}

function bootstrap() {
  document.getElementById('header-date-label').textContent = new Date().toLocaleDateString(
    undefined,
    { weekday: 'short', month: 'short', day: 'numeric' }
  );

  initModalEvents();
  initHomeView(viewContainers.home);
  initTasksView(viewContainers.tasks);
  initNotesView(viewContainers.notes);
  initHabitsView(viewContainers.habits);
  initNamaazView(viewContainers.namaaz);

  document.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setUiState({ activeView: btn.dataset.nav });
    });
  });

  document.getElementById('fab-add').addEventListener('click', handleFabAction);
  document.getElementById('settings-btn').addEventListener('click', openSettingsModal);
  document.getElementById('sync-status-pill').addEventListener('click', handleManualSync);

  systemDarkQuery?.addEventListener('change', () => {
    const currentTheme = getState().settings.theme;
    if (!currentTheme || currentTheme === 'system') {
      applyTheme('system');
    }
  });

  subscribe((state) => {
    renderShell(state);
    renderActiveView(state);
  });

  const initialState = getState();
  renderShell(initialState);
  renderActiveView(initialState);

  const initialProvider = getActiveSyncProvider();
  if (initialProvider === 'apps-script' && initialState.settings.sheetsUrl) {
    syncWithGoogleSheet().catch(() => {
      // Offline / transient network errors stay visible in sync pill
    });
  }

  // Schedule offline prayer reminders (in-tab on Web, native bridge in APK)
  syncPrayerReminders(initialState.settings.prayerSettings);

  // Register offline Service Worker for hosted Web/PWA (skip synthetic Android asset host)
  if (
    'serviceWorker' in navigator &&
    location.protocol.startsWith('http') &&
    location.hostname !== 'appassets.androidplatform.net'
  ) {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // Non-fatal if browser blocks SW
    });
  }
}

bootstrap();
