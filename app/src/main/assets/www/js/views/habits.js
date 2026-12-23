import { renderGithubHeatmap, scrollHeatmapsToLatest } from '../components/heatmap.js';
import { openModal } from '../modal.js';
import {
  deleteHabit,
  getState,
  saveHabit,
  setUiState,
  toggleHabitToday
} from '../store.js';
import {
  computeLongestStreak,
  computeStreak,
  escapeHtml,
  formatDateFull,
  lastNDays,
  showToast,
  todayISO
} from '../utils.js';

export function openHabitModal(existingHabit = null) {
  const isEdit = Boolean(existingHabit);
  const habit = existingHabit || {
    name: '',
    targetPerWeek: 5
  };

  const html = `
    <form class="form-stack" id="habit-form">
      <label class="field">
        <span class="field__label">Habit Name</span>
        <input class="field__input" name="name" type="text" required maxlength="80"
          placeholder="e.g., Read 20 pages, Workout, Meditate" value="${escapeHtml(habit.name)}">
      </label>
      <label class="field">
        <span class="field__label">Weekly Goal (days / week)</span>
        <select class="field__select" name="targetPerWeek">
          ${[1, 2, 3, 4, 5, 6, 7]
            .map((n) => `<option value="${n}" ${Number(habit.targetPerWeek) === n ? 'selected' : ''}>${n} day${n > 1 ? 's' : ''} / week</option>`)
            .join('')}
        </select>
      </label>
      <div class="modal-actions">
        ${isEdit ? '<button type="button" class="btn btn--danger" id="delete-habit-btn">Delete</button>' : ''}
        <button type="submit" class="btn btn--primary">${isEdit ? 'Save Habit' : 'Add Habit'}</button>
      </div>
    </form>
  `;

  openModal(isEdit ? 'Edit Habit' : 'New Habit', html, (root, close) => {
    const form = root.querySelector('#habit-form');
    form.querySelector('input[name="name"]')?.focus();

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const name = String(fd.get('name') || '').trim();
      if (!name) return;

      saveHabit({
        id: existingHabit?.id,
        name,
        targetPerWeek: Number(fd.get('targetPerWeek') || 5)
      });

      showToast(isEdit ? 'Habit updated' : 'Habit created');
      close();
    });

    root.querySelector('#delete-habit-btn')?.addEventListener('click', () => {
      deleteHabit(existingHabit.id);
      showToast('Habit deleted');
      close();
    });
  });
}

function buildHabitCountsByDate(habits) {
  const counts = {};
  habits.forEach((h) => {
    (h.completedDates || []).forEach((dateStr) => {
      counts[dateStr] = (counts[dateStr] || 0) + 1;
    });
  });
  return counts;
}

function renderHabitCard(habit, days, today) {
  const completedDates = habit.completedDates || [];
  const completedSet = new Set(completedDates);
  const doneToday = completedSet.has(today);
  const streak = computeStreak(completedDates);
  const longest = computeLongestStreak(completedDates);
  const weekHits = days.filter((d) => completedSet.has(d.dateStr)).length;

  const singleCounts = {};
  completedDates.forEach((d) => {
    singleCounts[d] = 1;
  });

  const heatmapHtml = renderGithubHeatmap({
    countsByDate: singleCounts,
    maxCount: 1,
    numWeeks: 16,
    showInspect: false,
    idPrefix: `habit-${habit.id}`
  });

  return `
    <article class="habit-card">
      <div class="habit-card__header">
        <div>
          <div class="habit-card__title">${escapeHtml(habit.name)}</div>
          <div class="habit-card__sub">${weekHits}/${habit.targetPerWeek || 5} this week · ${completedDates.length} total days</div>
        </div>
        <div class="habit-card__controls">
          <button type="button" class="habit-today-btn ${doneToday ? 'is-done' : ''}"
            data-action="toggle-today" data-id="${escapeHtml(habit.id)}">
            ${doneToday ? '✓ Done Today' : 'Mark Today'}
          </button>
          <button type="button" class="icon-btn" data-action="edit-habit" data-id="${escapeHtml(habit.id)}" aria-label="Edit habit">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 20h9"></path>
              <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z"></path>
            </svg>
          </button>
        </div>
      </div>

      ${heatmapHtml}

      <div class="habit-card__stats">
        <span class="habit-stat-pill habit-stat-pill--streak">${streak}d current streak</span>
        <span class="habit-stat-pill">Best: ${longest}d</span>
        <span class="habit-lock-note">Today-only check-in</span>
      </div>
    </article>
  `;
}

