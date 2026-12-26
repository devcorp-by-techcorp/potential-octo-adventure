/** The pre-shoot questionnaire, and the message its answers become. */
export const INTAKE_STEPS = [
  { title: "Your details", fields: [ { key: "names", label: "Names", type: "text", ph: "Both partners" }, { key: "email", label: "Best email", type: "text", ph: "you@email.com" } ] },
  { title: "The day", fields: [ { key: "date", label: "Wedding date", type: "text", ph: "Date" }, { key: "venue", label: "Venue", type: "text", ph: "Where" }, { key: "guests", label: "Approx. guest count", type: "text", ph: "e.g. 120" } ] },
  { title: "Moments that matter", fields: [ { key: "moments", label: "Select the moments you want prioritised", type: "chips", options: ["Getting ready", "First look", "Ceremony", "Family formals", "Reception", "Send-off"] } ] },
  { title: "Anything else", fields: [ { key: "notes", label: "Must-have shots or notes for the photographer", type: "area", ph: "Tell us what matters most…" } ] },
] as const;

/** Together these keep the message within the backend's 2000 characters. */
export const FIELD_LIMIT = 150;
export const NOTES_LIMIT = 900;

/** The answers as one message to the studio; a question left empty is left out. */
export function intakeMessage(answers: Record<string, string | Record<string, boolean>>): string {
  const lines: string[] = [];
  for (const { fields } of INTAKE_STEPS) {
    for (const f of fields) {
      const a = answers[f.key];
      const text = typeof a === "string" ? a.trim() : Object.keys(a ?? {}).filter((k) => a[k]).join(", ");
      if (text) lines.push(`${f.label}: ${text}`);
    }
  }
  return ["Pre-shoot questionnaire", ...lines].join("\n");
}
