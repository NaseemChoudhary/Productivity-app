import { NAMAAZ_LIST } from './config.js';
import { calculatePrayerTimes } from './prayer-times.js';
import { showToast, todayISO } from './utils.js';

const activeTimers = [];

function clearScheduledTimers() {
  while (activeTimers.length) {
    clearTimeout(activeTimers.pop());
  }
}

export function getNotificationPermissionState() {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestReminderPermission() {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  if (Notification.permission === 'granted') return 'granted';
  try {
    return await Notification.requestPermission();
  } catch {
    return 'denied';
  }
}

function firePrayerNotification(prayerLabel, offsetMin, formattedTime) {
  const offsetText =
    offsetMin < 0
      ? `in ${Math.abs(offsetMin)} min (${formattedTime})`
      : offsetMin > 0
        ? `${offsetMin} min after adhaan (${formattedTime})`
        : `It is time for ${prayerLabel} (${formattedTime})`;

  const title = `${prayerLabel} Prayer Reminder`;
  const body = offsetMin === 0 ? offsetText : `${prayerLabel} is ${offsetText}`;

  showToast(body);

  if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
    try {
      new Notification(title, {
        body,
        icon: './assets/favicon.svg',
        tag: `flowsheet-namaaz-${prayerLabel.toLowerCase()}`
      });
    } catch {
      // Ignore notification errors in restricted WebViews
    }
  }
}

/**
 * Schedules today's remaining prayer reminders:
 * - In browsers/PWAs: uses in-tab setTimeout + Notification API (and toast fallback).
 * - In Android APK WebView: passes the full schedule to FlowSheetNative if present.
 */
export function syncPrayerReminders(prayerSettings) {
  clearScheduledTimers();

  if (!prayerSettings || !Number.isFinite(Number(prayerSettings.lat)) || !Number.isFinite(Number(prayerSettings.lng))) {
    if (window.FlowSheetNative?.schedulePrayerReminders) {
      try {
        window.FlowSheetNative.schedulePrayerReminders('[]');
      } catch {
        // Ignore bridge errors
      }
    }
    return { scheduledCount: 0, native: false };
  }

  const today = todayISO();
  const times = calculatePrayerTimes({
    date: today,
    lat: prayerSettings.lat,
    lng: prayerSettings.lng,
    method: prayerSettings.method,
    asrMethod: prayerSettings.asrMethod,
    adjustments: prayerSettings.adjustments
  });
  if (!times) return { scheduledCount: 0, native: false };

  const reminders = prayerSettings.reminders || {};
  const nowMs = Date.now();
  const payload = [];

  NAMAAZ_LIST.forEach((p) => {
    const cfg = reminders[p.id];
    if (!cfg?.enabled || !times[p.id]?.date) return;

    const offsetMin = Number(cfg.offsetMin || 0);
    const triggerMs = times[p.id].date.getTime() + offsetMin * 60_000;

    payload.push({
      id: p.id,
      label: p.label,
      offsetMin,
      formattedTime: times[p.id].formatted,
      triggerAt: triggerMs
    });

    const delayMs = triggerMs - nowMs;
    if (delayMs > 0 && delayMs <= 24 * 60 * 60 * 1000) {
      const id = setTimeout(() => {
        firePrayerNotification(p.label, offsetMin, times[p.id].formatted);
      }, delayMs);
      activeTimers.push(id);
    }
  });

  const hasNative = Boolean(window.FlowSheetNative?.schedulePrayerReminders);
  if (hasNative) {
    try {
      window.FlowSheetNative.schedulePrayerReminders(JSON.stringify(payload));
    } catch {
      // Ignore bridge errors
    }
  }

  return { scheduledCount: payload.length, native: hasNative };
}

export function sendTestPrayerReminder() {
  firePrayerNotification('Test', 0, new Date().toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }));
}
