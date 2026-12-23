import { openModal } from '../modal.js';
import { pingSheet, testNotionConnection, syncNotionData } from '../sheets-api.js';
import {
  getState,
  pushLocalDataToSheet,
  syncNotion,
  syncWithGoogleSheet,
  updateSettings
} from '../store.js';
import { escapeHtml, showToast } from '../utils.js';

export function openSettingsModal() {
  const { settings, syncStatus, lastSyncError, pendingOps } = getState();

  const html = `
    <div class="form-stack">
      <form class="form-stack" id="settings-form">
        <label class="field">
          <span class="field__label">Google Apps Script Web App URL</span>
          <input class="field__input" name="sheetsUrl" type="url"
            placeholder="https://script.google.com/macros/s/.../exec"
            value="${escapeHtml(settings.sheetsUrl)}">
        </label>
        <label class="field">
          <span class="field__label">Sync Token (optional, must match Code.gs)</span>
          <input class="field__input" name="syncToken" type="password"
            placeholder="Leave blank if API_TOKEN is empty"
            value="${escapeHtml(settings.syncToken)}">
        </label>
        <label class="field">
          <span class="field__label">Appearance</span>
          <select class="field__select" name="theme">
            <option value="light" ${settings.theme === 'light' ? 'selected' : ''}>Light</option>
            <option value="dark" ${settings.theme === 'dark' ? 'selected' : ''}>Dark</option>
          </select>
        </label>
        <label class="field">
          <span class="field__label">Profile Name</span>
          <input class="field__input" name="profileName" type="text"
            placeholder="Workspace" value="${escapeHtml(settings.profileName || '')}">
        </label>
        <label class="field">
          <span class="field__label">Bio / Tagline</span>
          <input class="field__input" name="profileBio" type="text"
            placeholder="Daily tasks, deep focus..." value="${escapeHtml(settings.profileBio || '')}">
        </label>
        <hr style="border:none;border-top:1px solid var(--border-subtle);margin:10px 0;">
        <label class="field">
          <span class="field__label">Notion Integration Token</span>
          <input class="field__input" name="notionToken" type="password"
            placeholder="secret_..." value="${escapeHtml(settings.notionToken || '')}">
        </label>
        <div class="field-row">
          <label class="field">
            <span class="field__label">Tasks DB ID</span>
            <input class="field__input" name="notionTasksDbId" type="text" placeholder="..." value="${escapeHtml(settings.notionTasksDbId || '')}">
          </label>
          <label class="field">
            <span class="field__label">Notes DB ID</span>
            <input class="field__input" name="notionNotesDbId" type="text" placeholder="..." value="${escapeHtml(settings.notionNotesDbId || '')}">
          </label>
        </div>
        <label class="field">
          <span class="field__label">Habits DB ID</span>
          <input class="field__input" name="notionHabitsDbId" type="text" placeholder="..." value="${escapeHtml(settings.notionHabitsDbId || '')}">
        </label>
        <button type="submit" class="btn btn--primary">Save Settings</button>
      </form>

      <div class="field-row">
        <button type="button" class="btn btn--secondary" id="test-sheet-btn">Test Sheet</button>
        <button type="button" class="btn btn--secondary" id="test-notion-btn">Test Notion</button>
      </div>
      <div class="field-row">
        <button type="button" class="btn btn--secondary" id="pull-sheet-btn">Pull Sheet → App</button>
        <button type="button" class="btn btn--secondary" id="sync-notion-btn">Sync Notion ↔ App</button>
      </div>

      <div class="settings-box" id="settings-status-box">
        <strong>Status:</strong> ${escapeHtml(syncStatus)}
        ${pendingOps.length ? `<br>Pending offline changes: ${pendingOps.length}` : ''}
        ${lastSyncError ? `<br><span style="color:var(--danger)">${escapeHtml(lastSyncError)}</span>` : ''}
        <hr style="border:none;border-top:1px solid var(--border-subtle);margin:10px 0;">
        <strong>Quick Google Sheet Setup:</strong>
        1. Open your Google Sheet → <em>Extensions → Apps Script</em>.<br>
        2. Paste <code>google-apps-script/Code.gs</code> and deploy as a <strong>Web app</strong> (Access: Anyone).<br>
        3. Paste the deployment URL above and tap <strong>Save Settings</strong>.
      </div>
    </div>
  `;

  openModal('Sync & Settings', html, (root) => {
    const form = root.querySelector('#settings-form');
    const urlInput = form.querySelector('input[name="sheetsUrl"]');
    const tokenInput = form.querySelector('input[name="syncToken"]');

    function saveCurrentForm() {
      const fd = new FormData(form);
      const nextTheme = String(fd.get('theme') || 'light');
      updateSettings({
        sheetsUrl: String(fd.get('sheetsUrl') || '').trim(),
        syncToken: String(fd.get('syncToken') || '').trim(),
        theme: nextTheme,
        profileName: String(fd.get('profileName') || '').trim(),
        profileBio: String(fd.get('profileBio') || '').trim(),
        notionToken: String(fd.get('notionToken') || '').trim(),
        notionTasksDbId: String(fd.get('notionTasksDbId') || '').trim(),
        notionNotesDbId: String(fd.get('notionNotesDbId') || '').trim(),
        notionHabitsDbId: String(fd.get('notionHabitsDbId') || '').trim()
      });
      document.documentElement.setAttribute('data-theme', nextTheme);
    }

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      saveCurrentForm();
      showToast('Settings saved');
    });

    root.querySelector('#test-sheet-btn').addEventListener('click', async () => {
      saveCurrentForm();
      const url = urlInput.value.trim();
      const token = tokenInput.value.trim();
      if (!url) {
        showToast('Paste your Apps Script URL first');
        return;
      }
      try {
        showToast('Testing connection...');
        const res = await pingSheet(url, token);
        showToast(`Connected: ${res.sheetName || 'Google Sheet'}`);
      } catch (err) {
        showToast(err.message || 'Connection failed');
      }
    });

    root.querySelector('#pull-sheet-btn').addEventListener('click', async () => {
      saveCurrentForm();
      try {
        await syncWithGoogleSheet();
        showToast('Pulled latest data from Google Sheet');
      } catch (err) {
        showToast(err.message || 'Pull failed');
      }
    });

    root.querySelector('#push-sheet-btn').addEventListener('click', async () => {
      saveCurrentForm();
      try {
        await pushLocalDataToSheet();
        showToast('Pushed local data to Google Sheet');
      } catch (err) {
        showToast(err.message || 'Push failed');
      }
    });

    root.querySelector('#test-notion-btn').addEventListener('click', async () => {
      saveCurrentForm();
      const { notionToken, notionTasksDbId, notionNotesDbId, notionHabitsDbId } = settings;
      const dbIds = [notionTasksDbId, notionNotesDbId, notionHabitsDbId].filter(Boolean);
      if (!notionToken || !dbIds.length) {
        showToast('Enter Notion Token and at least one Database ID');
        return;
      }
      if (!url) {
        showToast('Paste your Apps Script URL first');
        return;
      }
      try {
        showToast('Testing Notion connection...');
        const res = await testNotionConnection(url, token, { notionToken, notionTasksDbId, notionNotesDbId, notionHabitsDbId });
        showToast(`Notion connected: ${res.databases?.length || 0} database(s) ready`);
      } catch (err) {
        showToast(err.message || 'Notion connection failed');
      }
    });

    root.querySelector('#sync-notion-btn').addEventListener('click', async () => {
      saveCurrentForm();
      const { notionToken, notionTasksDbId, notionNotesDbId, notionHabitsDbId } = settings;
      const dbIds = [notionTasksDbId, notionNotesDbId, notionHabitsDbId].filter(Boolean);
      if (!notionToken || !dbIds.length) {
        showToast('Configure Notion Token and Database IDs first');
        return;
      }
      if (!url) {
        showToast('Paste your Apps Script URL first');
        return;
      }
      try {
        showToast('Syncing with Notion...');
        const res = await syncNotion(url, token, { notionToken, notionTasksDbId, notionNotesDbId, notionHabitsDbId }, state.data);
        showToast(`Synced: ${res.summary?.tasks || 0} tasks, ${res.summary?.notes || 0} notes added`);
      } catch (err) {
        showToast(err.message || 'Notion sync failed');
      }
    });
  });
}
