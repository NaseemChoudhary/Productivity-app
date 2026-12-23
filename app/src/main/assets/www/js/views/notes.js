import { NOTE_COLORS } from '../config.js';
import { openModal } from '../modal.js';
import { deleteNote, getState, saveNote, setUiState, toggleNotePin } from '../store.js';
import { escapeHtml, showToast } from '../utils.js';

export function openNoteModal(existingNote = null) {
  const isEdit = Boolean(existingNote);
  const note = existingNote || {
    title: '',
    content: '',
    color: 'default',
    pinned: false
  };

  const swatches = NOTE_COLORS.map(
    (c) => `
      <button type="button" class="color-swatch ${note.color === c.id ? 'is-selected' : ''}"
        style="background:${c.swatch}" data-color="${c.id}" aria-label="${c.label}"></button>
    `
  ).join('');

  const html = `
    <form class="form-stack" id="note-form">
      <label class="field">
        <span class="field__label">Title</span>
        <input class="field__input" name="title" type="text" maxlength="120"
          placeholder="Quick note title..." value="${escapeHtml(note.title)}">
      </label>
      <label class="field">
        <span class="field__label">Note</span>
        <textarea class="field__textarea" name="content" rows="5" required
          placeholder="Write anything down...">${escapeHtml(note.content)}</textarea>
      </label>
      <div class="field">
        <span class="field__label">Color</span>
        <div class="color-picker" id="note-color-picker">${swatches}</div>
        <input type="hidden" name="color" value="${escapeHtml(note.color)}">
      </div>
      <div class="modal-actions">
        ${isEdit ? '<button type="button" class="btn btn--danger" id="delete-note-btn">Delete</button>' : ''}
        <button type="submit" class="btn btn--primary">${isEdit ? 'Save Note' : 'Create Note'}</button>
      </div>
    </form>
  `;

  openModal(isEdit ? 'Edit Note' : 'New Quick Note', html, (root, close) => {
    const form = root.querySelector('#note-form');
    const colorInput = form.querySelector('input[name="color"]');
    form.querySelector('textarea[name="content"]')?.focus();

    root.querySelector('#note-color-picker').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-color]');
      if (!btn) return;
      colorInput.value = btn.dataset.color;
      root.querySelectorAll('.color-swatch').forEach((s) => {
        s.classList.toggle('is-selected', s === btn);
      });
    });

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const content = String(fd.get('content') || '').trim();
      if (!content) return;

      saveNote({
        id: existingNote?.id,
        title: String(fd.get('title') || '').trim() || 'Quick Note',
        content,
        color: String(fd.get('color') || 'default'),
        pinned: Boolean(existingNote?.pinned)
      });

      showToast(isEdit ? 'Note updated' : 'Note saved');
      close();
    });

    root.querySelector('#delete-note-btn')?.addEventListener('click', () => {
      deleteNote(existingNote.id);
      showToast('Note deleted');
      close();
    });
  });
}

function renderNoteCard(note) {
  const updated = note.updatedAt
    ? new Date(note.updatedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
    : '';

  return `
    <article class="note-card" data-color="${escapeHtml(note.color || 'default')}">
      <div class="note-card__top">
        <h3 class="note-card__title">${escapeHtml(note.title)}</h3>
        <button type="button" class="icon-btn pin-btn ${note.pinned ? 'is-pinned' : ''}"
          data-action="pin-note" data-id="${escapeHtml(note.id)}"
          aria-label="${note.pinned ? 'Unpin note' : 'Pin note'}">
          <svg viewBox="0 0 24 24" fill="${note.pinned ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 17v5"></path>
            <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"></path>
          </svg>
        </button>
      </div>
      <div class="note-card__content">${escapeHtml(note.content)}</div>
      <div class="note-card__footer">
        <span>${updated ? `Edited ${escapeHtml(updated)}` : ''}</span>
        <button type="button" class="btn btn--secondary btn--sm" data-action="edit-note" data-id="${escapeHtml(note.id)}">Edit</button>
      </div>
    </article>
  `;
}

export function initNotesView(container) {
  container.innerHTML = `
    <div class="toolbar">
      <div class="search-box">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <circle cx="11" cy="11" r="8"></circle>
          <path d="m21 21-4.3-4.3"></path>
        </svg>
        <input id="notes-search-input" type="search" placeholder="Search notes & scratchpad...">
      </div>
    </div>
    <div id="notes-grid" class="notes-grid"></div>
  `;

  container.querySelector('#notes-search-input').addEventListener('input', (e) => {
    setUiState({ noteSearch: e.target.value });
  });

  container.querySelector('#notes-grid').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const id = btn.dataset.id;

    if (btn.dataset.action === 'pin-note') {
      toggleNotePin(id);
    } else if (btn.dataset.action === 'edit-note') {
      const note = getState().data.notes.find((n) => n.id === id);
      if (note) openNoteModal(note);
    }
  });
}

export function renderNotesView(container, state) {
  const q = state.noteSearch.trim().toLowerCase();
  const notes = [...state.data.notes]
    .filter((n) => !q || `${n.title} ${n.content}`.toLowerCase().includes(q))
    .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));

  const grid = container.querySelector('#notes-grid');
  if (!notes.length) {
    grid.innerHTML = `
      <div class="empty-state">
        <div class="empty-state__title">No notes yet</div>
        <div>Tap <strong>+ Note</strong> below to capture a thought or scratchpad.</div>
      </div>
    `;
    return;
  }

  grid.innerHTML = notes.map(renderNoteCard).join('');
}
