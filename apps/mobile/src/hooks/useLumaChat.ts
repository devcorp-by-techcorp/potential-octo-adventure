/**
 * One conversation with Luma. The words typed go back in the box when a message fails, so nothing
 * on screen suggests that it was delivered. Unmounting ends the conversation: a late reply is dropped.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { AccessibilityInfo } from "react-native";
import { apiBase } from "~/api/config";
import { createTypist } from "./typeOut";
import type { Typist } from "./typeOut";
import { askLuma, lumaErrorMessage, lumaExpired } from "~/api/luma";
import type { LumaDraft, LumaSurface } from "~/api/luma";

export interface LumaMessage { who: "you" | "luma"; text: string }

export interface LumaChat {
  /** Everything said after the greeting, which the screen shows itself. */
  messages: LumaMessage[];
  /** The part of a reply that is showing while the rest arrives. */
  typing: string;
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
  const [messages, setMessages] = useState<LumaMessage[]>([]);
  const [typing, setTyping] = useState("");
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<LumaDraft>({});
  const sessionId = useRef<string | null>(null);
  // Set at once, so a double tap sends once.
  const sending = useRef(false);
  const alive = useRef(true);
  const running = useRef<{ typist: Typist; request: AbortController } | null>(null);
  const reduceMotion = useRef(false);
  useEffect(() => {
    alive.current = true;
    AccessibilityInfo.isReduceMotionEnabled().then((on) => { reduceMotion.current = on; }).catch(() => {});
    return () => {
      alive.current = false;
      running.current?.typist.stop();
      running.current?.request.abort();
    };
  }, []);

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
    // A hidden browser tab slows its timers right down, so it gets the rest at once.
    const typist = createTypist(setTyping, () => reduceMotion.current || (typeof document !== "undefined" && document.hidden));
    const request = new AbortController();
    running.current = { typist, request };
    try {
      const answer = await askLuma({
        base: apiBase(), surface, message: text, sessionId: sessionId.current,
        onText: (part) => { if (alive.current) typist.write(part); }, signal: request.signal,
      });
      if (!alive.current) return;
      sessionId.current = answer.session_id;
      setDraft(answer.draft);
      await typist.finish(answer.reply);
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
      typist.stop();
      if (alive.current) { setTyping(""); setBusy(false); }
    }
  }, [answerLocally, input, surface]);

  return { messages, typing, input, setInput, busy, error, draft, send };
}
