/**
 * An Illuminate Kids enquiry is an ordinary enquiry marked "Illuminate Kids", so it reaches the
 * same studio inbox. The organisation goes in the venue, and the rest in the message.
 */
export const KIDS_EVENT_TYPE = "Illuminate Kids";

export function kidsBooking(form, requestId) {
  const lines = [
    ["Organisation", form.organisation],
    ["Type", form.organisation_type],
    ["Approx. number of children", form.children],
    ["Other dates that suit", form.other_dates],
  ].filter(([, value]) => value.trim()).map(([label, value]) => `${label}: ${value.trim()}`);
  const notes = form.notes.trim();
  return {
    name: form.name,
    email: form.email,
    phone: form.phone,
    event_type: KIDS_EVENT_TYPE,
    preferred_date: form.preferred_date,
    collection: "undecided",
    venue: form.organisation,
    message: [lines.join("\n"), notes].filter(Boolean).join("\n\n"),
    consent: true,
    request_id: requestId,
  };
}
