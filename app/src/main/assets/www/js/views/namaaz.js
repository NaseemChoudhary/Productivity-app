import { renderGithubHeatmap, scrollHeatmapsToLatest } from '../components/heatmap.js';
import {
  DEFAULT_PRAYER_SETTINGS,
  NAMAAZ_LIST,
  NAMAAZ_PRAYED_STATUSES,
  NAMAAZ_STATUSES,
  normalizeNamaazStatus
} from '../config.js';
import { openModal } from '../modal.js';
import {
  getNotificationPermissionState,
  requestReminderPermission,
  sendTestPrayerReminder,
  syncPrayerReminders
} from '../prayer-reminders.js';
import {
  CALCULATION_METHODS,
  calculatePrayerTimes,
  calculateQiblaBearing,
  formatCountdown,
  getNextPrayer,
  OFFLINE_CITY_PRESETS
} from '../prayer-times.js';
import {
  adjustQazaMadeUp,
  getNamaazRecord,
  getQazaSummary,
  getState,
  setAllNamaazForDate,
  setNamaazPrayerStatus,
  setUiState,
  toggleNamaazExcusedDay,
  updatePrayerSettings,
  updateQazaBacklog
} from '../store.js';
import {
  escapeHtml,
  formatDateFull,
  formatDateShort,
  lastNDays,
  showToast,
  todayISO
} from '../utils.js';

let liveCompassActive = false;
let liveCompassHandler = null;
let lastCompassHeading = null;
let currentQiblaBearing = null;
let countdownTimer = null;

function shiftDateISO(dateStr, deltaDays) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + deltaDays);
  return todayISO(dt);
}

function shiftMonthStr(monthStr, deltaMonths) {
  const [y, m] = monthStr.split('-').map(Number);
  const dt = new Date(y, m - 1 + deltaMonths, 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
}

function getNormalizedStatus(record, prayerId) {
  return normalizeNamaazStatus(record?.[prayerId]);
}

function isPrayedStatus(status) {
  return NAMAAZ_PRAYED_STATUSES.has(status);
}

function getRecordStats(record) {
  if (!record) return { prayed: 0, onTime: 0, late: 0, missed: 0, qaza: 0, excused: false };
  if (record.excused) return { prayed: 0, onTime: 0, late: 0, missed: 0, qaza: 0, excused: true };
  let prayed = 0;
  let onTime = 0;
  let late = 0;
  let missed = 0;
  let qaza = 0;
  NAMAAZ_LIST.forEach((p) => {
    const s = getNormalizedStatus(record, p.id);
    if (s === 'on-time') {
      onTime += 1;
      prayed += 1;
    } else if (s === 'late') {
      late += 1;
      prayed += 1;
    } else if (s === 'qaza') {
      qaza += 1;
      prayed += 1;
    } else if (s === 'missed') {
      missed += 1;
    }
  });
  return { prayed, onTime, late, missed, qaza, excused: false };
}

function computeGentleStreaks(byDate, today) {
  const dates = Object.keys(byDate).sort();
  if (!dates.length) {
    return { current: 0, best: 0, recentlyBroken: false, excusedBridged: 0 };
  }

  // Active streak: consecutive days with all 5 prayed, bridging cleanly over excused days.
  // Allow today to still be in progress if not all 5 are logged yet and none are marked missed.
  const todayStats = getRecordStats(byDate[today]);
  let cursor = today;
  if (!todayStats.excused && todayStats.prayed < NAMAAZ_LIST.length && todayStats.missed === 0) {
    cursor = shiftDateISO(today, -1);
  }

  let current = 0;
  let excusedBridged = 0;
  let guard = 0;
  while (guard < 730) {
    const rec = byDate[cursor];
    if (!rec) break;
    const st = getRecordStats(rec);
    if (st.excused) {
      excusedBridged += 1;
      cursor = shiftDateISO(cursor, -1);
      guard += 1;
      continue;
    }
    if (st.prayed === NAMAAZ_LIST.length && st.missed === 0) {
      current += 1;
      cursor = shiftDateISO(cursor, -1);
      guard += 1;
      continue;
    }
    break;
  }

  // Best streak across recorded history (bridging over excused days)
  const earliest = dates[0];
  let best = 0;
  let running = 0;
  let walk = earliest;
  let walkGuard = 0;
  let hadPreviousStreak = false;
  while (walk <= today && walkGuard < 1500) {
    const rec = byDate[walk];
    if (rec) {
      const st = getRecordStats(rec);
      if (st.excused) {
        // Bridge silently without breaking or inflating count
      } else if (st.prayed === NAMAAZ_LIST.length && st.missed === 0) {
        running += 1;
        if (running > best) best = running;
        if (running >= 2) hadPreviousStreak = true;
      } else {
        running = 0;
      }
    } else {
      running = 0;
    }
    walk = shiftDateISO(walk, 1);
    walkGuard += 1;
  }

  return {
    current,
    best,
    recentlyBroken: current === 0 && hadPreviousStreak,
    excusedBridged
  };
}

function buildNamaazStats(records, today) {
  const byDate = {};
  const countsByDate = {};
  const prayerDates = {};
  const monthPrefix = today.slice(0, 7);
  let totalPrayed = 0;
  let monthPrayed = 0;
  let monthTotalSlots = 0;

  NAMAAZ_LIST.forEach((p) => {
    prayerDates[p.id] = [];
  });

  records.forEach((raw) => {
    const dateStr = raw.date || raw.id;
    if (!dateStr) return;
    byDate[dateStr] = raw;
    const st = getRecordStats(raw);
    if (st.excused) return;
    if (st.prayed > 0) {
      countsByDate[dateStr] = st.prayed;
      totalPrayed += st.prayed;
    }
    if (dateStr.startsWith(monthPrefix) && dateStr <= today) {
      monthPrayed += st.prayed;
      monthTotalSlots += NAMAAZ_LIST.length;
    }
    NAMAAZ_LIST.forEach((p) => {
      if (isPrayedStatus(getNormalizedStatus(raw, p.id))) {
        prayerDates[p.id].push(dateStr);
      }
    });
  });

  const streaks = computeGentleStreaks(byDate, today);

  return {
    byDate,
    countsByDate,
    totalPrayed,
    monthPrayed,
    monthTotalSlots,
    streaks,
    prayerDates
  };
}

function getPrayerStreak(byDate, prayerId, today) {
  const todayRec = byDate[today];
  const todayStatus = getNormalizedStatus(todayRec, prayerId);
  let cursor = today;
  if (!todayRec?.excused && !isPrayedStatus(todayStatus) && todayStatus !== 'missed') {
    cursor = shiftDateISO(today, -1);
  }
  let streak = 0;
  let guard = 0;
  while (guard < 730) {
    const rec = byDate[cursor];
    if (!rec) break;
    if (rec.excused) {
      cursor = shiftDateISO(cursor, -1);
      guard += 1;
      continue;
    }
    if (isPrayedStatus(getNormalizedStatus(rec, prayerId))) {
      streak += 1;
      cursor = shiftDateISO(cursor, -1);
      guard += 1;
      continue;
    }
    break;
  }
  return streak;
}

function getDayCellStatus(record) {
  if (!record) return 'empty';
  const st = getRecordStats(record);
  if (st.excused) return 'excused';
  if (st.prayed === NAMAAZ_LIST.length && st.late === 0 && st.missed === 0 && st.qaza === 0) {
    return 'perfect';
  }
  if (st.prayed === NAMAAZ_LIST.length) return 'complete-mixed';
  if (st.missed > 0 && st.prayed === 0) return 'missed';
  if (st.prayed > 0) return 'partial';
  return 'empty';
}

function openQazaBacklogModal() {
  const { backlog } = getQazaSummary();

  const html = `
    <form class="form-stack" id="qaza-backlog-form">
      <div class="settings-box">
        Enter any past missed prayers from <strong>before</strong> you started using FlowSheet.
        Future prayers marked <strong>Missed</strong> are added automatically.
      </div>
      ${NAMAAZ_LIST.map(
        (p) => `
          <label class="field">
            <span class="field__label">${escapeHtml(p.label)} starting Qaza</span>
            <input class="field__input" type="number" name="${p.id}" min="0" step="1"
              value="${escapeHtml(backlog[p.id] || 0)}">
          </label>
        `
      ).join('')}
      <div class="modal-actions">
        <button type="submit" class="btn btn--primary">Save Backlog</button>
      </div>
    </form>
  `;

  openModal('Adjust Starting Qaza Backlog', html, (root, close) => {
    const form = root.querySelector('#qaza-backlog-form');
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const patch = {};
      NAMAAZ_LIST.forEach((p) => {
        patch[p.id] = Math.max(0, Math.floor(Number(fd.get(p.id)) || 0));
      });
      updateQazaBacklog(patch);
      showToast('Qaza backlog updated');
      close();
    });
  });
}

