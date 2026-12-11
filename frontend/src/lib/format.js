export const dateTime = (value) => (value ? new Date(value).toLocaleString([], { dateStyle: 'medium', timeStyle: 'medium' }) : '—');
export const shortTime = (value) => (value ? new Date(value).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
export const percent = (value) => (value === undefined || value === null ? '—' : `${(value * 100).toFixed(1)}%`);
export const words = (value) => (value ? value.replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase()) : '—');
export const duration = (seconds) => {
  if (seconds === undefined || seconds === null) return '—';
  const s = Math.round(seconds);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
};
/** Value of an <input type="datetime-local"> as ISO, or ''. */
export const toIso = (value) => (value ? new Date(value).toISOString() : '');
