import { renderGithubHeatmap, scrollHeatmapsToLatest } from '../components/heatmap.js';
import {
  getState,
  setUiState,
  toggleHabitToday,
  toggleTaskDone
} from '../store.js';
import {
  computeLongestStreak,
  computeStreak,
  escapeHtml,
  formatDateFull,
  formatDateShort,
  isOverdue,
  showToast,
  todayISO
} from '../utils.js';
import { openNoteModal } from './notes.js';
import { openSettingsModal } from './settings.js';
import { openTaskModal } from './tasks.js';

function getCompletedTaskDate(task) {
  if (task.status !== 'done') return '';
  const stamp = task.updatedAt || task.createdAt || '';
  if (!stamp) return '';
  const dt = new Date(stamp);
  if (Number.isNaN(dt.getTime())) return '';
  return todayISO(dt);
}

function buildCombinedHeatmapData(state) {
  const habitCounts = {};
  const taskCounts = {};

  state.data.habits.forEach((h) => {
    (h.completedDates || []).forEach((d) => {
      habitCounts[d] = (habitCounts[d] || 0) + 1;
    });
  });

  state.data.tasks.forEach((t) => {
    const d = getCompletedTaskDate(t);
    if (d) {
      taskCounts[d] = (taskCounts[d] || 0) + 1;
    }
  });

  const combined = {};
  const scope = state.heatmapScope || 'all';
  const allDates = new Set([...Object.keys(habitCounts), ...Object.keys(taskCounts)]);

  allDates.forEach((d) => {
    if (scope === 'habits') {
      combined[d] = habitCounts[d] || 0;
    } else if (scope === 'tasks') {
      combined[d] = taskCounts[d] || 0;
    } else {
      combined[d] = (habitCounts[d] || 0) + (taskCounts[d] || 0);
    }
  });

  return { combined, habitCounts, taskCounts };
}

export function initHomeView(container) {
  container.innerHTML = `
    <section id="home-profile"></section>
    <section id="home-stats" class="stats-strip stats-strip--4"></section>
    <section id="home-heatmap" class="panel-card"></section>
    <div class="dashboard-grid">
      <section id="home-today-habits" class="panel-card"></section>
      <div class="form-stack">
        <section id="home-focus-tasks" class="panel-card"></section>
        <section id="home-pinned-notes" class="panel-card"></section>
      </div>
    </div>
  `;

  container.addEventListener('click', (e) => {
    const scopeBtn = e.target.closest('[data-scope]');
    if (scopeBtn) {
      setUiState({ heatmapScope: scopeBtn.dataset.scope });
      return;
    }

    const navBtn = e.target.closest('[data-jump]');
    if (navBtn) {
      setUiState({ activeView: navBtn.dataset.jump });
      return;
    }

    const inspectBtn = e.target.closest('[data-action="inspect-day"]');
    if (inspectBtn) {
      const dateStr = inspectBtn.dataset.date;
      if (dateStr <= todayISO()) {
        setUiState({ selectedHeatmapDate: dateStr });
      }
      return;
    }

    const actionEl = e.target.closest('[data-action]');
    if (!actionEl) return;
    const action = actionEl.dataset.action;
    const id = actionEl.dataset.id;

    if (action === 'edit-profile') {
      openSettingsModal();
    } else if (action === 'toggle-habit-today') {
      const marked = toggleHabitToday(id);
      showToast(marked ? 'Habit marked done for today!' : 'Unmarked for today');
    } else if (action === 'toggle-task-home') {
      toggleTaskDone(id);
    } else if (action === 'open-task-home') {
      const task = getState().data.tasks.find((t) => t.id === id);
      if (task) openTaskModal(task);
    } else if (action === 'open-note-home') {
      const note = getState().data.notes.find((n) => n.id === id);
      if (note) openNoteModal(note);
    }
  });
}

