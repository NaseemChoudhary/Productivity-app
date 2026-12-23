import { TASK_STATUSES } from '../config.js';
import { getState, setTaskStatus, setUiState } from '../store.js';
import { escapeHtml, formatDateShort, isOverdue, showToast } from '../utils.js';
import { openTaskModal } from './tasks.js';

let draggedTaskId = null;

function renderKanbanCard(task) {
  const overdue = isOverdue(task.dueDate, task.status);
  const moveTargets = TASK_STATUSES.filter((s) => s.id !== task.status);

  return `
    <article class="kanban-card" draggable="true" data-task-id="${escapeHtml(task.id)}">
      <div class="kanban-card__title">${escapeHtml(task.title)}</div>
      ${task.notes ? `<div class="task-card__notes">${escapeHtml(task.notes)}</div>` : ''}
      <div class="task-card__meta">
        <span class="badge badge--${escapeHtml(task.priority)}">${escapeHtml(task.priority)}</span>
        ${task.dueDate
          ? `<span class="badge ${overdue ? 'badge--overdue' : 'badge--neutral'}">${escapeHtml(formatDateShort(task.dueDate))}</span>`
          : ''}
      </div>
      <div class="kanban-card__move">
        ${moveTargets
          .map(
            (target) => `<button type="button" class="move-btn" data-action="move-card" data-id="${escapeHtml(task.id)}" data-status="${target.id}">→ ${escapeHtml(target.label)}</button>`
          )
          .join('')}
        <button type="button" class="move-btn" data-action="edit-card" data-id="${escapeHtml(task.id)}">Edit</button>
      </div>
    </article>
  `;
}

export function initKanbanView(container) {
  container.innerHTML = `
    <div id="kanban-tabs" class="kanban-tabs" role="tablist"></div>
    <div id="kanban-board" class="kanban-board"></div>
  `;

  container.addEventListener('click', (e) => {
    const tab = e.target.closest('[data-kanban-tab]');
    if (tab) {
      setUiState({ kanbanColumn: tab.dataset.kanbanTab });
      return;
    }

    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const id = btn.dataset.id;

    if (btn.dataset.action === 'move-card') {
      const status = btn.dataset.status;
      setTaskStatus(id, status);
      const label = TASK_STATUSES.find((s) => s.id === status)?.label || status;
      showToast(`Moved to ${label}`);
    } else if (btn.dataset.action === 'edit-card') {
      const task = getState().data.tasks.find((t) => t.id === id);
      if (task) openTaskModal(task);
    }
  });

  // Desktop drag-and-drop support
  container.addEventListener('dragstart', (e) => {
    const card = e.target.closest('.kanban-card');
    if (!card) return;
    draggedTaskId = card.dataset.taskId;
    e.dataTransfer?.setData('text/plain', draggedTaskId);
  });

  container.addEventListener('dragover', (e) => {
    const col = e.target.closest('.kanban-column');
    if (!col) return;
    e.preventDefault();
    col.classList.add('is-drag-over');
  });

  container.addEventListener('dragleave', (e) => {
    const col = e.target.closest('.kanban-column');
    if (col) col.classList.remove('is-drag-over');
  });

  container.addEventListener('drop', (e) => {
    const col = e.target.closest('.kanban-column');
    if (!col) return;
    e.preventDefault();
    col.classList.remove('is-drag-over');
    const id = draggedTaskId || e.dataTransfer?.getData('text/plain');
    const nextStatus = col.dataset.status;
    if (id && nextStatus) {
      setTaskStatus(id, nextStatus);
    }
    draggedTaskId = null;
  });
}

export function renderKanbanView(container, state) {
  const grouped = {
    todo: [],
    'in-progress': [],
    done: []
  };

  state.data.tasks.forEach((task) => {
    if (grouped[task.status]) {
      grouped[task.status].push(task);
    } else {
      grouped.todo.push(task);
    }
  });

  container.querySelector('#kanban-tabs').innerHTML = TASK_STATUSES.map(
    (col) => `
      <button type="button" class="kanban-tab ${state.kanbanColumn === col.id ? 'is-active' : ''}"
        data-kanban-tab="${col.id}">
        <span>${escapeHtml(col.label)}</span>
        <span>(${grouped[col.id].length})</span>
      </button>
    `
  ).join('');

  container.querySelector('#kanban-board').innerHTML = TASK_STATUSES.map((col) => {
    const items = grouped[col.id];
    const isMobileActive = state.kanbanColumn === col.id;

    return `
      <section class="kanban-column ${isMobileActive ? 'is-mobile-active' : ''}" data-status="${col.id}">
        <header class="kanban-column__header">
          <span>${escapeHtml(col.label)}</span>
          <span class="badge badge--neutral">${items.length}</span>
        </header>
        ${items.length
          ? items.map(renderKanbanCard).join('')
          : `<div class="empty-state"><div>No cards in ${escapeHtml(col.label)}</div></div>`}
      </section>
    `;
  }).join('');
}
