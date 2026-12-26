const WORD_MS = 35;

export interface Typist {
  write: (part: string) => void;
  /** Resolves once the whole text is showing. `whole` replaces any words that differ from it. */
  finish: (whole: string) => Promise<void>;
  stop: () => void;
}

/** Shows text a word at a time as it arrives. `show` gets everything visible so far. */
export function createTypist(show: (text: string) => void, instant: () => boolean): Typist {
  let text = "", shown = 0;
  let timer: ReturnType<typeof setInterval> | null = null;
  let finished: (() => void) | null = null;
  const stop = () => { if (timer) clearInterval(timer); timer = null; };
  const step = () => {
    const word = instant() ? null : /^\s*\S+/.exec(text.slice(shown));
    shown = word ? shown + word[0].length : text.length;
    show(text.slice(0, shown));
    if (shown === text.length) { stop(); finished?.(); }
  };
  const start = () => { timer ??= setInterval(step, WORD_MS); };
  return {
    write(part) { text += part; start(); },
    finish(whole) {
      if (!whole.startsWith(text.slice(0, shown))) shown = 0;
      text = whole;
      return new Promise((resolve) => { finished = resolve; start(); });
    },
    stop,
  };
}
