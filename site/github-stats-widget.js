/**
 * <github-yearly-stats> — Zero-dependency Shadow DOM Web Component
 * Displays unified & per-account yearly GitHub statistics.
 *
 * Attributes:
 *   src                 URL to stats.json (falls back to window.__GITHUB_STATS_DATA__)
 *   mode                "full" | "calendar" (default: "full")
 *   href                URL for "Explore Full Stats" CTA in calendar mode (e.g. "stats.html")
 *   cta-label           Custom CTA text in calendar mode (default: "Explore Full Stats")
 *   default-year        "last-12-months" | "2026" | "all-time" (default: "last-12-months")
 *   default-account     "all" | "<account-id>" (default: "all")
 *   theme               "auto" | "light" | "dark" (default: "auto")
 *   hide-header         Boolean attribute to hide title/subtitle banner
 *   hide-theme-toggle   Boolean attribute to hide light/dark switch
 */

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function fmtNum(n) {
  return Number(n || 0).toLocaleString('en-US');
}

function fmtCompact(n) {
  const num = Number(n || 0);
  const abs = Math.abs(num);
  if (abs >= 1_000_000) return `${(num / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (abs >= 10_000) return `${(num / 1_000).toFixed(1).replace(/\.0$/, '')}k`;
  if (abs >= 1_000) return `${(num / 1_000).toFixed(2).replace(/\.?0+$/, '')}k`;
  return String(num);
}

function fmtSigned(n) {
  const num = Number(n || 0);
  if (num > 0) return `+${fmtCompact(num)}`;
  if (num < 0) return `-${fmtCompact(Math.abs(num))}`;
  return '0';
}

function fmtDateNice(dateKey) {
  if (!dateKey) return '—';
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return `${MONTH_SHORT[m - 1]} ${d}, ${y}`;
}

function fmtDateWithWeekday(dateKey) {
  if (!dateKey) return '—';
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return `${DAY_FULL[dt.getUTCDay()].slice(0, 3)}, ${MONTH_SHORT[m - 1]} ${d}, ${y}`;
}

function fmtHour(h) {
  if (h === 0) return '12 AM';
  if (h === 12) return '12 PM';
  return h < 12 ? `${h} AM` : `${h - 12} PM`;
}

function getChronotype(hours) {
  if (!hours || !hours.length) return 'Steady Builder';
  const sum = (list) => list.reduce((s, h) => s + (hours[h]?.commits || 0), 0);
  const early = sum([5, 6, 7, 8, 9]);
  const day = sum([10, 11, 12, 13, 14, 15, 16, 17]);
  const evening = sum([18, 19, 20, 21]);
  const night = sum([22, 23, 0, 1, 2, 3, 4]);
  const total = early + day + evening + night || 1;
  if (night / total >= 0.25) return 'Night Owl';
  if (early / total >= 0.28) return 'Early Bird';
  if (evening / total >= 0.32) return 'Evening Hacker';
  return 'Daytime Builder';
}

function dateKeyToUtcMs(dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

function utcMsToDateKey(ms) {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

function hexToRgb(hex) {
  const clean = String(hex || '#10b981').replace('#', '');
  const full = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean.padEnd(6, '0').slice(0, 6);
  const num = Number.parseInt(full, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function buildHeatmapWeeks(rangeStart, rangeEnd) {
  const startMs = dateKeyToUtcMs(rangeStart);
  const endMs = dateKeyToUtcMs(rangeEnd);
  const startDate = new Date(startMs);
  const startDow = startDate.getUTCDay(); // 0=Sun
  const gridStartMs = startMs - startDow * 86400000;

  const endDate = new Date(endMs);
  const endDow = endDate.getUTCDay();
  const gridEndMs = endMs + (6 - endDow) * 86400000;

  const weeks = [];
  const monthLabels = [];
  let lastMonth = -1;

  for (let ms = gridStartMs, weekIdx = 0; ms <= gridEndMs; ms += 7 * 86400000, weekIdx += 1) {
    const days = [];
    for (let dow = 0; dow < 7; dow += 1) {
      const cellMs = ms + dow * 86400000;
      const inRange = cellMs >= startMs && cellMs <= endMs;
      const key = utcMsToDateKey(cellMs);
      days.push({ key, inRange, dow });
    }

    // Place month label on the first week containing the 1st of a month (or first in-range week)
    const firstInRange = days.find((d) => d.inRange);
    if (firstInRange) {
      const monthNum = Number.parseInt(firstInRange.key.slice(5, 7), 10) - 1;
      const containsFirst = days.some((d) => d.inRange && d.key.endsWith('-01'));
      if (monthNum !== lastMonth && (containsFirst || weekIdx === 0)) {
        // Avoid colliding labels in adjacent weeks
        const prev = monthLabels[monthLabels.length - 1];
        if (!prev || weekIdx - prev.weekIdx >= 2) {
          monthLabels.push({ weekIdx, label: MONTH_SHORT[monthNum] });
        }
        lastMonth = monthNum;
      }
    }
    weeks.push(days);
  }

  return { weeks, monthLabels };
}

function computeQuantileLevel(value, maxVal) {
  if (!value || value <= 0) return 0;
  if (maxVal <= 1) return 4;
  const ratio = value / maxVal;
  if (ratio <= 0.2) return 1;
  if (ratio <= 0.45) return 2;
  if (ratio <= 0.72) return 3;
  return 4;
}

const STYLES = `
:host {
  display: block;
  font-family: var(--ghs-font, -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif);
  color-scheme: light dark;
  --ghs-radius: 14px;
  --ghs-radius-sm: 8px;
  --ghs-mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;

  /* Light theme tokens */
  --ghs-bg: #f8fafc;
  --ghs-surface: #ffffff;
  --ghs-surface-subtle: #f1f5f9;
  --ghs-border: rgba(15, 23, 42, 0.09);
  --ghs-border-strong: rgba(15, 23, 42, 0.16);
  --ghs-text: #0f172a;
  --ghs-text-muted: #475569;
  --ghs-text-faint: #64748b;
  --ghs-accent: #10b981;
  --ghs-add: #16a34a;
  --ghs-del: #e11d48;
  --ghs-blend: #f59e0b;
  --ghs-cell-0: #ebedf0;
  --ghs-cell-1: #9be9a8;
  --ghs-cell-2: #40c463;
  --ghs-cell-3: #30a14e;
  --ghs-cell-4: #216e39;
  --ghs-shadow: 0 1px 2px rgba(15, 23, 42, 0.04), 0 4px 16px rgba(15, 23, 42, 0.03);
  --ghs-tooltip-bg: #0f172a;
  --ghs-tooltip-text: #f8fafc;
}

:host([data-resolved-theme="dark"]) {
  --ghs-bg: #0b1120;
  --ghs-surface: #111827;
  --ghs-surface-subtle: #1e293b;
  --ghs-border: rgba(148, 163, 184, 0.14);
  --ghs-border-strong: rgba(148, 163, 184, 0.25);
  --ghs-text: #f1f5f9;
  --ghs-text-muted: #94a3b8;
  --ghs-text-faint: #64748b;
  --ghs-add: #4ade80;
  --ghs-del: #fb7185;
  --ghs-blend: #fbbf24;
  --ghs-cell-0: #1e293b;
  --ghs-cell-1: #0e4429;
  --ghs-cell-2: #006d32;
  --ghs-cell-3: #26a641;
  --ghs-cell-4: #39d353;
  --ghs-shadow: 0 1px 2px rgba(0, 0, 0, 0.3), 0 8px 24px rgba(0, 0, 0, 0.2);
  --ghs-tooltip-bg: #f8fafc;
  --ghs-tooltip-text: #0f172a;
}

*, *::before, *::after {
  box-sizing: border-box;
}

.ghs-root {
  position: relative;
  container-type: inline-size;
  background: var(--ghs-bg);
  color: var(--ghs-text);
  border-radius: var(--ghs-radius);
  padding: 24px;
  line-height: 1.5;
  font-variant-numeric: tabular-nums;
}

.ghs-stack {
  display: flex;
  flex-direction: column;
  gap: 18px;
}

/* Header */
.ghs-header {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: flex-start;
  gap: 14px;
}

.ghs-title-group {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.ghs-title-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.ghs-title {
  margin: 0;
  font-size: 1.5rem;
  font-weight: 750;
  letter-spacing: -0.025em;
  line-height: 1.2;
}

.ghs-demo-badge {
  font-size: 0.72rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  padding: 2px 8px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--ghs-blend) 18%, transparent);
  color: var(--ghs-blend);
  border: 1px solid color-mix(in srgb, var(--ghs-blend) 35%, transparent);
}

.ghs-subtitle {
  margin: 0;
  font-size: 0.92rem;
  color: var(--ghs-text-muted);
}

.ghs-header-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.ghs-theme-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 11px;
  font-size: 0.8rem;
  font-weight: 600;
  font-family: inherit;
  color: var(--ghs-text-muted);
  background: var(--ghs-surface);
  border: 1px solid var(--ghs-border);
  border-radius: 999px;
  cursor: pointer;
  transition: border-color 150ms ease, color 150ms ease, background 150ms ease;
}