function stopLiveCompass() {
  if (liveCompassHandler && typeof window !== 'undefined') {
    window.removeEventListener('deviceorientationabsolute', liveCompassHandler, true);
    window.removeEventListener('deviceorientation', liveCompassHandler, true);
  }
  liveCompassHandler = null;
  liveCompassActive = false;
  lastCompassHeading = null;
}

function updateCompassNeedleDom(container) {
  const arrow = container.querySelector('#qibla-needle-group');
  const statusEl = container.querySelector('#qibla-live-status');
  if (!arrow || !currentQiblaBearing) return;

  if (liveCompassActive && typeof lastCompassHeading === 'number') {
    const relAngle = (currentQiblaBearing.degrees - lastCompassHeading + 360) % 360;
    arrow.setAttribute('transform', `rotate(${relAngle} 100 100)`);
    if (statusEl) {
      const aligned = Math.min(relAngle, 360 - relAngle) <= 8;
      statusEl.textContent = aligned
        ? 'Aligned with Qibla!'
        : `Turn ${Math.round(relAngle <= 180 ? relAngle : 360 - relAngle)}° ${relAngle <= 180 ? 'right' : 'left'}`;
      statusEl.classList.toggle('is-aligned', aligned);
    }
  } else {
    arrow.setAttribute('transform', `rotate(${currentQiblaBearing.degrees} 100 100)`);
    if (statusEl) {
      statusEl.textContent = `${currentQiblaBearing.degrees}° ${currentQiblaBearing.direction} from North`;
      statusEl.classList.remove('is-aligned');
    }
  }
}

async function toggleLiveCompass(container) {
  if (liveCompassActive) {
    stopLiveCompass();
    const btn = container.querySelector('#qibla-compass-btn');
    if (btn) btn.textContent = 'Enable Live Compass';
    updateCompassNeedleDom(container);
    return;
  }

  if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
    showToast('Compass sensor not supported — use the degree bearing shown.');
    return;
  }

  try {
    if (typeof window.DeviceOrientationEvent.requestPermission === 'function') {
      const res = await window.DeviceOrientationEvent.requestPermission();
      if (res !== 'granted') {
        showToast('Compass permission denied.');
        return;
      }
    }
  } catch {
    showToast('Could not access compass sensor.');
    return;
  }

  liveCompassHandler = (event) => {
    let heading = null;
    if (typeof event.webkitCompassHeading === 'number') {
      heading = event.webkitCompassHeading;
    } else if (typeof event.alpha === 'number') {
      heading = (360 - event.alpha) % 360;
    }
    if (heading === null || Number.isNaN(heading)) return;
    lastCompassHeading = heading;
    updateCompassNeedleDom(container);
  };

  window.addEventListener('deviceorientationabsolute', liveCompassHandler, true);
  window.addEventListener('deviceorientation', liveCompassHandler, true);
  liveCompassActive = true;
  const btn = container.querySelector('#qibla-compass-btn');
  if (btn) btn.textContent = 'Stop Live Compass';
  showToast('Live compass enabled — hold phone flat');
}

function getEffectivePrayerSettings(state) {
  const raw = state.settings.prayerSettings || {};
  return {
    ...DEFAULT_PRAYER_SETTINGS,
    ...raw,
    adjustments: {
      ...DEFAULT_PRAYER_SETTINGS.adjustments,
      ...(raw.adjustments || {})
    },
    reminders: {
      ...DEFAULT_PRAYER_SETTINGS.reminders,
      ...(raw.reminders || {})
    }
  };
}

function getTodayPrayerTimes(prayerSettings, dateStr = todayISO()) {
  if (
    prayerSettings.lat === null ||
    prayerSettings.lat === '' ||
    prayerSettings.lng === null ||
    prayerSettings.lng === ''
  ) {
    return null;
  }
  return calculatePrayerTimes({
    date: dateStr,
    lat: Number(prayerSettings.lat),
    lng: Number(prayerSettings.lng),
    method: prayerSettings.method,
    asrMethod: prayerSettings.asrMethod,
    adjustments: prayerSettings.adjustments
  });
}