export function initHabitsView(container) {
  container.innerHTML = `
    <div id="habits-stats" class="stats-strip stats-strip--4"></div>
    <section id="habits-overview-heatmap" class="panel-card"></section>
    <div id="habits-list" class="habit-list"></div>
  `;

  container.addEventListener('click', (e) => {
    const inspectBtn = e.target.closest('[data-action="inspect-day"]');
    if (inspectBtn) {
      const dateStr = inspectBtn.dataset.date;
      if (dateStr <= todayISO()) {
        setUiState({ selectedHeatmapDate: dateStr });
      }
      return;
    }

    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const id = btn.dataset.id;

    if (btn.dataset.action === 'toggle-today') {
      const marked = toggleHabitToday(id);
      showToast(marked ? 'Checked in for today!' : 'Unmarked for today');
    } else if (btn.dataset.action === 'edit-habit') {
      const habit = getState().data.habits.find((h) => h.id === id);
      if (habit) openHabitModal(habit);
    }
  });
}

export function renderHabitsView(container, state) {
  const habits = state.data.habits;
  const days = lastNDays(7);
  const today = todayISO();
  const checkedToday = habits.filter((h) => (h.completedDates || []).includes(today)).length;
  const bestStreak = habits.reduce(
    (max, h) => Math.max(max, computeStreak(h.completedDates)),
    0
  );
  const longestEver = habits.reduce(
    (max, h) => Math.max(max, computeLongestStreak(h.completedDates)),
    0
  );
  const totalCheckIns = habits.reduce((sum, h) => sum + (h.completedDates || []).length, 0);

  container.querySelector('#habits-stats').innerHTML = `
    <div class="stat-card">
      <div class="stat-card__value">${checkedToday}/${habits.length}</div>
      <div class="stat-card__label">Done Today</div>
    </div>
    <div class="stat-card">
      <div class="stat-card__value">${bestStreak}d</div>
      <div class="stat-card__label">Current Streak</div>
    </div>
    <div class="stat-card">
      <div class="stat-card__value">${longestEver}d</div>
      <div class="stat-card__label">Best Streak</div>
    </div>
    <div class="stat-card">
      <div class="stat-card__value">${totalCheckIns}</div>
      <div class="stat-card__label">Total Check-ins</div>
    </div>
  `;

  const countsByDate = buildHabitCountsByDate(habits);
  const selectedDate = state.selectedHeatmapDate || today;
  const selectedCount = countsByDate[selectedDate] || 0;
  const inspectText = `${formatDateFull(selectedDate)}: ${selectedCount} of ${habits.length} habits completed`;

  const overviewEl = container.querySelector('#habits-overview-heatmap');
  overviewEl.innerHTML = `
    <div class="panel-card__header">
      <div>
        <h2 class="panel-card__title">${totalCheckIns} Habit Contributions</h2>
        <div class="panel-card__meta">Past days are locked · Only Today (${escapeHtml(today)}) can be marked</div>
      </div>
    </div>
    ${renderGithubHeatmap({
      countsByDate,
      maxCount: Math.max(1, habits.length),
      numWeeks: 20,
      selectedDate,
      inspectText,
      showInspect: true,
      idPrefix: 'habits-overview'
    })}
  `;

  const list = container.querySelector('#habits-list');
  if (!habits.length) {
    list.innerHTML = `
      <div class="empty-state">
        <div class="empty-state__title">No habits tracked yet</div>
        <div>Tap <strong>+ Habit</strong> below to start building your contribution graph.</div>
      </div>
    `;
  } else {
    list.innerHTML = habits.map((h) => renderHabitCard(h, days, today)).join('');
  }

  scrollHeatmapsToLatest(container);
}