.ghs-theme-btn:hover {
  border-color: var(--ghs-border-strong);
  color: var(--ghs-text);
}

/* Controls toolbar */
.ghs-controls {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  padding: 10px 12px;
  background: var(--ghs-surface);
  border: 1px solid var(--ghs-border);
  border-radius: var(--ghs-radius);
  box-shadow: var(--ghs-inner-specular, none), var(--ghs-shadow);
  backdrop-filter: var(--ghs-backdrop, none);
  -webkit-backdrop-filter: var(--ghs-backdrop, none);
}

.ghs-segmented {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  background: var(--ghs-surface-subtle);
  padding: 4px;
  border-radius: 10px;
}

.ghs-seg-btn {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 6px 12px;
  font-size: 0.82rem;
  font-weight: 600;
  font-family: inherit;
  color: var(--ghs-text-muted);
  background: transparent;
  border: none;
  border-radius: 7px;
  cursor: pointer;
  transition: background 150ms ease, color 150ms ease, box-shadow 150ms ease;
  white-space: nowrap;
}

.ghs-seg-btn:hover {
  color: var(--ghs-text);
}

.ghs-seg-btn[aria-pressed="true"] {
  background: var(--ghs-surface);
  color: var(--ghs-text);
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.12);
}

.ghs-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  display: inline-block;
  flex-shrink: 0;
}

.ghs-dot-dual {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  display: inline-block;
  flex-shrink: 0;
}

/* Compact calendar teaser mode */
.ghs-root.is-calendar-mode {
  background: transparent;
  padding: 0;
  border-radius: 0;
}

.ghs-cal-card {
  background: var(--ghs-surface);
  border: 1px solid var(--ghs-border);
  border-radius: var(--ghs-radius);
  padding: 20px 22px;
  box-shadow: var(--ghs-inner-specular, none), var(--ghs-shadow);
  backdrop-filter: var(--ghs-backdrop, none);
  -webkit-backdrop-filter: var(--ghs-backdrop, none);
}

.ghs-cal-top {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  margin-bottom: 14px;
}

.ghs-cal-heading {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.ghs-cal-title-row {
  display: flex;
  align-items: center;
  gap: 9px;
  flex-wrap: wrap;
}

.ghs-cal-title {
  margin: 0;
  font-size: 1.06rem;
  font-weight: 680;
  letter-spacing: -0.02em;
  color: var(--ghs-text);
}

.ghs-cal-sub {
  font-size: 0.82rem;
  color: var(--ghs-text-muted);
}

.ghs-cal-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.ghs-cta-link {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 8px 15px;
  border-radius: 999px;
  font-size: 0.82rem;
  font-weight: 600;
  text-decoration: none;
  color: var(--ghs-cta-text, var(--ghs-text));
  background: var(--ghs-cta-bg, var(--ghs-surface-subtle));
  border: 1px solid var(--ghs-cta-border, var(--ghs-border-strong));
  transition: background 160ms ease, border-color 160ms ease, transform 150ms ease;
  white-space: nowrap;
}

.ghs-cta-link:hover {
  background: var(--ghs-cta-bg-hover, var(--ghs-border));
  border-color: var(--ghs-border-strong);
  transform: translateY(-1px);
}

.ghs-cal-metrics {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 18px;
  padding: 10px 14px;
  margin-bottom: 14px;
  border-radius: 11px;
  background: var(--ghs-surface-subtle);
  border: 1px solid var(--ghs-border);
  font-size: 0.8rem;
  color: var(--ghs-text-muted);
}

.ghs-cal-metric {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
}

.ghs-cal-metric strong {
  color: var(--ghs-text);
  font-weight: 700;
  font-size: 0.88rem;
}

.ghs-cal-account-pills {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
}

.ghs-cal-acc-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 0.76rem;
  color: var(--ghs-text-muted);
}

.ghs-cal-acc-chip strong {
  color: var(--ghs-text);
  font-weight: 650;
}

/* Cards */
.ghs-card {
  background: var(--ghs-surface);
  border: 1px solid var(--ghs-border);
  border-radius: var(--ghs-radius);
  padding: 18px 20px;
  box-shadow: var(--ghs-inner-specular, none), var(--ghs-shadow);
  backdrop-filter: var(--ghs-backdrop, none);
  -webkit-backdrop-filter: var(--ghs-backdrop, none);
}

.ghs-card-head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  margin-bottom: 14px;
}

.ghs-card-title {
  margin: 0;
  font-size: 0.98rem;
  font-weight: 700;
  letter-spacing: -0.01em;
}

.ghs-card-sub {
  font-size: 0.8rem;
  color: var(--ghs-text-muted);
}

/* KPI Grid */
.ghs-kpi-grid {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 12px;
}

.ghs-kpi {
  background: var(--ghs-surface);
  border: 1px solid var(--ghs-border);
  border-radius: var(--ghs-radius);
  padding: 15px 16px;
  box-shadow: var(--ghs-inner-specular, none), var(--ghs-shadow);
  backdrop-filter: var(--ghs-backdrop, none);
  -webkit-backdrop-filter: var(--ghs-backdrop, none);
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.ghs-kpi-label {
  font-size: 0.76rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--ghs-text-faint);
}

.ghs-kpi-value {
  font-size: 1.6rem;
  font-weight: 750;
  letter-spacing: -0.03em;
  line-height: 1.15;
}

.ghs-kpi-value-split {
  display: flex;
  align-items: baseline;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 1.32rem;
  font-weight: 750;
  letter-spacing: -0.02em;
  line-height: 1.25;
}

.ghs-add { color: var(--ghs-add); }
.ghs-del { color: var(--ghs-del); }

.ghs-kpi-foot {
  font-size: 0.78rem;
  color: var(--ghs-text-muted);
  margin-top: 2px;
}

/* Heatmap */
.ghs-heatmap-wrap {
  position: relative;
}

.ghs-heatmap-scroll {
  overflow-x: auto;
  padding-bottom: 4px;
}

.ghs-year-stack {
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.ghs-year-block-head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  margin-bottom: 6px;
}

.ghs-year-label {
  font-size: 0.86rem;
  font-weight: 700;
}

.ghs-year-meta {
  font-size: 0.78rem;
  color: var(--ghs-text-muted);
}

.ghs-calendar {
  display: inline-grid;
  grid-template-columns: 28px auto;
  gap: 6px;
  min-width: max-content;
}

.ghs-month-row {
  grid-column: 2;
  position: relative;
  height: 16px;
  font-size: 0.72rem;
  color: var(--ghs-text-faint);
}

.ghs-month-label {
  position: absolute;
  top: 0;
  white-space: nowrap;
}

.ghs-dow-col {
  display: grid;
  grid-template-rows: repeat(7, 12px);
  gap: 3px;
  font-size: 0.68rem;
  color: var(--ghs-text-faint);
  align-items: center;
}

.ghs-weeks {
  display: flex;
  gap: 3px;
}

.ghs-week {
  display: grid;
  grid-template-rows: repeat(7, 12px);
  gap: 3px;
}

.ghs-cell {
  width: 12px;
  height: 12px;
  border-radius: 3px;
  background: var(--ghs-cell-0);
  border: 1px solid rgba(15, 23, 42, 0.04);
  cursor: pointer;
  padding: 0;
  transition: transform 90ms ease, outline-color 90ms ease;
}

:host([data-resolved-theme="dark"]) .ghs-cell {
  border-color: rgba(255, 255, 255, 0.04);
}

.ghs-cell:hover,
.ghs-cell:focus-visible {
  transform: scale(1.28);
  outline: 2px solid var(--ghs-text);
  outline-offset: 1px;
  z-index: 2;
  position: relative;
}

.ghs-cell.is-outside {
  visibility: hidden;
  pointer-events: none;
}

.ghs-cell.lvl-1 { background: var(--ghs-cell-1); }
.ghs-cell.lvl-2 { background: var(--ghs-cell-2); }
.ghs-cell.lvl-3 { background: var(--ghs-cell-3); }
.ghs-cell.lvl-4 { background: var(--ghs-cell-4); }

.ghs-heatmap-footer {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  margin-top: 12px;
  font-size: 0.76rem;
  color: var(--ghs-text-muted);
}

.ghs-legend {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}

.ghs-legend-box {
  width: 11px;
  height: 11px;
  border-radius: 2.5px;
  display: inline-block;
}

.ghs-legend-item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin-left: 8px;
}

/* Floating tooltip */
.ghs-tooltip {
  position: absolute;
  z-index: 40;
  pointer-events: none;
  background: var(--ghs-tooltip-bg);
  color: var(--ghs-tooltip-text);
  border: 1px solid var(--ghs-border-strong);
  border-radius: 10px;
  padding: 9px 12px;
  font-size: 0.78rem;
  line-height: 1.4;
  min-width: 190px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.42);
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
  opacity: 0;
  transform: translateY(4px);
  transition: opacity 110ms ease, transform 110ms ease;
}

.ghs-tooltip.is-visible {
  opacity: 1;
  transform: translateY(0);
}

.ghs-tip-date {
  font-weight: 700;
  margin-bottom: 3px;
}

