/**
 * Calendar dates (`preferred_date`, `scheduled_date`) are `YYYY-MM-DD` strings. They are shown by
 * reformatting the string, never by passing it through `Date`, so what a viewer sees never shifts
 * with their time zone. The studio is in Melbourne, so Melbourne decides what "today" is.
 */

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const parts = (iso: string): [number, number, number] => {
  const [y, m, d] = iso.split("-").map(Number);
  return [y, m, d || 1];
};
const pad2 = (n: number) => String(n).padStart(2, "0");
const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/** Today's calendar date in Melbourne, `YYYY-MM-DD`, wherever the viewer is. */
export function melbourneToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Melbourne", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

/** The Melbourne calendar date of an instant (an ISO 8601 timestamp), `YYYY-MM-DD`. */
export function melbourneDate(instant: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Melbourne", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(instant));
}

/** An instant as a Melbourne date and time: `"2026-12-10T14:30:00Z"` → `"11 Dec 2026, 1:30 am"`. */
export function melbourneDateTime(instant: string): string {
  const clock = new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Melbourne", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(instant));
  const [, hh = "0", minute = "00"] = /(\d{1,2})\D+(\d{2})/.exec(clock) ?? [];
  const hour = Number(hh) % 24;
  return `${calendarLabel(melbourneDate(instant))}, ${hour % 12 || 12}:${minute} ${hour < 12 ? "am" : "pm"}`;
}

/** An instant in the viewer's own time zone, in the same form: `"11 Dec 2026, 1:30 am"`. */
export function localDateTime(instant: string): string {
  const d = new Date(instant);
  const hour = d.getHours();
  const day = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  return `${calendarLabel(day)}, ${hour % 12 || 12}:${pad2(d.getMinutes())} ${hour < 12 ? "am" : "pm"}`;
}

/** `"2027-06-14"` → `"14 Jun 2027"`. */
export function calendarLabel(iso: string): string {
  const [y, m, d] = parts(iso);
  return `${d} ${MONTHS[m - 1].slice(0, 3)} ${y}`;
}

/** `"2027-06-14"` → `"14/6/2027"`, the form `parseTypedDate` reads. */
export function typedDate(iso: string): string {
  const [y, m, d] = parts(iso);
  return `${d}/${m}/${y}`;
}

/** Day of the week, 0 = Sunday (Sakamoto's method: integer arithmetic only). */
function weekday(y: number, m: number, d: number): number {
  const t = [0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4];
  const yy = m < 3 ? y - 1 : y;
  return (yy + Math.floor(yy / 4) - Math.floor(yy / 100) + Math.floor(yy / 400) + t[m - 1] + d) % 7;
}

/** `"2027-06-14"` → `"Monday 14 June 2027"`. */
export function longDateLabel(iso: string): string {
  const [y, m, d] = parts(iso);
  return `${WEEKDAYS[weekday(y, m, d)]} ${d} ${MONTHS[m - 1]} ${y}`;
}

/** `"2027-06"` → `"June 2027"`. */
export function monthLabel(ym: string): string {
  const [y, m] = parts(ym);
  return `${MONTHS[m - 1]} ${y}`;
}

/** A Monday-first month grid: blank cells before the 1st, and the number of days. */
export function monthGrid(ym: string): { lead: number; days: number } {
  const [y, m] = parts(ym);
  const days = m === 2 ? (isLeap(y) ? 29 : 28) : [4, 6, 9, 11].includes(m) ? 30 : 31;
  return { lead: (weekday(y, m, 1) + 6) % 7, days };
}

/** `"2026-12"` plus 1 → `"2027-01"`. */
export function addMonths(ym: string, n: number): string {
  const [y, m] = parts(ym);
  const index = y * 12 + (m - 1) + n;
  return `${Math.floor(index / 12)}-${pad2((index % 12) + 1)}`;
}

/** Days from one calendar date to another (`"2027-06-13"` to `"2027-06-14"` is 1), by integer arithmetic. */
export function daysBetween(fromIso: string, toIso: string): number {
  // Days since 1 March of year 0 (proleptic Gregorian), so leap days fall at the end of a year.
  const serial = (iso: string) => {
    const [y, m, d] = parts(iso);
    const yy = m < 3 ? y - 1 : y;
    const mm = m < 3 ? m + 9 : m - 3;
    return 365 * yy + Math.floor(yy / 4) - Math.floor(yy / 100) + Math.floor(yy / 400) + Math.floor((153 * mm + 2) / 5) + d - 1;
  };
  return serial(toIso) - serial(fromIso);
}

/** A typed day/month/year date (`"14/6/2027"`, also with `-`, `.` or spaces) → `"2027-06-14"`, or null if there is no such day. */
export function parseTypedDate(text: string): string | null {
  const m = /^(\d{1,2})[/.\-\s]+(\d{1,2})[/.\-\s]+(\d{4})$/.exec(text.trim());
  if (!m) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const days = mo === 2 ? (isLeap(y) ? 29 : 28) : [4, 6, 9, 11].includes(mo) ? 30 : 31;
  return mo >= 1 && mo <= 12 && d >= 1 && d <= days ? `${y}-${pad2(mo)}-${pad2(d)}` : null;
}
