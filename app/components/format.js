const UTC_DATE = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
const UTC_TIME = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: 'UTC',
});
const UTC_SHORT = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: 'UTC',
});

export function formatUtc(ms) {
  if (!Number.isFinite(ms)) return '—';
  return `${UTC_DATE.format(new Date(ms))} · ${UTC_TIME.format(new Date(ms))} UTC`;
}

export function formatUtcShort(ms) {
  if (!Number.isFinite(ms)) return '—';
  return `${UTC_SHORT.format(new Date(ms))} UTC`;
}

export function formatUtcTime(ms) {
  if (!Number.isFinite(ms)) return '—';
  return `${UTC_TIME.format(new Date(ms))} UTC`;
}

export function formatMoneyCompact(value) {
  if (!Number.isFinite(value)) return '—';
  const sign = value < 0 ? '−' : '';
  const absolute = Math.abs(value);
  if (absolute >= 1_000_000_000) return `${sign}$${(absolute / 1_000_000_000).toFixed(2)}bn`;
  if (absolute >= 1_000_000) return `${sign}$${(absolute / 1_000_000).toFixed(1)}m`;
  if (absolute >= 1_000) return `${sign}$${Math.round(absolute / 1_000)}k`;
  return `${sign}$${Math.round(absolute)}`;
}

export function formatSignedMoney(value) {
  if (!Number.isFinite(value)) return '—';
  if (value === 0) return '$0';
  return `${value > 0 ? '+' : '−'}${formatMoneyCompact(Math.abs(value))}`;
}

export function formatPrice(value) {
  if (!Number.isFinite(value)) return '—';
  return `$${value.toFixed(2)}`;
}

export function formatNumber(value) {
  return Number.isFinite(value) ? new Intl.NumberFormat('en-US').format(Math.round(value)) : '—';
}

export function formatEnergy(gj) {
  if (!Number.isFinite(gj)) return '—';
  return `${(gj / 1_000_000).toFixed(2)}m GJ`;
}

export function formatDuration(ms) {
  if (!Number.isFinite(ms)) return '—';
  if (ms <= 0) return 'now';
  const hours = Math.round(ms / 3_600_000);
  if (hours < 1) return `${Math.max(1, Math.round(ms / 60_000))}m`;
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  const remaining = hours % 24;
  return remaining ? `${days}d ${remaining}h` : `${days}d`;
}

export function formatAge(ms) {
  if (!Number.isFinite(ms)) return '—';
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 2) return 'just now';
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  return `${Math.floor(minutes / 60)}h ago`;
}

export function formatCoordinates([lon, lat]) {
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return '—';
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(2)}°${ns}, ${Math.abs(lon).toFixed(2)}°${ew}`;
}

export function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}
