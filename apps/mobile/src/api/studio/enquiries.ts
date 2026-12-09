/**
 * Staff enquiries (backend/studio_enquiries.py). Task 9 needs only the summary type, for the
 * contacts detail; Task 5 adds EnquiryDetail, EnquiryPage and the list, detail and update calls.
 */
import type { TriageStatus } from "~/query/keys";

/** studio_enquiries.py `EnquirySummary`. The revision field is `studio_revision`. */
export interface EnquirySummary {
  id: string;
  reference: string;
  name: string;
  event_type: string;
  /** `YYYY-MM-DD`; shown by reformatting the string, never through `Date`. */
  preferred_date: string;
  collection: string;
  /** ISO 8601, UTC. */
  created_at: string;
  studio_status: TriageStatus;
  studio_revision: number;
}
