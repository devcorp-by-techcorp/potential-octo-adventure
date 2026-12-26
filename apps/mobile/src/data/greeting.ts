/** Good morning, afternoon or evening, by the clock on the person's own device. */
export function dayGreeting(now: Date = new Date()): string {
  const hour = now.getHours();
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}

/**
 * First names from the name on an account, which may belong to more than one person:
 * "Ana & Ben Costa" gives "Ana and Ben". Empty when there is no name to use.
 */
export function firstNames(name: string | null | undefined): string {
  const firsts = (name ?? "").split(/\s*(?:&|\+|,|\band\b)\s*/i).map((part) => part.trim().split(/\s+/)[0]).filter((n) => n && !n.includes("@"));
  return firsts.length < 2 ? firsts[0] ?? "" : `${firsts.slice(0, -1).join(", ")} and ${firsts[firsts.length - 1]}`;
}
