// Studio: the public enquiry sheet on the real backend (Task 4); then, still on seeded data until
// Tasks 5–9 replace them, guarded studio transitions → confirmed booking everywhere, and the
// three-tab directory.
const { chromium } = require('playwright');
const { attach } = require('./serve');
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
    else await pg.getByRole('button', { name: 'Send tentative request' }).click();
    await waitText(pg, REF);
    await pg.waitForTimeout(300); // room for a second request, if one were sent
    pg.off('request', count);
    if (doubleTap) ok(T('a double tap on "Send tentative request" sends exactly one POST'), posts === 1, `posts=${posts}`);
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
    const ctx = await b.newContext({ viewport: { width: w, height: h } }); const pg = await ctx.newPage(); pg.setDefaultTimeout(8000);
    const errs = pageErrors(pg);
    const nav = async (p) => { await pg.evaluate((p) => { history.pushState({}, '', p); window.dispatchEvent(new PopStateEvent('popstate')); }, p); await pg.waitForTimeout(600); };
    const text = () => bodyText(pg);
    const T = (x) => `[${sn}] ${x}`;
    const n = (v) => parseInt(String(v).replace(/,/g, ''), 10);
    let t;
    try {
      // ── Public: Begin an enquiry (real backend) ──
      await publicEnquiry(pg, T, sn === 'tablet-land');

      // ── Studio: guarded transitions (seeded until Tasks 5–6; starts from a seeded enquiry,
      // because the public sheet no longer writes seeded records) ──
      await nav('/sign-in'); await pg.getByText(/^studio$/i).first().click(); await pg.getByLabel('Email').fill('staff@example.test'); await pg.getByLabel('Password').fill('app-test-password'); await pg.getByText(/^Enter .* portal$/i).click(); await pg.waitForTimeout(700);
      t = await text();
      ok(T('dashboard counts the seeded tentative requests (2) and 6 contacts'), /NEW INQUIRIES\s*2/i.test(t) && /CONTACTS\s*6/i.test(t), t.slice(0, 200));
      await nav('/finance'); const fin0 = n((((await text()).match(/INVOICED · FY 25.26\s*\$([\d,]+)/i)) || [])[1]);
      await nav('/inquiries');
      await pg.getByRole('button', { name: /Nile Bashir, Tentative request/ }).click(); await pg.waitForTimeout(300);
      t = await text();
      ok(T('the seeded enquiry opens with its email and message'), /nile\.b@gmail\.com/.test(t) && /fine-art editorial session/.test(t));
      ok(T('only allowed transitions are offered'), /TAKE INTO REVIEW/i.test(t) && /FLAG FOR A HUMAN/i.test(t) && /CLOSE REQUEST/i.test(t) && !/CONFIRM BOOKING/i.test(t));
      await pg.getByRole('button', { name: /Take into review/i }).click(); await pg.waitForTimeout(300);
      await pg.getByRole('button', { name: /Confirm booking/i }).click(); await pg.waitForTimeout(300);
      t = await text();
      ok(T('confirm is blocked without a linked client'), /A linked client is required — add Nile Bashir to Contacts first/.test(t) && /AWAITING STUDIO/i.test(t));
      await pg.getByRole('button', { name: /Add to Contacts/i }).click(); await pg.waitForTimeout(300);
      await pg.getByRole('button', { name: /Confirm booking/i }).click(); await pg.waitForTimeout(400);
      t = await text();
      ok(T('confirm creates the booking and records the audit trail'), /Booking confirmed and added to Bookings/.test(t) && /Tentative request → Awaiting studio/.test(t) && /Awaiting studio → Confirmed/.test(t) && /Your booking is confirmed/.test(t), t.slice(-400));
      ok(T('a confirmed enquiry offers no further transitions'), !/CLOSE REQUEST|FLAG FOR A HUMAN/i.test(t));
      await nav('/bookings'); t = await text();
      ok(T('booking is on the schedule, surname-first, confirmed'), /Bashir · Nile/.test(t));
      await nav('/dashboard'); t = await text();
      ok(T('dashboard: 1 awaiting review, 7 contacts, 6 active bookings'), /NEW INQUIRIES\s*1/i.test(t) && /CONTACTS\s*7/i.test(t) && /ACTIVE BOOKINGS\s*6/i.test(t), t.slice(0, 200));
      await nav('/finance'); const fin1 = n((((await text()).match(/INVOICED · FY 25.26\s*\$([\d,]+)/i)) || [])[1]);
      ok(T('the confirmed booking raises its 30% retainer in Finance'), fin1 - fin0 === 1740, `${fin0} -> ${fin1}`);
      await nav('/tracker'); ok(T('booking is on the shoot tracker'), /Bashir · Nile/.test(await text()));
      await nav('/inquiries'); await nav('/dashboard'); await nav('/inquiries');
      ok(T('enquiry state survives navigation'), (await pg.getByRole('button', { name: /Nile Bashir, Confirmed/ }).count()) === 1);
      await pg.getByRole('button', { name: /Astrid Lindqvist, Tentative request/ }).click(); await pg.waitForTimeout(300);
      await pg.getByRole('button', { name: /Close request/i }).click(); await pg.waitForTimeout(300);
      // The dashboard's seeded activity feed names Astrid Lindqvist; a booking would read "Lindqvist · Astrid".
      await nav('/dashboard'); t = await text();
      const noBooking = !/Lindqvist · Astrid/.test(t);
      await nav('/bookings');
      ok(T('closing a request creates no booking'), /NEW INQUIRIES\s*0/i.test(t) && /ACTIVE BOOKINGS\s*6/i.test(t) && noBooking && !/Lindqvist · Astrid/.test(await text()), t.slice(0, 200));
      await nav('/inquiries');
      ok(T('the closed request shows as Closed'), (await pg.getByRole('button', { name: /Astrid Lindqvist, Closed/ }).count()) === 1);

      // ── Directory: three tabs ──
      await nav('/contacts'); t = await text();
      ok(T('directory opens on the Contacts tab with both groups'), /CLIENTS AND ENQUIRIES/i.test(t) && /PARTNERS AND SUPPLIERS/i.test(t));
      const search = pg.getByLabel('Search clients, enquiries, partners and suppliers');
      await search.fill('astrd lindq'); await pg.waitForTimeout(300); t = await text();
      ok(T('fuzzy search finds an enquiry-only client by a misspelt name'), /Astrid Lindqvist/.test(t) && !/Whitfield/.test(t));
      await search.fill('0412558'); await pg.waitForTimeout(300);
      ok(T('search matches a phone number ignoring spaces'), /Eleanor & James Whitfield/.test(await text()));
      await search.fill('61452907'); await pg.waitForTimeout(300);
      ok(T('search matches a partner by ABN digits'), /Hunter & Vale Print Atelier/.test(await text()));
      await search.fill('');
      await pg.getByRole('button', { name: 'Add contact' }).click();
      await pg.getByRole('button', { name: 'Add to contact book' }).click();
      ok(T('add contact needs a name'), /A name is required/.test(await text()));
      await pg.getByLabel('Contact full name').fill('Dana Okafor'); await pg.getByLabel('Contact email').fill('nile.b@gmail.com');
      await pg.getByRole('button', { name: 'Add to contact book' }).click();
      ok(T('add contact refuses a duplicate email'), /already in the contact book/.test(await text()));
      await pg.getByLabel('Contact email').fill('dana.okafor@example.com');
      await pg.getByRole('button', { name: 'Add to contact book' }).click(); await pg.waitForTimeout(300);
      ok(T('contact added'), /Dana Okafor added to the contact book/.test(await text()));
      await pg.getByRole('tab', { name: /^Clients,/ }).click(); await pg.waitForTimeout(300);
      await pg.getByRole('button', { name: 'Potential', exact: true }).click(); await pg.waitForTimeout(300); t = await text();
      ok(T('Clients tab filters by stage (Potential)'), /Dana Okafor/.test(t) && /Astrid Lindqvist/.test(t) && !/Eleanor & James Whitfield/.test(t));
      await pg.getByRole('button', { name: 'Past', exact: true }).click(); await pg.waitForTimeout(300); t = await text();
      ok(T('Clients tab includes past clients from settled invoices'), /Nguyen Family|Patel/.test(t) && !/Dana Okafor/.test(t));
      await pg.getByRole('button', { name: 'Everyone' }).click();
      await pg.getByRole('button', { name: 'W', exact: true }).click(); await pg.waitForTimeout(300); t = await text();
      ok(T('letter index is by surname'), /Eleanor & James Whitfield/.test(t) && !/Dana Okafor/.test(t));
      await pg.getByRole('button', { name: 'ALL', exact: true }).click();
      await pg.getByLabel('Type a first name, last name, phone or email').fill('dana.ok'); await pg.waitForTimeout(300);
      ok(T('client autocomplete shows which field matched'), /Email · dana\.okafor@example\.com/.test(await text()));
      await pg.getByRole('tab', { name: /^Partners,/ }).click(); await pg.waitForTimeout(300);
      await pg.getByLabel('Type a business name, ABN, ACN, phone or email').fill('61 452'); await pg.waitForTimeout(300);
      ok(T('partner autocomplete matches on ABN'), /ABN · 61 452 907 118/.test(await text()));
      await pg.getByLabel('Type a business name, ABN, ACN, phone or email').fill('');
      t = await text(); ok(T('Partners tab has a type-of-business filter'), /TYPE OF BUSINESS/i.test(t) && /All types/.test(t) && /Print & framing/.test(t));
      ok(T('directory no overflow'), (await pg.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 0);
      // Finance → Suppliers "Add partner" hands over to the directory
      await nav('/finance'); await pg.getByText(/^Suppliers$/i).first().click(); await pg.waitForTimeout(300);
      await pg.getByRole('button', { name: 'Add partner' }).click(); await pg.waitForTimeout(600);
      t = await text();
      ok(T('Finance "Add partner" opens the directory with the partner form'), (await pg.evaluate(() => location.pathname)) === '/contacts' && /New partner or supplier/.test(t));
      await pg.getByLabel('Business name').fill('Lumen Rentals'); await pg.getByLabel('ABN').fill('1234');
      await pg.getByRole('button', { name: 'Equipment hire' }).click(); await pg.getByRole('button', { name: 'Enquiry only' }).click();
      await pg.getByRole('button', { name: 'Add to register' }).click();
      ok(T('partner ABN length is validated'), /An ABN is 11 digits — 4 entered/.test(await text()));
      await pg.getByLabel('ABN').fill('51 824 753 556'); await pg.getByLabel('Partner phone').fill('03 9000 1234');
      await pg.getByRole('button', { name: 'Add to register' }).click(); await pg.waitForTimeout(300);
      await pg.getByRole('tab', { name: /^Partners,/ }).click(); await pg.waitForTimeout(300);
      await pg.getByRole('button', { name: 'Equipment hire' }).click(); await pg.waitForTimeout(300); t = await text();
      ok(T('new partner is indexed, filtered by type, shown as Potential'), /Lumen Rentals/.test(t) && !/Hunter & Vale/.test(t) && (await pg.getByRole('button', { name: 'Lumen Rentals, Potential' }).count()) === 1);
      await pg.getByRole('button', { name: 'Lumen Rentals, Potential' }).click(); await pg.waitForTimeout(600); t = await text();
      ok(T('a partner row opens its record in Finance → Suppliers'), (await pg.evaluate(() => location.pathname)) === '/finance' && /Lumen Rentals/.test(t) && !/Hunter & Vale/.test(t));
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
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, ...extra }); const pg = await ctx.newPage(); pg.setDefaultTimeout(8000);
    const errs = pageErrors(pg);
    const T = (x) => `[${sn}] ${x}`;
    const name = 'Quinn Tester ' + sn.replace(/\W/g, '');
    try {
      let posts = 0;
      const sentIds = [];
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
          await route.fetch(); await route.abort('connectionreset');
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
