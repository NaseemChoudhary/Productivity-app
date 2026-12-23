import {
  escapeHtml,
  formatDateFull,
  getContributionGrid,
  getHeatmapLevel
} from '../utils.js';

/**
 * Renders a GitHub-style contribution calendar grid.
 * Cells are strictly read-only for past/future dates; clicking inspects the day.
 */
export function renderGithubHeatmap({
  countsByDate = {},
  maxCount = 4,
  numWeeks = 20,
  selectedDate = '',
  inspectText = '',
  showInspect = true,
  idPrefix = 'gh'
}) {
  const { weeks, monthLabels } = getContributionGrid(numWeeks);

  const monthCells = Array.from({ length: numWeeks }, (_, idx) => {
    const match = monthLabels.find((m) => m.weekIndex === idx);
    return `<span class="gh-month-label">${match ? escapeHtml(match.label) : ''}</span>`;
  }).join('');

  const weekColumns = weeks
    .map((days) => {
      const cells = days
        .map((day) => {
          const count = day.isFuture ? 0 : countsByDate[day.dateStr] || 0;
          const level = day.isFuture ? 0 : getHeatmapLevel(count, maxCount);
          const classes = [
            'gh-cell',
            day.isToday ? 'is-today' : '',
            day.isFuture ? 'is-future' : '',
            selectedDate && selectedDate === day.dateStr ? 'is-selected' : ''
          ]
            .filter(Boolean)
            .join(' ');

          const title = day.isFuture
            ? `${formatDateFull(day.dateStr)} (upcoming)`
            : `${formatDateFull(day.dateStr)}: ${count}`;

          return `<button type="button" class="${classes}" data-level="${level}"
            data-action="inspect-day" data-date="${day.dateStr}"
            title="${escapeHtml(title)}" aria-label="${escapeHtml(title)}"></button>`;
        })
        .join('');

      return `<div class="gh-week">${cells}</div>`;
    })
    .join('');

  const legend = [0, 1, 2, 3, 4]
    .map((lvl) => `<span class="gh-cell" data-level="${lvl}" aria-hidden="true"></span>`)
    .join('');

  return `
    <div class="gh-scroll" data-heatmap-scroll="${escapeHtml(idPrefix)}">
      <div class="gh-calendar">
        <div class="gh-weekdays" aria-hidden="true">
          <span></span>
          <span></span>
          <span>Mon</span>
          <span></span>
          <span>Wed</span>
          <span></span>
          <span>Fri</span>
          <span></span>
        </div>
        <div class="gh-weeks-wrap">
          <div class="gh-months" style="grid-template-columns: repeat(${numWeeks}, 13px);">
            ${monthCells}
          </div>
          <div class="gh-weeks">${weekColumns}</div>
        </div>
      </div>
    </div>
    <div class="gh-footer">
      <span class="gh-inspect">${showInspect ? escapeHtml(inspectText) : 'Read-only history'}</span>
      <span class="gh-legend" aria-label="Contribution intensity legend">
        <span>Less</span>
        ${legend}
        <span>More</span>
      </span>
    </div>
  `;
}

export function scrollHeatmapsToLatest(root) {
  root.querySelectorAll('[data-heatmap-scroll]').forEach((el) => {
    el.scrollLeft = el.scrollWidth;
  });
}