.ghs-tip-total {
  display: flex;
  gap: 8px;
  align-items: baseline;
  margin-bottom: 4px;
}

.ghs-tip-accounts {
  border-top: 1px solid rgba(148, 163, 184, 0.25);
  padding-top: 5px;
  margin-top: 5px;
  display: flex;
  flex-direction: column;
  gap: 3px;
  font-size: 0.74rem;
}

.ghs-tip-acc-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
}

.ghs-tip-acc-name {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

/* Account Comparison */
.ghs-accounts-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
  gap: 14px;
}

.ghs-acc-card {
  background: var(--ghs-surface-subtle);
  border: 1px solid var(--ghs-border);
  border-radius: 12px;
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.ghs-acc-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
}

.ghs-acc-identity {
  display: flex;
  align-items: center;
  gap: 9px;
}

.ghs-acc-badge {
  width: 12px;
  height: 12px;
  border-radius: 4px;
  flex-shrink: 0;
}

.ghs-acc-name {
  font-weight: 700;
  font-size: 0.95rem;
}

.ghs-acc-handle {
  font-size: 0.78rem;
  color: var(--ghs-text-muted);
  font-family: var(--ghs-mono);
}

.ghs-acc-focus-btn {
  font-family: inherit;
  font-size: 0.74rem;
  font-weight: 600;
  color: var(--ghs-text-muted);
  background: var(--ghs-surface);
  border: 1px solid var(--ghs-border);
  border-radius: 999px;
  padding: 4px 10px;
  cursor: pointer;
}

.ghs-acc-focus-btn:hover {
  color: var(--ghs-text);
  border-color: var(--ghs-border-strong);
}

