// The client portal on real records: home, profile, inbox, documents and the questionnaire, for a client with
// nothing shared, one planned booking, and a confirmed booking beside an open enquiry.
// Run through run.js. CLIENT_SHOTS=<dir> also saves pictures.
const { chromium } = require('playwright');
const { attach } = require('./serve');
const { watch, quiet } = require('./waits');
const backend = process.env.APP_BACKEND_URL, shots = process.env.CLIENT_SHOTS;
const res = []; const ok = (name, cond, extra = '') => res.push(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : '  ' + extra}`);

const inDays = (n) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Melbourne' }).format(new Date(Date.now() + n * 86400000));
const call = async (method, p, { body, token } = {}) => {
  const r = await fetch(backend + p, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body && JSON.stringify(body) });
  if (!r.ok) throw new Error(`${method} ${p} ${r.status}`);
  return r.json();
};
const seed = async (fixture) => { await call('POST', '/__test/studio-reset', { body: {} }); if (fixture) await call('POST', '/__test/studio-fixture', { body: fixture }); };
const uuid = () => require('crypto').randomUUID();

(async () => {
  const { base, close } = await attach();
  // Without a UTF-8 locale, Chromium on Linux drops a download's name when it isn't plain ASCII.
  const b = await chromium.launch({ env: { ...process.env, LC_ALL: 'C.UTF-8' } });
  const token = (await call('POST', '/api/auth/token', { body: { email: 'staff@example.test', password: 'app-test-password' } })).token;
  /** The studio's side of a conversation with the test client. */
  const studio = async (enquiryId) => {
    const [grant] = await call('GET', `/api/studio/enquiries/${enquiryId}/client-access`, { token });
    const at = `/api/studio/enquiries/${enquiryId}/conversations/${grant.client_id}`;
    const files = `/api/studio/enquiries/${enquiryId}/documents/${grant.client_id}`;
    const upload = async (item, content) => {
      const id = uuid();
      await call('POST', files + '/uploads', { token, body: { id, ...item, content_type: 'application/pdf', size: content.length, sha256: require('crypto').createHash('sha256').update(content).digest('hex') } });
      const form = new FormData(); form.append('file', new Blob([content], { type: 'application/pdf' }), item.filename);
      const r = await fetch(`${backend}${files}/${id}/content`, { method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: form });
      if (!r.ok) throw new Error(`upload ${r.status} ${await r.text()}`);
      return id;
    };
    const publish = async (id, published = true) => {
      const { revision } = (await call('GET', files, { token })).items.find((d) => d.id === id);
      return call('POST', `${files}/${id}/publish`, { token, body: { published, expected_revision: revision } });
    };
    return { upload, publish, read: () => call('GET', at, { token }), say: (text) => call('POST', at + '/messages', { token, body: { id: uuid(), text } }) };
  };
  const enquiryIds = async () => Object.fromEntries((await call('GET', '/api/studio/enquiries', { token })).items.map((e) => [e.event_type, e.id]));

  for (const [sn, w, h] of [['phone', 390, 844], ['desktop', 1180, 820]]) {
    const T = (n) => `[${sn}] ${n}`;
    const ctx = await b.newContext({ viewport: { width: w, height: h } }); const pg = watch(await ctx.newPage()); pg.setDefaultTimeout(10000);
    const errs = []; pg.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
    const text = () => pg.evaluate(() => document.body.innerText);
    const go = async (p) => { await pg.goto(base + p); await quiet(pg); return text(); };
    // Staff have a /documents too, so the address alone does not open the client's: use the menu.
    const openDocuments = async () => { await go('/home'); await pg.getByText(sn === 'phone' ? 'Docs' : /^(Docs|Documents)$/, { exact: true }).last().click(); await pg.getByText('Your files', { exact: true }).waitFor(); await quiet(pg); return text(); };
    const wide = async (name) => { const ov = await pg.evaluate(() => document.documentElement.scrollWidth - innerWidth); ok(T(`${name}: no overflow`), ov <= 0, 'ov=' + ov); if (shots) await pg.screenshot({ path: `${shots}/client-${sn}-${name}.png` }); };
    const sample = /Eleanor|Whitfield|Stones of the Yarra|248|Victoria/;
    try {
      await seed();
      await pg.goto(base + '/sign-in'); await pg.getByLabel('Email').fill('client@example.test'); await pg.getByLabel('Password').fill('app-test-password');
      await pg.getByText(/^Enter .* portal$/i).click(); await pg.waitForFunction(() => location.pathname === '/home'); await quiet(pg);
      let t = await text();
      ok(T('nothing shared: home says so and invents no booking'), /hasn’t shared a booking/.test(t) && !/Countdown|Step \d/i.test(t) && !sample.test(t), t.slice(0, 500));
      t = await go('/inbox'); ok(T('nothing shared: the inbox says so'), /no conversation yet/.test(t) && !sample.test(t), t.slice(0, 400));

      await seed({ enquiries: [{ name: 'App Client', preferred_date: inDays(40), event_type: 'Family' }], bookings: [{ enquiry: 0, state: 'planning', scheduled_date: inDays(40) }], grants: [{ enquiry: 0 }] });
      t = await go('/home');
      ok(T('a planned date is never shown as confirmed, or counted down to'), /Planned date/i.test(t) && /Not confirmed yet/.test(t) && /Inquiry Received/.test(t) && !/Countdown/i.test(t), t.slice(0, 700));
      await wide('planned');

      await seed({
        enquiries: [{ name: 'App Client', preferred_date: inDays(30), event_type: 'Wedding' }, { name: 'App Client', preferred_date: inDays(90), event_type: 'Portrait' }, { name: 'Someone Else', preferred_date: inDays(10), event_type: 'Editorial' }],
        bookings: [{ enquiry: 0, state: 'confirmed', scheduled_date: inDays(30) }, { enquiry: 2, state: 'confirmed', scheduled_date: inDays(10) }],
        grants: [{ enquiry: 0 }, { enquiry: 1 }],
      });
      const ids = await enquiryIds();
      t = await go('/home');
      ok(T('a confirmed booking is counted down to, at its stage'), /Countdown/i.test(t) && /\n30\n/.test(t) && /Date Confirmed/.test(t) && /Step 2 of 5/.test(t), t.slice(0, 700));
      ok(T('an open enquiry is listed as awaiting the studio'), /Portrait · Awaiting the studio/.test(t));
      ok(T('another client’s booking is never shown'), !/Editorial|Someone Else/.test(t));
      await wide('home');
      t = await go('/profile'); ok(T('profile shows the account and its booking'), /App Client/.test(t) && /client@example\.test/.test(t) && /Wedding/.test(t) && /To be decided/.test(t) && !sample.test(t), t.slice(0, 500));
      await wide('profile');

      const wedding = await studio(ids.Wedding);
      await wedding.say('Hello from the studio.\nWhat time suits?');
      await go('/inbox');
      await pg.getByRole('button', { name: /^Wedding · / }).click();
      const box = pg.getByLabel('Your message to the studio');
      await pg.getByTestId('message-studio').getByText(/What time suits\?/).waitFor();
      ok(T('the studio’s message is shown'), true);

      const sent = []; pg.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/messages')) sent.push(r.postDataJSON()); });
      // The message arrives but its answer is lost: sending the same words again must not repeat it.
      let lose = true;
      await pg.route('**/conversation/messages', async (r) => { if (!lose) return r.continue(); lose = false; await r.fetch(); return r.abort(); });
      await box.fill('Two o’clock, please.'); await pg.getByRole('button', { name: 'Send message' }).click();
      await pg.getByText(/couldn’t confirm/).waitFor();
      ok(T('a lost answer keeps the words and does not claim failure'), (await box.inputValue()) === 'Two o’clock, please.');
      await pg.getByRole('button', { name: 'Send message' }).click();
      await pg.waitForFunction(() => document.querySelector('[aria-label="Your message to the studio"]')?.value === '');
      await quiet(pg);
      const page = await wedding.read();
      ok(T('the studio gets the message once'), sent.length === 2 && sent[0].id === sent[1].id && page.items.filter((m) => m.sender_scope === 'client').map((m) => m.text).join('|') === 'Two o’clock, please.', JSON.stringify(page.items));
      ok(T('the client sees it once'), (await pg.getByTestId('message-mine').count()) === 1);
      await wide('inbox');

      await box.fill('Unsent words');
      if (sn === 'phone') await pg.getByRole('button', { name: 'All conversations' }).click();
      ok(T('a conversation that was opened has nothing new'), !/\d+ new/i.test(await text()));
      await pg.getByRole('button', { name: /^Portrait · / }).click(); await pg.getByText('No messages yet.').waitFor();
      ok(T('another conversation starts empty'), (await box.inputValue()) === '');
      if (sn === 'phone') await pg.getByRole('button', { name: 'All conversations' }).click();
      await pg.getByRole('button', { name: /^Wedding · / }).click();
      ok(T('unsent words wait in their own conversation'), (await box.inputValue()) === 'Unsent words');

      t = await openDocuments();
      ok(T('nothing shared: documents says so for each enquiry, and shows no sample'), (t.match(/No documents shared yet/g) ?? []).length === 2 && !/Agreement|Add-Ons/.test(t), t.slice(0, 500));
      const pdf = Buffer.from('%PDF-1.4\nA test agreement.\n%%EOF\n'), agreement = uuid();
      const first = await wedding.upload({ document_id: agreement, title: 'Photography agreement', filename: 'Agreement №1.pdf' }, pdf);
      const second = await wedding.upload({ document_id: agreement, title: 'Photography agreement', filename: 'Agreement 2.pdf' }, pdf);
      await wedding.upload({ document_id: uuid(), title: 'Studio draft', filename: 'draft.pdf' }, pdf);
      await wedding.publish(first); await wedding.publish(second);
      t = await openDocuments();
      ok(T('only shared documents are listed, newest version first'), t.indexOf('Photography agreement (version 2)') > 0 && t.lastIndexOf('Photography agreement') > t.indexOf('(version 2)') && /PDF · 1 KB/.test(t) && !/Studio draft/.test(t), t.slice(0, 700));
      await wide('documents');
      const [saved] = await Promise.all([pg.waitForEvent('download'), pg.getByRole('button', { name: 'Download Photography agreement', exact: true }).click()]);
      ok(T('the download is the file the studio uploaded, under its name'), require('fs').readFileSync(await saved.path()).equals(pdf) && saved.suggestedFilename() === 'Agreement №1.pdf', saved.suggestedFilename());
      await wedding.publish(first, false);
      await pg.getByRole('button', { name: 'Download Photography agreement', exact: true }).click();
      await pg.getByText(/no longer shares this document/).waitFor();
      ok(T('a document taken back can no longer be downloaded'), true);
      await pg.route('**/download', (r) => r.fulfill({ status: 503, json: { detail: 'Private document storage is not configured or unavailable.' } }));
      await pg.getByRole('button', { name: 'Download Photography agreement (version 2)' }).click();
      await pg.getByText(/could not be downloaded/).waitFor();
      ok(T('a download that fails says so in plain words'), !/storage|503/.test(await text()));
      await pg.unroute('**/download');

      await go('/intake');
      ok(T('the questionnaire starts from the account, not a sample'), (await pg.getByLabel('Names').inputValue()) === 'App Client' && (await pg.getByLabel('Best email').inputValue()) === 'client@example.test');
      const next = () => pg.getByRole('button', { name: 'Continue' }).click();
      await next(); await pg.getByLabel('Venue', { exact: true }).fill('Town hall'); await next(); await pg.getByText('Ceremony', { exact: true }).click(); await next();
      await pg.getByRole('button', { name: 'Submit' }).click(); await pg.getByText('Thank you', { exact: true }).waitFor();
      const last = (await wedding.read()).items.pop();
      ok(T('the questionnaire reaches the studio in the booking’s conversation'), last.sender_scope === 'client' && last.text === 'Pre-shoot questionnaire\nNames: App Client\nBest email: client@example.test\nVenue: Town hall\nSelect the moments you want prioritised: Ceremony', JSON.stringify(last));

      await pg.route('**/api/client/bookings', (r) => r.fulfill({ status: 503, json: { detail: 'x' } }));
      await pg.goto(base + '/home'); await pg.getByText(/temporarily unavailable/).waitFor({ timeout: 20000 });
      t = await text(); ok(T('a failed load offers a retry and claims no empty account'), !/hasn’t shared|Awaiting the studio/.test(t) && (await pg.getByRole('button', { name: 'Try again' }).count()) === 1, t.slice(0, 500));
      await pg.unroute('**/api/client/bookings'); await pg.getByRole('button', { name: 'Try again' }).click(); await pg.getByText(/Step 2 of 5/).waitFor();
      ok(T('the retry loads the booking'), true);
    } catch (e) { ok(T('ran to the end'), false, String(e).slice(0, 500)); }
    ok(T('no page errors'), !errs.length, errs.join(' | '));
    await ctx.close();
  }
  await seed();
  await b.close(); close();
  console.log(res.join('\n')); const bad = res.filter((r) => r.startsWith('FAIL')).length;
  console.log(`\n${res.length - bad} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
})();
