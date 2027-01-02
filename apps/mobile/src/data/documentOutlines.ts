/**
 * What a document covers, from the studio's original design. An outline for staff only, never the
 * wording a client receives: that wording is not in the app yet. Documents the design had no
 * matching outline for return null.
 */
export type OutlineSection = [heading: string, body: string];

const IMAGES: OutlineSection = ["Images", "The studio delivers a private gallery of selected images from the session. Selection is the photographer's professional judgement."];

const AGREEMENT: OutlineSection[] = [
  ["Coverage", "Continuous coverage on the agreed date, with a second photographer where the collection includes one. Times, locations and the run sheet are confirmed in the package schedule and the pre-shoot brief."],
  ["Deliverables", "A private online gallery of selected images, with fine-art print and album ordering through the client portal."],
  ["Retainer and cancellation", "How the date is secured, when the balance falls due, and what happens if the session is postponed or cancelled."],
  IMAGES,
  ["Signatures", "Signed by the client and countersigned for the studio."],
];
const PACKAGE_SCHEDULE: OutlineSection[] = [
  ["Inclusions", "The collection's stated hours, photographer count, gallery term and print credit, itemised with any add-ons chosen at booking."],
  ["Add-ons", "Additional hours, a second photographer, an engagement session, album upgrades and travel outside metropolitan Melbourne."],
  ["Payment", "The retainer, the balance and when each is due."],
];
const GUIDE: OutlineSection[] = [
  ["Before the session", "What to wear, where to meet, parking and access, and how long to allow."],
  ["On the day", "How the session runs, the order of the frames, and who to contact if anything changes."],
  IMAGES,
];

export function documentOutline(title: string, type: string): OutlineSection[] | null {
  if (type === "Contract") return AGREEMENT;
  if (type === "Guide") return GUIDE;
  if (type === "Schedule" && title.startsWith("Package Schedule")) return PACKAGE_SCHEDULE;
  return null;
}
