/**
 * An Illuminate Kids enquiry is an ordinary public enquiry marked "Illuminate Kids", so it reaches
 * the same studio inbox. The organisation goes in the venue and the rest in the message, exactly as
 * the website's form does it (web/src/lib/kids-enquiry.js).
 */
import type { EnquirySubmission } from "~/api/publicEnquiry";

/** Room for the message lines and the backend's 2000-character limit. */
export const KIDS_ENQUIRY_LIMITS = { organisation: 200, children: 5, otherDates: 200, name: 120, email: 254, phone: 40, notes: 1200 } as const;

export interface KidsEnquiryForm {
  organisation: string;
  type: string;
  children: string;
  /** `YYYY-MM-DD`. */
  date: string;
  otherDates: string;
  name: string;
  email: string;
  phone: string;
  notes: string;
}

/** Built only once the person has agreed to be contacted. */
export function buildKidsSubmission(form: KidsEnquiryForm, requestId: string): EnquirySubmission {
  const lines = [
    ["Organisation", form.organisation],
    ["Type", form.type],
    ["Approx. number of children", form.children],
    ["Other dates that suit", form.otherDates],
  ].filter(([, value]) => value.trim()).map(([label, value]) => `${label}: ${value.trim()}`);
  return {
    request_id: requestId,
    name: form.name.trim(),
    email: form.email.trim(),
    phone: form.phone.trim(),
    event_type: "Illuminate Kids",
    preferred_date: form.date,
    collection: "undecided",
    venue: form.organisation.trim(),
    message: [lines.join("\n"), form.notes.trim()].filter(Boolean).join("\n\n"),
    consent: true,
  };
}
