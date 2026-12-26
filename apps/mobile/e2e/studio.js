// Studio: the public enquiry sheet on the real backend (Task 4); then triage on a backend enquiry in
// Inquiries and its planning booking (Tasks 5 and 6); then the Contacts clients view on the real
// backend (Task 9).
const { chromium } = require('playwright');
const { attach } = require('./serve');
const { watch, quiet } = require('./waits');
const { reset, seed, STAFF, PASSWORD } = require('./fixtures');
const root = process.argv[2];
const backend = process.env.APP_BACKEND_URL;
const res = []; const ok = (n, c, x = '') => res.push(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + x}`);

// Calendar arithmetic on strings only, like src/data/dates.ts.
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const melbourneToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Melbourne', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const nextMonth = (ym) => { const [y, m] = ym.split('-').map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`; };
const monthLabel = (ym) => { const [y, m] = ym.split('-').map(Number); return `${MONTHS[m - 1]} ${y}`; };
const dayLabel = (iso) => { const [y, m, d] = iso.split('-').map(Number); return `${d} ${MONTHS[m - 1]} ${y}`; };
const REF = /IS-[0-9A-F]{12}/;
const UNAVAILABLE = 'The studio is temporarily unavailable. Please try again.';
const CONSENT = 'I agree to Illuminate Studios contacting me about this enquiry';

// Staff reads go straight to the backend with a bearer token, as a native client would.
let token = null;
async function staffEnquiries() {
  if (!token) {
    const r = await fetch(backend + '/api/auth/token', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: STAFF, password: PASSWORD }) });
    token = (await r.json()).token;
  }
  const items = []; let cursor = null;
  do {
    const r = await fetch(backend + '/api/studio/enquiries?limit=100' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''), { headers: { Authorization: 'Bearer ' + token } });
    if (!r.ok) throw new Error('staff enquiries ' + r.status);
    const page = await r.json(); items.push(...page.items); cursor = page.next_cursor;
  } while (cursor);
  return items;
}

async function staffBookings() {
  const r = await fetch(backend + '/api/studio/bookings?limit=100', { headers: { Authorization: 'Bearer ' + token } });
  if (!r.ok) throw new Error('staff bookings ' + r.status);
  return (await r.json()).items;
}

async function staffEnquiry(id) {
  const r = await fetch(backend + '/api/studio/enquiries/' + id, { headers: { Authorization: 'Bearer ' + token } });
  if (!r.ok) throw new Error('staff enquiry ' + r.status);
  return r.json();
}
// 14 June of the first year whose 14 June is after Melbourne today (Review Focus 5's date).
const nextJune14 = () => { const today = melbourneToday(); const y = Number(today.slice(0, 4)); return `${today < `${y}-06-14` ? y : y + 1}-06-14`; };

const bodyText = (pg) => pg.evaluate(() => document.body.innerText);
const waitText = (pg, re) => pg.waitForFunction((src) => new RegExp(src).test(document.body.innerText), re.source, { timeout: 10000 }).catch(() => {});
const consentBox = (pg) => pg.getByRole('checkbox', { name: CONSENT });
async function openSheet(pg, base) {
  await pg.goto(base + '/marketing');
  await pg.getByRole('button', { name: 'Begin an enquiry' }).first().click();
  await pg.getByText(/Step 1 of 3/i).first().waitFor();
}
// The sheet opens on the current Melbourne month; step forward to the month of `iso`, then pick it.
async function pickDate(pg, iso) {
  const label = monthLabel(iso.slice(0, 7));
  for (let i = 0; i < 30 && !(await pg.getByText(label, { exact: true }).count()); i++) await pg.getByRole('button', { name: 'Next month' }).click();
  await pg.getByRole('button', { name: new RegExp('\\b' + dayLabel(iso)) }).click();
}
async function fillDetails(pg, name, email) {
  await pg.getByLabel('Full name · required').fill(name);
  await pg.getByLabel('Email · required').fill(email);
}
const pageErrors = (pg) => {
  const errs = [];
  pg.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  pg.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR/.test(m.text())) errs.push(m.text().slice(0, 200)); });
  return errs;
};

