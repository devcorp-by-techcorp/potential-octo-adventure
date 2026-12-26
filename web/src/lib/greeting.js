// Good morning, afternoon or evening, by the visitor's own clock.
export function dayGreeting(now = new Date()) {
  const hour = now.getHours();
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}
