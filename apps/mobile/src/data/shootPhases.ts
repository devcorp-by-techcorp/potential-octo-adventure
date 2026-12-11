/**
 * The Shoot Tracker's phase ladder, driven by booking state (the spec's "Shoot-phase ladder
 * mapping"). A booking's phase is never set on its own: it follows the booking's stage, and moving a
 * booking along the ladder is a stage change (`PATCH /api/studio/bookings/{id}` with `state`).
 *
 * Trimmed in step 2 (Task 8): the seeded ladder's "Agreement Sent", "Deposit Pending" and "Archived"
 * phases (no booking state holds them; e-signature and finance in step 4, an archive policy later),
 * and setting a phase independently of the booking's stage.
 *
 * The descriptions are copied from the seeded `PHASES` in `seed.ts` for the same labels, which the
 * client portal still reads until step 3 (e2e/query.js checks they stay the same).
 */
import type { BookingState } from "~/query/keys";

export interface LadderPhase {
  key: string;
  label: string;
  description: string;
  /** The booking states shown at this phase. */
  states: BookingState[];
}

export const LADDER: LadderPhase[] = [
  { key: "inquiry_received", label: "Inquiry Received", description: "We've received your enquiry and are reviewing dates.", states: ["planning"] },
  { key: "date_confirmed", label: "Date Confirmed", description: "You're booked. Pre-shoot consultation scheduled.", states: ["confirmed", "preparation"] },
  { key: "shoot_day", label: "Shoot Day", description: "The day of. We can't wait.", states: ["shoot"] },
  { key: "curating", label: "Curating Your Gallery", description: "Carefully selecting your images. Allow 4–6 weeks.", states: ["gallery_preparation"] },
  { key: "gallery_delivered", label: "Gallery Delivered", description: "Your private gallery is live. Select your favourites.", states: ["delivered"] },
];

export type Phase = { index: number; label: string } | { index: null; label: "Cancelled" };

/** Where a booking sits: its rung on the ladder, or apart from it when cancelled. */
export function phaseFor(state: BookingState): Phase {
  if (state === "cancelled") return { index: null, label: "Cancelled" };
  const index = LADDER.findIndex((p) => p.states.includes(state));
  if (state === "preparation") return { index, label: "Date Confirmed (pre-shoot consultation)" };
  return { index, label: LADDER[index].label };
}

/**
 * The studio's one action on the tracker for each state: the spec's "Studio action on the tracker"
 * column, word for word. The move goes to `NEXT_STATE` (bookings.ts). Delivered has none, and the
 * tracker never offers "Cancel booking" (that stays on the booking detail).
 */
export const TRACKER_ACTIONS: Partial<Record<BookingState, string>> = {
  planning: "Confirm booking",
  confirmed: "Move to preparation",
  preparation: "Move to shoot",
  shoot: "Move to gallery preparation",
  gallery_preparation: "Mark delivered",
  cancelled: "Reopen to planning",
};