(async () => {
  const { base, close } = await attach(root);
  const b = await chromium.launch();
  // The fixture routes, as the first suite to use them: seed answers in the documented shape, and
  // reset leaves staff nothing to read. The public checks below then start from empty.
  {
    const isId = (x) => typeof x === 'string' && x.length > 0;
    await reset(backend); // the suites before this one leave their own enquiries
    const out = await seed(backend, {
      enquiries: [{ name: 'Fixture Shape', email: 'client@example.test', preferred_date: '2027-01-01' }],
      bookings: [{ enquiry: 0, state: 'planning', scheduled_date: '2027-01-01' }],
      grants: [{ enquiry: 0 }],
    });
    const shaped = out && Object.keys(out).sort().join() === 'bookings,enquiries,grants'
      && out.enquiries.length === 1 && Object.keys(out.enquiries[0]).sort().join() === 'id,reference' && isId(out.enquiries[0].id) && REF.test(out.enquiries[0].reference)
      && out.bookings.length === 1 && Object.keys(out.bookings[0]).join() === 'id' && isId(out.bookings[0].id)
      && out.grants.length === 1 && Object.keys(out.grants[0]).join() === 'id' && isId(out.grants[0].id);
    ok('fixtures: seed returns { enquiries: [{ id, reference }], bookings: [{ id }], grants: [{ id }] }', shaped, JSON.stringify(out));
    const seeded = (await staffEnquiries()).length;
    await reset(backend);
    const left = (await staffEnquiries()).length;
    ok('fixtures: reset empties what staff can read', seeded === 1 && left === 0, `${seeded} -> ${left}`);
  }
  // The public endpoint allows 6 submissions a minute per address: this suite sends 5 in all.

  // One pass of the public sheet at a viewport: every refusal, then a real send that staff can read.
  // `doubleTap`: send with a double click, which must still make exactly one POST.
  async function publicEnquiry(pg, T, doubleTap) {
    const today = melbourneToday();
    const target = nextMonth(today.slice(0, 7)) + '-15';
    const name = 'Quinn Tester ' + T('').replace(/\W/g, '');
    await openSheet(pg, base);
    let t = await bodyText(pg);
    ok(T('the sheet opens on the date step, with no prices'), /Step 1 of 3/i.test(t) && /no date is reserved, held or confirmed/.test(t) && !/\$\s?\d|AUD/.test(t.slice(t.indexOf('STEP 1'))));
    ok(T('the calendar opens on the current Melbourne month'), (await pg.getByText(monthLabel(today.slice(0, 7)), { exact: true }).count()) === 1);
    await pg.getByRole('button', { name: 'Continue' }).click();
    ok(T('Continue needs a date'), /Choose a preferred date/.test(await bodyText(pg)));
    if (today.slice(8) !== '01') {
      await pg.getByRole('button', { name: new RegExp('\\b' + dayLabel(today.slice(0, 8) + '01')) }).click();
      ok(T('a date before Melbourne today is refused'), /That date has already passed/.test(await bodyText(pg)));
    }
    await pickDate(pg, target);
    await pg.getByRole('button', { name: 'Other', exact: true }).click();
    await pg.getByRole('button', { name: 'Not sure yet collection' }).click();
    await pg.getByRole('button', { name: 'Continue' }).click();
    await pg.getByLabel('Full name · required').waitFor();
    t = await bodyText(pg);
    ok(T('"Other" and "Not sure yet" are selectable'), new RegExp(dayLabel(target) + '\\s+·\\s+Other\\s+·\\s+Not sure yet').test(t), t.slice(0, 300));
    ok(T('the consent box starts unticked'), (await consentBox(pg).getAttribute('aria-checked')) === 'false');
    await pg.getByRole('button', { name: 'Send tentative request' }).click();
    ok(T('details need a name'), /A name is required/.test(await bodyText(pg)));
    await fillDetails(pg, name, 'not-an-email');
    await pg.getByRole('button', { name: 'Send tentative request' }).click();
    ok(T('details need a valid email'), /A valid email is required/.test(await bodyText(pg)));
    await fillDetails(pg, name, 'quinn.tester@example.test');
    await pg.getByLabel('Phone').fill('+61 400 111 222');
    await pg.getByLabel('Venue or location').fill('Abbotsford Convent');
    await pg.getByLabel('A few words about the day').fill('A small garden ceremony, about forty guests.');
    await pg.getByRole('button', { name: 'Send tentative request' }).click();
    ok(T('details need consent'), /Please confirm we may contact you\./.test(await bodyText(pg)));
    await consentBox(pg).click();
    ok(T('the consent box ticks (aria-checked)'), (await consentBox(pg).getAttribute('aria-checked')) === 'true');
    let posts = 0;
    const count = (r) => { if (r.method() === 'POST' && r.url().endsWith('/api/bookings')) posts++; };
    pg.on('request', count);
    if (doubleTap) await pg.getByRole('button', { name: 'Send tentative request' }).dblclick();
    // Two clicks in the same tick, before any re-render can show the button busy: only the
    // sheet's own sending guard stops the second request.
    else await pg.getByRole('button', { name: 'Send tentative request' }).evaluate((el) => { el.click(); el.click(); });
    await waitText(pg, REF);
    await pg.waitForTimeout(300); // fixed on purpose: proves no second request is sent
    pg.off('request', count);
    if (doubleTap) ok(T('a double tap on "Send tentative request" sends exactly one POST'), posts === 1, `posts=${posts}`);
    else ok(T('two "Send tentative request" clicks in the same tick send exactly one POST'), posts === 1, `posts=${posts}`);
    t = await bodyText(pg);
    const ref = (t.match(REF) || [])[0];
    ok(T('after sending, the reference matches IS-… and nothing is promised'), !!ref && /Nothing is reserved, held or confirmed until the studio confirms/.test(t), t.slice(-300));
    const mine = (await staffEnquiries()).filter((e) => e.name === name);
    ok(T('the enquiry appears in staff GET /api/studio/enquiries'), mine.length === 1 && mine[0].reference === ref && mine[0].event_type === 'Other'
      && mine[0].collection === 'undecided' && mine[0].preferred_date === target && mine[0].studio_status === 'new', JSON.stringify(mine));
    const detail = mine.length === 1 ? await staffEnquiry(mine[0].id) : {};
    ok(T('staff detail holds the phone, venue, message and consent as sent'), detail.phone === '+61 400 111 222' && detail.venue === 'Abbotsford Convent'
      && detail.message === 'A small garden ceremony, about forty guests.' && detail.email === 'quinn.tester@example.test' && detail.consent === true, JSON.stringify(detail));
    await pg.getByRole('button', { name: 'Close', exact: true }).last().click();
  }

  for (const [sn, w, h] of [['phone', 390, 844], ['tablet-land', 1180, 820]]) {
    const ctx = await b.newContext({ viewport: { width: w, height: h } }); const pg = watch(await ctx.newPage()); pg.setDefaultTimeout(8000);
    const errs = pageErrors(pg);
    const nav = async (p) => { await pg.evaluate((p) => { history.pushState({}, '', p); window.dispatchEvent(new PopStateEvent('popstate')); }, p); await quiet(pg); };
    const text = () => bodyText(pg);
    const T = (x) => `[${sn}] ${x}`;
    let t;
    try {
      // ── Public: Begin an enquiry (real backend) ──
      await publicEnquiry(pg, T, sn === 'tablet-land');

      // ── Studio: triage on a real enquiry, then its planning booking (Tasks 5 and 6) ──
      // The seeded six-state transitions this section held were trimmed (Tasks 5 and 6). The
      // dashboard's counts come from the same enquiries (Task 10).
      await reset(backend);
      const inbox = await seed(backend, { enquiries: [
        { name: 'Ines Calder', preferred_date: '2027-04-02', studio_status: 'in_review' },
        { name: 'Nile Bashir', email: 'nile.b@example.test', preferred_date: '2027-05-18', event_type: 'Editorial' },
      ] });
      const nileId = inbox.enquiries[1].id;
      await nav('/sign-in'); await pg.getByText(/^studio$/i).first().click(); await pg.getByLabel('Email').fill('staff@example.test'); await pg.getByLabel('Password').fill('app-test-password'); await pg.getByText(/^Enter .* portal$/i).click(); await pg.waitForFunction(() => location.pathname === '/dashboard'); await quiet(pg);
      await waitText(pg, /CLIENTS WITH ACCESS\s*1/);
      t = await text();
      ok(T('dashboard counts the backend\'s enquiries (2 active, 1 new) and 1 client with access'), /ACTIVE ENQUIRIES\s*2/i.test(t) && /\bNEW\s*1\b/i.test(t) && /CLIENTS WITH ACCESS\s*1/i.test(t), t.slice(0, 300));
      await nav('/inquiries');
      await pg.getByRole('button', { name: 'Ines Calder, In review' }).waitFor({ timeout: 10000 }).catch(() => {});
      await pg.getByRole('tab', { name: 'New', exact: true }).click();
      const nile = pg.getByRole('button', { name: 'Nile Bashir, New' });
      await nile.waitFor({ timeout: 10000 }).catch(() => {});
      for (let i = 0; i < 50 && (await pg.getByRole('button', { name: /^Ines Calder, / }).count()); i++) await pg.waitForTimeout(100);
      ok(T('the "New" filter lists the new enquiry only'), (await nile.count()) === 1 && (await pg.getByRole('button', { name: /^Ines Calder, / }).count()) === 0);
      await nile.click();
      await waitText(pg, new RegExp(inbox.enquiries[1].reference));
      await pg.getByRole('textbox', { name: 'Private studio note' }).waitFor({ timeout: 10000 }).catch(() => {});
      t = await text();
      ok(T('a backend enquiry opens with its reference, email and preferred date'), t.includes(inbox.enquiries[1].reference) && /nile\.b@example\.test/.test(t) && /18 May 2027/.test(t), t.slice(-400));
      ok(T('no six-state transitions, confirm or "Add to Contacts" are offered'), !/TAKE INTO REVIEW|FLAG FOR A HUMAN|CLOSE REQUEST|CONFIRM BOOKING|ADD TO CONTACTS|Audit trail/i.test(t), t.slice(-400));
      await pg.getByRole('radio', { name: 'Internal status: In review', exact: true }).click();
      await pg.getByRole('textbox', { name: 'Private studio note' }).fill('Shortlisted for May.');
      await pg.getByRole('button', { name: 'Save changes', exact: true }).click();
      await waitText(pg, /Changes saved\./);
      const saved = await staffEnquiry(nileId);
      ok(T('saving the status and note shows "Changes saved." and the backend holds them'), /Changes saved\./.test(await text()) && saved.studio_status === 'in_review' && saved.studio_note === 'Shortlisted for May.' && saved.studio_revision === 1, JSON.stringify(saved));
      await pg.getByRole('button', { name: 'Create planning booking', exact: true }).click();
      await pg.getByRole('button', { name: 'Open booking', exact: true }).waitFor({ timeout: 10000 }).catch(() => {});
      const booked = (await staffBookings()).filter((x) => x.source_enquiry_id === nileId);
      ok(T('"Create planning booking" creates one planning booking and offers "Open booking"'), (await pg.getByRole('button', { name: 'Open booking', exact: true }).count()) === 1
        && booked.length === 1 && booked[0].state === 'planning' && booked[0].scheduled_date === '2027-05-18', JSON.stringify(booked));
      await nav('/dashboard'); await nav('/inquiries');
      await pg.getByRole('tab', { name: 'In review', exact: true }).click();
      await pg.getByRole('button', { name: 'Nile Bashir, In review' }).waitFor({ timeout: 10000 }).catch(() => {});
      ok(T('the saved triage status survives navigation'), (await pg.getByRole('button', { name: 'Nile Bashir, In review' }).count()) === 1);
      await pg.getByRole('button', { name: 'Nile Bashir, In review' }).click();
      await pg.getByRole('button', { name: 'Open booking', exact: true }).waitFor({ timeout: 10000 }).catch(() => {});
      ok(T('reopened, the enquiry offers "Open booking", not "Create"'), (await pg.getByRole('button', { name: 'Open booking', exact: true }).count()) === 1 && (await pg.getByRole('button', { name: 'Create planning booking', exact: true }).count()) === 0);

      // ── Contacts: the clients view (real backend, Task 9) ──
      // The Contacts (all) and Partners tabs, add contact, tags, the stage filter and the searches
      // are trimmed: contacts are the invited client identities the backend holds.
      await reset(backend);
      const dir = await seed(backend, {
        enquiries: [{ name: 'Directory One', preferred_date: '2027-06-14' }, { name: 'Directory Two', preferred_date: '2027-08-02', event_type: 'Family' }],
        grants: [{ enquiry: 0 }, { enquiry: 1 }],
      });
      await nav('/contacts');
      const client = pg.getByRole('button', { name: 'App Client, Access enabled' });
      await client.waitFor({ timeout: 10000 }).catch(() => {});
      t = await text();
      ok(T('Contacts opens on the clients view, from the backend'), (await client.count()) === 1 && /client@example\.test/.test(t) && /CLIENTS/i.test(t), t.slice(0, 300));
      ok(T('only the clients view: no Contacts or Partners tabs, no add contact, no search'), (await pg.getByRole('tab', { name: /Partners|^Contacts, \d|^Clients, \d/ }).count()) === 0 && !/Partners|Add contact|Add partner or supplier/i.test(t) && (await pg.getByRole('textbox').count()) === 0, t.slice(0, 300));
      ok(T('no seeded directory rows'), !/Whitfield|Lindqvist|Hunter & Vale/.test(t));
      await client.click();
      await pg.getByText(dir.enquiries[1].reference).waitFor({ timeout: 10000 }).catch(() => {});
      t = await text();
      ok(T('the client detail lists both enquiries with event, date and access'), t.includes(dir.enquiries[0].reference) && t.includes(dir.enquiries[1].reference)
        && /Wedding · 14 Jun 2027/.test(t) && /Family · 2 Aug 2027/.test(t) && (t.match(/Access active/gi) || []).length === 2, t.slice(0, 500));
      ok(T('directory no overflow'), (await pg.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 0);
      await pg.getByRole('button', { name: 'Close', exact: true }).last().click();
      // Finance → Suppliers' add button opens the Suppliers register's own (seeded) form, as in _ds,
      // until suppliers move to the backend in step 4. It no longer hands over to Contacts.
      await nav('/finance'); await pg.getByText(/^Suppliers$/i).first().click(); await quiet(pg);
      await pg.getByRole('button', { name: /^(Add supplier|Add partner)$/ }).click(); await quiet(pg);
      t = await text();
      ok(T('Finance "Add supplier" / "Add partner" opens the Suppliers form'), (await pg.evaluate(() => location.pathname)) === '/finance'
        && /New supplier or service partner/i.test(t) && /REGISTERED BUSINESS NAME · REQUIRED/i.test(t) && (await pg.getByPlaceholder('e.g. Hunter & Vale Print Atelier').count()) === 1
        && (await pg.getByRole('button', { name: 'App Client, Access enabled' }).count()) === 0, t.slice(0, 300));
    } catch (e) { res.push(`FAIL  [${sn}] ABORTED: ${String(e).split('\n').slice(0, 3).join(' | ').slice(0, 400)}`); }
    ok(`[${sn}] no runtime errors`, errs.length === 0, errs.slice(0, 3).join(' || '));
    await ctx.close();
  }

  // ── Public: a Los Angeles viewer (Review Focus 5) after a 409, and a resend after a lost response ──
  const runs = [
    ['phone · Los Angeles', { timezoneId: 'America/Los_Angeles' }, nextJune14(), false],
    ['phone · resend', {}, nextMonth(melbourneToday().slice(0, 7)) + '-16', true],
  ];
  for (const [sn, extra, iso, loseFirst] of runs) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, ...extra }); const pg = watch(await ctx.newPage()); pg.setDefaultTimeout(8000);
    const errs = pageErrors(pg);
    const T = (x) => `[${sn}] ${x}`;
    const name = 'Quinn Tester ' + sn.replace(/\W/g, '');
    try {
      let posts = 0;
      const sentIds = [];
      // Holds the first (lost) response open, so the sheet can be checked while the send is pending.
      let releaseFirst = () => {};
      const firstHeld = new Promise((r) => { releaseFirst = r; });
      if (!loseFirst) {
        // The 409 path: the first POST is answered 409 here (it never reaches the backend, which
        // keeps this suite inside the public rate limit); the next goes through with a new id.
        await pg.route('**/api/bookings', async (route) => {
          if (route.request().method() !== 'POST') return route.continue();
          sentIds.push(JSON.parse(route.request().postData()).request_id);
          if (posts++ > 0) return route.continue();
          await route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ detail: 'This enquiry reference has already been used. Reopen the form to send a new enquiry.' }) });
        });
      }
      if (loseFirst) {
        // The first POST reaches the backend and is stored; only its response is lost.
        await pg.route('**/api/bookings', async (route) => {
          if (route.request().method() !== 'POST' || posts++ > 0) return route.continue();
          await route.fetch(); await firstHeld; await route.abort('connectionreset');
        });
      }
      await openSheet(pg, base);
      await pickDate(pg, iso);
      await pg.getByRole('button', { name: 'Continue' }).click();
      await fillDetails(pg, name, 'quinn.tester@example.test');
      if (!loseFirst) {
        const t = await bodyText(pg);
        ok(T('the details step shows the chosen date as picked'), new RegExp(dayLabel(iso)).test(t), t.slice(0, 300));
      }
      await consentBox(pg).click();
      if (!loseFirst) await pg.getByLabel('A few words about the day').fill('First version of the message.');
      await pg.getByRole('button', { name: 'Send tentative request' }).click();
      if (loseFirst) {
        // While the send is pending the form is locked: no date change, and the sheet won't close,
        // so the outcome can only land on the form that was sent.
        const change = pg.getByRole('button', { name: 'Change date' });
        for (let i = 0; i < 50 && !(await change.isDisabled()); i++) await pg.waitForTimeout(100);
        const changeDisabled = await change.isDisabled();
        await pg.getByRole('button', { name: 'Close', exact: true }).click().catch(() => {});
        await pg.waitForTimeout(500); // fixed on purpose: proves the sheet does NOT close
        const stillOpen = await pg.getByRole('button', { name: 'Send tentative request' }).count();
        ok(T('while a send is pending, "Change date" is disabled and the sheet stays open'), changeDisabled && stillOpen === 1, `changeDisabled=${changeDisabled} open=${stillOpen}`);
        releaseFirst();
      }
      if (!loseFirst) {
        await waitText(pg, /This enquiry was already received/);
        const after = await bodyText(pg);
        ok(T('a 409 shows "This enquiry was already received. Send again to make a new one." and no reference'),
          after.includes('This enquiry was already received. Send again to make a new one.') && !/Reopen the form/.test(after) && !REF.test(after), after.slice(-300));
        await pg.getByLabel('A few words about the day').fill('Second version of the message.');
        await pg.getByRole('button', { name: 'Send tentative request' }).click();
      }
      if (loseFirst) {
        await waitText(pg, new RegExp(UNAVAILABLE.replace(/\./g, '\\.')));
        const after = await bodyText(pg);
        ok(T('a lost response shows the retry message and no reference'), after.includes(UNAVAILABLE) && !REF.test(after), after.slice(-300));
        await pg.getByRole('button', { name: 'Send tentative request' }).click();
      }
      await waitText(pg, REF);
      const ref = ((await bodyText(pg)).match(REF) || [])[0];
      const mine = (await staffEnquiries()).filter((e) => e.name === name);
      if (loseFirst) {
        const receipt = await bodyText(pg);
        ok(T('the receipt names the date that was sent'), new RegExp(dayLabel(iso)).test(receipt), receipt.slice(-300));
        ok(T('a resend after a lost response creates exactly one enquiry'), posts === 2 && !!ref && mine.length === 1 && mine[0].reference === ref, `posts=${posts} ref=${ref} ${JSON.stringify(mine)}`);
      } else {
        ok(T('after a 409 the next send uses a new request_id and gets a new reference'), posts === 2 && sentIds.length === 2 && sentIds[0] !== sentIds[1] && !!ref && mine.length === 1 && mine[0].reference === ref,
          `posts=${posts} ids=${JSON.stringify(sentIds)} ${JSON.stringify(mine)}`);
        ok(T(`a Los Angeles viewer sends ${dayLabel(iso)} and preferred_date is stored as "${iso}"`), !!ref && mine.length === 1 && mine[0].reference === ref && mine[0].preferred_date === iso, JSON.stringify(mine));
      }
    } catch (e) { res.push(`FAIL  [${sn}] ABORTED: ${String(e).split('\n').slice(0, 3).join(' | ').slice(0, 400)}`); }
    ok(`[${sn}] no runtime errors`, errs.length === 0, errs.slice(0, 3).join(' || '));
    await ctx.close();
  }

  console.log(res.join('\n')); const bad = res.filter((r) => r.startsWith('FAIL')).length;
  console.log(`\n${res.length - bad} passed, ${bad} failed`); await b.close(); close(); process.exit(bad ? 1 : 0);
})();