function startCountdownLoop(container) {
  if (countdownTimer) clearInterval(countdownTimer);
  countdownTimer = setInterval(() => {
    const state = getState();
    if (state.activeView !== 'namaaz') return;
    const el = container.querySelector('#next-prayer-countdown');
    if (!el) return;
    const ps = getEffectivePrayerSettings(state);
    const times = getTodayPrayerTimes(ps);
    const next = getNextPrayer(times);
    if (next) {
      el.textContent = `in ${formatCountdown(next.minutesUntil)}${next.isTomorrow ? ' (tomorrow)' : ''}`;
    }
  }, 30_000);
}

export function initNamaazView(container) {
  container.innerHTML = `
    <div id="namaaz-stats" class="stats-strip stats-strip--4"></div>
    <div class="namaaz-subtabs" id="namaaz-subtabs" role="tablist" aria-label="Namaaz sections">
      <button type="button" class="namaaz-subtab" data-namaaz-tab="today" role="tab">Today</button>
      <button type="button" class="namaaz-subtab" data-namaaz-tab="calendar" role="tab">Calendar</button>
      <button type="button" class="namaaz-subtab" data-namaaz-tab="qaza" role="tab">Qaza</button>
      <button type="button" class="namaaz-subtab" data-namaaz-tab="times" role="tab">Times</button>
    </div>
    <div id="namaaz-tab-body"></div>
  `;

  startCountdownLoop(container);

  container.addEventListener('change', async (e) => {
    const state = getState();
    const ps = getEffectivePrayerSettings(state);

    if (e.target.matches('[data-action="city-preset"]')) {
      const idx = e.target.value;
      if (idx === '') return;
      const city = OFFLINE_CITY_PRESETS[Number(idx)];
      if (!city) return;
      const next = updatePrayerSettings({ lat: city.lat, lng: city.lng, city: city.name });
      syncPrayerReminders(next);
      showToast(`Location set to ${city.name}`);
      return;
    }

    if (e.target.matches('[data-action="calc-method"]')) {
      const next = updatePrayerSettings({ method: e.target.value });
      syncPrayerReminders(next);
      showToast('Calculation method updated');
      return;
    }

    if (e.target.matches('[data-action="reminder-toggle"]')) {
      const prayerId = e.target.dataset.prayer;
      const enabled = e.target.checked;
      if (enabled && getNotificationPermissionState() === 'default') {
        const perm = await requestReminderPermission();
        if (perm === 'denied') {
          showToast('Notifications blocked in browser — in-app toast will still show');
        }
      }
      const prevCfg = ps.reminders[prayerId] || { enabled: false, offsetMin: 0 };
      const next = updatePrayerSettings({
        reminders: { [prayerId]: { ...prevCfg, enabled } }
      });
      syncPrayerReminders(next);
      const label = NAMAAZ_LIST.find((p) => p.id === prayerId)?.label || prayerId;
      showToast(enabled ? `${label} reminder enabled` : `${label} reminder off`);
      return;
    }

    if (e.target.matches('[data-action="reminder-offset"]')) {
      const prayerId = e.target.dataset.prayer;
      const offsetMin = Number(e.target.value || 0);
      const prevCfg = ps.reminders[prayerId] || { enabled: false, offsetMin: 0 };
      const next = updatePrayerSettings({
        reminders: { [prayerId]: { ...prevCfg, offsetMin } }
      });
      syncPrayerReminders(next);
      showToast('Reminder timing updated');
      return;
    }

    if (e.target.matches('[data-action="prayer-adjustment"]')) {
      const prayerId = e.target.dataset.prayer;
      const val = Math.max(-60, Math.min(60, Math.round(Number(e.target.value) || 0)));
      const next = updatePrayerSettings({
        adjustments: { [prayerId]: val }
      });
      syncPrayerReminders(next);
      showToast('Minute adjustment saved');
    }
  });

  container.addEventListener('submit', (e) => {
    if (e.target.id !== 'manual-location-form') return;
    e.preventDefault();
    const fd = new FormData(e.target);
    const lat = Number(fd.get('lat'));
    const lng = Number(fd.get('lng'));
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      showToast('Enter valid latitude (-90 to 90) and longitude (-180 to 180)');
      return;
    }
    const city = String(fd.get('city') || '').trim() || `${lat.toFixed(2)}, ${lng.toFixed(2)}`;
    const next = updatePrayerSettings({ lat, lng, city });
    syncPrayerReminders(next);
    showToast(`Location saved: ${city}`);
  });

  container.addEventListener('click', (e) => {
    const tabBtn = e.target.closest('[data-namaaz-tab]');
    if (tabBtn) {
      if (tabBtn.dataset.namaazTab !== 'times' && liveCompassActive) {
        stopLiveCompass();
      }
      setUiState({ namaazTab: tabBtn.dataset.namaazTab });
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

    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    const today = todayISO();

    if (action === 'set-status') {
      const dateStr = btn.dataset.date || today;
      const prayerId = btn.dataset.prayer;
      const status = btn.dataset.status;
      const nextStatus = setNamaazPrayerStatus(dateStr, prayerId, status);
      const prayer = NAMAAZ_LIST.find((p) => p.id === prayerId);
      const stMeta = NAMAAZ_STATUSES.find((s) => s.id === nextStatus);
      if (prayer) {
        showToast(nextStatus ? `${prayer.label}: ${stMeta?.label || nextStatus}` : `${prayer.label} cleared`);
      }
    } else if (action === 'toggle-excused') {
      const dateStr = btn.dataset.date || today;
      const isExcused = toggleNamaazExcusedDay(dateStr);
      showToast(isExcused ? 'Marked as excused day (streak protected)' : 'Excused day turned off');
    } else if (action === 'mark-all-ontime') {
      const dateStr = btn.dataset.date || today;
      setAllNamaazForDate(dateStr, 'on-time');
      showToast('All 5 prayers marked On Time');
    } else if (action === 'clear-day') {
      const dateStr = btn.dataset.date || today;
      setAllNamaazForDate(dateStr, '');
      showToast('Cleared prayers for this day');
    } else if (action === 'prev-day') {
      const currentDate = btn.dataset.date || today;
      setUiState({ selectedNamaazDate: shiftDateISO(currentDate, -1) });
    } else if (action === 'next-day') {
      const currentDate = btn.dataset.date || today;
      const nextDate = shiftDateISO(currentDate, 1);
      if (nextDate <= today) {
        setUiState({ selectedNamaazDate: nextDate });
      }
    } else if (action === 'go-today') {
      setUiState({ selectedNamaazDate: today });
    } else if (action === 'cal-prev-month') {
      const cur = getState().namaazCalendarMonth || today.slice(0, 7);
      setUiState({ namaazCalendarMonth: shiftMonthStr(cur, -1) });
    } else if (action === 'cal-next-month') {
      const cur = getState().namaazCalendarMonth || today.slice(0, 7);
      const nextMonth = shiftMonthStr(cur, 1);
      if (nextMonth <= today.slice(0, 7)) {
        setUiState({ namaazCalendarMonth: nextMonth });
      }
    } else if (action === 'cal-select-day') {
      const dateStr = btn.dataset.date;
      if (dateStr && dateStr <= today) {
        setUiState({ selectedNamaazDate: dateStr, namaazTab: 'today' });
      }
    } else if (action === 'qaza-made-up') {
      const prayerId = btn.dataset.prayer;
      adjustQazaMadeUp(prayerId, 1);
      const label = NAMAAZ_LIST.find((p) => p.id === prayerId)?.label || prayerId;
      showToast(`1 ${label} Qaza completed`);
    } else if (action === 'qaza-undo') {
      const prayerId = btn.dataset.prayer;
      adjustQazaMadeUp(prayerId, -1);
      showToast('Adjusted Qaza count');
    } else if (action === 'open-qaza-backlog') {
      openQazaBacklogModal();
    } else if (action === 'open-times-tab') {
      setUiState({ namaazTab: 'times' });
    } else if (action === 'set-asr-method') {
      const next = updatePrayerSettings({ asrMethod: btn.dataset.asr });
      syncPrayerReminders(next);
      showToast(`Asr method: ${btn.dataset.asr === 'hanafi' ? 'Hanafi' : 'Shafi'}`);
    } else if (action === 'use-gps') {
      if (!navigator.geolocation) {
        showToast('GPS not supported — pick a city preset or enter coordinates');
        return;
      }
      showToast('Getting your location...');
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const lat = Math.round(pos.coords.latitude * 10000) / 10000;
          const lng = Math.round(pos.coords.longitude * 10000) / 10000;
          const next = updatePrayerSettings({
            lat,
            lng,
            city: `GPS (${lat.toFixed(2)}, ${lng.toFixed(2)})`
          });
          syncPrayerReminders(next);
          showToast('Location updated from GPS');
        },
        (err) => {
          showToast(err.message || 'Location denied — pick a city below');
        },
        { enableHighAccuracy: true, timeout: 10000 }
      );
    } else if (action === 'test-reminder') {
      sendTestPrayerReminder();
    } else if (action === 'toggle-live-compass') {
      toggleLiveCompass(container);
    }
  });
}

