/** "今天 08:41", "昨天 21:03", "11-28 08:30", or with the year when it differs. */
export function formatTimestamp(ms: number): string {
  const date = new Date(ms), now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(now) - day(date)) / 86400000);
  if (days === 0) return `今天 ${time}`;
  if (days === 1) return `昨天 ${time}`;
  const md = `${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return date.getFullYear() === now.getFullYear() ? `${md} ${time}` : `${date.getFullYear()}-${md} ${time}`;
}
