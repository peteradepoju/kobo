// Days are plain local calendar days ("YYYY-MM-DD") and times are "HH:MM", so an expense
// recorded on Friday stays on Friday whatever time zone the phone travels to. Months are
// "YYYY-MM". Nothing is stored as a UTC instant, which is what made month totals drift in
// the old version.

export const pad = (n: number) => String(n).padStart(2, "0");
export const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => ymd(new Date());
export const nowTime = () => { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export function parseYmd(s: string): Date { const [y, m, d] = s.split("-").map(Number); return new Date(y, (m || 1) - 1, d || 1); }
export function addDays(s: string, n: number): string { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); }
/**
 * `keepDay` is the day of the month the series is really anchored to. Without it, a date
 * that had to be shortened (31 January → 28 February) would drag the whole series onto the
 * 28th; with it, the next month goes back to the 31st.
 */
export function addMonths(s: string, n: number, keepDay?: number): string {
  const d = parseYmd(s);
  const day = keepDay ?? d.getDate();
  const t = new Date(d.getFullYear(), d.getMonth() + n, 1);
  const last = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate();
  t.setDate(Math.min(day, last));
  return ymd(t);
}
export const diffDays = (a: string, b: string) => Math.round((parseYmd(a).getTime() - parseYmd(b).getTime()) / 86400000);
export const dayOfWeek = (s: string) => parseYmd(s).getDay();

export const monthOf = (day: string) => day.slice(0, 7);
export const thisMonth = () => monthOf(today());
export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(y, m - 1 + by, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}
export function daysInMonth(month: string): number {
  const [y, m] = month.split("-").map(Number);
  return new Date(y, m, 0).getDate();
}
export const monthStart = (month: string) => `${month}-01`;
export const monthEnd = (month: string) => `${month}-${pad(daysInMonth(month))}`;

const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DAY_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export { DAY_SHORT, DAY_LONG, MONTH_SHORT, MONTH_LONG };

export function monthLabel(month: string, short = false): string {
  const [y, m] = month.split("-").map(Number);
  const name = (short ? MONTH_SHORT : MONTH_LONG)[(m || 1) - 1] ?? month;
  return short ? `${name} ${String(y).slice(2)}` : `${name} ${y}`;
}

/** "Today", "Yesterday", "Friday", or "Fri 5 Dec" (with the year when it isn't this one). */
export function niceDay(s: string, ref = today()): string {
  if (!s) return "";
  const d = diffDays(s, ref);
  if (d === 0) return "Today";
  if (d === 1) return "Tomorrow";
  if (d === -1) return "Yesterday";
  const dt = parseYmd(s);
  if (d > 1 && d < 7) return DAY_LONG[dt.getDay()];
  const sameYear = s.slice(0, 4) === ref.slice(0, 4);
  return `${DAY_SHORT[dt.getDay()]} ${dt.getDate()} ${MONTH_SHORT[dt.getMonth()]}${sameYear ? "" : " " + dt.getFullYear()}`;
}
/** "5 Dec 2026", for dates where the weekday adds nothing (a loan's start, a due date). */
export function plainDay(s: string): string {
  if (!s) return "";
  const d = parseYmd(s);
  return `${d.getDate()} ${MONTH_SHORT[d.getMonth()]} ${d.getFullYear()}`;
}
export function niceTime(t: string | null): string {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  const ap = h < 12 ? "am" : "pm";
  const hh = h % 12 || 12;
  return m ? `${hh}:${pad(m)}${ap}` : `${hh}${ap}`;
}
/** The moment something is due, in the device's time zone. No time counts as 09:00. */
export function moment(day: string, time: string | null = null): Date {
  const d = parseYmd(day);
  const [h, m] = (time ?? "09:00").split(":").map(Number);
  d.setHours(h || 0, m || 0, 0, 0);
  return d;
}
/** A value for <input type="datetime-local">. */
export const localInput = (d = new Date()) => `${ymd(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
