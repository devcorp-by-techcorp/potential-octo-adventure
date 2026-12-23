// Waiting for a page to finish, instead of for a fixed time.
//   watch(pg)              call once per page, before its first navigation: tracks open requests
//   quiet(pg, { except })  resolves when the page has finished: no request is open (`except` names
//                          the ones a test holds open), nothing is sliding or fading, and the
//                          address, text and width have stayed the same for STILL_MS. Throws after
//                          `timeout`, so a page that never settles fails the check that waited.
// Use it before reading a page. To prove that something does NOT happen, wait a fixed time instead
// and say so: a page can be quiet just before a late second request.
const STEP_MS = 100, STILL_MS = 300;
const open = new WeakMap();

function watch(pg) {
  const requests = new Set(); open.set(pg, requests);
  pg.on('request', (r) => requests.add(r));
  pg.on('requestfinished', (r) => requests.delete(r));
  pg.on('requestfailed', (r) => requests.delete(r));
  return pg;
}

const look = () => ({
  busy: document.readyState !== 'complete' || !document.body.innerText.trim()
    || document.getAnimations().some((a) => a.playState === 'running' && a.effect?.getComputedTiming().endTime !== Infinity),
  seen: [location.href, document.documentElement.scrollWidth, document.body.innerText].join('\n'),
});

async function quiet(pg, { except, timeout = 15000 } = {}) {
  const requests = open.get(pg);
  if (!requests) throw new Error('quiet() needs watch(page) first');
  const end = Date.now() + timeout;
  let last = null, since = 0, waiting = [];
  for (;;) {
    waiting = [...requests].map((r) => r.url()).filter((u) => !except || !except.test(u));
    // A navigation under way destroys the page's context; look again.
    const now = await pg.evaluate(look).catch(() => null);
    if (!now || now.busy || waiting.length || now.seen !== last) { last = now && !now.busy && !waiting.length ? now.seen : null; since = Date.now(); }
    else if (Date.now() - since >= STILL_MS) return;
    if (Date.now() > end) throw new Error(`the page did not settle in ${timeout} ms; open requests: ${waiting.join(', ') || 'none'}`);
    await new Promise((r) => setTimeout(r, STEP_MS));
  }
}

module.exports = { watch, quiet };
