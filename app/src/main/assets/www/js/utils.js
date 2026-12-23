export function uid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
}

export function todayISO(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function offsetISO(daysAgo = 0) {
  const dt = new Date();
  dt.setDate(dt.getDate() - daysAgo);
  return todayISO(dt);
}

export function lastNDays(count = 7) {
  const days = [];
  const now = new Date();
  for (let i = count - 1; i >= 0; i--) {
    const dt = new Date(now);
    dt.setDate(now.getDate() - i);
    days.push({
      dateStr: todayISO(dt),
      dayShort: dt.toLocaleDateString(undefined, { weekday: 'short' }).slice(0, 2),
      dayNum: dt.getDate(),
      isToday: i === 0
    });
  }
  return days;
}

/**
 * Generates a GitHub-style calendar grid of weeks (Sun..Sat) ending this week.
 */
export function getContributionGrid(numWeeks = 20) {
  const today = new Date();
  const todayStr = todayISO(today);
  const currentWeekday = today.getDay(); // 0 (Sun) .. 6 (Sat)

  const endOfGrid = new Date(today);
  endOfGrid.setDate(today.getDate() + (6 - currentWeekday));

  const totalDays = numWeeks * 7;
  const startOfGrid = new Date(endOfGrid);
  startOfGrid.setDate(endOfGrid.getDate() - (totalDays - 1));

  const weeks = [];
  const monthLabels = [];
  let lastMonth = -1;

  for (let w = 0; w < numWeeks; w++) {
    const days = [];
    for (let d = 0; d < 7; d++) {
      const dt = new Date(startOfGrid);
      dt.setDate(startOfGrid.getDate() + w * 7 + d);
      const dateStr = todayISO(dt);
      const month = dt.getMonth();

      if (d === 0 && month !== lastMonth) {
        monthLabels.push({
          weekIndex: w,
          label: dt.toLocaleDateString(undefined, { month: 'short' })
        });
        lastMonth = month;
      }

      days.push({
        dateStr,
        isToday: dateStr === todayStr,
        isFuture: dateStr > todayStr
      });
    }
    weeks.push(days);
  }

  return { weeks, monthLabels, todayStr };
}

export function getHeatmapLevel(count, maxCount = 4) {
  if (!count || count <= 0) return 0;
  const denom = Math.max(1, maxCount);
  const ratio = count / denom;
  if (ratio <= 0.25) return 1;
  if (ratio <= 0.5) return 2;
  if (ratio <= 0.75) return 3;
  return 4;
}

export function formatDateShort(dateStr) {
  if (!dateStr) return '';
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function formatDateFull(dateStr) {
  if (!dateStr) return '';
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });
}

export function isOverdue(dueDate, status) {
  if (!dueDate || status === 'done') return false;
  return dueDate < todayISO();
}

export function computeStreak(completedDates = []) {
  const set = new Set(completedDates);
  const cursor = new Date();
  const today = todayISO(cursor);

  // Allow active streak to count through yesterday if today isn't checked off yet.
  if (!set.has(today)) {
    cursor.setDate(cursor.getDate() - 1);
  }

  let streak = 0;
  while (set.has(todayISO(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

export function computeLongestStreak(completedDates = []) {
  const sorted = Array.from(new Set(completedDates)).filter(Boolean).sort();
  if (!sorted.length) return 0;

  let best = 1;
  let current = 1;
  for (let i = 1; i < sorted.length; i++) {
    const prev = new Date(sorted[i - 1] + 'T00:00:00');
    const curr = new Date(sorted[i] + 'T00:00:00');
    const diffDays = Math.round((curr - prev) / 86400000);
    if (diffDays === 1) {
      current += 1;
      if (current > best) best = current;
    } else if (diffDays > 1) {
      current = 1;
    }
  }
  return best;
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function showToast(message) {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.textContent = message;
  container.appendChild(toast);

  setTimeout(() => {
    toast.remove();
  }, 2600);
}
