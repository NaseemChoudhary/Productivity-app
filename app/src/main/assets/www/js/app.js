import { initModalEvents } from './modal.js';
import {
  getState,
  setUiState,
  subscribe,
  syncWithGoogleSheet,
  updateSettings
} from './store.js';
import { showToast } from './utils.js';
import { initHabitsView, openHabitModal, renderHabitsView } from './views/habits.js';
import { initHomeView, renderHomeView } from './views/home.js';
import { initKanbanView, renderKanbanView } from './views/kanban.js';
import { initNotesView, openNoteModal, renderNotesView } from './views/notes.js';
import { openSettingsModal } from './views/settings.js';
import { initTasksView, openTaskModal, renderTasksView } from './views/tasks.js';

const VIEW_META = {
  home: { title: 'Dashboard', fabLabel: 'Task' },
  tasks: { title: 'Tasks', fabLabel: 'Task' },
  kanban: { title: 'Board', fabLabel: 'Card' },
  notes: { title: 'Quick Notes', fabLabel: 'Note' },
  habits: { title: 'Habits', fabLabel: 'Habit' }
};

const SYNC_LABELS = {
  local: 'Local',
  syncing: 'Syncing...',
  synced: 'Synced',
  error: 'Sync Error'
};

const viewContainers = {
  home: document.getElementById('view-home'),
  tasks: document.getElementById('view-tasks'),
  kanban: document.getElementById('view-kanban'),
  notes: document.getElementById('view-notes'),
  habits: document.getElementById('view-habits')
};

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme === 'dark' ? 'dark' : 'light');
}

function renderShell(state) {
  applyTheme(state.settings.theme);

  const meta = VIEW_META[state.activeView] || VIEW_META.tasks;
  document.getElementById('header-view-title').textContent = meta.title;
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
  } else if (state.activeView === 'kanban') {
    renderKanbanView(viewContainers.kanban, state);
  } else if (state.activeView === 'notes') {
    renderNotesView(viewContainers.notes, state);
  } else if (state.activeView === 'habits') {
    renderHabitsView(viewContainers.habits, state);
  }
}

function handleFabAction() {
  const { activeView, kanbanColumn } = getState();
  if (activeView === 'home' || activeView === 'tasks') {
    openTaskModal(null, 'todo');
  } else if (activeView === 'kanban') {
    openTaskModal(null, kanbanColumn || 'todo');
  } else if (activeView === 'notes') {
    openNoteModal();
  } else if (activeView === 'habits') {
    openHabitModal();
  }
}

async function handleManualSync() {
  const { settings } = getState();
  if (!settings.sheetsUrl) {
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
  initKanbanView(viewContainers.kanban);
  initNotesView(viewContainers.notes);
  initHabitsView(viewContainers.habits);

  document.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setUiState({ activeView: btn.dataset.nav });
    });
  });

  document.getElementById('fab-add').addEventListener('click', handleFabAction);
  document.getElementById('settings-btn').addEventListener('click', openSettingsModal);
  document.getElementById('sync-status-pill').addEventListener('click', openSettingsModal);
  document.getElementById('sync-now-btn').addEventListener('click', handleManualSync);

  document.getElementById('theme-toggle-btn').addEventListener('click', () => {
    const current = getState().settings.theme;
    const next = current === 'dark' ? 'light' : 'dark';
    updateSettings({ theme: next });
  });

  subscribe((state) => {
    renderShell(state);
    renderActiveView(state);
  });

  const initialState = getState();
  renderShell(initialState);
  renderActiveView(initialState);

  if (initialState.settings.sheetsUrl) {
    syncWithGoogleSheet().catch(() => {
      // Offline / transient network errors stay visible in sync pill
    });
  }
}

bootstrap();
