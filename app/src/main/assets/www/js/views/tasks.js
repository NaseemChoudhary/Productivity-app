import { TASK_STATUSES } from '../config.js';
import { openModal } from '../modal.js';
import { deleteTask, getState, saveTask, setUiState, toggleTaskDone } from '../store.js';
import { escapeHtml, formatDateShort, isOverdue, showToast } from '../utils.js';

const PRIORITY_RANK = { high: 0, medium: 1, low: 2 };

export function openTaskModal(existingTask = null, defaultStatus = 'todo') {
  const isEdit = Boolean(existingTask);
  const task = existingTask || {
    title: '',
    notes: '',
    status: defaultStatus,
    priority: 'medium',
    dueDate: ''
  };

  const statusOptions = TASK_STATUSES.map(
    (s) => `<option value="${s.id}" ${task.status === s.id ? 'selected' : ''}>${s.label}</option>`
  ).join('');

  const html = `
    <form class="form-stack" id="task-form">
      <label class="field">
        <span class="field__label">Task Title</span>
        <input class="field__input" name="title" type="text" required maxlength="140"
          placeholder="What needs to be done?" value="${escapeHtml(task.title)}">
      </label>
      <label class="field">
        <span class="field__label">Details (optional)</span>
        <textarea class="field__textarea" name="notes" rows="3"
          placeholder="Add context, links, or checklist notes...">${escapeHtml(task.notes)}</textarea>
      </label>
      <div class="field-row">
        <label class="field">
          <span class="field__label">Priority</span>
          <select class="field__select" name="priority">
            <option value="high" ${task.priority === 'high' ? 'selected' : ''}>High</option>
            <option value="medium" ${task.priority === 'medium' ? 'selected' : ''}>Medium</option>
            <option value="low" ${task.priority === 'low' ? 'selected' : ''}>Low</option>
          </select>
        </label>
        <label class="field">
          <span class="field__label">Status</span>
          <select class="field__select" name="status">${statusOptions}</select>
        </label>
      </div>
      <label class="field">
        <span class="field__label">Due Date</span>
        <input class="field__input" name="dueDate" type="date" value="${escapeHtml(task.dueDate)}">
      </label>
      <div class="modal-actions">
        ${isEdit ? '<button type="button" class="btn btn--danger" id="delete-task-btn">Delete</button>' : ''}
        <button type="submit" class="btn btn--primary">${isEdit ? 'Save Changes' : 'Add Task'}</button>
      </div>
    </form>
  `;

  openModal(isEdit ? 'Edit Task' : 'New Task', html, (root, close) => {
    const form = root.querySelector('#task-form');
    const titleInput = form.querySelector('input[name="title"]');
    titleInput?.focus();

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const title = String(fd.get('title') || '').trim();
      if (!title) return;

      saveTask({
        id: existingTask?.id,
        title,
        notes: String(fd.get('notes') || ''),
        priority: String(fd.get('priority') || 'medium'),
        status: String(fd.get('status') || 'todo'),
        dueDate: String(fd.get('dueDate') || '')
      });

      showToast(isEdit ? 'Task updated' : 'Task added');
      close();
    });

    root.querySelector('#delete-task-btn')?.addEventListener('click', () => {
      deleteTask(existingTask.id);
      showToast('Task deleted');
      close();
    });
  });
}

