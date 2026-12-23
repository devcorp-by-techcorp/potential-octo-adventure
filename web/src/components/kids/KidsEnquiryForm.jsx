import { useRef, useState } from "react";
import Dialog from "@/components/landing/Dialog";
import { enquiryTypes } from "@/data/kids";
import { studioEmail } from "@/data/studio";
import { api } from "@/lib/api";
import { kidsBooking } from "@/lib/kids-enquiry";
import { studioToday } from "@/lib/studio-date";

const BLANK = {
  organisation: "", organisation_type: "", children: "", preferred_date: "",
  other_dates: "", name: "", email: "", phone: "", notes: "",
};

export default function KidsEnquiryForm({ onClose }) {
  const [form, setForm] = useState(BLANK);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState(null);
  const requestId = useRef(crypto.randomUUID());
  const field = (name) => ({
    name,
    value: form[name],
    onChange: (event) => setForm({ ...form, [name]: event.target.value }),
  });
  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      setReceipt(await api("/bookings", kidsBooking(form, requestId.current)));
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog className="kids-dialog" title={receipt ? "Enquiry sent" : "Book a photo day"} onClose={onClose} dismissible={!busy}>
      {receipt ? (
        <div className="kids-receipt" role="status">
          <p>Thanks, {form.name.trim()}. Your tentative request for {form.organisation.trim()} is with the studio for review. We’ll reply to {form.email.trim()} with the next step.</p>
          <p>Reference: {receipt.reference}. Nothing is booked or held until the studio confirms it with you.</p>
          <button className="kids-button" onClick={onClose}>Close</button>
        </div>
      ) : (
        <form onSubmit={submit} className="booking-form">
          <p className="kids-form-intro">Please don’t include children’s names. We only need a rough number for now.</p>
          <div className="form-grid">
            <label className="full-width">Organisation name
              <input required autoComplete="organization" maxLength={200} {...field("organisation")} />
            </label>
            <label>Type of organisation
              <select required aria-label="Type of organisation" {...field("organisation_type")}><option value="" disabled>Choose one</option>{enquiryTypes.map((type) => <option key={type}>{type}</option>)}</select>
            </label>
            <label>Approx. number of children <span>(optional)</span>
              <input type="number" inputMode="numeric" min={1} max={99999} step={1} {...field("children")} />
            </label>
            <label>Preferred date
              <input required type="date" min={studioToday()} {...field("preferred_date")} />
            </label>
            <label>Other dates that suit <span>(optional)</span>
              <input maxLength={200} placeholder="e.g. Term 2, Tuesdays" {...field("other_dates")} />
            </label>
            <label>Your name
              <input required autoComplete="name" maxLength={120} {...field("name")} />
            </label>
            <label>Email address
              <input required type="email" autoComplete="email" maxLength={254} {...field("email")} />
            </label>
            <label className="full-width">Phone <span>(optional)</span>
              <input type="tel" autoComplete="tel" maxLength={40} {...field("phone")} />
            </label>
            <label className="full-width">Anything else we should know? <span>(optional)</span>
              <textarea rows={3} maxLength={1200} {...field("notes")} />
            </label>
          </div>
          <label className="consent">
            <input required type="checkbox" />I agree that the studio may store these details and contact me about this enquiry.
          </label>
          <p className="form-note">Sending an enquiry does not book or hold a date.</p>
          {error && <p className="form-error" role="alert">{error} You can also email <a href={`mailto:${studioEmail}`}>{studioEmail}</a>.</p>}
          <button className="kids-button" type="submit" disabled={busy}>{busy ? "Sending your enquiry…" : "Send enquiry"}</button>
        </form>
      )}
    </Dialog>
  );
}