function renderTodayTab(state, stats, qaza, ps, today) {
  const selectedDate =
    state.selectedNamaazDate && state.selectedNamaazDate <= today
      ? state.selectedNamaazDate
      : today;
  const isToday = selectedDate === today;
  const dayRecord = stats.byDate[selectedDate] || getNamaazRecord(selectedDate);
  const dayStats = getRecordStats(dayRecord);
  const pct = dayStats.excused ? 100 : Math.round((dayStats.prayed / NAMAAZ_LIST.length) * 100);
  const times = getTodayPrayerTimes(ps, selectedDate);
  const nextPrayer = isToday ? getNextPrayer(times) : null;

  const nextPrayerBanner = times
    ? nextPrayer
      ? `
        <div class="next-prayer-banner">
          <div>
            <div class="next-prayer-banner__label">Next Prayer${ps.city ? ` · ${escapeHtml(ps.city)}` : ''}</div>
            <div class="next-prayer-banner__name">${escapeHtml(nextPrayer.label)} · ${escapeHtml(nextPrayer.time)}</div>
          </div>
          <div class="next-prayer-banner__countdown" id="next-prayer-countdown">
            in ${escapeHtml(formatCountdown(nextPrayer.minutesUntil))}${nextPrayer.isTomorrow ? ' (tomorrow)' : ''}
          </div>
        </div>
      `
      : ''
    : `
      <div class="next-prayer-banner next-prayer-banner--setup">
        <div>
          <div class="next-prayer-banner__name" style="font-size:0.9rem;">Set your location for offline prayer times</div>
          <div class="next-prayer-banner__label">Supports Karachi, MWL, ISNA, Makkah, Hanafi &amp; Shafi</div>
        </div>
        <button type="button" class="btn btn--secondary btn--sm" data-action="open-times-tab">Set Up</button>
      </div>
    `;

  const streakBanner = stats.streaks.recentlyBroken
    ? `
      <div class="gentle-streak-note">
        <strong>Fresh start:</strong> Streaks pause and restart naturally — every single prayer counts. Pick up gently with your next prayer.
      </div>
    `
    : stats.streaks.current > 0
      ? `
        <div class="gentle-streak-note is-positive">
          <strong>${stats.streaks.current}-day streak!</strong>${stats.streaks.excusedBridged ? ` (${stats.streaks.excusedBridged} excused day${stats.streaks.excusedBridged > 1 ? 's' : ''} safely bridged)` : ' Keep it steady, one prayer at a time.'}
        </div>
      `
      : '';

  const rowsHtml = dayStats.excused
    ? `
      <div class="excused-banner">
        <div class="excused-banner__title">Excused Day</div>
        <div>Prayers on this day are not counted as missed, won't add to your Qaza counter, and won't break your streak.</div>
      </div>
    `
    : `
      <div class="namaaz-list">
        ${NAMAAZ_LIST.map((p) => {
          const status = getNormalizedStatus(dayRecord, p.id);
          const timeText = times?.[p.id]?.formatted || '';
          const isNext = Boolean(isToday && nextPrayer?.id === p.id && !nextPrayer?.isTomorrow);
          return `
            <div class="namaaz-entry ${status ? `is-status-${status}` : ''} ${isNext ? 'is-next' : ''}">
              <div class="namaaz-entry__top">
                <div class="namaaz-row__info">
                  <span class="namaaz-row__name">${escapeHtml(p.label)}</span>
                  <span class="namaaz-row__arabic" lang="ar" dir="rtl">${escapeHtml(p.arabic)}</span>
                  ${isNext ? `<span class="badge badge--neutral">Next</span>` : ''}
                </div>
                <div class="namaaz-entry__right">
                  ${timeText ? `<span class="namaaz-time-label">${escapeHtml(timeText)}</span>` : ''}
                  ${status
                    ? `<span class="namaaz-status-tag is-${status}">${escapeHtml(NAMAAZ_STATUSES.find((s) => s.id === status)?.label || status)}</span>`
                    : `<span class="namaaz-status-tag">Pending</span>`}
                </div>
              </div>
              <div class="namaaz-status-row" role="group" aria-label="${escapeHtml(p.label)} status">
                ${NAMAAZ_STATUSES.map(
                  (st) => `
                    <button type="button"
                      class="namaaz-status-btn is-${st.id} ${status === st.id ? 'is-active' : ''}"
                      data-action="set-status" data-date="${escapeHtml(selectedDate)}"
                      data-prayer="${p.id}" data-status="${st.id}"
                      aria-pressed="${status === st.id}">
                      ${escapeHtml(st.short)}
                    </button>
                  `
                ).join('')}
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;

  return `
    ${nextPrayerBanner}
    ${streakBanner}
    <section class="panel-card">
      <div class="panel-card__header">
        <div>
          <h2 class="panel-card__title">${isToday ? `Today · ${escapeHtml(formatDateShort(today))}` : escapeHtml(formatDateFull(selectedDate))}</h2>
          <div class="panel-card__meta">
            ${dayStats.excused ? 'Excused day' : `${dayStats.prayed}/${NAMAAZ_LIST.length} prayed · ${dayStats.onTime} on time${dayStats.late ? ` · ${dayStats.late} late` : ''}${dayStats.missed ? ` · ${dayStats.missed} missed` : ''}`}
          </div>
        </div>
        <div class="namaaz-date-nav">
          <button type="button" class="btn btn--secondary btn--sm" data-action="prev-day" data-date="${escapeHtml(selectedDate)}" aria-label="Previous day">‹</button>
          ${!isToday ? `<button type="button" class="btn btn--secondary btn--sm" data-action="go-today">Today</button>` : ''}
          <button type="button" class="btn btn--secondary btn--sm" data-action="next-day" data-date="${escapeHtml(selectedDate)}" ${isToday ? 'disabled' : ''} aria-label="Next day">›</button>
        </div>
      </div>

      <div class="namaaz-progress ${dayStats.excused ? 'is-excused' : ''}" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100">
        <div class="namaaz-progress__fill" style="width:${pct}%"></div>
      </div>

      <div class="namaaz-excused-row">
        <span class="namaaz-excused-row__label">Excused day (pause tracking &amp; protect streak)</span>
        <button type="button" class="switch-btn ${dayStats.excused ? 'is-on' : ''}"
          data-action="toggle-excused" data-date="${escapeHtml(selectedDate)}"
          role="switch" aria-checked="${dayStats.excused}" aria-label="Toggle excused day">
          <span class="switch-btn__thumb"></span>
        </button>
      </div>

      ${rowsHtml}

      ${dayStats.excused
        ? ''
        : `
          <div class="namaaz-card-footer">
            <span class="panel-card__meta">${qaza.totalPending > 0 ? `${qaza.totalPending} pending Qaza` : 'All caught up on Qaza'}</span>
            <div style="display:flex;gap:6px;">
              <button type="button" class="btn btn--secondary btn--sm" data-action="clear-day" data-date="${escapeHtml(selectedDate)}">Clear</button>
              <button type="button" class="btn btn--primary btn--sm" data-action="mark-all-ontime" data-date="${escapeHtml(selectedDate)}">All On Time</button>
            </div>
          </div>
        `}
    </section>
  `;
}