function getFilteredTasks(state) {
  const query = state.taskSearch.trim().toLowerCase();
  return [...state.data.tasks]
    .filter((t) => {
      if (state.taskFilter === 'active' && t.status === 'done') return false;
      if (state.taskFilter === 'done' && t.status !== 'done') return false;
      if (state.taskFilter === 'high' && t.priority !== 'high') return false;
      if (query) {
        const hay = `${t.title} ${t.notes}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    })
    .sort((a, b) => {
      const aDone = a.status === 'done' ? 1 : 0;
      const bDone = b.status === 'done' ? 1 : 0;
      if (aDone !== bDone) return aDone - bDone;
      const pDiff = (PRIORITY_RANK[a.priority] ?? 1) - (PRIORITY_RANK[b.priority] ?? 1);
      if (pDiff !== 0) return pDiff;
      return (a.dueDate || '9999-99-99').localeCompare(b.dueDate || '9999-99-99');
    });
}

function renderTaskCard(task) {
  const done = task.status === 'done';
  const overdue = isOverdue(task.dueDate, task.status);
  const statusLabel = TASK_STATUSES.find((s) => s.id === task.status)?.label || task.status;

  return `
    <article class="task-card ${done ? 'is-done' : ''}" data-id="${escapeHtml(task.id)}">
      <button type="button" class="task-check ${done ? 'is-checked' : ''}"
        data-action="toggle-task" data-id="${escapeHtml(task.id)}"
        aria-label="${done ? 'Mark incomplete' : 'Mark complete'}">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="20 6 9 17 4 12"></polyline>
        </svg>
      </button>
      <div class="task-card__body">
        <div class="task-card__title">${escapeHtml(task.title)}</div>
        ${task.notes ? `<div class="task-card__notes">${escapeHtml(task.notes)}</div>` : ''}
        <div class="task-card__meta">
          <span class="badge badge--${escapeHtml(task.priority)}">${escapeHtml(task.priority)}</span>
          <span class="badge badge--neutral">${escapeHtml(statusLabel)}</span>
          ${task.dueDate
            ? `<span class="badge ${overdue ? 'badge--overdue' : 'badge--neutral'}">${overdue ? 'Overdue · ' : ''}${escapeHtml(formatDateShort(task.dueDate))}</span>`
            : ''}
        </div>
      </div>
      <div class="task-card__actions">
        <button type="button" class="icon-btn" data-action="edit-task" data-id="${escapeHtml(task.id)}" aria-label="Edit task">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 20h9"></path>
            <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z"></path>
          </svg>
        </button>
      </div>
    </article>
  `;
}

export function initTasksView(container) {
  container.innerHTML = `
    <div id="tasks-stats" class="stats-strip"></div>
    <div class="toolbar">
      <div class="search-box">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <circle cx="11" cy="11" r="8"></circle>
          <path d="m21 21-4.3-4.3"></path>
        </svg>
        <input id="tasks-search-input" type="search" placeholder="Search tasks...">
      </div>
      <div class="chip-row" id="tasks-filter-chips">
        <button type="button" class="chip" data-filter="all">All</button>
        <button type="button" class="chip" data-filter="active">Active</button>
        <button type="button" class="chip" data-filter="high">High Priority</button>
        <button type="button" class="chip" data-filter="done">Done</button>
      </div>
    </div>
    <div id="tasks-list" class="item-list"></div>
  `;

  container.querySelector('#tasks-search-input').addEventListener('input', (e) => {
    setUiState({ taskSearch: e.target.value });
  });

  container.querySelector('#tasks-filter-chips').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-filter]');
    if (!chip) return;
    setUiState({ taskFilter: chip.dataset.filter });
  });

  container.querySelector('#tasks-list').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const id = btn.dataset.id;
    if (btn.dataset.action === 'toggle-task') {
      toggleTaskDone(id);
    } else if (btn.dataset.action === 'edit-task') {
      const task = getState().data.tasks.find((t) => t.id === id);
      if (task) openTaskModal(task);
    }
  });
}

export function renderTasksView(container, state) {
  const tasks = state.data.tasks;
  const total = tasks.length;
  const doneCount = tasks.filter((t) => t.status === 'done').length;
  const overdueCount = tasks.filter((t) => isOverdue(t.dueDate, t.status)).length;

  container.querySelector('#tasks-stats').innerHTML = `
    <div class="stat-card">
      <div class="stat-card__value">${total - doneCount}</div>
      <div class="stat-card__label">Open Tasks</div>
    </div>
    <div class="stat-card">
      <div class="stat-card__value">${doneCount}</div>
      <div class="stat-card__label">Completed</div>
    </div>
    <div class="stat-card">
      <div class="stat-card__value">${overdueCount}</div>
      <div class="stat-card__label">Overdue</div>
    </div>
  `;

  container.querySelectorAll('#tasks-filter-chips .chip').forEach((chip) => {
    chip.classList.toggle('is-active', chip.dataset.filter === state.taskFilter);
  });

  const filtered = getFilteredTasks(state);
  const listEl = container.querySelector('#tasks-list');

  if (!filtered.length) {
    listEl.innerHTML = `
      <div class="empty-state">
        <div class="empty-state__title">No matching tasks</div>
        <div>Tap <strong>+ Task</strong> below to add something to your day.</div>
      </div>
    `;
    return;
  }

  listEl.innerHTML = filtered.map(renderTaskCard).join('');
}