export function renderHomeView(container, state) {
  const { tasks, habits, notes } = state.data;
  const { profileName, profileBio } = state.settings;
  const today = todayISO();

  const initial = (profileName || 'W').trim().charAt(0).toUpperCase() || 'W';
  const openTasks = tasks.filter((t) => t.status !== 'done');
  const doneTasks = tasks.filter((t) => t.status === 'done');
  const overdueTasks = openTasks.filter((t) => isOverdue(t.dueDate, t.status));

  const habitsDoneToday = habits.filter((h) => (h.completedDates || []).includes(today)).length;
  const totalHabitCheckins = habits.reduce((sum, h) => sum + (h.completedDates || []).length, 0);
  const topCurrentStreak = habits.reduce(
    (max, h) => Math.max(max, computeStreak(h.completedDates)),
    0
  );
  const bestStreak = habits.reduce(
    (max, h) => Math.max(max, computeLongestStreak(h.completedDates)),
    0
  );
  const totalContributions = totalHabitCheckins + doneTasks.length;

  container.querySelector('#home-profile').innerHTML = `
    <div class="profile-card">
      <div class="profile-card__top">
        <div class="profile-avatar" aria-hidden="true">${escapeHtml(initial)}</div>
        <div class="profile-info">
          <div class="profile-info__name">${escapeHtml(profileName || 'Workspace')}</div>
          <div class="profile-info__bio">${escapeHtml(profileBio || 'Daily tasks, deep focus, and steady streaks')}</div>
        </div>
        <button type="button" class="btn btn--secondary btn--sm" data-action="edit-profile">Profile</button>
      </div>
      <div class="profile-badges">
        <span class="profile-badge profile-badge--green">${totalContributions} contributions</span>
        <span class="profile-badge">${topCurrentStreak}d active streak</span>
        <span class="profile-badge">Best: ${bestStreak}d</span>
        <span class="profile-badge">${habitsDoneToday}/${habits.length} habits today</span>
      </div>
    </div>
  `;

  container.querySelector('#home-stats').innerHTML = `
    <div class="stat-card">
      <div class="stat-card__value">${habitsDoneToday}/${habits.length}</div>
      <div class="stat-card__label">Habits Today</div>
    </div>
    <div class="stat-card">
      <div class="stat-card__value">${openTasks.length}</div>
      <div class="stat-card__label">Open Tasks</div>
    </div>
    <div class="stat-card">
      <div class="stat-card__value">${doneTasks.length}</div>
      <div class="stat-card__label">Tasks Done</div>
    </div>
    <div class="stat-card">
      <div class="stat-card__value">${overdueTasks.length}</div>
      <div class="stat-card__label">Overdue</div>
    </div>
  `;

  const { combined, habitCounts, taskCounts } = buildCombinedHeatmapData(state);
  const selectedDate = state.selectedHeatmapDate || today;
  const hCount = habitCounts[selectedDate] || 0;
  const tCount = taskCounts[selectedDate] || 0;
  const inspectText = `${formatDateFull(selectedDate)} · ${hCount} habit${hCount === 1 ? '' : 's'}, ${tCount} task${tCount === 1 ? '' : 's'} done`;
  const scope = state.heatmapScope || 'all';
  const maxVal =
    scope === 'habits'
      ? Math.max(1, habits.length)
      : scope === 'tasks'
        ? 3
        : Math.max(3, habits.length + 1);

  container.querySelector('#home-heatmap').innerHTML = `
    <div class="panel-card__header">
      <div>
        <h2 class="panel-card__title">Productivity Activity</h2>
        <div class="panel-card__meta">Tap any square to inspect daily output</div>
      </div>
      <div class="chip-row">
        <button type="button" class="chip ${scope === 'all' ? 'is-active' : ''}" data-scope="all">All</button>
        <button type="button" class="chip ${scope === 'habits' ? 'is-active' : ''}" data-scope="habits">Habits</button>
        <button type="button" class="chip ${scope === 'tasks' ? 'is-active' : ''}" data-scope="tasks">Tasks</button>
      </div>
    </div>
    ${renderGithubHeatmap({
      countsByDate: combined,
      maxCount: maxVal,
      numWeeks: 52,
      selectedDate,
      inspectText,
      showInspect: true,
      idPrefix: 'home-activity'
    })}
  `;

  // Today's Habits Widget (strict today-only check-in)
  const habitsWidget = container.querySelector('#home-today-habits');
  habitsWidget.innerHTML = `
    <div class="panel-card__header">
      <div>
        <h2 class="panel-card__title">Today's Habit Check-in</h2>
        <div class="panel-card__meta">Only Today (${escapeHtml(formatDateShort(today))}) can be marked</div>
      </div>
      <button type="button" class="btn btn--secondary btn--sm" data-jump="habits">All Habits →</button>
    </div>
    ${habits.length
      ? `<div class="today-checkin-list">
          ${habits
            .map((h) => {
              const done = (h.completedDates || []).includes(today);
              const streak = computeStreak(h.completedDates);
              return `
                <div class="today-checkin-row">
                  <div>
                    <div class="today-checkin-row__name">${escapeHtml(h.name)}</div>
                    <div class="today-checkin-row__meta">${streak}d streak · ${(h.completedDates || []).length} total</div>
                  </div>
                  <button type="button" class="habit-today-btn ${done ? 'is-done' : ''}"
                    data-action="toggle-habit-today" data-id="${escapeHtml(h.id)}">
                    ${done ? '✓ Done' : 'Mark Today'}
                  </button>
                </div>
              `;
            })
            .join('')}
        </div>`
      : `<div class="empty-state"><div>No habits yet. Open Habits to add one.</div></div>`}
  `;

  // Focus Tasks Widget
  const focusTasks = [...openTasks]
    .sort((a, b) => {
      const rank = { high: 0, medium: 1, low: 2 };
      const pDiff = (rank[a.priority] ?? 1) - (rank[b.priority] ?? 1);
      if (pDiff !== 0) return pDiff;
      return (a.dueDate || '9999-99-99').localeCompare(b.dueDate || '9999-99-99');
    })
    .slice(0, 4);

  container.querySelector('#home-focus-tasks').innerHTML = `
    <div class="panel-card__header">
      <div>
        <h2 class="panel-card__title">Focus Tasks</h2>
        <div class="panel-card__meta">Top priorities right now</div>
      </div>
      <button type="button" class="btn btn--secondary btn--sm" data-jump="tasks">All Tasks →</button>
    </div>
    ${focusTasks.length
      ? `<div class="item-list">
          ${focusTasks
            .map((t) => {
              const overdue = isOverdue(t.dueDate, t.status);
              return `
                <div class="task-card" style="padding:10px 12px;">
                  <button type="button" class="task-check" data-action="toggle-task-home" data-id="${escapeHtml(t.id)}" aria-label="Complete task"></button>
                  <div class="task-card__body" data-action="open-task-home" data-id="${escapeHtml(t.id)}" style="cursor:pointer;">
                    <div class="task-card__title">${escapeHtml(t.title)}</div>
                    <div class="task-card__meta">
                      <span class="badge badge--${escapeHtml(t.priority)}">${escapeHtml(t.priority)}</span>
                      ${t.dueDate ? `<span class="badge ${overdue ? 'badge--overdue' : 'badge--neutral'}">${escapeHtml(formatDateShort(t.dueDate))}</span>` : ''}
                    </div>
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>`
      : `<div class="empty-state"><div>All caught up! No open tasks.</div></div>`}
  `;

  // Pinned Notes Widget
  const pinnedNotes = notes.filter((n) => n.pinned).slice(0, 2);
  const displayNotes = pinnedNotes.length ? pinnedNotes : notes.slice(0, 2);
  container.querySelector('#home-pinned-notes').innerHTML = `
    <div class="panel-card__header">
      <div>
        <h2 class="panel-card__title">${pinnedNotes.length ? 'Pinned Notes' : 'Recent Notes'}</h2>
      </div>
      <button type="button" class="btn btn--secondary btn--sm" data-jump="notes">All Notes →</button>
    </div>
    ${displayNotes.length
      ? `<div class="item-list">
          ${displayNotes
            .map(
              (n) => `
                <article class="note-card" data-color="${escapeHtml(n.color || 'default')}" data-action="open-note-home" data-id="${escapeHtml(n.id)}" style="cursor:pointer;">
                  <div class="note-card__title">${escapeHtml(n.title)}</div>
                  <div class="note-card__content">${escapeHtml(n.content)}</div>
                </article>
              `
            )
            .join('')}
        </div>`
      : `<div class="empty-state"><div>No notes yet.</div></div>`}
  `;

  scrollHeatmapsToLatest(container);
}
