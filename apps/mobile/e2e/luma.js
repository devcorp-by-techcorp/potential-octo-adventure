// The app's Luma for visitors and clients: it asks the server's studio assistant, shows only what the
// server said, never shows ready-made questions, and hands its draft to the enquiry form. The replies
// are supplied here, because the real ones come from an outside provider. The enquiry itself is really saved.
const { chromium } = require('playwright');
const { attach } = require('./serve');
const { watch, quiet } = require('./waits');
const { reset, PASSWORD } = require('./fixtures');
const backend = process.env.APP_BACKEND_URL;
const res = []; const ok = (name, cond, extra = '') => res.push(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : '  ' + extra}`);
const SESSION = '22222222-2222-4222-8222-222222222222';
const bodyText = (pg) => pg.evaluate(() => document.body.innerText);
// A time zone where it is about 2 pm now, so the visitor's greeting is known. (Etc/GMT-3 is UTC+3.)
const ahead = ((14 - new Date().getUTCHours() + 36) % 24) - 12;
const AFTERNOON = `Etc/GMT${ahead > 0 ? '-' : '+'}${Math.abs(ahead)}`;
const day = new Date(Date.now() + 60 * 864e5).toISOString().slice(0, 10);

(async () => {
  const { base, close } = await attach();
  const b = await chromium.launch();
  await reset(backend);
  for (const [sn, w, h] of [['phone', 390, 844], ['desktop', 1280, 850]]) for (const who of ['visitor', 'client']) {
    const T = (n) => `[${sn} ${who}] ${n}`;
    const ctx = await b.newContext({ viewport: { width: w, height: h }, timezoneId: AFTERNOON }); const pg = watch(await ctx.newPage()); pg.setDefaultTimeout(8000);
    const errs = []; pg.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
    try {
      const asked = []; let answer, gate = null;
      const reply = (text, draft = {}) => ({ status: 200, json: { session_id: SESSION, reply: text, draft, booking_state: 'collecting' } });
      await pg.route('**/api/luma/chat', async (r) => { asked.push(r.request().postDataJSON()); const a = answer; if (gate) await gate; await r.fulfill(a).catch(() => {}); });
      if (who === 'client') {
        await pg.goto(base + '/sign-in');
        await pg.getByText(/^client$/i).first().click();
        await pg.getByLabel('Email').fill('client@example.test'); await pg.getByLabel('Password').fill(PASSWORD);
        await pg.getByText(/^Enter .* portal$/i).click();
        await pg.waitForFunction(() => location.pathname === '/home');
      } else await pg.goto(base + '/marketing');
      await quiet(pg);
      await pg.getByLabel('Ask Luma').first().click();
      const chat = pg.getByRole('dialog').first(), box = chat.getByLabel('Your message to Luma');
      await box.waitFor();
      const names = await chat.getByRole('button').evaluateAll((l) => l.map((x) => x.getAttribute('aria-label') || x.textContent));
      ok(T('the chat has no ready-made questions, only close, enquire and send'), JSON.stringify(names.sort()) === '["Close Luma","Review and send an enquiry","Send message"]', JSON.stringify(names));
      const greeting = await chat.innerText();
      ok(T('a client is greeted by first name, a visitor by the time of day'), who === 'client' ? /Welcome back, App\. I’m Luma/.test(greeting) : /Good afternoon\. I’m Luma/.test(greeting), greeting);
      ok(T('nothing is invented about the person'), !/Eleanor|248|Whitfield/.test(greeting) && !/Eleanor|Whitfield/.test(await bodyText(pg)), greeting);
      ok(T('the chat says messages are stored, and nothing about AI'), /Messages are stored/.test(await chat.innerText()) && !/\bAI\b|OpenAI/.test(await bodyText(pg)), await chat.innerText());

      let open; gate = new Promise((r) => { open = r; });
      answer = reply('Lovely. Which date suits?', { name: 'Test Person', event_type: 'Portrait', collection: 'essentials', preferred_date: day });
      await box.fill('A portrait please'); await box.press('Enter');
      await chat.getByText('Luma is thinking…').waitFor();
      await box.press('Enter'); await quiet(pg).catch(() => {});
      ok(T('one message is sent once, to the studio assistant'), JSON.stringify(asked) === JSON.stringify([{ surface: 'studio', message: 'A portrait please', session_id: null }]), JSON.stringify(asked));
      open(); gate = null;
      await chat.getByText('Lovely. Which date suits?').waitFor();

      answer = { status: 429, json: { detail: 'Please wait a minute before trying again.' } };
      await box.fill('Outdoors'); await box.press('Enter');
      await chat.getByText('Please wait a minute before trying again.').waitFor();
      ok(T('a refused message goes back in the box and leaves the conversation'), (await box.inputValue()) === 'Outdoors' && (await chat.getByText('Outdoors', { exact: true }).count()) === 0 && asked[1].session_id === SESSION, JSON.stringify(asked[1]));

      await chat.getByRole('button', { name: 'Review and send an enquiry' }).click();
      const form = pg.getByRole('dialog').last();
      await form.getByText('Select a preferred date').waitFor();
      await form.getByRole('button', { name: 'Continue' }).click();
      ok(T('the form opens with what Luma was told'), (await form.getByLabel('Full name · required').inputValue()) === 'Test Person' && /Portrait {2}· {2}Essentials/.test(await form.evaluate((n) => n.textContent)), await form.innerText());
      await form.getByLabel('Email · required').fill('person@example.test');
      await form.getByRole('checkbox').click();
      await form.getByRole('button', { name: 'Send tentative request' }).click();
      await form.getByText(/^IS-/).waitFor();
      ok(T('the enquiry is saved for studio review'), /received for studio review/.test(await form.innerText()));
      await form.getByRole('button', { name: 'Close', exact: true }).last().click();
      await box.waitFor();

      // A streamed reply is typed out, and what the server says at the end is what stays.
      const stream = (...events) => ({ status: 200, contentType: 'text/event-stream', body: events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('') });
      answer = stream({ type: 'delta', text: 'Somewhere green is lovely in the late afternoon light.' }, { type: 'done', session_id: SESSION, reply: 'Somewhere green is lovely in the late afternoon light. Which suburb suits?', draft: {}, booking_state: 'collecting' });
      await pg.evaluate(() => {
        window.seen = [];
        new MutationObserver(() => { const t = [...document.querySelectorAll('[aria-hidden="true"]')].map((n) => n.textContent).find((x) => x.startsWith('Somewhere')); if (t && t !== window.seen.at(-1)) window.seen.push(t); }).observe(document.body, { subtree: true, childList: true, characterData: true });
      });
      await box.press('Enter');
      await chat.getByText('Which suburb suits?').and(chat.locator(':not([aria-hidden="true"] *)')).waitFor();
      const seen = await pg.evaluate(() => window.seen);
      ok(T('a streamed reply appears a few words at a time'), seen.length > 4 && seen.every((x, i) => !i || x.startsWith(seen[i - 1])), JSON.stringify(seen));
      ok(T('the finished reply is shown once'), (await chat.getByText(/Somewhere green/).count()) === 1);
      answer = stream({ type: 'delta', text: 'One moment.' }, { type: 'error', status: 503, detail: 'Luma is unavailable right now.' });
      await box.fill('Outdoors'); await box.press('Enter');
      await chat.getByText('Luma is unavailable right now.').waitFor();
      ok(T('a stream that fails keeps the words and leaves no half reply'), (await box.inputValue()) === 'Outdoors' && (await chat.getByText('One moment.').count()) === 0);
      answer = stream({ type: 'delta', text: 'Cut off.' });
      await box.press('Enter');
      await chat.getByText(/couldn't reach Luma/).waitFor();
      ok(T('a stream that is cut off says so'), (await box.inputValue()) === 'Outdoors' && (await chat.getByText('Cut off.').count()) === 0);

      answer = { status: 404, json: { detail: 'This conversation has expired.' } };
      await box.press('Enter');
      await chat.getByText(/previous conversation has expired/).waitFor();
      ok(T('an expired conversation is cleared and the words kept'), (await box.inputValue()) === 'Outdoors' && (await chat.getByText('Lovely. Which date suits?').count()) === 0);
      answer = reply('Hello again.'); await box.press('Enter'); await chat.getByText('Hello again.').waitFor();
      ok(T('the next message starts a new conversation'), asked[asked.length - 1].session_id === null, JSON.stringify(asked[asked.length - 1]));
      ok(T('no overflow'), (await pg.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0);
      if (process.env.LUMA_SHOTS) await pg.screenshot({ path: `${process.env.LUMA_SHOTS}/luma-${sn}-${who}.png` });
    } catch (e) { ok(T('ran to the end'), false, String(e).slice(0, 500)); }
    ok(T('no page errors'), !errs.length, errs.join(' | '));
    await ctx.close();
  }
  await b.close(); close();
  console.log(res.join('\n')); const bad = res.filter((r) => r.startsWith('FAIL')).length;
  console.log(`\n${res.length - bad} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
})();