.ghs-acc-stats {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.ghs-acc-stat-label {
  font-size: 0.7rem;
  color: var(--ghs-text-faint);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.ghs-acc-stat-val {
  font-size: 0.98rem;
  font-weight: 700;
}

.ghs-split-bars {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
  margin-top: 14px;
  padding-top: 14px;
  border-top: 1px solid var(--ghs-border);
}

.ghs-split-row-head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 0.76rem;
  color: var(--ghs-text-muted);
  margin-bottom: 6px;
}

.ghs-stacked-bar {
  display: flex;
  height: 10px;
  border-radius: 999px;
  overflow: hidden;
  background: var(--ghs-surface-subtle);
  gap: 2px;
}

.ghs-stacked-seg {
  height: 100%;
  transition: width 260ms ease;
}

/* Monthly Chart */
.ghs-monthly-chart {
  display: flex;
  align-items: flex-end;
  gap: 8px;
  height: 170px;
  padding-top: 18px;
}

.ghs-m-col {
  flex: 1;
  min-width: 0;
  height: 100%;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  align-items: center;
  gap: 6px;
  cursor: default;
}

.ghs-m-val {
  font-size: 0.68rem;
  color: var(--ghs-text-faint);
  height: 14px;
  white-space: nowrap;
}

.ghs-m-bar-track {
  width: 100%;
  max-width: 38px;
  flex: 1;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  align-items: stretch;
  background: color-mix(in srgb, var(--ghs-surface-subtle) 65%, transparent);
  border-radius: 6px;
  overflow: hidden;
  padding: 2px;
}

.ghs-m-bar-stack {
  width: 100%;
  display: flex;
  flex-direction: column-reverse;
  border-radius: 4px;
  overflow: hidden;
  gap: 1px;
}

.ghs-m-seg {
  width: 100%;
  min-height: 2px;
  transition: height 220ms ease;
}

.ghs-m-label {
  font-size: 0.72rem;
  color: var(--ghs-text-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 100%;
}

/* Two-column layouts */
.ghs-grid-2 {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
  align-items: start;
}

/* Languages */
.ghs-lang-bar {
  display: flex;
  height: 12px;
  border-radius: 999px;
  overflow: hidden;
  gap: 2px;
  background: var(--ghs-surface-subtle);
  margin-bottom: 14px;
}

.ghs-lang-list {
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.ghs-lang-row {
  display: grid;
  grid-template-columns: minmax(0, 1.2fr) auto auto;
  align-items: center;
  gap: 10px;
  font-size: 0.84rem;
}

.ghs-lang-name {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-weight: 600;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ghs-lang-lines {
  font-family: var(--ghs-mono);
  font-size: 0.75rem;
  color: var(--ghs-text-muted);
}

.ghs-lang-pct {
  font-weight: 700;
  font-size: 0.8rem;
  min-width: 44px;
  text-align: right;
}

/* Coding Rhythm */
.ghs-rhythm-section {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.ghs-subhead {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 0.78rem;
  font-weight: 600;
  color: var(--ghs-text-muted);
  margin-bottom: 8px;
}

.ghs-pill {
  font-size: 0.72rem;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--ghs-surface-subtle);
  color: var(--ghs-text);
}

.ghs-weekday-bars {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 6px;
  height: 82px;
  align-items: flex-end;
}

.ghs-wd-col {
  height: 100%;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  align-items: center;
  gap: 5px;
}

.ghs-wd-bar-wrap {
  width: 100%;
  max-width: 30px;
  flex: 1;
  display: flex;
  align-items: flex-end;
  background: var(--ghs-surface-subtle);
  border-radius: 5px;
  overflow: hidden;
}

.ghs-wd-bar {
  width: 100%;
  border-radius: 4px;
  background: var(--ghs-accent);
  transition: height 200ms ease;
}

.ghs-wd-label {
  font-size: 0.7rem;
  color: var(--ghs-text-muted);
}

.ghs-hour-bars {
  display: grid;
  grid-template-columns: repeat(24, minmax(0, 1fr));
  gap: 3px;
  height: 62px;
  align-items: flex-end;
}

.ghs-hr-bar {
  width: 100%;
  border-radius: 3px 3px 1px 1px;
  background: color-mix(in srgb, var(--ghs-accent) 78%, var(--ghs-text) 12%);
  min-height: 2px;
}

.ghs-hr-axis {
  display: flex;
  justify-content: space-between;
  font-size: 0.68rem;
  color: var(--ghs-text-faint);
  margin-top: 5px;
}

/* Repositories */
.ghs-repo-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.ghs-repo-row {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--ghs-border);
}

.ghs-repo-row:last-child {
  border-bottom: none;
  padding-bottom: 0;
}

.ghs-repo-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
}

.ghs-repo-name-wrap {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.ghs-repo-link,
.ghs-repo-name {
  font-weight: 650;
  font-size: 0.88rem;
  color: var(--ghs-text);
  text-decoration: none;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ghs-repo-link:hover {
  text-decoration: underline;
}

.ghs-private-tag {
  font-size: 0.68rem;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--ghs-surface-subtle);
  color: var(--ghs-text-muted);
  border: 1px solid var(--ghs-border);
  flex-shrink: 0;
}

.ghs-repo-commits {
  font-weight: 700;
  font-size: 0.84rem;
  white-space: nowrap;
}

.ghs-repo-meta {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  font-size: 0.74rem;
  color: var(--ghs-text-muted);
}

.ghs-repo-meta-left {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.ghs-repo-bar {
  height: 4px;
  border-radius: 999px;
  background: var(--ghs-surface-subtle);
  overflow: hidden;
}

.ghs-repo-bar-fill {
  height: 100%;
  border-radius: 999px;
}

/* Highlights / Records */
.ghs-records-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.ghs-record-tile {
  background: var(--ghs-surface-subtle);
  border: 1px solid var(--ghs-border);
  border-radius: 10px;
  padding: 11px 13px;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.ghs-record-label {
  font-size: 0.72rem;
  font-weight: 600;
  color: var(--ghs-text-faint);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.ghs-record-val {
  font-size: 1.05rem;
  font-weight: 750;
}

.ghs-record-sub {
  font-size: 0.75rem;
  color: var(--ghs-text-muted);
}

.ghs-visibility-block {
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid var(--ghs-border);
}

/* Footer */
.ghs-footer {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 8px;
  font-size: 0.74rem;
  color: var(--ghs-text-faint);
  padding: 2px 4px;
}

.ghs-empty {
  padding: 28px 16px;
  text-align: center;
  color: var(--ghs-text-muted);
  font-size: 0.9rem;
}

.ghs-error {
  padding: 20px;
  border-radius: var(--ghs-radius);
  background: color-mix(in srgb, var(--ghs-del) 10%, var(--ghs-surface));
  border: 1px solid color-mix(in srgb, var(--ghs-del) 30%, transparent);
  color: var(--ghs-text);
  font-size: 0.9rem;
}

/* Container query responsiveness */
@container (max-width: 900px) {
  .ghs-kpi-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

@container (max-width: 720px) {
  .ghs-root {
    padding: 16px;
  }
  .ghs-kpi-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .ghs-grid-2,
  .ghs-split-bars,
  .ghs-records-grid {
    grid-template-columns: 1fr;
  }
}

@container (max-width: 460px) {
  .ghs-kpi-grid {
    grid-template-columns: 1fr;
  }
}
`;

class GithubYearlyStatsElement extends HTMLElement {
  static get observedAttributes() {
    return ['src', 'mode', 'href', 'cta-label', 'default-year', 'default-account', 'theme', 'hide-header', 'hide-theme-toggle'];
  }

  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._data = null;
    this._scope = 'all';
    this._period = 'last-12-months';
    this._heatmapMode = 'commits'; // 'commits' | 'lines' | 'account'
    this._monthlyMode = 'commits'; // 'commits' | 'lines'
    this._themePref = 'auto';
    this._mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    this._onMediaChange = () => this._applyTheme();
  }

  connectedCallback() {
    this._themePref = this.getAttribute('theme') || 'auto';
    this._scope = this.getAttribute('default-account') || 'all';
    this._period = this.getAttribute('default-year') || 'last-12-months';
    this._applyTheme();
    this._mediaQuery.addEventListener('change', this._onMediaChange);
    this._loadData();
  }

  disconnectedCallback() {
    this._mediaQuery.removeEventListener('change', this._onMediaChange);
  }

  attributeChangedCallback(name, oldVal, newVal) {
    if (oldVal === newVal) return;
    if (name === 'theme') {
      this._themePref = newVal || 'auto';
      this._applyTheme();
      if (this._data) this._render();
    } else if (name === 'src' && this.isConnected) {
      this._loadData();
    } else if (this._data) {
      this._render();
    }
  }

  set data(dataset) {
    this._data = dataset;
    this._validateSelections();
    this._render();
  }

  get data() {
    return this._data;
  }

  _applyTheme() {
    let resolved = this._themePref;
    if (resolved === 'auto') {
      resolved = this._mediaQuery.matches ? 'dark' : 'light';
    }
    const finalTheme = resolved === 'dark' ? 'dark' : 'light';
    this.setAttribute('data-resolved-theme', finalTheme);
    this.dispatchEvent(new CustomEvent('ghs-theme-change', {
      detail: { theme: finalTheme, preference: this._themePref },
      bubbles: true
    }));
  }

  async _loadData() {
    this.shadowRoot.innerHTML = `
      <style>${STYLES}</style>
      <div class="ghs-root"><div class="ghs-empty">Loading GitHub stats…</div></div>
    `;

    const src = this.getAttribute('src');
    if (src) {
      try {
        const res = await fetch(src);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        this._data = await res.json();
        this._validateSelections();
        this._render();
        return;
      } catch (err) {
        if (window.__GITHUB_STATS_DATA__) {
          this._data = window.__GITHUB_STATS_DATA__;
          this._validateSelections();
          this._render();
          return;
        }
        this.shadowRoot.innerHTML = `
          <style>${STYLES}</style>
          <div class="ghs-root">
            <div class="ghs-error">
              <strong>Could not load stats from <code>${escapeHtml(src)}</code>.</strong><br/>
              Run <code>npm run collect</code> (or <code>npm run collect:demo</code>) to generate <code>dist/stats.json</code>.
            </div>
          </div>
        `;
        return;
      }
    }

    if (window.__GITHUB_STATS_DATA__) {
      this._data = window.__GITHUB_STATS_DATA__;
      this._validateSelections();
      this._render();
    } else {
      this.shadowRoot.innerHTML = `
        <style>${STYLES}</style>
        <div class="ghs-root">
          <div class="ghs-error">
            No <code>src</code> attribute or preloaded stats dataset provided.
          </div>
        </div>
      `;
    }
  }

  _validateSelections() {
    if (!this._data) return;
    if (!this._data.scopes?.[this._scope]) {
      this._scope = 'all';
    }
    if (!this._data.scopes?.[this._scope]?.[this._period]) {
      this._period = this._data.periods?.[0]?.key || 'last-12-months';
    }
    if (this._scope !== 'all' && this._heatmapMode === 'account') {
      this._heatmapMode = 'commits';
    }
  }

  _getActiveAccent() {
    if (this._scope === 'all') return '#10b981';
    const acc = this._data?.accounts?.find((a) => a.id === this._scope);
    return acc?.color || '#10b981';
  }

  _getDayValues(dateKey) {
    const entry = this._data.daily[dateKey];
    if (!entry) return { commits: 0, additions: 0, deletions: 0, files: 0, by: {} };
    if (this._scope === 'all') {
      return {
        commits: entry.c,
        additions: entry.a,
        deletions: entry.d,
        files: entry.f,
        by: entry.by || {}
      };
    }
    const tuple = entry.by?.[this._scope];
    if (!tuple) return { commits: 0, additions: 0, deletions: 0, files: 0, by: {} };
    return {
      commits: tuple[0],
      additions: tuple[1],
      deletions: tuple[2],
      files: tuple[3],
      by: { [this._scope]: tuple }
    };
  }

  _renderHeatmapGrid(rangeStart, rangeEnd, showYearLabel = null) {
    const { weeks, monthLabels } = buildHeatmapWeeks(rangeStart, rangeEnd);
    const accounts = this._data.accounts;
    const activeAccent = this._getActiveAccent();
    const isDark = this.getAttribute('data-resolved-theme') === 'dark';

    // Determine max value in range for scaling
    const values = [];
    let yearCommits = 0;
    let yearAdd = 0;
    let yearDel = 0;

    for (const week of weeks) {
      for (const day of week) {
        if (!day.inRange) continue;
        const v = this._getDayValues(day.key);
        yearCommits += v.commits;
        yearAdd += v.additions;
        yearDel += v.deletions;
        const metricVal = this._heatmapMode === 'lines' ? v.additions + v.deletions : v.commits;
        if (metricVal > 0) values.push(metricVal);
      }
    }

    // Use 95th percentile as scale cap so a single outlier day doesn't wash out the rest of the year
    values.sort((a, b) => a - b);
    const p95 = values.length ? values[Math.min(values.length - 1, Math.floor(values.length * 0.95))] : 1;
    const scaleMax = Math.max(1, p95);

    const monthRowHtml = monthLabels
      .map((m) => `<span class="ghs-month-label" style="left:${m.weekIdx * 15}px">${escapeHtml(m.label)}</span>`)
      .join('');

    const weeksHtml = weeks
      .map((week) => {
        const cells = week
          .map((day) => {
            if (!day.inRange) {
              return `<span class="ghs-cell is-outside" aria-hidden="true"></span>`;
            }
            const v = this._getDayValues(day.key);
            const metricVal = this._heatmapMode === 'lines' ? v.additions + v.deletions : v.commits;
            const lvl = computeQuantileLevel(metricVal, scaleMax);

            let inlineBg = '';
            let lvlClass = `lvl-${lvl}`;

            if (lvl > 0 && this._heatmapMode === 'account' && this._scope === 'all') {
              const activeAccs = accounts.filter((a) => (v.by?.[a.id]?.[0] || 0) > 0);
              const alphas = isDark ? [0, 0.35, 0.56, 0.78, 1] : [0, 0.32, 0.55, 0.78, 0.98];
              const alpha = alphas[lvl];
              let rgb;
              if (activeAccs.length > 1) {
                const blendToken = getComputedStyle(this).getPropertyValue('--ghs-blend').trim();
                rgb = hexToRgb(blendToken || (isDark ? '#fbbf24' : '#f59e0b'));
              } else if (activeAccs.length === 1) {
                rgb = hexToRgb(activeAccs[0].color);
              } else {
                rgb = hexToRgb(activeAccent);
              }
              inlineBg = `style="background:rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha})"`;
              lvlClass = '';
            } else if (lvl > 0 && this._scope !== 'all') {
              const rgb = hexToRgb(activeAccent);
              const alphas = isDark ? [0, 0.32, 0.54, 0.76, 1] : [0, 0.28, 0.52, 0.76, 0.96];
              inlineBg = `style="background:rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alphas[lvl]})"`;
              lvlClass = '';
            }

            const ariaLabel = `${fmtDateWithWeekday(day.key)}: ${v.commits} commits, +${v.additions} -${v.deletions} lines`;
            return `<button type="button" class="ghs-cell ${lvlClass}" ${inlineBg} data-date="${day.key}" aria-label="${escapeHtml(ariaLabel)}"></button>`;
          })
          .join('');
        return `<div class="ghs-week">${cells}</div>`;
      })
      .join('');

    const headerHtml = showYearLabel
      ? `<div class="ghs-year-block-head">
          <span class="ghs-year-label">${escapeHtml(showYearLabel)}</span>
          <span class="ghs-year-meta">${fmtNum(yearCommits)} commits · <span class="ghs-add">+${fmtCompact(yearAdd)}</span> / <span class="ghs-del">-${fmtCompact(yearDel)}</span></span>
        </div>`
      : '';

    return `
      <div class="ghs-year-block">
        ${headerHtml}
        <div class="ghs-heatmap-scroll">
          <div class="ghs-calendar">
            <div class="ghs-month-row">${monthRowHtml}</div>
            <div class="ghs-dow-col" aria-hidden="true">
              <span></span><span>Mon</span><span></span><span>Wed</span><span></span><span>Fri</span><span></span>
            </div>
            <div class="ghs-weeks">${weeksHtml}</div>
          </div>
        </div>
      </div>
    `;
  }

  _renderMonthlyChart(periodData) {
    const monthly = periodData.monthly || [];
    if (!monthly.length) return '<div class="ghs-empty">No monthly data for this period.</div>';

    const accounts = this._data.accounts;
    const accent = this._getActiveAccent();

    if (this._monthlyMode === 'lines') {
      const maxLines = Math.max(1, ...monthly.map((m) => m.additions + m.deletions));
      const cols = monthly
        .map((m) => {
          const total = m.additions + m.deletions;
          const pct = Math.round((total / maxLines) * 100);
          const addPct = total ? (m.additions / total) * 100 : 0;
          const delPct = total ? 100 - addPct : 0;
          const title = `${m.label}: +${fmtNum(m.additions)} / -${fmtNum(m.deletions)} lines (${fmtNum(m.commits)} commits)`;
          return `
            <div class="ghs-m-col" title="${escapeHtml(title)}">
              <span class="ghs-m-val">${total ? fmtCompact(total) : ''}</span>
              <div class="ghs-m-bar-track">
                ${total ? `
                  <div class="ghs-m-bar-stack" style="height:${Math.max(4, pct)}%">
                    <div class="ghs-m-seg" style="height:${addPct}%;background:var(--ghs-add)"></div>
                    <div class="ghs-m-seg" style="height:${delPct}%;background:var(--ghs-del)"></div>
                  </div>
                ` : ''}
              </div>
              <span class="ghs-m-label">${escapeHtml(m.label)}</span>
            </div>
          `;
        })
        .join('');
      return `<div class="ghs-monthly-chart">${cols}</div>`;
    }

    // Commits mode (stacked by account when viewing "all")
    const maxCommits = Math.max(1, ...monthly.map((m) => m.commits));
    const cols = monthly
      .map((m) => {
        const pct = Math.round((m.commits / maxCommits) * 100);
        let segsHtml = '';
        let detail = `${m.label}: ${fmtNum(m.commits)} commits`;

        if (this._scope === 'all' && m.commits > 0) {
          const accSum = accounts.reduce((s, a) => s + (m.byAccount?.[a.id] || 0), 0) || m.commits;
          const accParts = [];
          segsHtml = accounts
            .map((a) => {
              const count = m.byAccount?.[a.id] || 0;
              if (!count) return '';
              accParts.push(`${a.label}: ${fmtNum(count)}`);
              const segPct = (count / accSum) * 100;
              return `<div class="ghs-m-seg" style="height:${segPct}%;background:${escapeHtml(a.color)}"></div>`;
            })
            .join('');
          if (accParts.length) detail += ` (${accParts.join(' · ')})`;
        } else if (m.commits > 0) {
          segsHtml = `<div class="ghs-m-seg" style="height:100%;background:${escapeHtml(accent)}"></div>`;
        }

        return `
          <div class="ghs-m-col" title="${escapeHtml(detail)}">
            <span class="ghs-m-val">${m.commits ? fmtCompact(m.commits) : ''}</span>
            <div class="ghs-m-bar-track">
              ${m.commits ? `<div class="ghs-m-bar-stack" style="height:${Math.max(4, pct)}%">${segsHtml}</div>` : ''}
            </div>
            <span class="ghs-m-label">${escapeHtml(m.label)}</span>
          </div>
        `;
      })
      .join('');
    return `<div class="ghs-monthly-chart">${cols}</div>`;
  }

  _render() {
    if (!this._data) return;
    const data = this._data;
    const periodData = data.scopes[this._scope][this._period];
    const summary = periodData.summary;
    const streaks = periodData.streaks;
    const records = periodData.records;
    const accounts = data.accounts;
    const activeAccent = this._getActiveAccent();
    const isDark = this.getAttribute('data-resolved-theme') === 'dark';
    const hideHeader = this.hasAttribute('hide-header');
    const hideThemeToggle = this.hasAttribute('hide-theme-toggle');

    const periodMeta = data.periods.find((p) => p.key === this._period) || data.periods[0];
    const rangeLabel = `${fmtDateNice(periodMeta.rangeStart)} – ${fmtDateNice(periodMeta.rangeEnd)}`;

    // Compact calendar teaser mode (e.g. embedded inside Projects section on home page)
    if (this.getAttribute('mode') === 'calendar') {
      const href = this.getAttribute('href') || '';
      const ctaLabel = this.getAttribute('cta-label') || 'Explore Full Stats';
      const heatmapHtml = this._renderHeatmapGrid(periodMeta.rangeStart, periodMeta.rangeEnd);

      let calLegendHtml = '';
      if (this._heatmapMode === 'account') {
        calLegendHtml = `
          <div class="ghs-legend">
            ${accounts
              .map(
                (a) => `<span class="ghs-legend-item"><span class="ghs-legend-box" style="background:${escapeHtml(a.color)}"></span>@${escapeHtml(a.username)}</span>`
              )
              .join('')}
            <span class="ghs-legend-item"><span class="ghs-legend-box" style="background:var(--ghs-blend)"></span>Both</span>
          </div>
        `;
      } else {
        calLegendHtml = `
          <div class="ghs-legend">
            <span>Less</span>
            <span class="ghs-legend-box" style="background:var(--ghs-cell-0)"></span>
            <span class="ghs-legend-box" style="background:var(--ghs-cell-1)"></span>
            <span class="ghs-legend-box" style="background:var(--ghs-cell-2)"></span>
            <span class="ghs-legend-box" style="background:var(--ghs-cell-3)"></span>
            <span class="ghs-legend-box" style="background:var(--ghs-cell-4)"></span>
            <span>More</span>
          </div>
        `;
      }

      const split = periodData.accountSplit || [];
      const accPillsHtml = split
        .map(
          (a) => `
          <span class="ghs-cal-acc-chip">
            <span class="ghs-dot" style="background:${escapeHtml(a.color)}"></span>
            <span>@${escapeHtml(a.username)}</span>
            <strong>${fmtNum(a.commits)}</strong>
          </span>`
        )
        .join('');

      this.shadowRoot.innerHTML = `
        <style>${STYLES}</style>
        <div class="ghs-root is-calendar-mode" style="--ghs-accent:${escapeHtml(activeAccent)}">
          <section class="ghs-cal-card" aria-label="Unified GitHub commit activity">
            <div class="ghs-cal-top">
              <div class="ghs-cal-heading">
                <div class="ghs-cal-title-row">
                  <h3 class="ghs-cal-title">Unified Code Activity</h3>
                </div>
                <span class="ghs-cal-sub">${escapeHtml(periodMeta.label)} across ${accounts.map((a) => `@${escapeHtml(a.username)}`).join(' & ')} (${escapeHtml(rangeLabel)})</span>
              </div>
              <div class="ghs-cal-actions">
                <div class="ghs-segmented" role="group" aria-label="Calendar coloring">
                  <button type="button" class="ghs-seg-btn" data-hm-mode="commits" aria-pressed="${this._heatmapMode === 'commits'}">Commits</button>
                  <button type="button" class="ghs-seg-btn" data-hm-mode="account" aria-pressed="${this._heatmapMode === 'account'}">By Account</button>
                </div>
                ${href ? `<a class="ghs-cta-link" href="${escapeHtml(href)}">${escapeHtml(ctaLabel)} <span aria-hidden="true">→</span></a>` : ''}
              </div>
            </div>

            <div class="ghs-cal-metrics">
              <span class="ghs-cal-metric"><strong>${fmtNum(summary.commits)}</strong> commits</span>
              <span class="ghs-cal-metric"><strong class="ghs-add">+${fmtCompact(summary.additions)}</strong> / <strong class="ghs-del">-${fmtCompact(summary.deletions)}</strong> lines</span>
              <span class="ghs-cal-metric"><strong>${fmtNum(streaks.longest.days)}d</strong> best streak</span>
              <span class="ghs-cal-metric"><strong>${fmtNum(summary.activeDays)}</strong> active days</span>
              <span class="ghs-cal-metric"><strong>${fmtNum(summary.reposTouched)}</strong> repos</span>
            </div>

            <div class="ghs-heatmap-wrap">
              ${heatmapHtml}
            </div>

            <div class="ghs-heatmap-footer">
              <div class="ghs-cal-account-pills">${accPillsHtml}</div>
              ${calLegendHtml}
            </div>
          </section>
          <div class="ghs-tooltip" role="tooltip" aria-hidden="true"></div>
        </div>
      `;

      this._bindEvents();
      return;
    }

    // Account scope buttons
    const dualGradient = accounts.length >= 2
      ? `linear-gradient(135deg, ${accounts[0].color} 50%, ${accounts[1].color} 50%)`
      : activeAccent;

    const scopeButtonsHtml = `
      <button type="button" class="ghs-seg-btn" data-scope="all" aria-pressed="${this._scope === 'all'}">
        <span class="ghs-dot-dual" style="background:${dualGradient}"></span>
        All Accounts
      </button>
      ${accounts
        .map(
          (a) => `
        <button type="button" class="ghs-seg-btn" data-scope="${escapeHtml(a.id)}" aria-pressed="${this._scope === a.id}">
          <span class="ghs-dot" style="background:${escapeHtml(a.color)}"></span>
          ${escapeHtml(a.label)}
        </button>`
        )
        .join('')}
    `;

    // Period buttons
    const periodButtonsHtml = data.periods
      .map(
        (p) => `
      <button type="button" class="ghs-seg-btn" data-period="${escapeHtml(p.key)}" aria-pressed="${this._period === p.key}">
        ${escapeHtml(p.label)}
      </button>`
      )
      .join('');

    // Heatmap grids (single grid for 12m/year, stacked years for all-time)
    let heatmapBodyHtml = '';
    if (this._period === 'all-time') {
      heatmapBodyHtml = `<div class="ghs-year-stack">${data.years
        .map((y) => this._renderHeatmapGrid(`${y}-01-01`, `${y}-12-31`, String(y)))
        .join('')}</div>`;
    } else {
      heatmapBodyHtml = this._renderHeatmapGrid(periodMeta.rangeStart, periodMeta.rangeEnd);
    }

    // Heatmap legend
    let legendHtml = '';
    if (this._heatmapMode === 'account' && this._scope === 'all') {
      legendHtml = `
        <div class="ghs-legend">
          ${accounts
            .map(
              (a) => `<span class="ghs-legend-item"><span class="ghs-legend-box" style="background:${escapeHtml(a.color)}"></span>${escapeHtml(a.label)}</span>`
            )
            .join('')}
          <span class="ghs-legend-item"><span class="ghs-legend-box" style="background:var(--ghs-blend)"></span>Both accounts</span>
        </div>
      `;
    } else if (this._scope !== 'all') {
      const rgb = hexToRgb(activeAccent);
      const alphas = isDark ? [0.32, 0.54, 0.76, 1] : [0.28, 0.52, 0.76, 0.96];
      legendHtml = `
        <div class="ghs-legend">
          <span>Less</span>
          <span class="ghs-legend-box" style="background:var(--ghs-cell-0)"></span>
          ${alphas.map((a) => `<span class="ghs-legend-box" style="background:rgba(${rgb[0]},${rgb[1]},${rgb[2]},${a})"></span>`).join('')}
          <span>More</span>
        </div>
      `;
    } else {
      legendHtml = `
        <div class="ghs-legend">
          <span>Less</span>
          <span class="ghs-legend-box" style="background:var(--ghs-cell-0)"></span>
          <span class="ghs-legend-box" style="background:var(--ghs-cell-1)"></span>
          <span class="ghs-legend-box" style="background:var(--ghs-cell-2)"></span>
          <span class="ghs-legend-box" style="background:var(--ghs-cell-3)"></span>
          <span class="ghs-legend-box" style="background:var(--ghs-cell-4)"></span>
          <span>More</span>
        </div>
      `;
    }

    // Side-by-side Account Comparison (shown in All Accounts scope)
    let accountComparisonHtml = '';
    if (this._scope === 'all' && periodData.accountSplit?.length) {
      const split = periodData.accountSplit;
      accountComparisonHtml = `
        <section class="ghs-card" aria-label="Account breakdown">
          <div class="ghs-card-head">
            <div>
              <h2 class="ghs-card-title">By Account Breakdown</h2>
              <div class="ghs-card-sub">Individual summary for each GitHub account in ${escapeHtml(periodMeta.label)}</div>
            </div>
          </div>
          <div class="ghs-accounts-grid">
            ${split
              .map(
                (acc) => `
              <div class="ghs-acc-card">
                <div class="ghs-acc-head">
                  <div class="ghs-acc-identity">
                    <span class="ghs-acc-badge" style="background:${escapeHtml(acc.color)}"></span>
                    <div>
                      <div class="ghs-acc-name">${escapeHtml(acc.label)}</div>
                      <div class="ghs-acc-handle">@${escapeHtml(acc.username)}</div>
                    </div>
                  </div>
                  <button type="button" class="ghs-acc-focus-btn" data-scope="${escapeHtml(acc.id)}">View solo →</button>
                </div>
                <div class="ghs-acc-stats">
                  <div>
                    <div class="ghs-acc-stat-label">Commits</div>
                    <div class="ghs-acc-stat-val">${fmtNum(acc.commits)} <span style="font-size:0.75rem;color:var(--ghs-text-muted);font-weight:500">(${acc.commitShare}%)</span></div>
                  </div>
                  <div>
                    <div class="ghs-acc-stat-label">Lines</div>
                    <div class="ghs-acc-stat-val"><span class="ghs-add">+${fmtCompact(acc.additions)}</span> <span class="ghs-del">-${fmtCompact(acc.deletions)}</span></div>
                  </div>
                  <div>
                    <div class="ghs-acc-stat-label">Active Days</div>
                    <div class="ghs-acc-stat-val">${fmtNum(acc.activeDays)}</div>
                  </div>
                  <div>
                    <div class="ghs-acc-stat-label">Repos</div>
                    <div class="ghs-acc-stat-val">${fmtNum(acc.reposTouched)}</div>
                  </div>
                  <div>
                    <div class="ghs-acc-stat-label">Best Streak</div>
                    <div class="ghs-acc-stat-val">${fmtNum(acc.longestStreak)}d</div>
                  </div>
                  <div>
                    <div class="ghs-acc-stat-label">Top Lang</div>
                    <div class="ghs-acc-stat-val" style="display:inline-flex;align-items:center;gap:5px;font-size:0.86rem">
                      <span class="ghs-dot" style="background:${escapeHtml(acc.topLanguageColor)}"></span>
                      ${escapeHtml(acc.topLanguage)}
                    </div>
                  </div>
                </div>
              </div>`
              )
              .join('')}
          </div>
          <div class="ghs-split-bars">
            <div>
              <div class="ghs-split-row-head">
                <span>Commit Share</span>
                <span>${split.map((a) => `${escapeHtml(a.label)} ${a.commitShare}%`).join(' · ')}</span>
              </div>
              <div class="ghs-stacked-bar">
                ${split
                  .map(
                    (a) => `<div class="ghs-stacked-seg" style="width:${a.commitShare}%;background:${escapeHtml(a.color)}" title="${escapeHtml(a.label)}: ${a.commitShare}%"></div>`
                  )
                  .join('')}
              </div>
            </div>
            <div>
              <div class="ghs-split-row-head">
                <span>Lines Changed Share</span>
                <span>${split.map((a) => `${escapeHtml(a.label)} ${a.linesShare}%`).join(' · ')}</span>
              </div>
              <div class="ghs-stacked-bar">
                ${split
                  .map(
                    (a) => `<div class="ghs-stacked-seg" style="width:${a.linesShare}%;background:${escapeHtml(a.color)}" title="${escapeHtml(a.label)}: ${a.linesShare}%"></div>`
                  )
                  .join('')}
              </div>
            </div>
          </div>
        </section>
      `;
    }

    // Languages
    const langs = periodData.languages || [];
    const languagesHtml = langs.length
      ? `
        <div class="ghs-lang-bar">
          ${langs
            .map(
              (l) => `<div style="width:${l.share}%;background:${escapeHtml(l.color)}" title="${escapeHtml(l.name)}: ${l.share}%"></div>`
            )
            .join('')}
        </div>
        <div class="ghs-lang-list">
          ${langs
            .slice(0, 8)
            .map(
              (l) => `
            <div class="ghs-lang-row">
              <span class="ghs-lang-name">
                <span class="ghs-dot" style="background:${escapeHtml(l.color)}"></span>
                ${escapeHtml(l.name)}
              </span>
              <span class="ghs-lang-lines"><span class="ghs-add">+${fmtCompact(l.additions)}</span> / <span class="ghs-del">-${fmtCompact(l.deletions)}</span></span>
              <span class="ghs-lang-pct">${l.share}%</span>
            </div>`
            )
            .join('')}
        </div>
      `
      : '<div class="ghs-empty">No language changes recorded in this period.</div>';

    // Weekday & Hour rhythm
    const maxWd = Math.max(1, ...periodData.weekdays.map((w) => w.commits));
    const maxHr = Math.max(1, ...periodData.hours.map((h) => h.commits));
    const chronotype = getChronotype(periodData.hours);

    const weekdaysHtml = periodData.weekdays
      .map((w) => {
        const pct = w.commits ? Math.max(6, Math.round((w.commits / maxWd) * 100)) : 0;
        const isPeak = records.peakWeekday && records.peakWeekday.index === w.index;
        return `
          <div class="ghs-wd-col" title="${w.name}: ${fmtNum(w.commits)} commits (${fmtCompact(w.lines)} lines)">
            <div class="ghs-wd-bar-wrap">
              <div class="ghs-wd-bar" style="height:${pct}%;background:${isPeak ? activeAccent : `color-mix(in srgb, ${activeAccent} 60%, var(--ghs-text-faint))`}"></div>
            </div>
            <span class="ghs-wd-label" style="${isPeak ? 'color:var(--ghs-text);font-weight:700' : ''}">${w.name}</span>
          </div>
        `;
      })
      .join('');

    const hoursHtml = periodData.hours
      .map((h) => {
        const pct = h.commits ? Math.max(8, Math.round((h.commits / maxHr) * 100)) : 3;
        const isPeak = records.peakHour && records.peakHour.hour === h.hour;
        return `<div class="ghs-hr-bar" style="height:${pct}%;background:${isPeak ? activeAccent : ''};opacity:${h.commits ? 1 : 0.25}" title="${fmtHour(h.hour)}: ${fmtNum(h.commits)} commits"></div>`;
      })
      .join('');

    // Top repositories
    const topRepos = periodData.topRepos || [];
    const maxRepoCommits = Math.max(1, ...topRepos.map((r) => r.commits));
    const accountMap = Object.fromEntries(accounts.map((a) => [a.id, a]));

    const reposHtml = topRepos.length
      ? `<div class="ghs-repo-list">
          ${topRepos
            .slice(0, 8)
            .map((r) => {
              const acc = accountMap[r.accountId];
              const barPct = Math.max(4, Math.round((r.commits / maxRepoCommits) * 100));
              const nameEl = r.url
                ? `<a class="ghs-repo-link" href="${escapeHtml(r.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(r.name)}</a>`
                : `<span class="ghs-repo-name">${escapeHtml(r.name)}</span>`;
              return `
                <div class="ghs-repo-row">
                  <div class="ghs-repo-top">
                    <div class="ghs-repo-name-wrap">
                      ${acc ? `<span class="ghs-dot" style="background:${escapeHtml(acc.color)}" title="${escapeHtml(acc.label)}"></span>` : ''}
                      ${nameEl}
                      ${r.isPrivate && !r.isAggregatedPrivate ? '<span class="ghs-private-tag">Private</span>' : ''}
                    </div>
                    <span class="ghs-repo-commits">${fmtNum(r.commits)} commits</span>
                  </div>
                  <div class="ghs-repo-meta">
                    <div class="ghs-repo-meta-left">
                      <span style="display:inline-flex;align-items:center;gap:5px">
                        <span class="ghs-dot" style="background:${escapeHtml(r.primaryLanguageColor)}"></span>
                        ${escapeHtml(r.primaryLanguage)}
                      </span>
                      ${this._scope === 'all' && acc ? `<span>${escapeHtml(acc.label)}</span>` : ''}
                    </div>
                    <span style="font-family:var(--ghs-mono);font-size:0.73rem">
                      <span class="ghs-add">+${fmtCompact(r.additions)}</span> / <span class="ghs-del">-${fmtCompact(r.deletions)}</span>
                    </span>
                  </div>
                  <div class="ghs-repo-bar">
                    <div class="ghs-repo-bar-fill" style="width:${barPct}%;background:${escapeHtml(acc?.color || activeAccent)}"></div>
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>`
      : '<div class="ghs-empty">No repository activity in this period.</div>';

    // Public vs private commit share
    const totalVisCommits = summary.publicCommits + summary.privateCommits || 1;
    const publicShare = Math.round((summary.publicCommits / totalVisCommits) * 100);
    const privateShare = 100 - publicShare;

    const themeLabel = this._themePref === 'auto'
      ? (isDark ? 'Dark (Auto)' : 'Light (Auto)')
      : (this._themePref === 'dark' ? 'Dark' : 'Light');

    this.shadowRoot.innerHTML = `
      <style>${STYLES}</style>
      <div class="ghs-root" part="root" style="--ghs-accent:${escapeHtml(activeAccent)}">
        <div class="ghs-stack">
          ${!hideHeader ? `
            <header class="ghs-header">
              <div class="ghs-title-group">
                <div class="ghs-title-row">
                  <h1 class="ghs-title">${escapeHtml(data.meta.title)}</h1>
                  ${data.meta.isDemo ? '<span class="ghs-demo-badge">Sample Data</span>' : ''}
                </div>
                <p class="ghs-subtitle">${escapeHtml(data.meta.subtitle)}</p>
              </div>
              <div class="ghs-header-actions">
                ${!hideThemeToggle ? `<button type="button" class="ghs-theme-btn" data-action="toggle-theme" aria-label="Switch color theme">${isDark ? '☀︎' : '☾'} ${themeLabel}</button>` : ''}
              </div>
            </header>
          ` : ''}

          <nav class="ghs-controls" aria-label="Filter statistics">
            <div class="ghs-segmented" role="group" aria-label="Account scope">
              ${scopeButtonsHtml}
            </div>
            <div class="ghs-segmented" role="group" aria-label="Time period">
              ${periodButtonsHtml}
            </div>
          </nav>

          <section class="ghs-kpi-grid" aria-label="Summary metrics">
            <div class="ghs-kpi">
              <span class="ghs-kpi-label">Total Commits</span>
              <span class="ghs-kpi-value">${fmtNum(summary.commits)}</span>
              <span class="ghs-kpi-foot">${fmtNum(summary.activeDays)} active days · ${summary.avgCommitsPerActiveDay}/day</span>
            </div>
            <div class="ghs-kpi">
              <span class="ghs-kpi-label">Lines Changed</span>
              <span class="ghs-kpi-value-split">
                <span class="ghs-add">+${fmtCompact(summary.additions)}</span>
                <span class="ghs-del">-${fmtCompact(summary.deletions)}</span>
              </span>
              <span class="ghs-kpi-foot">Net ${fmtSigned(summary.netLines)} · ${fmtCompact(summary.linesChanged)} total</span>
            </div>
            <div class="ghs-kpi">
              <span class="ghs-kpi-label">Longest Streak</span>
              <span class="ghs-kpi-value">${fmtNum(streaks.longest.days)} <span style="font-size:0.9rem;font-weight:600;color:var(--ghs-text-muted)">days</span></span>
              <span class="ghs-kpi-foot">${streaks.longest.start ? `${fmtDateNice(streaks.longest.start)} – ${fmtDateNice(streaks.longest.end)}` : 'No streak yet'}</span>
            </div>
            <div class="ghs-kpi">
              <span class="ghs-kpi-label">Repositories</span>
              <span class="ghs-kpi-value">${fmtNum(summary.reposTouched)}</span>
              <span class="ghs-kpi-foot">${fmtNum(summary.publicReposTouched)} public · ${fmtNum(summary.privateReposTouched)} private</span>
            </div>
            <div class="ghs-kpi">
              <span class="ghs-kpi-label">Files Touched</span>
              <span class="ghs-kpi-value">${fmtCompact(summary.filesChanged)}</span>
              <span class="ghs-kpi-foot">Median ${fmtNum(summary.medianCommitLines)} lines/commit</span>
            </div>
          </section>

          <section class="ghs-card" aria-label="Unified commit heatmap">
            <div class="ghs-card-head">
              <div>
                <h2 class="ghs-card-title">${this._scope === 'all' ? 'Unified Commit Calendar' : `${escapeHtml(accountMap[this._scope]?.label || '')} Commit Calendar`}</h2>
                <div class="ghs-card-sub">${fmtNum(summary.commits)} commits across ${escapeHtml(rangeLabel)}</div>
              </div>
              <div class="ghs-segmented" role="group" aria-label="Heatmap metric">
                <button type="button" class="ghs-seg-btn" data-hm-mode="commits" aria-pressed="${this._heatmapMode === 'commits'}">Commits</button>
                <button type="button" class="ghs-seg-btn" data-hm-mode="lines" aria-pressed="${this._heatmapMode === 'lines'}">Lines</button>
                ${this._scope === 'all' ? `<button type="button" class="ghs-seg-btn" data-hm-mode="account" aria-pressed="${this._heatmapMode === 'account'}">By Account</button>` : ''}
              </div>
            </div>
            <div class="ghs-heatmap-wrap">
              ${heatmapBodyHtml}
            </div>
            <div class="ghs-heatmap-footer">
              <span>Every commit across your repositories counted — regardless of git author email.</span>
              ${legendHtml}
            </div>
          </section>

          ${accountComparisonHtml}

          <section class="ghs-card" aria-label="Monthly activity">
            <div class="ghs-card-head">
              <div>
                <h2 class="ghs-card-title">${this._period === 'all-time' && periodData.monthly.length && periodData.monthly[0].key.length === 4 ? 'Yearly' : 'Monthly'} Velocity</h2>
                <div class="ghs-card-sub">${this._monthlyMode === 'commits' ? (this._scope === 'all' ? 'Commits stacked by account' : 'Commits over time') : 'Lines added (green) vs deleted (red)'}</div>
              </div>
              <div class="ghs-segmented" role="group" aria-label="Velocity metric">
                <button type="button" class="ghs-seg-btn" data-m-mode="commits" aria-pressed="${this._monthlyMode === 'commits'}">Commits</button>
                <button type="button" class="ghs-seg-btn" data-m-mode="lines" aria-pressed="${this._monthlyMode === 'lines'}">Lines</button>
              </div>
            </div>
            ${this._renderMonthlyChart(periodData)}
          </section>

          <div class="ghs-grid-2">
            <section class="ghs-card" aria-label="Languages">
              <div class="ghs-card-head">
                <div>
                  <h2 class="ghs-card-title">Languages by Lines Touched</h2>
                  <div class="ghs-card-sub">Measured directly from git diffs${data.meta.options?.ignoreLockfiles ? ' (lockfiles excluded)' : ''}</div>
                </div>
              </div>
              ${languagesHtml}
            </section>

            <section class="ghs-card" aria-label="Coding rhythm">
              <div class="ghs-card-head">
                <div>
                  <h2 class="ghs-card-title">Coding Rhythm</h2>
                  <div class="ghs-card-sub">Timezone: ${escapeHtml(data.meta.timezone)}</div>
                </div>
                <span class="ghs-pill">${escapeHtml(chronotype)}</span>
              </div>
              <div class="ghs-rhythm-section">
                <div>
                  <div class="ghs-subhead">
                    <span>By Day of Week</span>
                    <span>${records.peakWeekday ? `Peak: ${records.peakWeekday.name} (${fmtNum(records.peakWeekday.commits)})` : '—'}</span>
                  </div>
                  <div class="ghs-weekday-bars">${weekdaysHtml}</div>
                </div>
                <div>
                  <div class="ghs-subhead">
                    <span>By Hour of Day</span>
                    <span>${records.peakHour ? `Peak: ${fmtHour(records.peakHour.hour)} (${fmtNum(records.peakHour.commits)})` : '—'}</span>
                  </div>
                  <div class="ghs-hour-bars">${hoursHtml}</div>
                  <div class="ghs-hr-axis"><span>12 AM</span><span>6 AM</span><span>12 PM</span><span>6 PM</span><span>11 PM</span></div>
                </div>
              </div>
            </section>
          </div>

          <div class="ghs-grid-2">
            <section class="ghs-card" aria-label="Top repositories">
              <div class="ghs-card-head">
                <div>
                  <h2 class="ghs-card-title">Top Repositories</h2>
                  <div class="ghs-card-sub">${data.meta.options?.exposePrivateRepoNames ? 'Public & private repos' : 'Public repos named · private repos aggregated'}</div>
                </div>
              </div>
              ${reposHtml}
            </section>

            <section class="ghs-card" aria-label="Highlights and records">
              <div class="ghs-card-head">
                <div>
                  <h2 class="ghs-card-title">Highlights & Records</h2>
                  <div class="ghs-card-sub">Personal benchmarks for ${escapeHtml(periodMeta.label)}</div>
                </div>
              </div>
              <div class="ghs-records-grid">
                <div class="ghs-record-tile">
                  <span class="ghs-record-label">Current Streak</span>
                  <span class="ghs-record-val">${fmtNum(streaks.current.days)} days</span>
                  <span class="ghs-record-sub">${streaks.current.start ? `Since ${fmtDateNice(streaks.current.start)}` : 'Inactive today'}</span>
                </div>
                <div class="ghs-record-tile">
                  <span class="ghs-record-label">Busiest Day</span>
                  <span class="ghs-record-val">${records.busiestDay ? `${fmtNum(records.busiestDay.commits)} commits` : '—'}</span>
                  <span class="ghs-record-sub">${records.busiestDay ? `${fmtDateNice(records.busiestDay.date)} (+${fmtCompact(records.busiestDay.additions)})` : 'No activity'}</span>
                </div>
                <div class="ghs-record-tile">
                  <span class="ghs-record-label">Busiest Period</span>
                  <span class="ghs-record-val">${records.busiestMonth ? escapeHtml(records.busiestMonth.label) : '—'}</span>
                  <span class="ghs-record-sub">${records.busiestMonth ? `${fmtNum(records.busiestMonth.commits)} commits` : 'No activity'}</span>
                </div>
                <div class="ghs-record-tile">
                  <span class="ghs-record-label">Avg Commit Size</span>
                  <span class="ghs-record-val">${fmtNum(summary.avgCommitLines)} lines</span>
                  <span class="ghs-record-sub">Largest: ${fmtCompact(summary.largestCommitLines)} lines</span>
                </div>
              </div>
              <div class="ghs-visibility-block">
                <div class="ghs-split-row-head">
                  <span>Public vs Private Commits</span>
                  <span>${publicShare}% Public (${fmtNum(summary.publicCommits)}) · ${privateShare}% Private (${fmtNum(summary.privateCommits)})</span>
                </div>
                <div class="ghs-stacked-bar">
                  <div class="ghs-stacked-seg" style="width:${publicShare}%;background:#0ea5e9"></div>
                  <div class="ghs-stacked-seg" style="width:${privateShare}%;background:#8b5cf6"></div>
                </div>
              </div>
            </section>
          </div>

          <footer class="ghs-footer">
            <span>Accounts: ${accounts.map((a) => `@${escapeHtml(a.username)}`).join(' + ')}</span>
            <span>Updated ${fmtDateNice(data.meta.referenceDate)} · ${data.meta.options?.includeMerges ? 'Merges included' : 'Non-merge commits'}</span>
          </footer>
        </div>
        <div class="ghs-tooltip" role="tooltip" aria-hidden="true"></div>
      </div>
    `;

    this._bindEvents();
  }

  _bindEvents() {
    const root = this.shadowRoot;

    root.querySelectorAll('[data-scope]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this._scope = btn.dataset.scope;
        if (this._scope !== 'all' && this._heatmapMode === 'account') {
          this._heatmapMode = 'commits';
        }
        this._render();
      });
    });

    root.querySelectorAll('[data-period]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this._period = btn.dataset.period;
        this._render();
      });
    });

    root.querySelectorAll('[data-hm-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this._heatmapMode = btn.dataset.hmMode;
        this._render();
      });
    });

    root.querySelectorAll('[data-m-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this._monthlyMode = btn.dataset.mMode;
        this._render();
      });
    });

    const themeBtn = root.querySelector('[data-action="toggle-theme"]');
    if (themeBtn) {
      themeBtn.addEventListener('click', () => {
        const current = this.getAttribute('data-resolved-theme');
        this._themePref = current === 'dark' ? 'light' : 'dark';
        this._applyTheme();
        this._render();
      });
    }

    // Heatmap interactive tooltip (mouse + keyboard focus)
    const wrap = root.querySelector('.ghs-heatmap-wrap');
    const layer = root.querySelector('.ghs-root');
    const tooltip = root.querySelector('.ghs-tooltip');
    if (wrap && layer && tooltip) {
      const showTip = (cell) => {
        const dateKey = cell.dataset.date;
        if (!dateKey) return;
        const v = this._getDayValues(dateKey);

        let accHtml = '';
        if (this._scope === 'all' && v.commits > 0) {
          const rows = this._data.accounts
            .map((a) => {
              const t = v.by?.[a.id];
              if (!t || t[0] === 0) return '';
              return `
                <div class="ghs-tip-acc-row">
                  <span class="ghs-tip-acc-name"><span class="ghs-dot" style="background:${escapeHtml(a.color)}"></span>${escapeHtml(a.label)}</span>
                  <span>${fmtNum(t[0])} · +${fmtCompact(t[1])}/-${fmtCompact(t[2])}</span>
                </div>
              `;
            })
            .filter(Boolean)
            .join('');
          if (rows) accHtml = `<div class="ghs-tip-accounts">${rows}</div>`;
        }

        tooltip.innerHTML = `
          <div class="ghs-tip-date">${escapeHtml(fmtDateWithWeekday(dateKey))}</div>
          <div class="ghs-tip-total">
            <strong>${v.commits ? `${fmtNum(v.commits)} commit${v.commits === 1 ? '' : 's'}` : 'No commits'}</strong>
            ${v.commits ? `<span><span class="ghs-add">+${fmtCompact(v.additions)}</span> / <span class="ghs-del">-${fmtCompact(v.deletions)}</span></span>` : ''}
          </div>
          ${v.files ? `<div style="opacity:0.75;font-size:0.72rem">${fmtNum(v.files)} file${v.files === 1 ? '' : 's'} touched</div>` : ''}
          ${accHtml}
        `;

        const wrapRect = wrap.getBoundingClientRect();
        const layerRect = layer.getBoundingClientRect();
        const cellRect = cell.getBoundingClientRect();
        tooltip.classList.add('is-visible');
        tooltip.setAttribute('aria-hidden', 'false');

        const tipW = tooltip.offsetWidth || 200;
        const tipH = tooltip.offsetHeight || 72;
        let left = cellRect.left - layerRect.left + cellRect.width / 2 - tipW / 2;
        left = Math.max(4, Math.min(left, layerRect.width - tipW - 4));

        const wrapTop = wrapRect.top - layerRect.top;
        let top = cellRect.top - layerRect.top - tipH - 10;
        if (top < wrapTop) {
          top = cellRect.bottom - layerRect.top + 10;
        }

        tooltip.style.left = `${Math.round(left)}px`;
        tooltip.style.top = `${Math.round(top)}px`;
      };

      const hideTip = () => {
        tooltip.classList.remove('is-visible');
        tooltip.setAttribute('aria-hidden', 'true');
      };

      wrap.addEventListener('mouseover', (e) => {
        const cell = e.target.closest?.('.ghs-cell[data-date]');
        if (cell) showTip(cell);
      });
      wrap.addEventListener('focusin', (e) => {
        const cell = e.target.closest?.('.ghs-cell[data-date]');
        if (cell) showTip(cell);
      });
      wrap.addEventListener('mouseleave', hideTip);
      wrap.addEventListener('focusout', (e) => {
        if (!wrap.contains(e.relatedTarget)) hideTip();
      });
    }
  }
}

if (!customElements.get('github-yearly-stats')) {
  customElements.define('github-yearly-stats', GithubYearlyStatsElement);
}
