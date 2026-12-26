import { useEffect, useRef, useState } from "react";
import KidsEnquiryForm from "@/components/kids/KidsEnquiryForm";
import LumaChat from "@/components/landing/LumaChat";
import { consentChoices, organisationTypes, registrationSteps } from "@/data/kids";
import { kidsEmail } from "@/data/studio";
import "@/components/kids/kids-entry.css";
import "@/components/kids/kids.css";

/** Drawn, because no child's photo is used until the studio supplies images cleared for it. */
function HeroArt() {
  return (
    <svg className="kids-art" viewBox="0 0 520 400" aria-hidden="true" focusable="false">
      <g transform="rotate(-3 210 180)">
        <rect x="24" y="24" width="372" height="306" rx="26" fill="#fffdf8" stroke="#16130e" strokeWidth="3" />
        <rect x="44" y="44" width="332" height="240" rx="14" fill="#fbeccb" />
        <circle cx="318" cy="98" r="28" fill="#F2B544" />
        <path d="M44 234q80-44 166-12t166-14v62a14 14 0 0 1-14 14H58a14 14 0 0 1-14-14z" fill="#8FBF6A" />
        <g stroke="#16130e" strokeWidth="3" strokeLinejoin="round">
          <path d="M112 236v-78h150v78z" fill="#fffdf8" />
          <path d="M98 160l89-58 89 58z" fill="#3f6b27" />
          <path d="M170 236v-40a17 17 0 0 1 34 0v40z" fill="#F2B544" />
          <path d="M128 178h24v24h-24zM222 178h24v24h-24z" fill="#e6eed9" />
          <path d="M187 102V66l32 11-32 11" fill="#F2B544" />
        </g>
      </g>
      <g transform="rotate(6 400 290)">
        <rect x="306" y="196" width="186" height="188" rx="24" fill="#fffdf8" stroke="#16130e" strokeWidth="3" />
        <rect x="322" y="212" width="154" height="130" rx="12" fill="#e6eed9" />
        <circle cx="399" cy="280" r="42" fill="#F2B544" stroke="#16130e" strokeWidth="3" />
        <path d="M399 238v84M357 280h84M370 250q28 30 0 60M428 250q-28 30 0 60" fill="none" stroke="#16130e" strokeWidth="3" />
      </g>
      <circle cx="446" cy="66" r="12" fill="#8FBF6A" /><circle cx="60" cy="372" r="9" fill="#F2B544" />
    </svg>
  );
}

export default function Kids() {
  const [enquiring, setEnquiring] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [session, setSession] = useState(null);
  const chatButton = useRef(null);
  useEffect(() => {
    const title = document.title;
    document.title = "Illuminate Kids — School and club photography";
    return () => { document.title = title; };
  }, []);
  const enquire = () => {
    setChatOpen(false);
    setEnquiring(true);
  };
  const closeChat = () => {
    setChatOpen(false);
    chatButton.current?.focus();
  };
  return (
    <div className="kids-page">
      <a className="skip-link" href="#kids-content">Skip to content</a>
      <header className="kids-header">
        <a className="kids-brand" href="/kids" aria-label="Illuminate Kids home">
          <img src="/brand/lens-gold.png" alt="" width="28" height="28" />
          <span className="kids-wordmark">Illuminate Studios</span><span className="kids-tag">Kids</span>
        </a>
        <a className="kids-main-link" href="/" aria-label="Illuminate Studios main site">Main site</a>
      </header>
      <main id="kids-content">
        <section className="kids-hero">
          <div className="kids-container kids-hero-grid">
            <div className="kids-hero-copy">
              <p className="kids-kicker"><span>Illuminate Kids</span>Early learning, schools and clubs</p>
              <h1>School and club photos, <em>handled with care.</em></h1>
              <p>Illuminate Kids is the children’s photography branch of Illuminate Studios. We photograph early childhood centres, kindergartens, schools and clubs, and only children whose parent or guardian has registered them and given consent.</p>
              <div className="kids-hero-actions">
                <button className="kids-button" onClick={enquire}>Enquire for your organisation</button>
                <button ref={chatButton} className="kids-button secondary" onClick={() => setChatOpen(true)}>Chat with Luma</button>
              </div>
            </div>
            <HeroArt />
          </div>
        </section>
        <section className="kids-container kids-paths" aria-label="Organisations and parents">
          <article className="kids-card">
            <p className="kids-pill">For organisations</p>
            <h2>Book a photo day</h2>
            <p>Tell us about your centre, school or club, how many children and when suits. We’ll review your request and reply with the next step.</p>
            <button className="kids-button" onClick={enquire}>Send an enquiry</button>
          </article>
          <article className="kids-card gold">
            <p className="kids-pill">For parents and guardians</p>
            <h2>Register your child</h2>
            <p>Your organisation will let you know when registrations open and give you a linking code. Enter it to register your child and choose what you consent to.</p>
            <a className="kids-button" href="/app/kids/register">Register your child</a>
          </article>
        </section>
        <section className="kids-container kids-section" aria-labelledby="kids-who">
          <h2 className="kids-eyebrow" id="kids-who">Who we photograph</h2>
          <ul className="kids-chips">{organisationTypes.map((type) => <li key={type}>{type}</li>)}</ul>
        </section>
        <section className="kids-container kids-section" aria-labelledby="kids-how">
          <p className="kids-eyebrow">How registration works</p>
          <h2 id="kids-how">Consent comes first, before any photo is taken</h2>
          <ol className="kids-steps">{registrationSteps.map((step, index) => <li key={step.title}>
            <span aria-hidden="true">{index + 1}</span><h3>{step.title}</h3><p>{step.text}</p>
          </li>)}</ol>
        </section>
        <section className="kids-container kids-section" aria-labelledby="kids-consent">
          <div className="kids-consent">
            <div>
              <p className="kids-eyebrow">Your consent choices</p>
              <h2 id="kids-consent">You choose each one, for each child</h2>
              <p>Every option starts switched off. A child who is not registered, or whose consent is declined, is excluded from all photos.</p>
            </div>
            <ul>{consentChoices.map((choice) => <li key={choice.title}><h3>{choice.title}</h3><p>{choice.text}</p></li>)}</ul>
          </div>
        </section>
      </main>
      <footer className="kids-footer">
        <div className="kids-container">
          <div>
            <p className="kids-footer-brand"><span className="kids-wordmark">Illuminate Studios</span><span className="kids-tag">Kids</span></p>
            <p><a href={`mailto:${kidsEmail}`}>{kidsEmail}</a></p>
          </div>
          <div className="kids-footer-actions">
            <button className="kids-button" onClick={enquire}>Organisation enquiry</button>
            <a className="kids-button secondary" href="/">Illuminate Studios</a>
          </div>
        </div>
      </footer>
      <LumaChat surface="kids" open={chatOpen} onClose={closeChat} onBook={enquire} session={session} setSession={setSession} />
      {enquiring && <KidsEnquiryForm onClose={() => setEnquiring(false)} />}
    </div>
  );
}