function renderCalendarTab(state, stats, today) {
  const weekDays = lastNDays(7);
  const weekCounts = { onTime: 0, late: 0, missed: 0, qaza: 0, excusedDays: 0 };
  weekDays.forEach((d) => {
    const rec = stats.byDate[d.dateStr];
    const st = getRecordStats(rec);
    if (st.excused) {
      weekCounts.excusedDays += 1;
    } else {
      weekCounts.onTime += st.onTime;
      weekCounts.late += st.late;
      weekCounts.missed += st.missed;
      weekCounts.qaza += st.qaza;
    }
  });
  const activeWeekSlots = Math.max(1, (7 - weekCounts.excusedDays) * NAMAAZ_LIST.length);
  const weekPrayedPct = Math.round(((weekCounts.onTime + weekCounts.late + weekCounts.qaza) / activeWeekSlots) * 100);

  // Monthly calendar grid
  const monthStr = state.namaazCalendarMonth || today.slice(0, 7);
  const [mYear, mNum] = monthStr.split('-').map(Number);
  const firstDay = new Date(mYear, mNum - 1, 1);
  const daysInMonth = new Date(mYear, mNum, 0).getDate();
  const startWeekday = firstDay.getDay(); // 0=Sun..6=Sat
  const monthLabel = firstDay.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const isCurrentMonth = monthStr === today.slice(0, 7);

  const monthCounts = { onTime: 0, late: 0, missed: 0, qaza: 0, excusedDays: 0 };
  const calCells = [];
  for (let i = 0; i < startWeekday; i++) {
    calCells.push('<span class="namaaz-cal-cell is-pad" aria-hidden="true"></span>');
  }
  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${monthStr}-${String(d).padStart(2, '0')}`;
    const isFuture = dateStr > today;
    const rec = stats.byDate[dateStr];
    const st = getRecordStats(rec);
    if (!isFuture) {
      if (st.excused) monthCounts.excusedDays += 1;
      else {
        monthCounts.onTime += st.onTime;
        monthCounts.late += st.late;
        monthCounts.missed += st.missed;
        monthCounts.qaza += st.qaza;
      }
    }
    const cellState = isFuture ? 'future' : getDayCellStatus(rec);
    const label = st.excused
      ? `${dateStr}: Excused`
      : `${dateStr}: ${st.prayed}/${NAMAAZ_LIST.length} prayed`;

    calCells.push(`
      <button type="button"
        class="namaaz-cal-cell is-${cellState} ${dateStr === today ? 'is-today' : ''}"
        data-action="cal-select-day" data-date="${dateStr}"
        ${isFuture ? 'disabled' : ''} title="${escapeHtml(label)}" aria-label="${escapeHtml(label)}">
        <span>${d}</span>
        ${!isFuture && !st.excused && st.prayed > 0 ? `<small>${st.prayed}/5</small>` : ''}
        ${!isFuture && st.excused ? `<small>Ex</small>` : ''}
      </button>
    `);
  }

  // Heatmap inspect text
  const inspectDate =
    state.selectedHeatmapDate && state.selectedHeatmapDate <= today
      ? state.selectedHeatmapDate
      : today;
  const inspectRec = stats.byDate[inspectDate];
  const inspectStats = getRecordStats(inspectRec);
  const inspectText = inspectStats.excused
    ? `${formatDateFull(inspectDate)}: Excused day (streak protected)`
    : `${formatDateFull(inspectDate)}: ${inspectStats.prayed}/${NAMAAZ_LIST.length} prayed (${inspectStats.onTime} on time, ${inspectStats.late} late, ${inspectStats.missed} missed)`;

  return `
    <section class="panel-card">
      <div class="panel-card__header">
        <div>
          <h2 class="panel-card__title">This Week's Progress</h2>
          <div class="panel-card__meta">${weekPrayedPct}% completed across active days</div>
        </div>
      </div>
      <div class="namaaz-progress">
        <div class="namaaz-progress__fill" style="width:${Math.min(100, weekPrayedPct)}%"></div>
      </div>
      <div class="namaaz-summary-chips">
        <span class="namaaz-status-tag is-on-time">On Time: ${weekCounts.onTime}</span>
        <span class="namaaz-status-tag is-late">Late: ${weekCounts.late}</span>
        <span class="namaaz-status-tag is-missed">Missed: ${weekCounts.missed}</span>
        <span class="namaaz-status-tag is-qaza">Qaza: ${weekCounts.qaza}</span>
        ${weekCounts.excusedDays ? `<span class="namaaz-status-tag is-excused">Excused: ${weekCounts.excusedDays}d</span>` : ''}
      </div>
    </section>

    <section class="panel-card">
      <div class="panel-card__header">
        <div>
          <h2 class="panel-card__title">${escapeHtml(monthLabel)}</h2>
          <div class="panel-card__meta">Tap any day to view or edit · ${monthCounts.onTime + monthCounts.late + monthCounts.qaza} prayed this month</div>
        </div>
        <div class="namaaz-date-nav">
          <button type="button" class="btn btn--secondary btn--sm" data-action="cal-prev-month" aria-label="Previous month">‹</button>
          <button type="button" class="btn btn--secondary btn--sm" data-action="cal-next-month" ${isCurrentMonth ? 'disabled' : ''} aria-label="Next month">›</button>
        </div>
      </div>
      <div class="namaaz-cal-weekdays" aria-hidden="true">
        <span>Sun</span><span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span><span>Sat</span>
      </div>
      <div class="namaaz-cal-grid">${calCells.join('')}</div>
      <div class="namaaz-cal-legend">
        <span><i class="is-perfect"></i>5/5 On Time</span>
        <span><i class="is-complete-mixed"></i>5/5 Mixed</span>
        <span><i class="is-partial"></i>Partial</span>
        <span><i class="is-missed"></i>Missed</span>
        <span><i class="is-excused"></i>Excused</span>
      </div>
    </section>

    <section class="panel-card">
      <div class="panel-card__header">
        <div>
          <h2 class="panel-card__title">${stats.totalPrayed} Prayers Logged</h2>
          <div class="panel-card__meta">Tap any square to inspect that day</div>
        </div>
      </div>
      ${renderGithubHeatmap({
        countsByDate: stats.countsByDate,
        maxCount: NAMAAZ_LIST.length,
        numWeeks: 20,
        selectedDate: inspectDate,
        inspectText,
        showInspect: true,
        idPrefix: 'namaaz-overview'
      })}
    </section>

    <section class="panel-card">
      <div class="panel-card__header">
        <div>
          <h2 class="panel-card__title">Prayer Consistency</h2>
          <div class="panel-card__meta">Last 7 days &amp; active streak (bridges excused days)</div>
        </div>
      </div>
      <div class="namaaz-breakdown-grid">
        ${NAMAAZ_LIST.map((p) => {
          const streak = getPrayerStreak(stats.byDate, p.id, today);
          const weekHits = weekDays.filter((d) => isPrayedStatus(getNormalizedStatus(stats.byDate[d.dateStr], p.id))).length;
          return `
            <div class="namaaz-mini-card">
              <div class="namaaz-mini-card__top">
                <span class="namaaz-mini-card__name">${escapeHtml(p.label)}</span>
                <span class="habit-stat-pill habit-stat-pill--streak">${streak}d</span>
              </div>
              <div class="namaaz-week-dots">
                ${weekDays
                  .map((d) => {
                    const rec = stats.byDate[d.dateStr];
                    const st = getNormalizedStatus(rec, p.id);
                    const cls = rec?.excused
                      ? 'is-excused'
                      : st === 'on-time' || st === 'qaza'
                        ? 'is-done'
                        : st === 'late'
                          ? 'is-late'
                          : st === 'missed'
                            ? 'is-missed'
                            : '';
                    return `<span class="namaaz-dot ${cls} ${d.isToday ? 'is-today' : ''}" title="${escapeHtml(formatDateShort(d.dateStr))}: ${rec?.excused ? 'Excused' : st || 'Not logged'}">${escapeHtml(d.dayShort.charAt(0))}</span>`;
                  })
                  .join('')}
              </div>
              <div class="namaaz-mini-card__meta">${weekHits}/7 this week</div>
            </div>
          `;
        }).join('')}
      </div>
    </section>
  `;
}

function renderQazaTab(qaza) {
  return `
    <section class="panel-card">
      <div class="panel-card__header">
        <div>
          <h2 class="panel-card__title">Pending Qaza Counter</h2>
          <div class="panel-card__meta">
            Auto-adds when a prayer is marked <strong>Missed</strong>. Switch a missed prayer to <strong>Qaza</strong> or tap <strong>Made Up −1</strong> as you complete them.
          </div>
        </div>
        <button type="button" class="btn btn--secondary btn--sm" data-action="open-qaza-backlog">Adjust Backlog</button>
      </div>

      <div class="qaza-total-banner">
        <div>
          <div class="qaza-total-banner__label">Total Pending Qaza</div>
          <div class="qaza-total-banner__hint">${qaza.totalPending === 0 ? 'All caught up — MashaAllah!' : 'Take it steady, one prayer at a time.'}</div>
        </div>
        <div class="qaza-total-banner__value">${qaza.totalPending}</div>
      </div>

      <div class="namaaz-list">
        ${NAMAAZ_LIST.map((p) => {
          const pending = qaza.pending[p.id] || 0;
          const backlog = qaza.backlog[p.id] || 0;
          const missed = qaza.missedLogged[p.id] || 0;
          const madeUp = qaza.madeUp[p.id] || 0;
          return `
            <div class="qaza-row">
              <div>
                <div class="namaaz-row__name">${escapeHtml(p.label)} <span class="namaaz-row__arabic" lang="ar" dir="rtl">${escapeHtml(p.arabic)}</span></div>
                <div class="panel-card__meta">Backlog ${backlog} + Missed ${missed} − Made up ${madeUp}</div>
              </div>
              <div class="qaza-row__actions">
                <span class="qaza-count ${pending === 0 ? 'is-zero' : ''}">${pending}</span>
                ${madeUp > 0 ? `<button type="button" class="btn btn--secondary btn--sm" data-action="qaza-undo" data-prayer="${p.id}" title="Undo 1 made up">+1</button>` : ''}
                <button type="button" class="btn ${pending > 0 ? 'btn--primary' : 'btn--secondary'} btn--sm"
                  data-action="qaza-made-up" data-prayer="${p.id}" ${pending === 0 ? 'disabled' : ''}>
                  Made Up −1
                </button>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    </section>
  `;
}

function renderTimesTab(ps, today) {
  const times = getTodayPrayerTimes(ps, today);
  const next = getNextPrayer(times);
  const qibla = calculateQiblaBearing(ps.lat, ps.lng);
  currentQiblaBearing = qibla;
  const permState = getNotificationPermissionState();

  const methodOptions = Object.values(CALCULATION_METHODS)
    .map(
      (m) =>
        `<option value="${m.id}" ${ps.method === m.id ? 'selected' : ''}>${escapeHtml(m.short)} — ${escapeHtml(m.label)}</option>`
    )
    .join('');

  const cityOptions = [
    '<option value="">Pick a city preset (offline)...</option>',
    ...OFFLINE_CITY_PRESETS.map(
      (c, idx) =>
        `<option value="${idx}" ${ps.city === c.name ? 'selected' : ''}>${escapeHtml(c.name)}</option>`
    )
  ].join('');

  const timesTableHtml = times
    ? `
      <div class="prayer-times-grid">
        ${[
          { id: 'fajr', label: 'Fajr' },
          { id: 'sunrise', label: 'Sunrise' },
          { id: 'dhuhr', label: 'Dhuhr' },
          { id: 'asr', label: 'Asr' },
          { id: 'maghrib', label: 'Maghrib' },
          { id: 'isha', label: 'Isha' }
        ]
          .map((row) => {
            const isNext = next?.id === row.id && !next?.isTomorrow;
            return `
              <div class="prayer-time-tile ${isNext ? 'is-next' : ''} ${row.id === 'sunrise' ? 'is-muted' : ''}">
                <span class="prayer-time-tile__name">${escapeHtml(row.label)}</span>
                <span class="prayer-time-tile__val">${escapeHtml(times[row.id].formatted)}</span>
              </div>
            `;
          })
          .join('')}
      </div>
    `
    : `<div class="empty-state" style="padding:20px;"><div>Use GPS, pick a city preset, or enter coordinates below to calculate 100% offline prayer times.</div></div>`;

  const compassHtml = qibla
    ? `
      <div class="qibla-wrap">
        <svg class="qibla-svg" viewBox="0 0 200 200" role="img" aria-label="Qibla compass pointing ${qibla.degrees} degrees ${qibla.direction}">
          <circle cx="100" cy="100" r="88" fill="none" stroke="var(--border-strong)" stroke-width="2"></circle>
          <circle cx="100" cy="100" r="72" fill="none" stroke="var(--border-subtle)" stroke-width="1" stroke-dasharray="4 4"></circle>
          <text x="100" y="24" text-anchor="middle" fill="var(--danger)" font-size="13" font-weight="800">N</text>
          <text x="179" y="104" text-anchor="middle" fill="var(--text-muted)" font-size="12" font-weight="700">E</text>
          <text x="100" y="185" text-anchor="middle" fill="var(--text-muted)" font-size="12" font-weight="700">S</text>
          <text x="21" y="104" text-anchor="middle" fill="var(--text-muted)" font-size="12" font-weight="700">W</text>
          <g id="qibla-needle-group" transform="rotate(${qibla.degrees} 100 100)">
            <polygon points="100,26 110,104 100,92 90,104" fill="var(--success)"></polygon>
            <polygon points="100,170 106,104 100,112 94,104" fill="var(--border-strong)"></polygon>
            <circle cx="100" cy="36" r="5" fill="#111827" stroke="#ffffff" stroke-width="1.5"></circle>
          </g>
          <circle cx="100" cy="100" r="6" fill="var(--accent)"></circle>
        </svg>
        <div class="qibla-meta">
          <div class="qibla-angle">${qibla.degrees}° ${escapeHtml(qibla.direction)}</div>
          <div class="qibla-live-status" id="qibla-live-status">${qibla.degrees}° ${escapeHtml(qibla.direction)} from North</div>
          <button type="button" class="btn btn--secondary btn--sm" id="qibla-compass-btn" data-action="toggle-live-compass">
            ${liveCompassActive ? 'Stop Live Compass' : 'Enable Live Compass'}
          </button>
          <div class="panel-card__meta">Works offline. Hold your phone flat for live heading, or align N with a compass.</div>
        </div>
      </div>
    `
    : `<div class="panel-card__meta">Set your location above to calculate the exact Qibla direction.</div>`;

  return `
    <section class="panel-card">
      <div class="panel-card__header">
        <div>
          <h2 class="panel-card__title">Today's Prayer Times</h2>
          <div class="panel-card__meta">${ps.city ? escapeHtml(ps.city) : 'Location not set'} · 100% offline astronomical calculation</div>
        </div>
      </div>
      ${timesTableHtml}
    </section>

    <section class="panel-card">
      <div class="panel-card__header">
        <div>
          <h2 class="panel-card__title">Location &amp; Calculation Method</h2>
          <div class="panel-card__meta">Choose GPS, an offline city preset, or exact coordinates</div>
        </div>
        <button type="button" class="btn btn--primary btn--sm" data-action="use-gps">Use GPS</button>
      </div>
      <div class="form-stack">
        <label class="field">
          <span class="field__label">Quick City Preset (Offline)</span>
          <select class="field__select" data-action="city-preset">${cityOptions}</select>
        </label>
        <form class="form-stack" id="manual-location-form">
          <label class="field">
            <span class="field__label">City Label (optional)</span>
            <input class="field__input" name="city" type="text" placeholder="e.g., Navi Mumbai" value="${escapeHtml(ps.city || '')}">
          </label>
          <div class="field-row">
            <label class="field">
              <span class="field__label">Latitude</span>
              <input class="field__input" name="lat" type="number" step="0.0001" placeholder="19.0760" value="${ps.lat !== null && ps.lat !== undefined ? escapeHtml(ps.lat) : ''}">
            </label>
            <label class="field">
              <span class="field__label">Longitude</span>
              <input class="field__input" name="lng" type="number" step="0.0001" placeholder="72.8777" value="${ps.lng !== null && ps.lng !== undefined ? escapeHtml(ps.lng) : ''}">
            </label>
          </div>
          <button type="submit" class="btn btn--secondary btn--sm">Save Coordinates</button>
        </form>

        <label class="field">
          <span class="field__label">Calculation Method</span>
          <select class="field__select" data-action="calc-method">${methodOptions}</select>
        </label>

        <div class="field">
          <span class="field__label">Asr Juristic Method</span>
          <div class="asr-toggle" role="radiogroup" aria-label="Asr calculation method">
            <button type="button" class="theme-toggle__btn ${ps.asrMethod === 'hanafi' ? 'is-active' : ''}" data-action="set-asr-method" data-asr="hanafi" aria-pressed="${ps.asrMethod === 'hanafi'}">Hanafi</button>
            <button type="button" class="theme-toggle__btn ${ps.asrMethod !== 'hanafi' ? 'is-active' : ''}" data-action="set-asr-method" data-asr="shafi" aria-pressed="${ps.asrMethod !== 'hanafi'}">Shafi / Standard</button>
          </div>
        </div>

        <details class="settings-details">
          <summary>Fine-tune minutes (match local masjid)</summary>
          <div class="form-stack" style="margin-top:10px;">
            ${NAMAAZ_LIST.map(
              (p) => `
                <label class="adj-row">
                  <span>${escapeHtml(p.label)}</span>
                  <input class="field__input adj-input" type="number" min="-60" max="60" step="1"
                    data-action="prayer-adjustment" data-prayer="${p.id}"
                    value="${escapeHtml(ps.adjustments[p.id] || 0)}">
                  <span class="panel-card__meta">min</span>
                </label>
              `
            ).join('')}
          </div>
        </details>
      </div>
    </section>

    <section class="panel-card">
      <div class="panel-card__header">
        <div>
          <h2 class="panel-card__title">Prayer Reminders</h2>
          <div class="panel-card__meta">
            Web permission: <strong>${escapeHtml(permState)}</strong> · Browser alerts fire while app is open; Android APK bridge hook is ready for background alarms.
          </div>
        </div>
        <button type="button" class="btn btn--secondary btn--sm" data-action="test-reminder">Test</button>
      </div>
      <div class="namaaz-list">
        ${NAMAAZ_LIST.map((p) => {
          const cfg = ps.reminders[p.id] || { enabled: false, offsetMin: 0 };
          return `
            <div class="reminder-row">
              <label class="reminder-row__left">
                <input type="checkbox" class="reminder-check" data-action="reminder-toggle" data-prayer="${p.id}" ${cfg.enabled ? 'checked' : ''}>
                <span class="namaaz-row__name">${escapeHtml(p.label)}</span>
                ${times?.[p.id] ? `<span class="panel-card__meta">${escapeHtml(times[p.id].formatted)}</span>` : ''}
              </label>
              <select class="field__select reminder-offset" data-action="reminder-offset" data-prayer="${p.id}" aria-label="${escapeHtml(p.label)} reminder timing">
                <option value="0" ${Number(cfg.offsetMin) === 0 ? 'selected' : ''}>At adhaan</option>
                <option value="-5" ${Number(cfg.offsetMin) === -5 ? 'selected' : ''}>5m before</option>
                <option value="-10" ${Number(cfg.offsetMin) === -10 ? 'selected' : ''}>10m before</option>
                <option value="-15" ${Number(cfg.offsetMin) === -15 ? 'selected' : ''}>15m before</option>
                <option value="15" ${Number(cfg.offsetMin) === 15 ? 'selected' : ''}>15m after</option>
              </select>
            </div>
          `;
        }).join('')}
      </div>
    </section>

    <section class="panel-card">
      <div class="panel-card__header">
        <div>
          <h2 class="panel-card__title">Qibla Compass</h2>
          <div class="panel-card__meta">Exact great-circle direction to the Kaaba in Makkah</div>
        </div>
      </div>
      ${compassHtml}
    </section>
  `;
}

export function renderNamaazView(container, state) {
  const records = Array.isArray(state.data.namaaz) ? state.data.namaaz : [];
  const today = todayISO();
  const activeTab = state.namaazTab || 'today';
  const stats = buildNamaazStats(records, today);
  const qaza = getQazaSummary();
  const ps = getEffectivePrayerSettings(state);

  const todayStats = getRecordStats(stats.byDate[today]);
  const monthPct = stats.monthTotalSlots
    ? Math.round((stats.monthPrayed / stats.monthTotalSlots) * 100)
    : 0;

  container.querySelector('#namaaz-stats').innerHTML = `
    <div class="stat-card">
      <div class="stat-card__value">${todayStats.excused ? 'Exc.' : `${todayStats.prayed}/${NAMAAZ_LIST.length}`}</div>
      <div class="stat-card__label">Today</div>
    </div>
    <div class="stat-card">
      <div class="stat-card__value">${stats.streaks.current}d</div>
      <div class="stat-card__label">Streak</div>
    </div>
    <div class="stat-card">
      <div class="stat-card__value">${qaza.totalPending}</div>
      <div class="stat-card__label">Qaza Left</div>
    </div>
    <div class="stat-card">
      <div class="stat-card__value">${monthPct}%</div>
      <div class="stat-card__label">This Month</div>
    </div>
  `;

  container.querySelectorAll('[data-namaaz-tab]').forEach((btn) => {
    const isActive = btn.dataset.namaazTab === activeTab;
    btn.classList.toggle('is-active', isActive);
    btn.setAttribute('aria-selected', String(isActive));
  });

  const bodyEl = container.querySelector('#namaaz-tab-body');
  if (activeTab === 'calendar') {
    bodyEl.innerHTML = renderCalendarTab(state, stats, today);
    scrollHeatmapsToLatest(bodyEl);
  } else if (activeTab === 'qaza') {
    bodyEl.innerHTML = renderQazaTab(qaza);
  } else if (activeTab === 'times') {
    bodyEl.innerHTML = renderTimesTab(ps, today);
    updateCompassNeedleDom(bodyEl);
  } else {
    bodyEl.innerHTML = renderTodayTab(state, stats, qaza, ps, today);
  }
}
