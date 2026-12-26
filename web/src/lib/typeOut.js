const WORD_MS = 35;

/** Shows text a word at a time as it arrives. `show` gets everything visible so far. */
export function createTypist(show) {
  const instant = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let text = "";
  let shown = 0;
  let timer = null;
  let finished = null;
  function stop() {
    clearInterval(timer);
    timer = null;
  }
  function step() {
    // A hidden tab slows its timers right down, so it gets the rest at once.
    const word = instant || document.hidden ? null : /^\s*\S+/.exec(text.slice(shown));
    shown = word ? shown + word[0].length : text.length;
    show(text.slice(0, shown));
    if (shown === text.length) {
      stop();
      finished?.();
    }
  }
  function start() {
    timer ??= setInterval(step, WORD_MS);
  }
  return {
    write(part) {
      text += part;
      start();
    },
    /** Resolves once the whole text is showing. `whole` replaces any words that differ from it. */
    finish(whole) {
      if (!whole.startsWith(text.slice(0, shown))) shown = 0;
      text = whole;
      return new Promise((resolve) => {
        finished = resolve;
        start();
      });
    },
    stop,
  };
}
