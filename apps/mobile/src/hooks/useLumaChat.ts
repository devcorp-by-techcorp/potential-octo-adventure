/**
 * One conversation with Luma. The words typed go back in the box when a message fails, so nothing
 * on screen suggests that it was delivered. Unmounting ends the conversation: a late reply is dropped.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useSession } from "~/state/session";
import { askLuma, lumaErrorMessage, lumaExpired } from "~/api/luma";
import type { LumaDraft, LumaSurface } from "~/api/luma";

export interface LumaMessage { who: "you" | "luma"; text: string }

export interface LumaChat {
  /** Everything said after the greeting, which the screen shows itself. */
  messages: LumaMessage[];
  input: string;
  setInput: (text: string) => void;
  busy: boolean;
  error: string;
  draft: LumaDraft;
  /** Sends the given words, or what is in the box. */
  send: (text?: string) => void;
}

/** `answerLocally` is for the staff assistant, whose answers don't come from the server. */
export function useLumaChat(surface: LumaSurface, answerLocally?: (text: string) => string): LumaChat {
  const { api } = useSession();
  const [messages, setMessages] = useState<LumaMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<LumaDraft>({});
  const sessionId = useRef<string | null>(null);
  // Set at once, so a double tap sends once.
  const sending = useRef(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const send = useCallback(async (given?: string) => {
    const text = (given ?? input).trim();
    if (!text || sending.current) return;
    setInput("");
    setError("");
    if (answerLocally) {
      setMessages((m) => [...m, { who: "you", text }, { who: "luma", text: answerLocally(text) }]);
      return;
    }
    sending.current = true;
    setBusy(true);
    setMessages((m) => [...m, { who: "you", text }]);
    try {
      const answer = await askLuma(api, surface, text, sessionId.current);
      if (!alive.current) return;
      sessionId.current = answer.session_id;
      setDraft(answer.draft);
      setMessages((m) => [...m, { who: "luma", text: answer.reply }]);
    } catch (e) {
      if (!alive.current) return;
      setInput(text);
      setError(lumaErrorMessage(e));
      if (lumaExpired(e)) {
        sessionId.current = null;
        setDraft({});
        setMessages([]);
      } else {
        setMessages((m) => m.slice(0, -1));
      }
    } finally {
      sending.current = false;
      if (alive.current) setBusy(false);
    }
  }, [answerLocally, api, input, surface]);

  return { messages, input, setInput, busy, error, draft, send };
}
