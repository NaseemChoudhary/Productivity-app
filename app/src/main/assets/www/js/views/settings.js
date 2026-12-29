import { GOOGLE_OAUTH_CLIENT_ID } from '../config.js';
import { isNativeAndroidAuth } from '../google-sheets-oauth.js';
import { openModal } from '../modal.js';
import { pingSheet, testNotionConnection } from '../sheets-api.js';
import {
  connectGoogleSheet,
  disconnectGoogleSheet,
  getEffectiveGoogleClientId,
  getState,
  pushLocalDataToSheet,
  syncNotion,
  syncWithGoogleOAuth,
  syncWithGoogleSheet,
  updateSettings
} from '../store.js';
import { escapeHtml, showToast } from '../utils.js';

function resolveThemeValue(theme) {
  if (theme === 'dark' || theme === 'light') return theme;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function formatLastSynced(iso) {
  if (!iso) return 'Not synced in this session';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  });
}

export function openSettingsModal() {
  const { settings, syncStatus, lastSyncError, pendingOps, lastSyncedAt } = getState();
  const nativeAuth = isNativeAndroidAuth();
  const hasBuiltInClientId = Boolean(GOOGLE_OAUTH_CLIENT_ID);
  const isOAuthConnected = Boolean(settings.googleSheetId);

  const clientIdInputMarkup = `
    <label class="field">
      <span class="field__label">Google OAuth Client ID ${hasBuiltInClientId ? '(optional override)' : '(one-time setup)'}</span>
      <input class="field__input" name="googleClientId" type="text"
        placeholder="1234567890-abc.apps.googleusercontent.com"
        value="${escapeHtml(settings.googleClientId || '')}">
    </label>
  `;

  const oauthSectionHtml = isOAuthConnected
    ? `
      <div class="settings-box">
        <strong>Google Sheet Connected</strong><br>
        ${settings.googleEmail ? `Account: <code>${escapeHtml(settings.googleEmail)}</code><br>` : ''}
        Status: <strong>${escapeHtml(syncStatus)}</strong>
        ${pendingOps.length ? `<br>Unsynced local changes: <strong>${pendingOps.length}</strong>` : ''}
        <br>Last synced: ${escapeHtml(formatLastSynced(lastSyncedAt))}
        ${lastSyncError ? `<br><span style="color:var(--danger)">${escapeHtml(lastSyncError)}</span>` : ''}
        ${settings.googleSheetUrl
          ? `<div style="margin-top:8px;"><a href="${escapeHtml(settings.googleSheetUrl)}" target="_blank" rel="noopener noreferrer" style="color:var(--accent);font-weight:700;">Open My Google Sheet ↗</a></div>`
          : ''}
      </div>
      <div class="field-row">
        <button type="button" class="btn btn--primary" id="oauth-sync-btn">Sync Now</button>
        <button type="button" class="btn btn--secondary" id="oauth-push-btn">Push Local → Sheet</button>
      </div>
      <button type="button" class="btn btn--danger" id="oauth-disconnect-btn">Disconnect Google Account</button>
    `
    : `
      <div class="settings-box">
        <strong>One-Click Google Sheet Sync</strong><br>
        Sign in with Google and FlowSheet will automatically create and sync your personal
        <strong>FlowSheet Workspace</strong> spreadsheet (<code>Tasks</code>, <code>Notes</code>,
        <code>Habits</code>, and <code>Namaaz</code> tabs) — no Apps Script setup needed.
        ${lastSyncError ? `<br><br><span style="color:var(--danger)">${escapeHtml(lastSyncError)}</span>` : ''}
      </div>
      ${nativeAuth
        ? ''
        : hasBuiltInClientId
          ? `<details class="settings-details"><summary>Override OAuth Client ID</summary><div style="margin-top:10px;">${clientIdInputMarkup}</div></details>`
          : clientIdInputMarkup}
      <button type="button" class="btn btn--primary" id="oauth-connect-btn">Connect Google Sheet</button>
    `;

  const html = `
    <div class="form-stack">
      <div class="form-stack" id="oauth-section">
        ${oauthSectionHtml}
      </div>

      <hr style="border:none;border-top:1px solid var(--border-subtle);margin:4px 0;">

      <form class="form-stack" id="settings-form">
        <div class="field">
          <span class="field__label">Appearance</span>
          <div class="theme-toggle" id="settings-theme-toggle" role="radiogroup" aria-label="Appearance theme">
            <button type="button" class="theme-toggle__btn ${(settings.theme || 'system') === 'system' ? 'is-active' : ''}" data-theme-value="system" role="radio" aria-checked="${(settings.theme || 'system') === 'system'}">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <rect x="2" y="3" width="20" height="14" rx="2"></rect>
                <path d="M8 21h8"></path>
                <path d="M12 17v4"></path>
              </svg>
              <span>Device</span>
            </button>
            <button type="button" class="theme-toggle__btn ${settings.theme === 'light' ? 'is-active' : ''}" data-theme-value="light" role="radio" aria-checked="${settings.theme === 'light'}">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="4"></circle>
                <path d="M12 2v2"></path>
                <path d="M12 20v2"></path>
                <path d="m4.93 4.93 1.41 1.41"></path>
                <path d="m17.66 17.66 1.41 1.41"></path>
                <path d="M2 12h2"></path>
                <path d="M20 12h2"></path>
                <path d="m6.34 17.66-1.41 1.41"></path>
                <path d="m19.07 4.93-1.41 1.41"></path>
              </svg>
              <span>Light</span>
            </button>
            <button type="button" class="theme-toggle__btn ${settings.theme === 'dark' ? 'is-active' : ''}" data-theme-value="dark" role="radio" aria-checked="${settings.theme === 'dark'}">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"></path>
              </svg>
              <span>Dark</span>
            </button>
          </div>
          <input type="hidden" name="theme" value="${escapeHtml(settings.theme || 'system')}">
        </div>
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

        <details class="settings-details" ${settings.sheetsUrl && !isOAuthConnected ? 'open' : ''}>
          <summary>Advanced: Legacy Apps Script &amp; Notion Sync</summary>
          <div class="form-stack" style="margin-top:12px;">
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
            <div class="field-row">
              <button type="button" class="btn btn--secondary" id="test-sheet-btn">Test Sheet</button>
              <button type="button" class="btn btn--secondary" id="pull-sheet-btn">Pull Sheet → App</button>
            </div>
            <button type="button" class="btn btn--secondary" id="push-sheet-btn">Push Local → Sheet (Apps Script)</button>

            <hr style="border:none;border-top:1px solid var(--border-subtle);margin:4px 0;">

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
            <div class="field-row">
              <button type="button" class="btn btn--secondary" id="test-notion-btn">Test Notion</button>
              <button type="button" class="btn btn--secondary" id="sync-notion-btn">Sync Notion ↔ App</button>
            </div>
          </div>
        </details>

        <button type="submit" class="btn btn--primary">Save Settings</button>
      </form>
    </div>
  `;

  openModal('Sync & Settings', html, (root, close) => {
    const form = root.querySelector('#settings-form');
    const urlInput = form.querySelector('input[name="sheetsUrl"]');
    const tokenInput = form.querySelector('input[name="syncToken"]');
    const themeInput = form.querySelector('input[name="theme"]');
    const clientIdInput = root.querySelector('input[name="googleClientId"]');

    root.querySelector('#settings-theme-toggle')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-theme-value]');
      if (!btn) return;
      const nextTheme = btn.dataset.themeValue;
      themeInput.value = nextTheme;
      root.querySelectorAll('.theme-toggle__btn').forEach((el) => {
        const active = el === btn;
        el.classList.toggle('is-active', active);
        el.setAttribute('aria-checked', String(active));
      });
      updateSettings({ theme: nextTheme });
      document.documentElement.setAttribute('data-theme', resolveThemeValue(nextTheme));
    });

    function saveCurrentForm() {
      const fd = new FormData(form);
      const nextTheme = String(fd.get('theme') || 'system');
      const patch = {
        sheetsUrl: String(fd.get('sheetsUrl') || '').trim(),
        syncToken: String(fd.get('syncToken') || '').trim(),
        theme: nextTheme,
        profileName: String(fd.get('profileName') || '').trim(),
        profileBio: String(fd.get('profileBio') || '').trim(),
        notionToken: String(fd.get('notionToken') || '').trim(),
        notionTasksDbId: String(fd.get('notionTasksDbId') || '').trim(),
        notionNotesDbId: String(fd.get('notionNotesDbId') || '').trim(),
        notionHabitsDbId: String(fd.get('notionHabitsDbId') || '').trim()
      };
      if (clientIdInput) {
        patch.googleClientId = clientIdInput.value.trim();
      }
      updateSettings(patch);
      document.documentElement.setAttribute('data-theme', resolveThemeValue(nextTheme));
    }

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      saveCurrentForm();
      showToast('Settings saved');
    });

    root.querySelector('#oauth-connect-btn')?.addEventListener('click', async () => {
      saveCurrentForm();
      const clientId = clientIdInput ? clientIdInput.value.trim() : getEffectiveGoogleClientId();
      try {
        showToast('Opening Google sign-in...');
        const res = await connectGoogleSheet(clientId);
        showToast(res.created ? 'Created & synced your Google Sheet!' : 'Connected to your Google Sheet!');
        close();
        openSettingsModal();
      } catch (err) {
        showToast(err.message || 'Could not connect Google Sheet');
      }
    });

    root.querySelector('#oauth-sync-btn')?.addEventListener('click', async () => {
      try {
        showToast('Syncing with Google Sheet...');
        await syncWithGoogleOAuth({ interactive: true });
        showToast('Synced with Google Sheet');
        close();
        openSettingsModal();
      } catch (err) {
        showToast(err.message || 'Sync failed');
      }
    });

    root.querySelector('#oauth-push-btn')?.addEventListener('click', async () => {
      try {
        showToast('Pushing local data...');
        await pushLocalDataToSheet();
        showToast('Pushed local data to Google Sheet');
        close();
        openSettingsModal();
      } catch (err) {
        showToast(err.message || 'Push failed');
      }
    });

    root.querySelector('#oauth-disconnect-btn')?.addEventListener('click', () => {
      disconnectGoogleSheet();
      showToast('Disconnected Google account (local data kept)');
      close();
      openSettingsModal();
    });

    root.querySelector('#test-sheet-btn')?.addEventListener('click', async () => {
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

    root.querySelector('#pull-sheet-btn')?.addEventListener('click', async () => {
      saveCurrentForm();
      try {
        await syncWithGoogleSheet({ provider: 'apps-script' });
        showToast('Pulled latest data from Google Sheet');
      } catch (err) {
        showToast(err.message || 'Pull failed');
      }
    });

    root.querySelector('#push-sheet-btn')?.addEventListener('click', async () => {
      saveCurrentForm();
      try {
        await pushLocalDataToSheet({ provider: 'apps-script' });
        showToast('Pushed local data to Google Sheet');
      } catch (err) {
        showToast(err.message || 'Push failed');
      }
    });

    root.querySelector('#test-notion-btn')?.addEventListener('click', async () => {
      saveCurrentForm();
      const current = getState().settings;
      const { sheetsUrl, syncToken, notionToken, notionTasksDbId, notionNotesDbId, notionHabitsDbId } = current;
      const dbIds = [notionTasksDbId, notionNotesDbId, notionHabitsDbId].filter(Boolean);
      if (!notionToken || !dbIds.length) {
        showToast('Enter Notion Token and at least one Database ID');
        return;
      }
      if (!sheetsUrl) {
        showToast('Paste your Apps Script URL first');
        return;
      }
      try {
        showToast('Testing Notion connection...');
        const res = await testNotionConnection(sheetsUrl, syncToken, {
          notionToken,
          notionTasksDbId,
          notionNotesDbId,
          notionHabitsDbId
        });
        const okCount = (res.databases || []).filter((d) => d.ok).length;
        showToast(`Notion connected: ${okCount}/${res.databases?.length || 0} database(s) ready`);
      } catch (err) {
        showToast(err.message || 'Notion connection failed');
      }
    });

    root.querySelector('#sync-notion-btn')?.addEventListener('click', async () => {
      saveCurrentForm();
      const current = getState().settings;
      const { sheetsUrl, notionToken, notionTasksDbId, notionNotesDbId, notionHabitsDbId } = current;
      const dbIds = [notionTasksDbId, notionNotesDbId, notionHabitsDbId].filter(Boolean);
      if (!notionToken || !dbIds.length) {
        showToast('Configure Notion Token and Database IDs first');
        return;
      }
      if (!sheetsUrl) {
        showToast('Paste your Apps Script URL first');
        return;
      }
      try {
        showToast('Syncing with Notion...');
        const res = await syncNotion();
        const s = res.summary || {};
        showToast(`Synced: ${s.tasks || 0} tasks, ${s.notes || 0} notes, ${s.habits || 0} habits`);
      } catch (err) {
        showToast(err.message || 'Notion sync failed');
      }
    });
  });
}
