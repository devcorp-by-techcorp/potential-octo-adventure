/**
 * A photo day's running order. Times are Melbourne clock times held as `HH:MM` strings and read as
 * minutes after midnight, so what a viewer sees never shifts with their time zone.
 */
export interface PhotoSlot { time: string; minutes: number }
interface Scheduled { id: string; name: string; photo_slot: PhotoSlot | null }

const DAY = 24 * 60;
const minutesOf = (time: string) => { const [h, m] = time.split(":").map(Number); return h * 60 + m; };
const clock = (n: number) => `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
const start = (s: PhotoSlot) => minutesOf(s.time);
const end = (s: PhotoSlot) => start(s) + s.minutes;

/** `"13:05"` → `"1:05 pm"`. */
export function timeLabel(time: string): string {
  const [h, m] = time.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h % 24 < 12 ? "am" : "pm"}`;
}
/** `"9:00 am to 9:20 am"`. */
export const slotLabel = (s: PhotoSlot) => `${timeLabel(s.time)} to ${timeLabel(clock(end(s) % DAY))}`;

/** A typed time (`"9:30"`, `"9.30am"`, `"1:15 pm"`, `"13:15"`) → `"HH:MM"`, or null. Hours 1 to 6 without am or pm are afternoon. */
export function parseTypedTime(text: string): string | null {
  const m = /^(\d{1,2})(?:[:.](\d{2}))?\s*([ap])?\.?(?:m\.?)?$/i.exec(text.trim());
  if (!m) return null;
  const typed = Number(m[1]), minute = Number(m[2] ?? 0), half = m[3]?.toLowerCase();
  if (minute > 59 || typed > 23 || (half && (typed < 1 || typed > 12))) return null;
  const hour = half ? (typed % 12) + (half === "p" ? 12 : 0) : typed >= 1 && typed <= 6 && m[1].length === 1 ? typed + 12 : typed;
  return clock(hour * 60 + minute);
}

export const endsSameDay = (s: PhotoSlot) => end(s) <= DAY;

/** The groups with a time, earliest first. `clash` names the earlier group still being photographed. */
export function runningOrder<T extends Scheduled>(groups: T[]): { group: T; slot: PhotoSlot; clash: string | null }[] {
  const timed = groups.flatMap((group) => (group.photo_slot ? [{ group, slot: group.photo_slot }] : []))
    .sort((a, b) => start(a.slot) - start(b.slot) || a.group.name.localeCompare(b.group.name));
  let latest: (typeof timed)[number] | null = null;
  return timed.map((item) => {
    const clash = latest && end(latest.slot) > start(item.slot) ? latest.group.name : null;
    if (!latest || end(item.slot) > end(latest.slot)) latest = item;
    return { ...item, clash };
  });
}

/** What to offer for the next group: straight after the last one, for as long. Null when nothing is timed yet. */
export function nextSlot(groups: Scheduled[]): PhotoSlot | null {
  const last = runningOrder(groups).map((r) => r.slot).sort((a, b) => end(a) - end(b)).pop();
  return last && end(last) + last.minutes <= DAY ? { time: clock(end(last)), minutes: last.minutes } : null;
}
