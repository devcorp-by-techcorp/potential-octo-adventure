import { useEffect, useRef, useState } from "react";
import { ArrowUp, ArrowUpRight, Sparkles, X } from "lucide-react";
import { streamApi } from "@/lib/api";
import { dayGreeting } from "@/lib/greeting";
import { createTypist } from "@/lib/typeOut";
import { kidsEmail, studioEmail } from "@/data/studio";

// Two separate assistants share this panel. The server holds each one's instructions.
const assistants = {
  studio: {
    welcome: "I’m Luma, the studio’s booking assistant. I can help you explore collections and prepare an enquiry. What are you planning?",
    role: "Your studio guide",
    placeholder: "Ask about your session…",
    enquire: "Review and send an enquiry",
    email: studioEmail,
    note: "",
  },
  kids: {
    welcome: "I’m Luma, the Illuminate Kids assistant. Ask me anything about photo days, registration or consent.",
    role: "Illuminate Kids assistant",
    placeholder: "Type a message",
    enquire: "Send an enquiry",
    email: kidsEmail,
    note: "Please don’t include children’s names. ",
  },
};

export default function LumaChat({
  open,
  onClose,
  onBook,
  session,
  setSession,
  surface = "studio",
}) {
  const assistant = assistants[surface];
  const welcomeMessage = { role: "assistant", content: `${dayGreeting()}. ${assistant.welcome}` };
  const [messages, setMessages] = useState([welcomeMessage]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  // The part of a reply that is showing while the rest arrives.
  const [typing, setTyping] = useState("");
  const [error, setError] = useState("");
  const inputRef = useRef(null);
  const messagesRef = useRef(null);
  const typist = useRef(null);
  useEffect(() => () => typist.current?.stop(), []);
  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);
  useEffect(() => {
    if (open && messagesRef.current)
      messagesRef.current.scrollTop = messagesRef.current.scrollHeight;
  }, [messages, typing, busy, open]);
  async function send(event) {
    event.preventDefault();
    const content = input.trim();
    if (!content || busy) return;
    setBusy(true);
    setError("");
    setMessages((previous) => [...previous, { role: "user", content }]);
    setInput("");
    typist.current = createTypist(setTyping);
    try {
      const result = await streamApi(
        "/luma/chat",
        { message: content, session_id: session?.session_id || null, surface },
        typist.current.write,
      );
      if (typeof result?.reply !== "string" || !result.reply.trim()) {
        throw new Error("Luma returned an empty response. Please retry your message.");
      }
      setSession(result);
      await typist.current.finish(result.reply);
      setMessages((previous) => [
        ...previous,
        { role: "assistant", content: result.reply },
      ]);
    } catch (err) {
      // Restore the unsent message in the input. Never imply it was delivered.
      setInput(content);
      setError(err.message);
      if (err.status === 404) {
        setSession(null);
        setMessages([{
          role: "assistant",
          content: "Your previous conversation has expired. Send your message again to start a new enquiry.",
        }]);
      } else {
        setMessages((previous) => previous.slice(0, -1));
      }
    } finally {
      typist.current.stop();
      setTyping("");
      setBusy(false);
    }
  }
  return (
    <section
      className="luma-panel"
      hidden={!open}
      aria-label="Chat with Luma"
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
    >
      <header>
        <div>
          <Sparkles size={18} />
          <strong>Luma</strong>
          <span>{assistant.role}</span>
        </div>
        <button
          className="icon-button"
          aria-label="Close Luma chat"
          onClick={onClose}
        >
          <X size={18} />
        </button>
      </header>
      <div
        ref={messagesRef}
        className="chat-messages"
        role="log"
        aria-live="polite"
        aria-relevant="additions"
      >
        {messages.map((message, index) => (
          <p key={index} className={`chat-message ${message.role}`}>
            {message.content}
          </p>
        ))}
        {/* Read out once, when it is whole and joins the messages above. */}
        {typing && (
          <p className="chat-message assistant" aria-hidden="true">
            {typing}
          </p>
        )}
        {busy && !typing && (
          <p className="chat-thinking" role="status">
            Luma is thinking…
          </p>
        )}
      </div>
      {error && (
        <p className="chat-error" role="alert">
          {error} <a href={`mailto:${assistant.email}`}>Email the studio</a>
        </p>
      )}
      <button
        className="chat-book"
        onClick={() => {
          if (session?.booking_state === "awaiting_studio_confirmation") {
            // Completed conversations must not carry into new enquiries.
            setSession(null);
            setMessages([welcomeMessage]);
            setError("");
            onBook({});
          } else {
            onBook(session?.draft || {});
          }
        }}
      >
        {session?.booking_state === "awaiting_studio_confirmation"
          ? "Start another enquiry"
          : assistant.enquire}{" "}
        <ArrowUpRight size={14} aria-hidden="true" />
      </button>
      <form className="chat-input" onSubmit={send}>
        <label className="sr-only" htmlFor="luma-message">
          Your message to Luma
        </label>
        <input
          ref={inputRef}
          id="luma-message"
          placeholder={assistant.placeholder}
          maxLength={2000}
          value={input}
          onChange={(event) => setInput(event.target.value)}
          disabled={busy}
        />
        <button aria-label="Send message" disabled={busy || !input.trim()}>
          <ArrowUp size={18} />
        </button>
      </form>
      <p className="chat-disclosure">
        {assistant.note}The studio confirms all dates and bookings.
        Messages are stored to support your enquiry.
      </p>
    </section>
  );
}
