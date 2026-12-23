// Studio data: the step-2 studio screens on real backend data, at phone and desktop widths.
// Sections so far: Contacts (Task 9); the Inquiries list, search, bulk triage and the new-enquiry
// count (Task 5); the inquiry detail: triage save, conflict reconcile, a dropped save and the
// planning booking (Task 6) and unsaved drafts (R6); the Bookings list and detail: paging, filter, edits, stage moves and a
// Los Angeles viewer (Task 7); the Shoot Tracker: phases from booking state and its moves (Task 8);
// the Dashboard, the Kids sample-data label and the touch-target sweep (Task 10); then the final review's: the pane
// keeping its record, offline writes, an unanswered public enquiry and a lost bulk triage. Every section starts from `reset` and
// seeds what it reads through `seed`; the Inquiries sections also sign in from a fresh browser context.
const { chromium } = require('playwright');
const { attach } = require('./serve');
const { watch, quiet } = require('./waits');
const { reset, seed, signInStaff, STAFF, PASSWORD } = require('./fixtures');
const root = process.argv[2];
const backend = process.env.APP_BACKEND_URL;
const res = []; const ok = (n, c, x = '') => res.push(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + x}`);

const UNAVAILABLE = 'The studio is temporarily unavailable. Please try again.';
const CLIENT_NAME = 'App Client';
const CLIENT_ID = '0a9c11e7-0000-4000-8000-000000000001';

// Staff calls go straight to the backend with a bearer token, as a native client would.
let token = null;
async function staff(method, p, body) {
  if (!token) {
    const r = await fetch(backend + '/api/auth/token', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: STAFF, password: PASSWORD }) });
    token = (await r.json()).token;
  }
  const headers = { Authorization: 'Bearer ' + token };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(backend + p, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  if (!r.ok) throw new Error(`${method} ${p} ${r.status}`);
  return r.json();
}
const activeGrants = async () => (await staff('GET', '/api/studio/reporting')).active_access_grants;

const bodyText = (pg) => pg.evaluate(() => document.body.innerText);
const waitText = (pg, re) => pg.waitForFunction((src) => new RegExp(src, 'i').test(document.body.innerText), re.source, { timeout: 10000 }).catch(() => {});
const pageErrors = (pg) => {
  const errs = [];
  pg.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  pg.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR/.test(m.text())) errs.push(m.text().slice(0, 200)); });
  return errs;
};
const overflow = (pg) => pg.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const big = async (loc) => { const b = await loc.boundingBox(); return !!b && b.width >= 44 && b.height >= 44; };

// ── Inquiries (Task 5) ──
// 30 enquiries, created 1 ms apart in this order, so the list (newest first) shows indexes 29..5 on
// page 1 and 4..0 on page 2. Index 0 carries a legacy status, outside new / in_review / archived.
// Status by index: 0 legacy_waiting; otherwise i % 3: 0 new, 1 in_review, 2 archived. So 9 are new.
const INBOX_UNIQUE = 'Zephyrine Quill';
const INBOX_LEGACY = 'Inbox Legacy Wren';
const inboxName = (i) => (i === 0 ? INBOX_LEGACY : i === 12 ? INBOX_UNIQUE : `Inbox Case ${String(i + 1).padStart(2, '0')}`);
const inboxStatus = (i) => (i === 0 ? 'legacy_waiting' : ['new', 'in_review', 'archived'][i % 3]);
const INBOX = Array.from({ length: 30 }, (_, i) => ({ name: inboxName(i), preferred_date: `2027-09-${String(i + 1).padStart(2, '0')}`, event_type: 'Family', studio_status: inboxStatus(i) }));
const INBOX_NEW = INBOX.filter((e) => e.studio_status === 'new').length;
const LABEL = { new: 'New', in_review: 'In review', archived: 'Archived' };
const statusLabel = (s) => LABEL[s] || s;
const ROW = /^(Inbox Case \d\d|Zephyrine Quill|Inbox Legacy Wren), /;
const reportedNew = async () => (await staff('GET', '/api/studio/reporting')).new_enquiries;

(async () => {
  const { base, close } = await attach(root);
  const b = await chromium.launch();

  for (const [sn, w, h] of [['phone', 390, 844], ['desktop', 1280, 800]]) {
    const ctx = await b.newContext({ viewport: { width: w, height: h } }); const pg = await ctx.newPage(); pg.setDefaultTimeout(8000);
    const errs = pageErrors(pg);
    const T = (x) => `[${sn}] ${x}`;
    const nav = async (p) => { await pg.evaluate((p) => { history.pushState({}, '', p); window.dispatchEvent(new PopStateEvent('popstate')); }, p); };
    // Each section has its own try and starts from its own reset and sign-in, so a failure in one
    // never aborts the next. Later tasks add their sections after this one.
    const section = async (name, run) => {
      try { await run(); } catch (e) { res.push(`FAIL  [${sn}] ${name} ABORTED: ${String(e).split('\n').slice(0, 3).join(' | ').slice(0, 400)}`); }
    };

    await section('Reload', async () => {
      // A full reload of a data screen: session restore changes the identity root from none to
      // staff after the screen's query has started. The cache change must not cancel that query
      // (Codex review on PR #14).
      await reset(backend);
      await signInStaff(pg, base);
      await pg.goto(base + '/contacts');
      const card = pg.getByRole('button', { name: `${CLIENT_NAME}, Access enabled` });
      await card.waitFor({ timeout: 10000 }).catch(() => {});
      const t = await bodyText(pg);
      ok(T('a full reload on /contacts loads the client list (not stuck on loading)'), (await card.count()) === 1 && !/Loading clients/i.test(t), t.slice(0, 300));
    });

    await section('Contacts', async () => {
      // ── Contacts: client identities, relationships and grant revoke (Task 9) ──
      // 28 granted enquiries for the fixture client; one grant is then revoked through the real
      // endpoint, leaving 27 active. Grants page by id, so which 25 come first is not fixed.
      await reset(backend);
      const enquiries = Array.from({ length: 28 }, (_, i) => ({ name: `Contact Case ${String(i + 1).padStart(2, '0')}`, preferred_date: `2027-07-${String(i + 1).padStart(2, '0')}`, event_type: 'Portrait' }));
      const seeded = await seed(backend, { enquiries, grants: enquiries.map((_, i) => ({ enquiry: i })) });
      const rows = seeded.enquiries.map((e, i) => ({ ...e, grant: seeded.grants[i].id }));
      const [revoked, target, dropped] = [rows[3], rows[10], rows[20]];
      await staff('POST', `/api/studio/enquiries/${revoked.id}/client-access/${revoked.grant}/revoke`, {});
      const before = await activeGrants();
      ok(T('fixture: 28 grants, one revoked, leaves 27 active'), before === 27, `active=${before}`);

      await signInStaff(pg, base);
      await nav('/contacts');
      const card = pg.getByRole('button', { name: `${CLIENT_NAME}, Access enabled` });
      await card.waitFor({ timeout: 10000 }).catch(() => {});
      let t = await bodyText(pg);
      ok(T('the client list shows App Client as "Access enabled"'), (await card.count()) === 1 && /client@example\.test/.test(t), t.slice(0, 400));
      // The old tabs were named "Contacts, N", "Clients, N" and "Partners, N"; the phone's own bottom tabs stay.
      ok(T('no Partners tab is present'), (await pg.getByRole('tab', { name: /Partners|^Contacts, \d|^Clients, \d/ }).count()) === 0 && !/Partners/i.test(t), t.slice(0, 400));
      ok(T('no add-contact form, tags, stage filter or search'), !/Add contact|Add partner|Everyone|Potential|VIP/i.test(t) && (await pg.getByRole('textbox').count()) === 0, t.slice(0, 400));
      ok(T('one client: no "More clients"'), (await pg.getByRole('button', { name: 'More clients' }).count()) === 0);
      if (sn === 'phone') ok(T('the client card is at least 44×44'), await big(card));

      await card.click();
      const more = pg.getByRole('button', { name: 'More relationships' });
      await more.waitFor({ timeout: 10000 }).catch(() => {});
      const shown = async () => { const text = await bodyText(pg); return rows.filter((r) => text.includes(r.reference)).length; };
      t = await bodyText(pg);
      ok(T('the detail shows the identity'), t.includes(CLIENT_NAME) && /client@example\.test/.test(t) && /Access enabled/i.test(t), t.slice(0, 300));
      const first = await shown();
      ok(T('the detail shows 25 relationships'), first === 25 && (await more.count()) === 1, `shown=${first}`);
      if (sn === 'phone') ok(T('"More relationships" is at least 44×44'), await big(more));
      await more.click();
      for (let i = 0; i < 50 && (await shown()) < 28; i++) await pg.waitForTimeout(100);
      const all = await shown();
      ok(T('then "More relationships" shows the other 3'), all === 28 && (await more.count()) === 0, `shown=${all}`);
      const row = (r) => pg.locator(`[data-testid="relationship-${r.grant}"]`);
      const rowText = async (r) => (await row(r).count()) ? row(r).innerText() : '';
      const rt = await rowText(target);
      ok(T('a relationship shows its reference, event and date, and "Access active"'), rt.includes(target.reference) && /Portrait · 11 Jul 2027/.test(rt) && /Access active/i.test(rt), rt);
      const rv = await rowText(revoked);
      ok(T('the revoked one shows "Access ended" and no revoke'), /Access ended/i.test(rv) && !/Revoke access/i.test(rv) && (await row(revoked).getByRole('button', { name: 'Revoke access' }).count()) === 0, rv);
      t = await bodyText(pg);
      ok(T('27 relationships active, 1 ended'), (t.match(/Access active/gi) || []).length === 27 && (t.match(/Access ended/gi) || []).length === 1);

      // The confirmation names the client and the enquiry; Cancel sends nothing.
      let posts = 0;
      const count = (r) => { if (r.method() === 'POST' && /\/client-access\/.+\/revoke$/.test(r.url())) posts++; };
      pg.on('request', count);
      const revoke = row(target).getByRole('button', { name: 'Revoke access' });
      if (sn === 'phone') ok(T('"Revoke access" is at least 44×44'), await big(revoke));
      await revoke.click();
      const confirmText = `This ends ${CLIENT_NAME}'s access to ${target.reference} and cancels any pending invitations for it.`;
      ok(T('revoke asks for confirmation with the client, the reference and the pending invitations'), (await rowText(target)).includes(confirmText), await rowText(target));
      await row(target).getByRole('button', { name: 'Cancel' }).click();
      ok(T('Cancel closes the confirmation and sends nothing'), posts === 0 && !(await rowText(target)).includes(confirmText) && /Access active/i.test(await rowText(target)));

      if (sn === 'phone') {
        // A dropped connection: the retry message shows, and "Access ended" is never claimed.
        await pg.route('**/client-access/**/revoke', (route) => route.abort('connectionreset'));
        await row(target).getByRole('button', { name: 'Revoke access' }).click();
        await row(target).getByRole('button', { name: 'End access' }).click();
        await waitText(pg, new RegExp(UNAVAILABLE.replace(/\./g, '\\.')));
        const dropText = await rowText(target);
        ok(T('a dropped revoke shows the retry message and keeps "Access active"'), dropText.includes(UNAVAILABLE) && /Access active/i.test(dropText) && !/Access ended/i.test(dropText), dropText);
        ok(T('nothing was revoked by the dropped request'), (await activeGrants()) === 27);
        await pg.unroute('**/client-access/**/revoke');
        posts = 0;
        await row(target).getByRole('button', { name: 'End access' }).click();
      } else {
        // A double click on the confirmation sends one request.
        await row(target).getByRole('button', { name: 'Revoke access' }).click();
        await row(target).getByRole('button', { name: 'End access' }).dblclick();
      }
      for (let i = 0; i < 80 && !/Access ended/i.test(await rowText(target)); i++) await pg.waitForTimeout(100);
      await pg.waitForTimeout(300); // fixed on purpose: proves no second request is sent
      pg.off('request', count);
      const done = await rowText(target);
      ok(T('revoking one shows "Access ended"'), /Access ended/i.test(done) && !/Access active/i.test(done) && !done.includes(UNAVAILABLE), done);
      if (sn === 'desktop') ok(T('a double click on "End access" sends exactly one request'), posts === 1, `posts=${posts}`);
      const after = await activeGrants();
      ok(T('the reporting active_access_grants drops by one'), after === before - 1, `${before} -> ${after}`);
      const list = await staff('GET', `/api/studio/enquiries/${target.id}/client-access`);
      ok(T('the backend holds the grant as revoked'), list.length === 1 && list[0].id === target.grant && !!list[0].revoked_at, JSON.stringify(list));
      const others = await rowText(dropped);
      ok(T('other relationships are untouched'), /Access active/i.test(others), others);
      t = await bodyText(pg);
      ok(T('after the revoke: 26 active, 2 ended'), (t.match(/Access active/gi) || []).length === 26 && (t.match(/Access ended/gi) || []).length === 2);
      ok(T('contacts: no horizontal overflow'), (await overflow(pg)) <= 0, String(await overflow(pg)));
      const closeBtn = pg.getByRole('button', { name: 'Close', exact: true }).last();
      if (sn === 'phone') ok(T('the detail close button is at least 44×44'), await big(closeBtn));
      await closeBtn.click();
      ok(T('closing the detail returns to the client list'), (await pg.getByRole('button', { name: `${CLIENT_NAME}, Access enabled` }).count()) === 1);

      // The revoke refreshed the cache, not only this screen's state: a freshly mounted detail reads
      // the revoked grant from refetched backend data. (Without the grantRevoke invalidation the
      // cached pages, still fresh under the 30 s staleTime, would show the target as active.)
      const listed = (await staff('GET', '/api/studio/contacts')).items.find((c) => c.id === CLIENT_ID);
      const badge = `${CLIENT_NAME}, ${listed && listed.enabled ? 'Access enabled' : 'Access disabled'}`;
      ok(T('after the revoke, the client list badge matches the backend identity (access is per account, not per grant)'),
        !!listed && listed.enabled === true && (await pg.getByRole('button', { name: badge }).count()) === 1, JSON.stringify(listed));
      await pg.getByRole('button', { name: badge }).click();
      await more.waitFor({ timeout: 10000 }).catch(() => {});
      await more.click();
      for (let i = 0; i < 50 && (await shown()) < 28; i++) await pg.waitForTimeout(100);
      const reopened = await rowText(target);
      ok(T('reopened after the revoke, the revoked row reads "Access ended" from refetched data'), /Access ended/i.test(reopened) && !/Access active/i.test(reopened)
        && (await row(target).getByRole('button', { name: 'Revoke access' }).count()) === 0, reopened);
      t = await bodyText(pg);
      ok(T('reopened after the revoke: 26 active, 2 ended'), (t.match(/Access active/gi) || []).length === 26 && (t.match(/Access ended/gi) || []).length === 2);
      await pg.getByRole('button', { name: 'Close', exact: true }).last().click();
    });


    // The Inquiries sections each sign in from a fresh browser context, so nothing of an earlier
    // section's session or cache carries over.
    const fresh = async () => {
      const c = await b.newContext({ viewport: { width: w, height: h } }); const p = watch(await c.newPage()); p.setDefaultTimeout(8000);
      const e = pageErrors(p);
      const go = async (path) => { await p.evaluate((x) => { history.pushState({}, '', x); window.dispatchEvent(new PopStateEvent('popstate')); }, path); };
      return { c, p, e, go };
    };
    const rows = (p) => p.getByRole('button', { name: ROW });
    const rowNames = async (p) => (await rows(p).evaluateAll((els) => els.map((el) => el.getAttribute('aria-label') || '')));
    const waitRows = async (p, n) => { for (let i = 0; i < 100 && (await rows(p).count()) !== n; i++) await p.waitForTimeout(100); };
    const badgeCount = async (p) => {
      const dot = p.getByTestId('nav-badge-inquiries');
      if (!(await dot.count())) return null;
      const m = /^(\d+) new$/.exec((await dot.first().getAttribute('aria-label')) || '');
      return m ? Number(m[1]) : NaN;
    };
    const waitBadge = async (p, n) => { for (let i = 0; i < 100 && (await badgeCount(p)) !== n; i++) await p.waitForTimeout(100); };

    await section('Inquiries list', async () => {
      const { c, p, e, go } = await fresh();
      try {
        await reset(backend);
        await signInStaff(p, base);
        await go('/inquiries');
        await waitText(p, /No enquiries yet\./);
        let t = await bodyText(p);
        ok(T('inquiries: an empty inbox says "No enquiries yet."'), /No enquiries yet\./.test(t) && (await rows(p).count()) === 0, t.slice(0, 300));
        ok(T('inquiries: no seeded enquiries are listed'), !/Nile Bashir|Astrid Lindqvist|Tentative request/i.test(t), t.slice(0, 300));
        ok(T('the nav badge is hidden while there are no new enquiries'), (await badgeCount(p)) === null);

        const seeded = await seed(backend, { enquiries: INBOX });
        await p.reload();
        await waitRows(p, 25);
        const page1 = await rowNames(p);
        const want1 = INBOX.map((x, i) => [x, i]).slice(5).reverse().map(([x]) => `${x.name}, ${statusLabel(x.studio_status)}`);
        ok(T('the list shows the newest 25 enquiries, each with its triage status'), JSON.stringify(page1) === JSON.stringify(want1), JSON.stringify(page1.slice(0, 4)));
        t = await bodyText(p);
        ok(T('a row shows its event and preferred date'), /Family · 30 Sep 2027/.test(t), t.slice(0, 400));
        ok(T('no 6-state chips or transition labels in the list'), !/Tentative request|Awaiting studio|Awaiting client|Needs a human|Take into review|Flag for a human|Close request/i.test(t), t.slice(0, 400));
        const next = p.getByRole('button', { name: 'Next page' });
        if (sn === 'phone') {
          ok(T('"Next page" is at least 44×44'), await big(next));
          ok(T('each status filter is at least 44×44'), (await Promise.all(['All', 'New', 'In review', 'Archived'].map((n) => big(p.getByRole('tab', { name: n, exact: true }))))).every(Boolean));
          ok(T('the search box is at least 44 high'), await big(p.getByRole('textbox', { name: 'Search enquiries' })));
          ok(T('a row is at least 44×44'), await big(rows(p).first()));
        }
        await next.click();
        await waitRows(p, 5);
        const page2 = await rowNames(p);
        ok(T('"Next page" shows the other 5, with the legacy status as stored'), JSON.stringify(page2) === JSON.stringify(['Inbox Case 05, In review', 'Inbox Case 04, New', 'Inbox Case 03, Archived', 'Inbox Case 02, In review', `${INBOX_LEGACY}, legacy_waiting`]), JSON.stringify(page2));
        ok(T('page 2 offers "First page" and no "Next page"'), (await p.getByRole('button', { name: 'First page' }).count()) === 1 && (await next.count()) === 0);

        // Review Focus 1: the cursor is tied to its status filter. Switching the filter on page 2
        // must load page 1 of the new filter and never send the old cursor.
        const sent = [];
        const watch = (r) => { if (/\/api\/studio\/enquiries\?/.test(r.url())) sent.push(r.url()); };
        p.on('request', watch);
        await p.getByRole('tab', { name: 'New', exact: true }).click();
        await waitRows(p, INBOX_NEW);
        await p.waitForTimeout(300); // fixed on purpose: proves the old cursor is never sent
        p.off('request', watch);
        const news = await rowNames(p);
        const wantNew = INBOX.filter((x) => x.studio_status === 'new').map((x) => `${x.name}, New`).reverse();
        t = await bodyText(p);
        ok(T('on page 2, switching the filter to "New" shows page 1 of new enquiries'), JSON.stringify(news) === JSON.stringify(wantNew), JSON.stringify(news));
        ok(T('switching the filter sends no cursor'), sent.length >= 1 && sent.every((u) => /status=new/.test(u) && !/cursor=/.test(u)), JSON.stringify(sent));
        ok(T('switching the filter shows no error alert'), (await p.getByRole('alert').count()) === 0 && !/Invalid enquiry cursor|Refresh the inbox|Request failed/i.test(t), t.slice(0, 300));
        await p.getByRole('tab', { name: 'Archived', exact: true }).click();
        await waitRows(p, 10);
        ok(T('the Archived filter lists only archived enquiries'), (await rowNames(p)).every((n) => n.endsWith(', Archived')) && (await rows(p).count()) === 10);
        await p.getByRole('tab', { name: 'All', exact: true }).click();
        await waitRows(p, 25);
        ok(T('"All" lists page 1 again'), JSON.stringify(await rowNames(p)) === JSON.stringify(want1));

        // Opening a row shows that enquiry from the backend.
        await rows(p).first().click();
        const ref = seeded.enquiries[29].reference;
        await waitText(p, new RegExp(ref));
        t = await bodyText(p);
        ok(T('opening a row shows its reference, email and preferred date'), t.includes(ref) && /enquiry30@example\.test/.test(t) && /30 Sep 2027/.test(t), t.slice(0, 400));
        ok(T('inquiries: no horizontal overflow'), (await overflow(p)) <= 0, String(await overflow(p)));
      } finally {
        ok(T('inquiries list: no runtime errors'), e.length === 0, e.slice(0, 3).join(' || '));
        await c.close();
      }
    });

    await section('Inquiries search', async () => {
      const { c, p, e, go } = await fresh();
      try {
        await reset(backend);
        await seed(backend, { enquiries: INBOX });
        await signInStaff(p, base);
        await go('/inquiries');
        await waitRows(p, 25);
        const box = p.getByRole('textbox', { name: 'Search enquiries' });
        await box.fill('Zephyrine');
        await waitRows(p, 1);
        let names = await rowNames(p);
        ok(T('search for a unique name finds exactly it'), JSON.stringify(names) === JSON.stringify([`${INBOX_UNIQUE}, New`]), JSON.stringify(names));
        await box.fill('Wren');
        await p.getByRole('button', { name: new RegExp(`^${INBOX_LEGACY}, `) }).waitFor({ timeout: 10000 }).catch(() => {});
        await waitRows(p, 1);
        names = await rowNames(p);
        ok(T('search shows "legacy_waiting" for the legacy row'), JSON.stringify(names) === JSON.stringify([`${INBOX_LEGACY}, legacy_waiting`]) && /legacy_waiting/i.test(await bodyText(p)), JSON.stringify(names));
        await box.fill('nomatchtoken');
        await waitText(p, /No enquiries match this filter\./);
        ok(T('a search with no match says "No enquiries match this filter."'), (await rows(p).count()) === 0 && /No enquiries match this filter\./.test(await bodyText(p)));
        // 29 names hold "Inbox"; a status filter narrows the search too.
        await box.fill('Inbox');
        await waitRows(p, 25);
        ok(T('a broad search pages by offset ("Next page")'), (await p.getByRole('button', { name: 'Next page' }).count()) === 1);
        await p.getByRole('button', { name: 'Next page' }).click();
        await waitRows(p, 4);
        ok(T('search page 2 holds the rest'), (await rows(p).count()) === 4, JSON.stringify(await rowNames(p)));
        await p.getByRole('tab', { name: 'In review', exact: true }).click();
        await waitRows(p, 10);
        names = await rowNames(p);
        ok(T('a status filter on a search starts again from its first page'), names.length === 10 && names.every((n) => n.endsWith(', In review')), JSON.stringify(names));
        if (sn === 'phone') {
          // The backend caps the window at offset 10,000; seeding that many is out of reach here,
          // so the flag comes from a routed response.
          await p.route('**/api/studio/operations/enquiries?*', async (route) => {
            const r = await route.fetch(); const body = await r.json();
            await route.fulfill({ response: r, json: { ...body, next_offset: null, window_exhausted: true } });
          });
          await box.fill('Case');
          await waitText(p, /Narrow your search/);
          ok(T('a search past the window says "Narrow your search"'), /Narrow your search/.test(await bodyText(p)));
          await p.unroute('**/api/studio/operations/enquiries?*');
        }
        await p.getByRole('tab', { name: 'All', exact: true }).click();
        await p.getByRole('button', { name: 'Clear search' }).click();
        await waitRows(p, 25);
        ok(T('clearing the search returns to the list'), (await box.inputValue()) === '' && (await rows(p).count()) === 25);
        ok(T('search: no horizontal overflow'), (await overflow(p)) <= 0, String(await overflow(p)));
      } finally {
        ok(T('inquiries search: no runtime errors'), e.length === 0, e.slice(0, 3).join(' || '));
        await c.close();
      }
    });

    await section('Inquiries bulk triage and the new-enquiry count', async () => {
      const { c, p, e, go } = await fresh();
      try {
        await reset(backend);
        const seeded = await seed(backend, { enquiries: INBOX });
        // One picked row (index 21) is saved twice before the page loads, so it is at revision 2 and
        // the bulk body must carry that row's own revision, not a constant.
        for (const rev of [0, 1]) await staff('PATCH', `/api/studio/enquiries/${seeded.enquiries[21].id}`, { expected_revision: rev, studio_note: `Note ${rev + 1}` });
        await signInStaff(p, base);
        await p.evaluate(() => { window.__noReload = true; });
        const before = await reportedNew();
        await waitBadge(p, before);
        ok(T('the nav badge count equals the reporting new_enquiries'), before === INBOX_NEW && (await badgeCount(p)) === before, `badge=${await badgeCount(p)} reported=${before}`);
        await p.getByLabel('Ask Luma').click();
        await waitText(p, new RegExp(`${before} new inquiries waiting`));
        ok(T('the Luma greeting shows the same number'), new RegExp(`${before} new inquiries waiting`).test(await bodyText(p)), (await bodyText(p)).slice(-400));
        await p.getByRole('button', { name: 'Close Luma' }).click();
        await p.getByRole('button', { name: 'Close Luma' }).waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
        await go('/content');
        await waitText(p, new RegExp(`${before} new inquiries waiting`));
        ok(T('Site Content shows the same number'), new RegExp(`${before} new inquiries waiting`).test(await bodyText(p)), (await bodyText(p)).slice(0, 300));

        await go('/inquiries');
        await waitRows(p, 25);
        ok(T('bulk triage: no horizontal overflow'), (await overflow(p)) <= 0, String(await overflow(p)));
        await p.getByRole('button', { name: 'Select', exact: true }).click();
        // Three new enquiries on page 1: indexes 27, 24 and 21.
        const picks = [27, 24, 21];
        for (const i of picks) await p.getByRole('checkbox', { name: `Select ${INBOX[i].name}` }).click();
        const checked = await Promise.all(picks.map((i) => p.getByRole('checkbox', { name: `Select ${INBOX[i].name}` }).getAttribute('aria-checked')));
        ok(T('selected rows are checkboxes with aria-checked="true"'), checked.every((v) => v === 'true'), JSON.stringify(checked));
        ok(T('the selection count shows'), /3 selected/i.test(await bodyText(p)));
        if (sn === 'phone') ok(T('a selection checkbox is at least 44×44'), await big(p.getByRole('checkbox', { name: `Select ${INBOX[27].name}` })));
        // Another session saves one of them first, so its revision is stale.
        const stale = seeded.enquiries[24];
        await staff('PATCH', `/api/studio/enquiries/${stale.id}`, { expected_revision: 0, studio_note: 'Changed elsewhere' });
        await p.getByRole('radio', { name: 'In review', exact: true }).click();
        let posts = 0; let sentBody = null;
        const count = (r) => { if (r.method() === 'POST' && /\/api\/studio\/operations\/bulk-triage$/.test(r.url())) { posts++; sentBody = r.postDataJSON(); } };
        p.on('request', count);
        const apply = p.getByRole('button', { name: 'Apply', exact: true });
        if (sn === 'phone') ok(T('"Apply" is at least 44×44'), await big(apply));
        if (sn === 'desktop') await apply.dblclick(); else await apply.click();
        const results = p.getByTestId('bulk-results');
        await results.waitFor({ timeout: 10000 }).catch(() => {});
        await p.waitForTimeout(300); // fixed on purpose: proves no second request is sent
        p.off('request', count);
        const rt = (await results.count()) ? await results.innerText() : '';
        ok(T('bulk triage shows "Updated" ×2 and "Changed by someone else" ×1'), (rt.match(/Updated/g) || []).length === 2 && (rt.match(/Changed by someone else/g) || []).length === 1, rt);
        const line = async (i) => { const l = p.getByTestId(`bulk-result-${seeded.enquiries[i].id}`); return (await l.count()) ? l.innerText() : ''; };
        ok(T('the stale row is the one "Changed by someone else"'), /Changed by someone else/.test(await line(24)) && /Updated/.test(await line(27)) && /Updated/.test(await line(21)), `${await line(27)} | ${await line(24)} | ${await line(21)}`);
        if (sn === 'desktop') ok(T('a double click on "Apply" sends exactly one request'), posts === 1, `posts=${posts}`);
        // Each item carries the revision its row showed when selected: 0, 0 (stale since) and 2.
        const wantItems = picks.map((i) => ({ id: seeded.enquiries[i].id, expected_revision: i === 21 ? 2 : 0 }));
        ok(T('each bulk item sends its row\'s studio_revision as expected_revision'), !!sentBody && sentBody.studio_status === 'in_review' && JSON.stringify(sentBody.items) === JSON.stringify(wantItems), JSON.stringify(sentBody));
        const saved = await staff('GET', `/api/studio/enquiries/${seeded.enquiries[27].id}`);
        const kept = await staff('GET', `/api/studio/enquiries/${stale.id}`);
        ok(T('the backend holds the two updates and leaves the stale one new'), saved.studio_status === 'in_review' && kept.studio_status === 'new', `${saved.studio_status} ${kept.studio_status}`);
        const after = await reportedNew();
        await waitBadge(p, after);
        ok(T('the badge drops to the reporting new_enquiries after the bulk triage, without a reload'), after === before - 2 && (await badgeCount(p)) === after && (await p.evaluate(() => window.__noReload === true)), `badge=${await badgeCount(p)} reported=${after}`);
        for (let i = 0; i < 100 && !(await rowNames(p)).includes(`${INBOX[27].name}, In review`); i++) await p.waitForTimeout(100);
        ok(T('the list refreshes with the new statuses'), (await rowNames(p)).includes(`${INBOX[27].name}, In review`) && (await rowNames(p)).includes(`${INBOX[24].name}, New`), JSON.stringify((await rowNames(p)).slice(0, 8)));
        await p.getByLabel('Ask Luma').click();
        await waitText(p, new RegExp(`${after} new inquiries waiting`));
        ok(T('the Luma greeting follows the new count'), new RegExp(`${after} new inquiries waiting`).test(await bodyText(p)));
      } finally {
        ok(T('inquiries bulk triage: no runtime errors'), e.length === 0, e.slice(0, 3).join(' || '));
        await c.close();
      }
    });

    if (sn === 'desktop') await section('Inquiries selection cap', async () => {
      // 55 enquiries: 25 + 25 + 5 over three pages. Selecting across pages stops at 50.
      const { c, p, e, go } = await fresh();
      try {
        await reset(backend);
        const cap = Array.from({ length: 55 }, (_, i) => ({ name: `Cap Case ${String(i + 1).padStart(2, '0')}`, preferred_date: '2027-10-01' }));
        await seed(backend, { enquiries: cap });
        await signInStaff(p, base);
        await go('/inquiries');
        const boxes = p.getByRole('checkbox', { name: /^Select Cap Case/ });
        await p.getByRole('button', { name: /^Cap Case 55, / }).waitFor({ timeout: 10000 }).catch(() => {});
        await p.getByRole('button', { name: 'Select', exact: true }).click();
        const selectPage = async () => { const n = await boxes.count(); for (let i = 0; i < n; i++) await boxes.nth(i).click(); };
        await selectPage();
        await p.getByRole('button', { name: 'Next page' }).click();
        await p.getByRole('checkbox', { name: 'Select Cap Case 30' }).waitFor({ timeout: 10000 }).catch(() => {});
        await selectPage();
        ok(T('selecting across pages stops at "50 selected"'), /50 selected/i.test(await bodyText(p)), (await bodyText(p)).slice(0, 400));
        await p.getByRole('button', { name: 'Next page' }).click();
        await p.getByRole('checkbox', { name: 'Select Cap Case 05' }).waitFor({ timeout: 10000 }).catch(() => {});
        const extra = p.getByRole('checkbox', { name: 'Select Cap Case 05' });
        await extra.click({ force: true, timeout: 2000 }).catch(() => {});
        const states = await boxes.evaluateAll((els) => els.map((el) => [el.getAttribute('aria-checked'), el.getAttribute('aria-disabled')]));
        ok(T('past 50, further rows are disabled and stay unchecked'), states.length === 5 && states.every(([checked, disabled]) => checked === 'false' && disabled === 'true') && /50 selected/i.test(await bodyText(p)), JSON.stringify(states));
        let body = null;
        p.on('request', (r) => { if (r.method() === 'POST' && /bulk-triage$/.test(r.url())) body = r.postDataJSON(); });
        await p.getByRole('radio', { name: 'Archived', exact: true }).click();
        await p.getByRole('button', { name: 'Apply', exact: true }).click();
        await p.getByTestId('bulk-results').waitFor({ timeout: 15000 }).catch(() => {});
        ok(T('the bulk POST carries exactly 50 items'), !!body && body.items.length === 50 && new Set(body.items.map((x) => x.id)).size === 50, body ? String(body.items.length) : 'no request');
        ok(T('all 50 are updated'), /50 of 50 changed/.test(await bodyText(p)));
      } finally {
        ok(T('inquiries selection cap: no runtime errors'), e.length === 0, e.slice(0, 3).join(' || '));
        await c.close();
      }
    });

    if (sn === 'desktop') await section('Inquiries failure paths', async () => {
      await reset(backend);
      await seed(backend, { enquiries: INBOX.slice(20) });
      // A bulk triage stopped by lost authorization re-reads the session; an ended session goes to sign-in.
      {
        const { c, p, e, go } = await fresh();
        try {
          await signInStaff(p, base);
          await go('/inquiries');
          await waitRows(p, 10);
          await p.route('**/api/studio/operations/bulk-triage', async (route) => {
            const items = route.request().postDataJSON().items;
            await route.fulfill({ json: { results: items.map((x, i) => ({ id: x.id, outcome: i === 0 ? 'authorization_lost' : 'not_attempted' })), authorization_lost: true } });
          });
          await p.route('**/api/auth/session', (route) => route.fulfill({ status: 401, json: { detail: 'Your session has expired. Please sign in again.' } }));
          await p.getByRole('button', { name: 'Select', exact: true }).click();
          await p.getByRole('checkbox', { name: `Select ${INBOX[29].name}` }).click();
          await p.getByRole('radio', { name: 'Archived', exact: true }).click();
          await p.getByRole('button', { name: 'Apply', exact: true }).click();
          await p.waitForFunction(() => location.pathname === '/sign-in', null, { timeout: 10000 }).catch(() => {});
          await waitText(p, /Your session has expired/);
          const where = await p.evaluate(() => location.pathname + location.search);
          ok(T('authorization_lost re-reads the session and an ended one lands on /sign-in?role=staff with the expiry message'), where === '/sign-in?role=staff' && /Your session has expired\. Please sign in again\./.test(await bodyText(p)), `${where} ${(await bodyText(p)).slice(0, 200)}`);
        } finally {
          ok(T('authorization_lost: no runtime errors'), e.length === 0, e.slice(0, 3).join(' || '));
          await c.close();
        }
      }
      // A list that answers 503 shows the alert after its retries; "Try again" recovers.
      {
        const { c, p, e, go } = await fresh();
        try {
          await signInStaff(p, base);
          const isList = (url) => new URL(url).pathname === '/api/studio/enquiries';
          await p.route(isList, (route) => route.fulfill({ status: 503, json: { detail: 'The database is unavailable.' } }));
          await go('/inquiries');
          const alert = p.getByRole('alert');
          await alert.waitFor({ timeout: 15000 }).catch(() => {});
          const at = (await alert.count()) ? await alert.innerText() : '';
          ok(T('a list that answers 503 shows the unavailable alert, never the raw status'), at.includes(UNAVAILABLE) && !/503|database/i.test(at), at);
          await p.unroute(isList);
          await p.getByRole('button', { name: 'Try again' }).click();
          await waitRows(p, 10);
          ok(T('"Try again" loads the list'), (await rows(p).count()) === 10 && (await p.getByRole('alert').count()) === 0);
        } finally {
          ok(T('list 503: no runtime errors'), e.length === 0, e.slice(0, 3).join(' || '));
          await c.close();
        }
      }
      // While reporting has not answered, the badge is hidden and no greeting says anything about new
      // inquiries: the app does not know. The same once it has failed, with or without an older count.
      const GREETING = /What would you like to work on\?/;
      const COUNT_CLAIM = /(No|\d+) new inquir(y|ies) waiting/i;
      const greetings = async (p, go) => {
        await p.getByLabel('Ask Luma').click();
        await waitText(p, GREETING);
        const luma = await bodyText(p);
        await p.getByRole('button', { name: 'Close Luma' }).click();
        await p.getByRole('button', { name: 'Close Luma' }).waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
        await go('/content');
        await waitText(p, GREETING);
        return { luma, content: await bodyText(p) };
      };
      const silent = (t) => GREETING.test(t) && !COUNT_CLAIM.test(t) && !/Studios\.\s*\./.test(t);
      {
        const { c, p, e, go } = await fresh();
        let release = () => {};
        const held = new Promise((r) => { release = r; });
        try {
          await p.route('**/api/studio/reporting', async (route) => { await held; await route.abort().catch(() => {}); });
          await signInStaff(p, base);
          await p.waitForTimeout(1500); // fixed on purpose: proves no badge shows while reporting is held
          ok(T('while reporting is unanswered, no badge shows'), (await badgeCount(p)) === null);
          const g = await greetings(p, go);
          ok(T('while reporting is unanswered, the Luma greeting leaves the new inquiries out'), silent(g.luma), g.luma.slice(-400));
          ok(T('while reporting is unanswered, the Site Content greeting leaves them out'), silent(g.content), (g.content.match(/Good [^\n]*/) || [''])[0]);
        } finally {
          release();
          await p.waitForTimeout(200); // fixed on purpose: proves no late runtime error
          ok(T('reporting held: no runtime errors'), e.length === 0, e.slice(0, 3).join(' || '));
          await c.close();
        }
      }
      {
        const { c, p, e, go } = await fresh();
        const answer = /\/api\/studio\/reporting$/;
        try {
          await reset(backend);
          await signInStaff(p, base);
          let g = await greetings(p, go);
          ok(T('a real 0 still says "No new inquiries waiting."'), /No new inquiries waiting\./.test(g.luma) && /No new inquiries waiting\./.test(g.content), g.luma.slice(-300));
          let refused = 0;
          await p.route(answer, (route) => { refused++; return route.fulfill({ status: 503, json: { detail: 'Unavailable' } }); });
          await p.evaluate(() => { const now = Date.now; Date.now = () => now() + 31000; window.dispatchEvent(new Event('visibilitychange')); });
          for (let i = 0; i < 100 && refused < 3; i++) await p.waitForTimeout(100);
          await waitText(p, /at Illuminate Studios\. What would/);
          g = await greetings(p, go);
          ok(T('after a failed refresh, neither greeting repeats the old 0'), refused >= 3 && silent(g.luma) && silent(g.content), `refused=${refused} ${g.luma.slice(-300)}`);
        } finally {
          ok(T('reporting failed: no runtime errors'), e.length === 0, e.slice(0, 3).join(' || '));
          await c.close();
        }
      }
    });

    // ── Inquiry detail: triage, conflict reconcile and the planning booking (Task 6) ──
    // Each section seeds its own enquiries and signs in from a fresh context. The detail's status
    // radios are named "Internal status: <status>", apart from the bulk triage radios.
    const radio = (p, label) => p.getByRole('radio', { name: `Internal status: ${label}`, exact: true });
    const noteBox = (p) => p.getByRole('textbox', { name: 'Private studio note' });
    const saveBtn = (p) => p.getByRole('button', { name: 'Save changes', exact: true });
    const createBtn = (p) => p.getByRole('button', { name: 'Create planning booking', exact: true });
    const openBtn = (p) => p.getByRole('button', { name: 'Open booking', exact: true });
    const RECONCILE = 'This changed. Review the latest version.';
    const KEEP = 'Keep my draft against the latest';
    const USE_SAVED = 'Use the saved version';
    const SAVED = 'Changes saved.';
    const openEnquiry = async (p, go, name) => {
      await go('/inquiries');
      const row = p.getByRole('button', { name: new RegExp(`^${name}, `) });
      await row.waitFor({ timeout: 10000 });
      await row.click();
      await noteBox(p).waitFor({ timeout: 10000 });
    };
    const disabled = async (loc) => (await loc.getAttribute('aria-disabled')) === 'true';
    const patchCounter = (p) => {
      const sent = [];
      const on = (r) => { if (r.method() === 'PATCH' && /\/api\/studio\/enquiries\/[^/?]+$/.test(r.url())) sent.push(r.postDataJSON()); };
      p.on('request', on);
      return { sent, stop: () => p.off('request', on) };
    };
    const bookingsFor = async (enquiryId) => (await staff('GET', '/api/studio/bookings?limit=100')).items.filter((x) => x.source_enquiry_id === enquiryId);

    await section('Inquiry triage save', async () => {
      const { c, p, e, go } = await fresh();
      try {
        await reset(backend);
        const seeded = await seed(backend, { enquiries: [{ name: 'Triage Ada', preferred_date: '2027-06-14', event_type: 'Portrait' }] });
        const id = seeded.enquiries[0].id;
        await signInStaff(p, base);
        await openEnquiry(p, go, 'Triage Ada');
        let t = await bodyText(p);
        ok(T('detail: reference, email, preferred date, event and collection'), t.includes(seeded.enquiries[0].reference) && /enquiry1@example\.test/.test(t) && /14 Jun 2027/.test(t) && /Portrait/.test(t) && /Signature/.test(t), t.slice(0, 600));
        ok(T('detail: phone and venue read "Not supplied", consent "Given"'), /Phone\s*Not supplied/i.test(t) && /Venue\s*Not supplied/i.test(t) && /Consent\s*Given/i.test(t), t.slice(0, 600));
        ok(T('detail: no studio update yet, revision 0'), /Last studio update\s*No studio updates yet/i.test(t) && /Revision\s*0\b/i.test(t), t.slice(0, 600));
        ok(T('detail: the internal status shows the stored one'), (await radio(p, 'New').getAttribute('aria-checked')) === 'true' && (await radio(p, 'In review').getAttribute('aria-checked')) === 'false');
        ok(T('"Save changes" is disabled until something changes'), await disabled(saveBtn(p)));
        if (sn === 'phone') {
          ok(T('each internal status choice is at least 44×44'), (await Promise.all(['New', 'In review', 'Archived'].map((n) => big(radio(p, n))))).every(Boolean));
          ok(T('"Save changes" is at least 44×44'), await big(saveBtn(p)));
        }
        const note = 'Called back; wants a June date.';
        await radio(p, 'In review').click();
        await noteBox(p).fill(note);
        ok(T('the chosen status is aria-checked'), (await radio(p, 'In review').getAttribute('aria-checked')) === 'true' && (await radio(p, 'New').getAttribute('aria-checked')) === 'false');
        ok(T('the note shows a character counter'), (await bodyText(p)).includes(`${note.length} / 2,000`), (await bodyText(p)).slice(0, 800));
        // Review Focus 2: a double click on "Save changes" sends exactly one PATCH.
        const counter = patchCounter(p);
        await saveBtn(p).dblclick();
        await waitText(p, /Changes saved\./);
        await p.waitForTimeout(400); // fixed on purpose: proves no second request is sent
        counter.stop();
        t = await bodyText(p);
        ok(T('a triage save shows "Changes saved."'), t.includes(SAVED), t.slice(0, 600));
        ok(T('a double click on "Save changes" sends exactly one PATCH'), counter.sent.length === 1, `patches=${counter.sent.length}`);
        ok(T('the PATCH sends expected_revision (studio_revision), the status and the note'), counter.sent.length >= 1 && JSON.stringify(counter.sent[0]) === JSON.stringify({ expected_revision: 0, studio_status: 'in_review', studio_note: note }), JSON.stringify(counter.sent));
        const held = await staff('GET', `/api/studio/enquiries/${id}`);
        ok(T('the backend holds the status and the note at revision 1'), held.studio_status === 'in_review' && held.studio_note === note && held.studio_revision === 1, JSON.stringify(held));
        await waitText(p, /Revision\s*1\b/);
        ok(T('the detail shows revision 1 and a last studio update'), /Revision\s*1\b/i.test(await bodyText(p)) && !/No studio updates yet/i.test(await bodyText(p)), (await bodyText(p)).slice(0, 600));
        ok(T('after saving, nothing is left to save'), await disabled(saveBtn(p)));
        // The saved triage persists across a reload.
        await p.goto(`${base}/inquiries?inquiry=${id}`);
        await noteBox(p).waitFor({ timeout: 10000 });
        for (let i = 0; i < 50 && (await noteBox(p).inputValue()) !== note; i++) await p.waitForTimeout(100);
        t = await bodyText(p);
        ok(T('after a reload the note and status are still saved'), (await noteBox(p).inputValue()) === note && (await radio(p, 'In review').getAttribute('aria-checked')) === 'true', await noteBox(p).inputValue());
        ok(T('after a reload "Changes saved." is not claimed again'), !t.includes(SAVED));
        // The note stops at 2,000 characters.
        await noteBox(p).fill('x'.repeat(2001));
        ok(T('the note stops at 2,000 characters'), (await noteBox(p).inputValue()).length === 2000 && (await bodyText(p)).includes('2,000 / 2,000'));
        ok(T('triage: no horizontal overflow'), (await overflow(p)) <= 0, String(await overflow(p)));
      } finally {
        ok(T('inquiry triage save: no runtime errors'), e.length === 0, e.slice(0, 3).join(' || '));
        await c.close();
      }
    });

    await section('Inquiry conflict reconcile', async () => {
      const { c, p, e, go } = await fresh();
      try {
        await reset(backend);
        const seeded = await seed(backend, { enquiries: [{ name: 'Conflict Bo', preferred_date: '2027-07-02' }] });
        const id = seeded.enquiries[0].id;
        await signInStaff(p, base);
        await openEnquiry(p, go, 'Conflict Bo');
        await radio(p, 'Archived').click();
        await noteBox(p).fill('My draft note');
        // Another session saves first, so the revision this draft started from is stale.
        await staff('PATCH', `/api/studio/enquiries/${id}`, { expected_revision: 0, studio_status: 'in_review', studio_note: 'Saved elsewhere' });
        await saveBtn(p).click();
        await waitText(p, /This changed\. Review the latest version\./);
        await waitText(p, /Saved elsewhere/);
        let t = await bodyText(p);
        ok(T('a stale save shows the reconcile panel'), t.includes(RECONCILE) && (await p.getByRole('button', { name: KEEP }).count()) === 1 && (await p.getByRole('button', { name: USE_SAVED }).count()) === 1, t.slice(0, 800));
        ok(T('the reconcile panel summarises the saved version'), /Saved elsewhere/.test(t) && /In review/.test(t) && /revision 1\b/i.test(t), t.slice(0, 800));
        ok(T('a stale save keeps the draft (note and status)'), (await noteBox(p).inputValue()) === 'My draft note' && (await radio(p, 'Archived').getAttribute('aria-checked')) === 'true');
        ok(T('a stale save never claims "Changes saved."'), !t.includes(SAVED));
        ok(T('"Save changes" waits for a reconcile choice'), await disabled(saveBtn(p)));
        if (sn === 'phone') ok(T('both reconcile choices are at least 44×44'), (await big(p.getByRole('button', { name: KEEP }))) && (await big(p.getByRole('button', { name: USE_SAVED }))));
        // "Keep my draft against the latest" rebases the draft onto revision 1; the next save lands.
        await p.getByRole('button', { name: KEEP }).click();
        ok(T('"Keep my draft" closes the panel and keeps the draft'), !(await bodyText(p)).includes(RECONCILE) && (await noteBox(p).inputValue()) === 'My draft note' && (await radio(p, 'Archived').getAttribute('aria-checked')) === 'true');
        const counter = patchCounter(p);
        await saveBtn(p).click();
        await waitText(p, /Changes saved\./);
        counter.stop();
        let held = await staff('GET', `/api/studio/enquiries/${id}`);
        ok(T('"Keep my draft" then save writes the draft against the latest revision'), (await bodyText(p)).includes(SAVED) && counter.sent.length === 1 && counter.sent[0].expected_revision === 1
          && held.studio_note === 'My draft note' && held.studio_status === 'archived' && held.studio_revision === 2, `${JSON.stringify(counter.sent)} ${JSON.stringify(held)}`);
        // "Use the saved version" replaces the draft with what is saved, and writes nothing.
        await waitText(p, /Revision\s*2\b/);
        await noteBox(p).fill('Second draft');
        ok(T('editing again clears "Changes saved."'), !(await bodyText(p)).includes(SAVED));
        await staff('PATCH', `/api/studio/enquiries/${id}`, { expected_revision: 2, studio_note: 'Saved again' });
        await saveBtn(p).click();
        await waitText(p, /This changed\. Review the latest version\./);
        await waitText(p, /Saved again/);
        const second = patchCounter(p);
        await p.getByRole('button', { name: USE_SAVED }).click();
        await p.waitForTimeout(300); // fixed on purpose: proves the choice sends nothing
        second.stop();
        t = await bodyText(p);
        held = await staff('GET', `/api/studio/enquiries/${id}`);
        ok(T('"Use the saved version" replaces the draft with the saved note and status'), !t.includes(RECONCILE) && (await noteBox(p).inputValue()) === 'Saved again' && (await radio(p, 'Archived').getAttribute('aria-checked')) === 'true', await noteBox(p).inputValue());
        ok(T('"Use the saved version" writes nothing and claims nothing'), second.sent.length === 0 && held.studio_revision === 3 && held.studio_note === 'Saved again' && !t.includes(SAVED), JSON.stringify(held));
        ok(T('after "Use the saved version" there is nothing to save'), await disabled(saveBtn(p)));
        ok(T('reconcile: no horizontal overflow'), (await overflow(p)) <= 0, String(await overflow(p)));
      } finally {
        ok(T('inquiry conflict reconcile: no runtime errors'), e.length === 0, e.slice(0, 3).join(' || '));
        await c.close();
      }
    });

    await section('Inquiry reconcile after a failed refresh', async () => {
      // After a 409 the detail is re-read. If that read fails, the cached copy is stale: neither
      // choice may act on it. The panel shows the load error and a retry; the draft is kept.
      const { c, p, e, go } = await fresh();
      try {
        await reset(backend);
        const seeded = await seed(backend, { enquiries: [{ name: 'Refresh Cy', preferred_date: '2027-07-04' }] });
        const id = seeded.enquiries[0].id;
        await signInStaff(p, base);
        await openEnquiry(p, go, 'Refresh Cy');
        await noteBox(p).fill('Draft through a failed refresh');
        await staff('PATCH', `/api/studio/enquiries/${id}`, { expected_revision: 0, studio_note: 'Saved before the refresh' });
        const isDetail = (url) => new URL(url).pathname === `/api/studio/enquiries/${id}`;
        await p.route(isDetail, (route) => (route.request().method() === 'GET'
          ? route.fulfill({ status: 503, json: { detail: 'Studio access is temporarily unavailable. Please try again.' } })
          : route.continue()));
        await saveBtn(p).click();
        await waitText(p, /This changed\. Review the latest version\./);
        const panel = p.getByTestId('reconcile-panel');
        const retry = panel.getByRole('button', { name: 'Try again', exact: true });
        await retry.waitFor({ timeout: 15000 }).catch(() => {});
        let t = (await panel.count()) ? await panel.innerText() : '';
        ok(T('a failed refresh after a 409 shows the load error in the reconcile panel, with "Try again"'), t.includes(UNAVAILABLE) && (await retry.count()) === 1, t);
        ok(T('a failed refresh leaves both reconcile choices disabled'), (await disabled(p.getByRole('button', { name: KEEP }))) && (await disabled(p.getByRole('button', { name: USE_SAVED }))));
        ok(T('a failed refresh keeps the draft'), (await noteBox(p).inputValue()) === 'Draft through a failed refresh');
        if (sn === 'phone' && (await retry.count())) ok(T('the reconcile "Try again" is at least 44×44'), await big(retry));
        await p.unroute(isDetail);
        if (await retry.count()) await retry.click();
        await waitText(p, /Saved before the refresh/);
        for (let i = 0; i < 50 && (await disabled(p.getByRole('button', { name: KEEP }))); i++) await p.waitForTimeout(100);
        t = (await panel.count()) ? await panel.innerText() : '';
        ok(T('"Try again" loads the saved version and enables both choices'), /Saved before the refresh/.test(t) && /revision 1\b/i.test(t) && !t.includes(UNAVAILABLE)
          && !(await disabled(p.getByRole('button', { name: KEEP }))) && !(await disabled(p.getByRole('button', { name: USE_SAVED }))), t);
        ok(T('the draft is still kept after the retry'), (await noteBox(p).inputValue()) === 'Draft through a failed refresh');
        await p.getByRole('button', { name: KEEP }).click();
        const counter = patchCounter(p);
        await saveBtn(p).click();
        await waitText(p, /Changes saved\./);
        counter.stop();
        const held = await staff('GET', `/api/studio/enquiries/${id}`);
        ok(T('then "Keep my draft" saves against the fresh revision'), counter.sent.length === 1 && counter.sent[0].expected_revision === 1 && held.studio_note === 'Draft through a failed refresh', `${JSON.stringify(counter.sent)} ${JSON.stringify(held)}`);
      } finally {
        ok(T('inquiry reconcile after a failed refresh: no runtime errors'), e.length === 0, e.slice(0, 3).join(' || '));
        await c.close();
      }
    });

    await section('Inquiry save network drop', async () => {
      // Review Focus 4: a save that never reaches the backend keeps the draft, shows the retryable
      // message and never claims "Changes saved."
      const { c, p, e, go } = await fresh();
      try {
        await reset(backend);
        const seeded = await seed(backend, { enquiries: [{ name: 'Drop Cy', preferred_date: '2027-09-09' }] });
        const id = seeded.enquiries[0].id;
        await signInStaff(p, base);
        await openEnquiry(p, go, 'Drop Cy');
        await radio(p, 'In review').click();
        await noteBox(p).fill('Kept through a drop');
        const isPatch = (url) => /\/api\/studio\/enquiries\/[^/?]+$/.test(new URL(url).pathname);
        let mode = 'abort';
        // Each failure is held for 1.5 s first, so a "Changes saved." shown while the save is
        // still pending (an optimistic claim) is seen by the polling below.
        await p.route(isPatch, async (route) => {
          if (route.request().method() !== 'PATCH') return route.continue();
          await new Promise((r) => setTimeout(r, 1500));
          if (mode === 'abort') return route.abort('connectionreset');
          return route.fulfill({ status: 503, json: { detail: 'Studio access is temporarily unavailable. Please try again.' } });
        });
        const neverSaved = async () => {
          let seen = 0;
          for (let i = 0; i < 14; i++) { if ((await bodyText(p)).includes(SAVED)) seen++; await p.waitForTimeout(100); }
          return seen === 0;
        };
        await saveBtn(p).click();
        ok(T('while a dropped save is pending, "Changes saved." never shows'), await neverSaved());
        await waitText(p, new RegExp(UNAVAILABLE.replace(/\./g, '\\.')));
        let t = await bodyText(p);
        const alerts = await p.getByRole('alert').allInnerTexts();
        ok(T('a dropped save shows the retryable unavailable message as an alert'), alerts.some((a) => a.includes(UNAVAILABLE)), JSON.stringify(alerts));
        ok(T('a dropped save keeps the draft'), (await noteBox(p).inputValue()) === 'Kept through a drop' && (await radio(p, 'In review').getAttribute('aria-checked')) === 'true');
        ok(T('a dropped save never claims "Changes saved."'), !t.includes(SAVED), t.slice(0, 600));
        ok(T('a dropped save can be retried'), !(await disabled(saveBtn(p))));
        mode = '503';
        await saveBtn(p).click();
        ok(T('while a save answered 503 is pending, "Changes saved." never shows'), await neverSaved());
        await waitText(p, new RegExp(UNAVAILABLE.replace(/\./g, '\\.')));
        await p.waitForTimeout(300); // fixed on purpose: proves neither "saved" nor a raw status follows the message
        t = await bodyText(p);
        ok(T('a 503 save shows the unavailable message, never a raw status, and keeps the draft'), t.includes(UNAVAILABLE) && !/\b503\b|Request failed/.test(t) && !t.includes(SAVED) && (await noteBox(p).inputValue()) === 'Kept through a drop', t.slice(0, 600));
        let held = await staff('GET', `/api/studio/enquiries/${id}`);
        ok(T('nothing was saved by the failed requests'), held.studio_revision === 0 && held.studio_note === '' && held.studio_status === 'new', JSON.stringify(held));
        await p.unroute(isPatch);
        await saveBtn(p).click();
        await waitText(p, /Changes saved\./);
        t = await bodyText(p);
        held = await staff('GET', `/api/studio/enquiries/${id}`);
        ok(T('retrying once the studio answers saves the draft'), t.includes(SAVED) && !t.includes(UNAVAILABLE) && held.studio_note === 'Kept through a drop' && held.studio_status === 'in_review' && held.studio_revision === 1, JSON.stringify(held));
      } finally {
        ok(T('inquiry save network drop: no runtime errors'), e.length === 0, e.slice(0, 3).join(' || '));
        await c.close();
      }
    });

    await section('Inquiry reconcile keeps a colleague\'s change', async () => {
      // "Keep my draft" keeps only what the user changed: a field they never touched takes the
      // colleague's saved value, so the next save cannot revert it.
      const { c, p, e, go } = await fresh();
      try {
        await reset(backend);
        const seeded = await seed(backend, { enquiries: [{ name: 'Keep Ivy', preferred_date: '2027-03-03', studio_status: 'legacy_waiting' }, { name: 'Keep Hal', preferred_date: '2027-03-04' }] });
        const [ivy, hal] = seeded.enquiries;
        await signInStaff(p, base);
        await openEnquiry(p, go, 'Keep Hal');
        await noteBox(p).fill('My note only');
        await staff('PATCH', `/api/studio/enquiries/${hal.id}`, { expected_revision: 0, studio_status: 'archived' });
        await saveBtn(p).click();
        await waitText(p, /This changed\. Review the latest version\./);
        await p.getByRole('button', { name: KEEP }).waitFor({ timeout: 10000 });
        for (let i = 0; i < 50 && (await disabled(p.getByRole('button', { name: KEEP }))); i++) await p.waitForTimeout(100);
        const panelBox = await p.getByTestId('reconcile-panel').boundingBox();
        const saveBox = await saveBtn(p).boundingBox();
        ok(T('the reconcile panel sits above "Save changes"'), !!panelBox && !!saveBox && panelBox.y < saveBox.y, `${panelBox && panelBox.y} vs ${saveBox && saveBox.y}`);
        await p.getByRole('button', { name: KEEP }).click();
        ok(T('"Keep my draft" takes the colleague\'s status for a field the user never touched'), (await radio(p, 'Archived').getAttribute('aria-checked')) === 'true' && (await noteBox(p).inputValue()) === 'My note only');
        let counter = patchCounter(p);
        await saveBtn(p).click();
        await waitText(p, /Changes saved\./);
        counter.stop();
        let held = await staff('GET', `/api/studio/enquiries/${hal.id}`);
        ok(T('the save after "Keep my draft" sends only the note'), counter.sent.length === 1 && JSON.stringify(counter.sent[0]) === JSON.stringify({ expected_revision: 1, studio_note: 'My note only' }), JSON.stringify(counter.sent));
        ok(T('the backend holds the colleague\'s Archived and the user\'s note'), held.studio_status === 'archived' && held.studio_note === 'My note only' && held.studio_revision === 2, JSON.stringify(held));
        // A legacy status: the "Stored as" hint goes once a rebase brings a triage status.
        await openEnquiry(p, go, 'Keep Ivy');
        ok(T('a legacy status shows the "Stored as" hint'), /Stored as "legacy_waiting"/.test(await bodyText(p)));
        await noteBox(p).fill('Legacy note');
        await staff('PATCH', `/api/studio/enquiries/${ivy.id}`, { expected_revision: 0, studio_status: 'in_review' });
        await saveBtn(p).click();
        await waitText(p, /This changed\. Review the latest version\./);
        for (let i = 0; i < 50 && (await disabled(p.getByRole('button', { name: KEEP }))); i++) await p.waitForTimeout(100);
        await p.getByRole('button', { name: KEEP }).click();
        ok(T('after the rebase the stale "Stored as" hint is gone and In review is chosen'), !/Stored as "legacy_waiting"/.test(await bodyText(p)) && (await radio(p, 'In review').getAttribute('aria-checked')) === 'true');
        counter = patchCounter(p);
        await saveBtn(p).click();
        await waitText(p, /Changes saved\./);
        counter.stop();
        held = await staff('GET', `/api/studio/enquiries/${ivy.id}`);
        ok(T('the legacy enquiry keeps the colleague\'s In review and gains the note'), counter.sent.length === 1 && !('studio_status' in counter.sent[0]) && held.studio_status === 'in_review' && held.studio_note === 'Legacy note', `${JSON.stringify(counter.sent)} ${JSON.stringify(held)}`);
      } finally {
        ok(T('inquiry reconcile keeps a colleague\'s change: no runtime errors'), e.length === 0, e.slice(0, 3).join(' || '));
        await c.close();
      }
    });

    await section('Inquiry fresh data and the draft', async () => {
      // A refetch of the detail (here the one creating the planning booking triggers) replaces the
      // form only while it holds no unsaved change.
      const { c, p, e, go } = await fresh();
      try {
        await reset(backend);
        const seeded = await seed(backend, { enquiries: [{ name: 'Fresh Jo', preferred_date: '2027-02-02' }, { name: 'Fresh Kit', preferred_date: '2027-02-03' }] });
        const [jo, kit] = seeded.enquiries;
        await signInStaff(p, base);
        const refetchedTo = async (rev) => { for (let i = 0; i < 80 && !new RegExp(`Revision\\s*${rev}\\b`, 'i').test(await bodyText(p)); i++) await p.waitForTimeout(100); return new RegExp(`Revision\\s*${rev}\\b`, 'i').test(await bodyText(p)); };
        await openEnquiry(p, go, 'Fresh Kit');
        await noteBox(p).fill('Unsaved draft');
        await staff('PATCH', `/api/studio/enquiries/${kit.id}`, { expected_revision: 0, studio_status: 'in_review', studio_note: 'Colleague note' });
        await createBtn(p).waitFor({ timeout: 10000 });
        await createBtn(p).click();
        await openBtn(p).waitFor({ timeout: 10000 }).catch(() => {});
        const fetched = await refetchedTo(1);
        ok(T('a refetch while the note holds an unsaved change keeps the draft'), fetched && (await noteBox(p).inputValue()) === 'Unsaved draft', `refetched=${fetched} note=${await noteBox(p).inputValue()}`);
        await saveBtn(p).click();
        await waitText(p, /This changed\. Review the latest version\./);
        const t = await bodyText(p);
        ok(T('saving that draft opens the reconcile panel, not a silent overwrite'), t.includes(RECONCILE) && !t.includes(SAVED) && (await staff('GET', `/api/studio/enquiries/${kit.id}`)).studio_note === 'Colleague note', t.slice(0, 600));
        // A draft undone back to what it started from is clean: the form takes the newer version.
        await openEnquiry(p, go, 'Fresh Jo');
        await noteBox(p).fill('temporary');
        await staff('PATCH', `/api/studio/enquiries/${jo.id}`, { expected_revision: 0, studio_status: 'archived' });
        await createBtn(p).waitFor({ timeout: 10000 });
        await createBtn(p).click();
        await openBtn(p).waitFor({ timeout: 10000 }).catch(() => {});
        await refetchedTo(1);
        await noteBox(p).fill('');
        for (let i = 0; i < 30 && (await radio(p, 'Archived').getAttribute('aria-checked')) !== 'true'; i++) await p.waitForTimeout(100);
        ok(T('an undone draft takes the newer saved version, with nothing to save'), (await radio(p, 'Archived').getAttribute('aria-checked')) === 'true' && (await disabled(saveBtn(p))));
        await noteBox(p).fill('after');
        await saveBtn(p).click();
        await waitText(p, /Changes saved\.|This changed\./);
        const held = await staff('GET', `/api/studio/enquiries/${jo.id}`);
        ok(T('and the next save lands on the newer revision'), (await bodyText(p)).includes(SAVED) && held.studio_status === 'archived' && held.studio_note === 'after' && held.studio_revision === 2, JSON.stringify(held));
      } finally {
        ok(T('inquiry fresh data and the draft: no runtime errors'), e.length === 0, e.slice(0, 3).join(' || '));
        await c.close();
      }
    });

    await section('Inquiry unsaved draft', async () => {
      // An unsaved note is never dropped by a switch: a clicked row, a search, a refetched list or
      // the phone's "All inquiries" (review finding R6). Each case has a fresh page. An ?inquiry=
      // link is not driven here: a popstate to one rebuilds the whole screen.
      const NOTICE = 'Save, discard or reconcile your changes first.';
      const UNSAVED = 'Unsaved words';
      const discardBtn = (p) => p.getByRole('button', { name: 'Discard changes', exact: true });
      const backBtn = (p) => p.getByRole('button', { name: 'All inquiries', exact: true });
      const row = (p, name) => p.getByRole('button', { name: new RegExp(`^${name}, `) });
      // Which enquiry the reader shows, by its email (the list shows none).
      const shows = async (p, email) => (await bodyText(p)).includes(email);
      const waitShows = async (p, email) => { for (let i = 0; i < 80 && !(await shows(p, email)); i++) await p.waitForTimeout(100); return shows(p, email); };
      // Fixed on purpose: proves the reader is NOT replaced, with room for a debounced search and
      // the read that would replace it.
      const settle = (p) => p.waitForTimeout(1200);
      const ANN = 'enquiry1@example.test';
      const BEA = 'enquiry2@example.test';
      const draftCase = async (how, run) => {
        const { c, p, e, go } = await fresh();
        try {
          await reset(backend);
          const seeded = await seed(backend, { enquiries: [{ name: 'Older Ann', preferred_date: '2027-05-01' }, { name: 'Newest Bea', preferred_date: '2027-05-02' }] });
          await signInStaff(p, base);
          await go('/inquiries');
          if (w < 900) await row(p, 'Newest Bea').click();
          await noteBox(p).waitFor({ timeout: 10000 });
          await waitShows(p, BEA);
          await noteBox(p).fill(UNSAVED);
          await run({ p, seeded });
        } catch (err) {
          res.push(`FAIL  [${sn}] unsaved draft, ${how} ABORTED: ${String(err).split('\n').slice(0, 3).join(' | ').slice(0, 400)}`);
        } finally {
          ok(T(`unsaved draft, ${how}: no runtime errors`), e.length === 0, e.slice(0, 3).join(' || '));
          await c.close();
        }
      };
      const kept = async (p, how) => {
        const value = (await noteBox(p).count()) ? await noteBox(p).inputValue() : '(no note box)';
        ok(T(`${how} keeps the unsaved note`), value === UNSAVED && (await shows(p, BEA)), JSON.stringify(value));
      };
      const noticeGone = async (p) => { for (let i = 0; i < 30 && (await bodyText(p)).includes(NOTICE); i++) await p.waitForTimeout(100); return !(await bodyText(p)).includes(NOTICE); };
      const refused = async (p, how) => ok(T(`${how}: a refused switch says why`), (await bodyText(p)).includes(NOTICE), (await bodyText(p)).slice(0, 600));

      if (w < 900) {
        await draftCase('"All inquiries"', async ({ p }) => {
          await backBtn(p).click();
          await settle(p);
          await kept(p, '"All inquiries"');
          await refused(p, '"All inquiries"');
          ok(T('"Discard changes" is at least 44×44'), await big(discardBtn(p)));
          await discardBtn(p).click();
          ok(T('"Discard changes" restores the saved note and clears the notice'), (await noteBox(p).inputValue()) === '' && (await noticeGone(p)) && (await discardBtn(p).count()) === 0);
          await backBtn(p).click();
          await row(p, 'Older Ann').click();
          ok(T('after discarding, "All inquiries" goes back and another enquiry opens'), await waitShows(p, ANN));
        });
        return;
      }

      await draftCase('a clicked row', async ({ p }) => {
        await row(p, 'Older Ann').click();
        await settle(p);
        await kept(p, 'clicking another enquiry');
        await refused(p, 'clicking another enquiry');
        await radio(p, 'Archived').click();
        await discardBtn(p).click();
        ok(T('"Discard changes" restores the saved note and status'), (await noteBox(p).inputValue()) === '' && (await radio(p, 'New').getAttribute('aria-checked')) === 'true' && (await disabled(saveBtn(p))));
        ok(T('"Discard changes" leaves no notice and no discard button'), (await noticeGone(p)) && (await discardBtn(p).count()) === 0);
        await row(p, 'Older Ann').click();
        ok(T('after discarding, another enquiry opens'), await waitShows(p, ANN));
      });

      await draftCase('a save', async ({ p }) => {
        await saveBtn(p).click();
        await waitText(p, /Changes saved\./);
        await row(p, 'Older Ann').click();
        ok(T('after saving, another enquiry opens'), await waitShows(p, ANN));
      });

      await draftCase('a search', async ({ p }) => {
        await p.getByRole('textbox', { name: 'Search enquiries' }).fill('Older');
        for (let i = 0; i < 80 && (await row(p, 'Newest Bea').count()); i++) await p.waitForTimeout(100);
        await settle(p);
        ok(T('the search lists only the older enquiry'), (await row(p, 'Older Ann').count()) === 1 && (await row(p, 'Newest Bea').count()) === 0);
        await kept(p, 'a search');
      });

      await draftCase('a refetched list', async ({ p }) => {
        await seed(backend, { enquiries: [{ name: 'Later Cy', preferred_date: '2027-05-03' }] });
        // A bulk triage of the other enquiry refetches the list, which now leads with the new one.
        await p.getByRole('button', { name: 'Select', exact: true }).click();
        await p.getByRole('checkbox', { name: 'Select Older Ann' }).click();
        await p.getByRole('radio', { name: 'In review', exact: true }).click();
        await p.getByRole('button', { name: 'Apply', exact: true }).click();
        await row(p, 'Later Cy').waitFor({ timeout: 10000 });
        await settle(p);
        await kept(p, 'a refetched list');
      });

      await draftCase('an open conflict', async ({ p, seeded }) => {
        await staff('PATCH', `/api/studio/enquiries/${seeded.enquiries[1].id}`, { expected_revision: 0, studio_note: 'Colleague note' });
        await saveBtn(p).click();
        await waitText(p, /This changed\. Review the latest version\./);
        // Undone by hand there is nothing to save, but the conflict is still to be reconciled.
        await noteBox(p).fill('');
        await row(p, 'Older Ann').click();
        await settle(p);
        ok(T('an open conflict refuses a switch'), (await shows(p, BEA)) && (await bodyText(p)).includes(NOTICE));
        await p.getByRole('button', { name: USE_SAVED }).click();
        await row(p, 'Older Ann').click();
        ok(T('after reconciling, another enquiry opens'), await waitShows(p, ANN));
      });

      await draftCase('a conflict whose reload fails', async ({ p, seeded }) => {
        const id = seeded.enquiries[1].id;
        await staff('PATCH', `/api/studio/enquiries/${id}`, { expected_revision: 0, studio_note: 'Colleague note' });
        await p.route((url) => new URL(url).pathname === `/api/studio/enquiries/${id}`, (route) => (route.request().method() === 'GET'
          ? route.fulfill({ status: 503, json: { detail: 'Studio access is temporarily unavailable. Please try again.' } })
          : route.continue()));
        await saveBtn(p).click();
        const drop = p.getByRole('button', { name: 'Discard my draft', exact: true });
        await drop.waitFor({ timeout: 15000 });
        await drop.click();
        await row(p, 'Older Ann').click();
        ok(T('"Discard my draft" frees a conflict that cannot reload, and another enquiry opens'), await waitShows(p, ANN));
      });
    });

    await section('Inquiry planning booking', async () => {
      const { c, p, e, go } = await fresh();
      try {
        await reset(backend);
        // Booking Eve already has a planning booking; Booking Di has none.
        const seeded = await seed(backend, {
          enquiries: [{ name: 'Booking Di', preferred_date: '2027-08-21', event_type: 'Family' }, { name: 'Booking Eve', preferred_date: '2027-10-03' }],
          bookings: [{ enquiry: 1, state: 'planning', scheduled_date: '2027-10-03' }],
        });
        const [di, eve] = seeded.enquiries;
        const eveBooking = seeded.bookings[0].id;
        await signInStaff(p, base);
        const listUrls = [];
        p.on('request', (r) => { if (r.method() === 'GET' && new URL(r.url()).pathname === '/api/studio/bookings') listUrls.push(new URL(r.url()).search); });
        await openEnquiry(p, go, 'Booking Di');
        await createBtn(p).waitFor({ timeout: 10000 }).catch(() => {});
        ok(T('an enquiry with no booking offers "Create planning booking", not "Open booking"'), (await createBtn(p).count()) === 1 && (await openBtn(p).count()) === 0);
        ok(T('the booking lookup reads the bookings list by update, 100 to a page'), listUrls.length >= 1 && listUrls.every((s) => /order=updated/.test(s) && /limit=100/.test(s)), JSON.stringify(listUrls));
        if (sn === 'phone') ok(T('"Create planning booking" is at least 44×44'), await big(createBtn(p)));
        // Review Focus 2: a double click creates exactly one booking.
        let posts = 0; const created = [];
        const count = async (r) => { if (r.method() === 'POST' && /\/api\/studio\/enquiries\/[^/]+\/booking$/.test(r.url())) { posts++; } };
        const answer = async (r) => { if (r.request().method() === 'POST' && /\/booking$/.test(r.url()) && r.ok()) created.push((await r.json()).id); };
        p.on('request', count); p.on('response', answer);
        await createBtn(p).dblclick();
        await openBtn(p).waitFor({ timeout: 10000 }).catch(() => {});
        await p.waitForTimeout(400); // fixed on purpose: proves no second create is sent
        p.off('request', count); p.off('response', answer);
        const mine = await bookingsFor(di.id);
        ok(T('a double click on "Create planning booking" sends one request and creates one booking'), posts === 1 && mine.length === 1, `posts=${posts} bookings=${mine.length}`);
        ok(T('the new booking is a planning booking on the enquiry\'s date'), mine.length === 1 && mine[0].state === 'planning' && mine[0].scheduled_date === '2027-08-21' && mine[0].reference === di.reference, JSON.stringify(mine));
        ok(T('then "Open booking" shows instead of "Create planning booking"'), (await openBtn(p).count()) === 1 && (await createBtn(p).count()) === 0);
        // The backend's create is idempotent: a repeated create returns the same booking.
        const again = await staff('POST', `/api/studio/enquiries/${di.id}/booking`, {});
        ok(T('a repeated create returns the same booking'), mine.length === 1 && again.id === mine[0].id && created[0] === mine[0].id && (await bookingsFor(di.id)).length === 1, `${again.id} vs ${mine[0] && mine[0].id}`);
        if (sn === 'phone') ok(T('"Open booking" is at least 44×44'), await big(openBtn(p)));
        await openBtn(p).click();
        await p.waitForFunction(() => location.pathname === '/bookings', null, { timeout: 10000 }).catch(() => {});
        const where = await p.evaluate(() => location.pathname + location.search);
        ok(T('"Open booking" goes to /bookings?id=<booking id>'), mine.length === 1 && where === `/bookings?id=${mine[0].id}`, where);
        // Reopened from a full reload, the enquiry finds its booking in the bookings list.
        await p.goto(`${base}/inquiries?inquiry=${di.id}`);
        await noteBox(p).waitFor({ timeout: 10000 });
        await openBtn(p).waitFor({ timeout: 10000 }).catch(() => {});
        ok(T('reopening the enquiry shows "Open booking", not "Create"'), (await openBtn(p).count()) === 1 && (await createBtn(p).count()) === 0);
        // A seeded booking is found the same way.
        await p.goto(`${base}/inquiries?inquiry=${eve.id}`);
        await noteBox(p).waitFor({ timeout: 10000 });
        await openBtn(p).waitFor({ timeout: 10000 }).catch(() => {});
        ok(T('an enquiry with an existing booking shows "Open booking"'), (await openBtn(p).count()) === 1 && (await createBtn(p).count()) === 0);
        await openBtn(p).click();
        await p.waitForFunction(() => location.pathname === '/bookings', null, { timeout: 10000 }).catch(() => {});
        ok(T('"Open booking" opens the existing booking\'s id'), (await p.evaluate(() => location.search)) === `?id=${eveBooking}`, await p.evaluate(() => location.search));
        // When the capped list misses the booking, "Create" returns the existing one: no duplicate.
        const isList = (url) => new URL(url).pathname === '/api/studio/bookings';
        await p.route(isList, (route) => route.fulfill({ json: { items: [], next_cursor: null } }));
        await p.goto(`${base}/inquiries?inquiry=${eve.id}`);
        await noteBox(p).waitFor({ timeout: 10000 });
        await createBtn(p).waitFor({ timeout: 10000 }).catch(() => {});
        await createBtn(p).click();
        await openBtn(p).waitFor({ timeout: 10000 }).catch(() => {});
        const eves = await bookingsFor(eve.id);
        ok(T('a create for a booking the list missed returns that booking, with no duplicate'), (await openBtn(p).count()) === 1 && eves.length === 1 && eves[0].id === eveBooking, JSON.stringify(eves));
        await openBtn(p).click();
        await p.waitForFunction(() => location.pathname === '/bookings', null, { timeout: 10000 }).catch(() => {});
        ok(T('and "Open booking" opens it'), (await p.evaluate(() => location.search)) === `?id=${eveBooking}`, await p.evaluate(() => location.search));
        await p.unroute(isList);
      } finally {
        ok(T('inquiry planning booking: no runtime errors'), e.length === 0, e.slice(0, 3).join(' || '));
        await c.close();
      }
    });

    if (sn === 'desktop') await section('Inquiry booking failure paths', async () => {
      const { c, p, e, go } = await fresh();
      try {
        await reset(backend);
        const seeded = await seed(backend, { enquiries: [{ name: 'Booking Fay', preferred_date: '2027-11-11' }] });
        await signInStaff(p, base);
        // A dropped create shows the retry message and never claims a booking.
        await p.route('**/api/studio/enquiries/*/booking', (route) => route.abort('connectionreset'));
        await openEnquiry(p, go, 'Booking Fay');
        await createBtn(p).waitFor({ timeout: 10000 });
        await createBtn(p).click();
        await waitText(p, new RegExp(UNAVAILABLE.replace(/\./g, '\\.')));
        ok(T('a dropped create shows the unavailable message and keeps "Create planning booking"'), (await bodyText(p)).includes(UNAVAILABLE) && (await createBtn(p).count()) === 1 && (await openBtn(p).count()) === 0);
        await p.unroute('**/api/studio/enquiries/*/booking');
        await createBtn(p).click();
        await openBtn(p).waitFor({ timeout: 10000 }).catch(() => {});
        ok(T('retrying the create then shows "Open booking"'), (await openBtn(p).count()) === 1 && !(await bodyText(p)).includes(UNAVAILABLE) && (await bookingsFor(seeded.enquiries[0].id)).length === 1);
        // A bookings list that cannot load says so, with a retry, and offers no booking action.
        await reset(backend);
        const other = await seed(backend, { enquiries: [{ name: 'Booking Gus', preferred_date: '2027-11-12' }] });
        const isList = (url) => new URL(url).pathname === '/api/studio/bookings';
        await p.route(isList, (route) => route.fulfill({ status: 503, json: { detail: 'Studio access is temporarily unavailable. Please try again.' } }));
        await p.goto(`${base}/inquiries?inquiry=${other.enquiries[0].id}`);
        await noteBox(p).waitFor({ timeout: 10000 });
        await waitText(p, new RegExp(UNAVAILABLE.replace(/\./g, '\\.')));
        ok(T('a bookings list that answers 503 shows the unavailable message, not a raw status'), (await bodyText(p)).includes(UNAVAILABLE) && !/\b503\b/.test(await bodyText(p)) && (await openBtn(p).count()) === 0);
        await p.unroute(isList);
        await p.getByRole('button', { name: 'Check again', exact: true }).click();
        await createBtn(p).waitFor({ timeout: 10000 }).catch(() => {});
        ok(T('"Check again" loads the booking lookup'), (await createBtn(p).count()) === 1);
      } finally {
        ok(T('inquiry booking failure paths: no runtime errors'), e.length === 0, e.slice(0, 3).join(' || '));
        await c.close();
      }
    });

    // ── Bookings: list and detail (Task 7) ──
    // Each section seeds its own bookings and signs in from a fresh context. Rows are buttons named
    // "Booking <reference>, <client>, <stage>"; the detail's fields and actions are named below.
    const STAGE = { planning: 'Planning', confirmed: 'Confirmed', preparation: 'Preparation', shoot: 'Shoot', gallery_preparation: 'Selected-gallery preparation', delivered: 'Delivered', cancelled: 'Cancelled' };
    const STATES = Object.keys(STAGE);
    const CONFIRM_REFUSED = 'Confirmation is unavailable until resource capacity, scheduling, approval, contract and payment checks are implemented.';
    const BLOCKED = 'Save or discard your detail changes before changing the booking stage.';
    const LEAVE = 'Save, discard or reconcile your changes first.';
    const SEEDED_NAMES = /Whitfield|Marchetti|Okonkwo|Chen · Mira|Aldridge|Holloway/;
    const bookingRows = (p) => p.getByRole('button', { name: /^Booking IS-[0-9A-F]{12}, / });
    const bookingRowNames = async (p) => bookingRows(p).evaluateAll((els) => els.map((el) => el.getAttribute('aria-label') || ''));
    const waitBookingRows = async (p, test) => { for (let i = 0; i < 100 && !test(await bookingRowNames(p)); i++) await p.waitForTimeout(100); return bookingRowNames(p); };
    const locationBox = (p) => p.getByRole('textbox', { name: 'Location', exact: true });
    const dateBox = (p) => p.getByRole('textbox', { name: 'Planned date', exact: true });
    const staffNoteBox = (p) => p.getByRole('textbox', { name: 'Private staff note', exact: true });
    const saveDetails = (p) => p.getByRole('button', { name: 'Save booking details', exact: true });
    const action = (p, name) => p.getByRole('button', { name, exact: true });
    const detailPane = (p) => p.getByTestId('booking-detail');
    const detailText = async (p) => ((await detailPane(p).count()) ? detailPane(p).innerText() : '');
    const bookingPatches = (p) => {
      const sent = [];
      const on = (r) => { if (r.method() === 'PATCH' && /\/api\/studio\/bookings\/[^/?]+$/.test(r.url())) sent.push(r.postDataJSON()); };
      p.on('request', on);
      return { sent, stop: () => p.off('request', on) };
    };
    const openBookingById = async (p, id) => {
      await p.goto(`${base}/bookings?id=${id}`);
      await locationBox(p).waitFor({ timeout: 15000 });
    };

    await section('Bookings list', async () => {
      const { c, p, e, go } = await fresh();
      try {
        await reset(backend);
        // 55 bookings, seeded oldest first, so the list (latest update first) starts with index 54.
        const enquiries = Array.from({ length: 55 }, (_, i) => ({ name: `Booking Case ${String(i + 1).padStart(2, '0')}`, preferred_date: `2027-05-${String((i % 28) + 1).padStart(2, '0')}`, event_type: 'Portrait' }));
        const seeded = await seed(backend, { enquiries, bookings: enquiries.map((x, i) => ({ enquiry: i, state: STATES[i % 7], scheduled_date: x.preferred_date })) });
        const refs = seeded.enquiries.map((x) => x.reference);
        await signInStaff(p, base);
        await go('/bookings');
        let names = await waitBookingRows(p, (n) => n.length === 25);
        ok(T('the bookings list shows 25 rows on page 1, latest update first'), names.length === 25 && names[0].startsWith(`Booking ${refs[54]}, Booking Case 55, `), names.slice(0, 2).join(' | '));
        const row = names.find((n) => n.includes('Booking Case 55')) || '';
        const t0 = await bodyText(p);
        ok(T('a row shows the reference, client, event and planned date'), row === `Booking ${refs[54]}, Booking Case 55, ${STAGE[STATES[54 % 7]]}` && /Portrait · 27 May 2027/.test(t0), row);
        ok(T('the bookings list shows no seeded bookings, value or package'), !SEEDED_NAMES.test(t0) && !/\$\d|Signature|Atelier|Essentials/.test(t0), t0.slice(0, 400));
        const seen = new Set(names);
        const next = action(p, 'Next page');
        if (sn === 'phone') ok(T('"Next page" is at least 44×44'), await big(next));
        await next.click();
        names = await waitBookingRows(p, (n) => n.length === 25 && !seen.has(n[0]));
        names.forEach((n) => seen.add(n));
        await action(p, 'Next page').click();
        names = await waitBookingRows(p, (n) => n.length === 5);
        names.forEach((n) => seen.add(n));
        const allRefs = [...seen].map((n) => /^Booking (IS-[0-9A-F]{12}),/.exec(n)[1]);
        ok(T('paging reaches all 55 bookings with no duplicates'), seen.size === 55 && new Set(allRefs).size === 55 && refs.every((r) => allRefs.includes(r)), `seen=${seen.size}`);
        ok(T('the last page has no "Next page" and offers "First page"'), (await action(p, 'Next page').count()) === 0 && (await action(p, 'First page').count()) === 1);
        // Changing the filter on page 3 starts again from page 1 of that state, with no error.
        await p.getByRole('tab', { name: 'Cancelled', exact: true }).click();
        names = await waitBookingRows(p, (n) => n.length > 0 && n.every((x) => x.endsWith(', Cancelled')));
        const cancelled = enquiries.filter((_, i) => STATES[i % 7] === 'cancelled').length;
        const t1 = await bodyText(p);
        ok(T('the state filter shows only that state, from page 1'), names.length === cancelled && names.every((x) => x.endsWith(', Cancelled')) && (await action(p, 'First page').count()) === 0, `${names.length} of ${cancelled}`);
        ok(T('changing the filter on a later page shows no error'), (await p.getByRole('alert').count()) === 0 && !/Invalid booking cursor|out of date/i.test(t1));
        await p.getByRole('tab', { name: 'Selected-gallery preparation', exact: true }).click();
        names = await waitBookingRows(p, (n) => n.length > 0 && n.every((x) => x.endsWith(', Selected-gallery preparation')));
        ok(T('the filter names gallery_preparation "Selected-gallery preparation"'), names.length === enquiries.filter((_, i) => STATES[i % 7] === 'gallery_preparation').length);
        await p.getByRole('tab', { name: 'All', exact: true }).click();
        await waitBookingRows(p, (n) => n.length === 25);
        ok(T('bookings list: no horizontal overflow'), (await overflow(p)) <= 0, String(await overflow(p)));
        // An empty filter says so.
        await reset(backend);
        await p.goto(`${base}/bookings`);
        await waitText(p, /No bookings yet\./);
        ok(T('with no bookings the list says "No bookings yet."'), /No bookings yet\./.test(await bodyText(p)));
      } finally {
        ok(T('bookings list: no runtime errors'), e.length === 0, e.slice(0, 3).join(' || '));
        await c.close();
      }
    });

    await section('Booking from an enquiry', async () => {
      // Task 6's "Open booking" lands on that booking's detail (carried from the Task 6 review).
      const { c, p, e, go } = await fresh();
      try {
        await reset(backend);
        const seeded = await seed(backend, {
          enquiries: [{ name: 'Linked Ivo', preferred_date: '2027-04-09', event_type: 'Family' }, { name: 'Other Una', preferred_date: '2027-04-10' }],
          bookings: [{ enquiry: 0, state: 'planning', scheduled_date: '2027-04-09' }, { enquiry: 1, state: 'shoot', scheduled_date: '2027-04-10' }],
        });
        const [ivo] = seeded.enquiries;
        await signInStaff(p, base);
        await openEnquiry(p, go, 'Linked Ivo');
        await openBtn(p).waitFor({ timeout: 10000 });
        await openBtn(p).click();
        await p.waitForFunction(() => location.pathname === '/bookings', null, { timeout: 10000 }).catch(() => {});
        await locationBox(p).waitFor({ timeout: 15000 }).catch(() => {});
        const t = await detailText(p);
        ok(T('"Open booking" from an enquiry lands on that booking\'s detail'), t.includes('Linked Ivo') && t.includes(ivo.reference) && /Planning/.test(t) && !t.includes('Other Una') && !SEEDED_NAMES.test(t), t.slice(0, 300));
        ok(T('the booking detail shows client, stage, planned date, location, note, revision and history'), /9 Apr 2027/.test(t) && /Stage/i.test(t) && /Revision/i.test(t) && /History/i.test(t) && /Created as Planning/.test(t), t.slice(0, 600));
        ok(T('the booking detail shows no payment, package, time, booked-by, documents or brief'), !/Payment|Retainer|Balance due|Package|Booked by|\$\d/i.test(t)
          && (await action(p, 'Documents').count()) === 0 && (await action(p, 'Brief').count()) === 0, t.slice(0, 600));
        if (sn === 'phone') {
          const close = action(p, 'Close');
          ok(T('the booking sheet has a "Close" of at least 44×44'), (await close.count()) === 1 && (await big(close)));
          // Unsaved detail edits are never dropped by closing the sheet.
          await locationBox(p).fill('Unsaved place');
          await close.click();
          await p.waitForTimeout(400); // fixed on purpose: proves the sheet does NOT close
          ok(T('"Close" with unsaved edits keeps the sheet open and says why'), (await locationBox(p).count()) === 1 && (await locationBox(p).inputValue()) === 'Unsaved place'
            && (await bodyText(p)).includes(LEAVE));
          await p.getByLabel('Close booking').click({ position: { x: 20, y: 20 } });
          await p.waitForTimeout(400); // fixed on purpose: proves the sheet does NOT close
          ok(T('a scrim tap with unsaved edits keeps the sheet open'), (await locationBox(p).count()) === 1 && (await locationBox(p).inputValue()) === 'Unsaved place');
          await action(p, 'Discard changes').click();
          for (let i = 0; i < 30 && (await bodyText(p)).includes(LEAVE); i++) await p.waitForTimeout(100);
          ok(T('discarding clears the close notice'), !(await bodyText(p)).includes(LEAVE));
          await close.click();
          await bookingRows(p).first().waitFor({ timeout: 10000 }).catch(() => {});
          ok(T('closing the sheet shows the bookings list'), (await locationBox(p).count()) === 0 && (await bookingRows(p).count()) === 2);
        }
        ok(T('booking from an enquiry: no horizontal overflow'), (await overflow(p)) <= 0, String(await overflow(p)));
        // A link whose id is not a booking id: the backend refuses it (422); no retry can help.
        await p.goto(`${base}/bookings?id=not-a-booking`);
        await waitText(p, /This booking link is invalid\./);
        ok(T('a malformed booking link reads "This booking link is invalid." with no retry'), (await detailText(p)).includes('This booking link is invalid.')
          && (await detailPane(p).getByRole('button', { name: 'Try again', exact: true }).count()) === 0, await detailText(p));
      } finally {
        ok(T('booking from an enquiry: no runtime errors'), e.length === 0, e.slice(0, 3).join(' || '));
        await c.close();
      }
    });

    await section('Booking detail edits', async () => {
      const { c, p, e } = await fresh();
      try {
        await reset(backend);
        const seeded = await seed(backend, { enquiries: [{ name: 'Edit Lia', preferred_date: '2027-03-03' }], bookings: [{ enquiry: 0, state: 'planning', scheduled_date: '2027-03-03' }] });
        const id = seeded.bookings[0].id;
        await signInStaff(p, base);
        await openBookingById(p, id);
        // Editing the location saves, sending only the change and the revision.
        await locationBox(p).fill('Fitzroy Gardens');
        ok(T('unsaved detail changes block the stage actions, with the notice'), (await bodyText(p)).includes(BLOCKED) && (await disabled(action(p, 'Confirm booking'))) && (await disabled(action(p, 'Cancel booking'))));
        if (sn === 'phone') ok(T('"Save booking details" is at least 44×44'), await big(saveDetails(p)));
        const counter = bookingPatches(p);
        await saveDetails(p).click();
        await waitText(p, /Booking details saved\./);
        counter.stop();
        let held = await staff('GET', `/api/studio/bookings/${id}`);
        ok(T('editing the location saves it'), counter.sent.length === 1 && JSON.stringify(counter.sent[0]) === JSON.stringify({ expected_revision: 0, location: 'Fitzroy Gardens' }) && held.location === 'Fitzroy Gardens' && held.revision === 1, `${JSON.stringify(counter.sent)} ${held.location}`);
        ok(T('after a save the stage actions are available again'), !(await bodyText(p)).includes(BLOCKED) && !(await disabled(action(p, 'Confirm booking'))));
        // A date that is not a calendar date is refused in the app; nothing is sent.
        await dateBox(p).fill('2027-02-30');
        const bad = bookingPatches(p);
        await saveDetails(p).click();
        await waitText(p, /Enter the planned date as YYYY-MM-DD/);
        bad.stop();
        ok(T('an impossible planned date is refused in words, and nothing is sent'), bad.sent.length === 0 && /Enter the planned date as YYYY-MM-DD/.test(await bodyText(p)));
        await action(p, 'Discard changes').click();
        ok(T('"Discard changes" restores the saved values'), (await dateBox(p).inputValue()) === '2027-03-03' && (await locationBox(p).inputValue()) === 'Fitzroy Gardens');
        // A stale edit shows the reconcile panel and keeps the draft.
        await staffNoteBox(p).fill('My booking draft');
        await staff('PATCH', `/api/studio/bookings/${id}`, { expected_revision: 1, staff_note: 'Saved by a colleague' });
        await saveDetails(p).click();
        await waitText(p, /This changed\. Review the latest version\./);
        await waitText(p, /Saved by a colleague/);
        let t = await bodyText(p);
        ok(T('a stale booking edit shows the reconcile panel with the saved version'), t.includes(RECONCILE) && /revision 2\b/i.test(t) && /Saved by a colleague/.test(t) && !/Booking details saved/.test(t), t.slice(0, 600));
        ok(T('a stale booking edit keeps the draft'), (await staffNoteBox(p).inputValue()) === 'My booking draft');
        await action(p, KEEP).click();
        const kept = bookingPatches(p);
        await saveDetails(p).click();
        await waitText(p, /Booking details saved\./);
        kept.stop();
        held = await staff('GET', `/api/studio/bookings/${id}`);
        ok(T('"Keep my draft" then save writes the note against the latest revision'), kept.sent.length === 1 && kept.sent[0].expected_revision === 2 && held.staff_note === 'My booking draft' && held.location === 'Fitzroy Gardens', `${JSON.stringify(kept.sent)} ${JSON.stringify(held)}`);
        // "Use the saved version" replaces the draft.
        await waitText(p, /Revision\s*3\b/);
        await locationBox(p).fill('Draft location');
        await staff('PATCH', `/api/studio/bookings/${id}`, { expected_revision: 3, location: 'Colleague location' });
        await saveDetails(p).click();
        await waitText(p, /Colleague location/);
        await action(p, USE_SAVED).click();
        ok(T('"Use the saved version" replaces the booking draft'), (await locationBox(p).inputValue()) === 'Colleague location' && !(await bodyText(p)).includes(RECONCILE));
        // A dropped save keeps the draft and never claims it was saved.
        await locationBox(p).fill('Dropped location');
        await p.route('**/api/studio/bookings/*', (route) => (route.request().method() === 'PATCH' ? route.abort('connectionreset') : route.continue()));
        await saveDetails(p).click();
        await waitText(p, new RegExp(UNAVAILABLE.replace(/\./g, '\\.')));
        t = await bodyText(p);
        ok(T('a dropped booking save keeps the draft and never claims "saved"'), t.includes(UNAVAILABLE) && !/Booking details saved/.test(t) && (await locationBox(p).inputValue()) === 'Dropped location');
        await p.unroute('**/api/studio/bookings/*');
        // Review Focus 2: a double-clicked "Save booking details" sends one PATCH. A fresh edit first
        // clears the dropped-save alert, so nothing above the button moves between the two clicks.
        await locationBox(p).fill('Double click place');
        ok(T('a fresh edit clears the dropped-save alert'), !(await bodyText(p)).includes(UNAVAILABLE));
        const twice = bookingPatches(p);
        await saveDetails(p).dblclick();
        await waitText(p, /Booking details saved\./);
        await p.waitForTimeout(400); // fixed on purpose: proves no second PATCH is sent
        twice.stop();
        held = await staff('GET', `/api/studio/bookings/${id}`);
        ok(T('a double-clicked "Save booking details" sends one PATCH'), twice.sent.length === 1 && twice.sent[0].expected_revision === 4 && held.revision === 5 && held.location === 'Double click place'
          && !(await bodyText(p)).includes(RECONCILE), `patches=${twice.sent.length} ${JSON.stringify(held)}`);
        // Two clicks in the same tick, before any re-render can disable the button: only the
        // mutation's own guard stops the second request.
        await locationBox(p).fill('Same tick place');
        const sameTick = bookingPatches(p);
        await saveDetails(p).evaluate((el) => { el.click(); el.click(); });
        await waitText(p, /Booking details saved\./);
        await p.waitForTimeout(400); // fixed on purpose: proves no second PATCH is sent
        sameTick.stop();
        held = await staff('GET', `/api/studio/bookings/${id}`);
        ok(T('two "Save booking details" clicks in the same tick send one PATCH'), sameTick.sent.length === 1 && held.revision === 6 && held.location === 'Same tick place'
          && !(await bodyText(p)).includes(RECONCILE), `patches=${sameTick.sent.length} revision=${held.revision}`);
        ok(T('booking detail: no horizontal overflow'), (await overflow(p)) <= 0, String(await overflow(p)));
      } finally {
        ok(T('booking detail edits: no runtime errors'), e.length === 0, e.slice(0, 3).join(' || '));
        await c.close();
      }
    });

    await section('Booking reconcile after a failed refresh', async () => {
      // After a 409 the booking is re-read. If that read fails, the cached copy is stale: neither
      // choice, and no stage action, may act on it. The draft is kept throughout.
      const { c, p, e } = await fresh();
      try {
        await reset(backend);
        const seeded = await seed(backend, { enquiries: [{ name: 'Refresh Ola', preferred_date: '2027-03-09' }], bookings: [{ enquiry: 0, state: 'planning', scheduled_date: '2027-03-09' }] });
        const id = seeded.bookings[0].id;
        await signInStaff(p, base);
        await openBookingById(p, id);
        await staffNoteBox(p).fill('Draft through a failed refresh');
        await staff('PATCH', `/api/studio/bookings/${id}`, { expected_revision: 0, staff_note: 'Saved before the refresh' });
        const isDetail = (url) => new URL(url).pathname === `/api/studio/bookings/${id}`;
        await p.route(isDetail, (route) => (route.request().method() === 'GET'
          ? route.fulfill({ status: 503, json: { detail: 'Studio access is temporarily unavailable. Please try again.' } })
          : route.continue()));
        await saveDetails(p).click();
        await waitText(p, /This changed\. Review the latest version\./);
        const panel = p.getByTestId('reconcile-panel');
        const retry = panel.getByRole('button', { name: 'Try again', exact: true });
        await retry.waitFor({ timeout: 15000 }).catch(() => {});
        let t = (await panel.count()) ? await panel.innerText() : '';
        ok(T('a failed booking refresh after a 409 shows the load error in the reconcile panel, with "Try again"'), t.includes(UNAVAILABLE) && (await retry.count()) === 1, t);
        ok(T('a failed booking refresh leaves both reconcile choices disabled'), (await disabled(action(p, KEEP))) && (await disabled(action(p, USE_SAVED))));
        ok(T('a failed booking refresh keeps the draft'), (await staffNoteBox(p).inputValue()) === 'Draft through a failed refresh');
        ok(T('a failed booking refresh leaves the stage actions disabled'), (await disabled(action(p, 'Confirm booking'))) && (await disabled(action(p, 'Cancel booking'))));
        if (sn === 'phone' && (await retry.count())) ok(T('the booking reconcile "Try again" is at least 44×44'), await big(retry));
        await p.unroute(isDetail);
        if (await retry.count()) await retry.click();
        await waitText(p, /Saved before the refresh/);
        for (let i = 0; i < 50 && (await disabled(action(p, KEEP))); i++) await p.waitForTimeout(100);
        t = (await panel.count()) ? await panel.innerText() : '';
        ok(T('"Try again" loads the saved booking and enables both choices'), /Saved before the refresh/.test(t) && /revision 1\b/i.test(t) && !t.includes(UNAVAILABLE)
          && !(await disabled(action(p, KEEP))) && !(await disabled(action(p, USE_SAVED))), t);
        ok(T('the booking draft is still kept after the retry'), (await staffNoteBox(p).inputValue()) === 'Draft through a failed refresh');
        await action(p, KEEP).click();
        const counter = bookingPatches(p);
        await saveDetails(p).click();
        await waitText(p, /Booking details saved\./);
        counter.stop();
        const held = await staff('GET', `/api/studio/bookings/${id}`);
        ok(T('then "Keep my draft" saves the booking against the fresh revision'), counter.sent.length === 1 && counter.sent[0].expected_revision === 1 && held.staff_note === 'Draft through a failed refresh', `${JSON.stringify(counter.sent)} ${JSON.stringify(held)}`);
      } finally {
        ok(T('booking reconcile after a failed refresh: no runtime errors'), e.length === 0, e.slice(0, 3).join(' || '));
        await c.close();
      }
    });

    if (sn === 'phone') await section('Booking sheet after a failed refresh', async () => {
      // A 409, then every re-read fails: the sheet must still be leavable, and nothing is saved.
      const { c, p, e } = await fresh();
      try {
        await reset(backend);
        const seeded = await seed(backend, { enquiries: [{ name: 'Stuck Ned', preferred_date: '2027-03-12' }], bookings: [{ enquiry: 0, state: 'planning', scheduled_date: '2027-03-12' }] });
        const id = seeded.bookings[0].id;
        await signInStaff(p, base);
        await openBookingById(p, id);
        await staffNoteBox(p).fill('Draft I will drop');
        await staff('PATCH', `/api/studio/bookings/${id}`, { expected_revision: 0, staff_note: 'Colleague note' });
        const isDetail = (url) => new URL(url).pathname === `/api/studio/bookings/${id}`;
        await p.route(isDetail, (route) => (route.request().method() === 'GET'
          ? route.fulfill({ status: 503, json: { detail: 'Studio access is temporarily unavailable. Please try again.' } })
          : route.continue()));
        const counter = bookingPatches(p);
        await saveDetails(p).click();
        const panel = p.getByTestId('reconcile-panel');
        await panel.getByRole('button', { name: 'Try again', exact: true }).waitFor({ timeout: 15000 }).catch(() => {});
        await action(p, 'Close').click();
        await p.waitForTimeout(400); // fixed on purpose: proves the sheet does NOT close
        ok(T('with the conflict open, "Close" is refused with the notice'), (await locationBox(p).count()) === 1 && (await bodyText(p)).includes(LEAVE));
        const drop = action(p, 'Discard my draft');
        ok(T('a failed refresh offers "Discard my draft", at least 44×44'), (await drop.count()) === 1 && (await big(drop)));
        if (await drop.count()) await drop.click();
        for (let i = 0; i < 30 && ((await panel.count()) || (await bodyText(p)).includes(LEAVE)); i++) await p.waitForTimeout(100);
        ok(T('"Discard my draft" closes the reconcile panel and drops the draft'), (await panel.count()) === 0 && (await staffNoteBox(p).inputValue()) !== 'Draft I will drop' && !(await bodyText(p)).includes(LEAVE),
          `panel=${await panel.count()} note=${await staffNoteBox(p).inputValue()} notice=${(await bodyText(p)).includes(LEAVE)}`);
        await action(p, 'Close').click();
        for (let i = 0; i < 30 && (await locationBox(p).count()); i++) await p.waitForTimeout(100);
        ok(T('then the sheet closes while the backend is still failing'), (await locationBox(p).count()) === 0);
        counter.stop();
        await p.unroute(isDetail);
        const held = await staff('GET', `/api/studio/bookings/${id}`);
        ok(T('nothing of the dropped draft was saved'), counter.sent.length === 1 && held.staff_note === 'Colleague note' && held.revision === 1, `${JSON.stringify(counter.sent)} ${JSON.stringify(held)}`);
      } finally {
        ok(T('booking sheet after a failed refresh: no runtime errors'), e.length === 0, e.slice(0, 3).join(' || '));
        await c.close();
      }
    });

    await section('Booking stage moves', async () => {
      const { c, p, e } = await fresh();
      try {
        await reset(backend);
        const seeded = await seed(backend, {
          enquiries: [{ name: 'Stage Pia', preferred_date: '2027-02-02' }, { name: 'Stage Rex', preferred_date: '2027-02-03' }],
          bookings: [{ enquiry: 0, state: 'planning', scheduled_date: '2027-02-02' }, { enquiry: 1, state: 'shoot', scheduled_date: '2027-02-03' }],
        });
        const [pia, rex] = seeded.bookings.map((x) => x.id);
        await signInStaff(p, base);
        // "Confirm booking" is a live request; the backend refuses it and its words are shown.
        await openBookingById(p, pia);
        const confirm = action(p, 'Confirm booking');
        if (sn === 'phone') ok(T('"Confirm booking" is at least 44×44'), await big(confirm));
        const sent = bookingPatches(p);
        await confirm.click();
        await waitText(p, /Confirmation is unavailable/);
        sent.stop();
        const alerts = await p.getByRole('alert').allInnerTexts();
        let held = await staff('GET', `/api/studio/bookings/${pia}`);
        ok(T('"Confirm booking" sends the real PATCH'), sent.sent.length === 1 && JSON.stringify(sent.sent[0]) === JSON.stringify({ expected_revision: 0, state: 'confirmed' }), JSON.stringify(sent.sent));
        ok(T('"Confirm booking" shows the backend\'s 409 message as an alert'), alerts.some((a) => a.includes(CONFIRM_REFUSED)), JSON.stringify(alerts));
        ok(T('after the refused confirmation the booking stays Planning'), held.state === 'planning' && held.revision === 0 && /Planning/.test(await detailText(p)) && !/Booking moved/.test(await bodyText(p)));
        // Cancel, then reopen to planning.
        await action(p, 'Cancel booking').click();
        await waitText(p, /Booking moved to Cancelled\./);
        await action(p, 'Reopen to planning').waitFor({ timeout: 10000 }).catch(() => {});
        held = await staff('GET', `/api/studio/bookings/${pia}`);
        let t = await detailText(p);
        ok(T('"Cancel booking" cancels it'), held.state === 'cancelled' && /Planning → Cancelled/.test(t) && (await action(p, 'Cancel booking').count()) === 0 && (await action(p, 'Confirm booking').count()) === 0, t.slice(0, 500));
        await action(p, 'Reopen to planning').click();
        await waitText(p, /Booking moved to Planning\./);
        await action(p, 'Confirm booking').waitFor({ timeout: 10000 }).catch(() => {});
        held = await staff('GET', `/api/studio/bookings/${pia}`);
        t = await detailText(p);
        ok(T('"Reopen to planning" reopens it, with the history'), held.state === 'planning' && held.revision === 2 && /Cancelled → Planning/.test(t) && (await action(p, 'Confirm booking').count()) === 1, t.slice(0, 500));
        // Review Focus 2: a double-clicked stage move sends one PATCH.
        await openBookingById(p, rex);
        const move = action(p, 'Move to Selected-gallery preparation');
        await move.waitFor({ timeout: 10000 });
        const twice = bookingPatches(p);
        // Two clicks in the same tick, before any re-render can disable the button: only the
        // mutation's own guard stops the second request.
        await move.evaluate((el) => { el.click(); el.click(); });
        await waitText(p, /Booking moved to Selected-gallery preparation\./);
        await p.waitForTimeout(400); // fixed on purpose: proves no second PATCH is sent
        twice.stop();
        held = await staff('GET', `/api/studio/bookings/${rex}`);
        ok(T('a shoot booking moves to "Selected-gallery preparation"'), held.state === 'gallery_preparation' && /Selected-gallery preparation/.test(await detailText(p)), held.state);
        ok(T('a double-clicked stage move (two clicks in the same tick) sends one PATCH'), twice.sent.length === 1 && held.revision === 4, `patches=${twice.sent.length} revision=${held.revision}`);
        ok(T('then the next move is "Move to Delivered"'), (await action(p, 'Move to Delivered').count()) === 1);
        // A dropped move never claims the move.
        await p.route('**/api/studio/bookings/*', (route) => (route.request().method() === 'PATCH' ? route.abort('connectionreset') : route.continue()));
        await action(p, 'Move to Delivered').click();
        await waitText(p, new RegExp(UNAVAILABLE.replace(/\./g, '\\.')));
        held = await staff('GET', `/api/studio/bookings/${rex}`);
        ok(T('a dropped stage move shows the retry message and claims nothing'), (await bodyText(p)).includes(UNAVAILABLE) && !/Booking moved to Delivered/.test(await bodyText(p)) && held.state === 'gallery_preparation');
        await p.unroute('**/api/studio/bookings/*');
        // A stale move (changed elsewhere) shows the backend's message and the latest stage.
        await staff('PATCH', `/api/studio/bookings/${rex}`, { expected_revision: 4, state: 'cancelled' });
        await action(p, 'Move to Delivered').click();
        await waitText(p, /This booking changed\. Review the latest version before saving\./);
        await action(p, 'Reopen to planning').waitFor({ timeout: 10000 }).catch(() => {});
        held = await staff('GET', `/api/studio/bookings/${rex}`);
        ok(T('a stale stage move shows the backend\'s message and then the latest stage'), held.state === 'cancelled' && (await action(p, 'Reopen to planning').count()) === 1 && /Cancelled/.test(await detailText(p)));
      } finally {
        ok(T('booking stage moves: no runtime errors'), e.length === 0, e.slice(0, 3).join(' || '));
        await c.close();
      }
    });

    // ── Final review ──
    // What returning to the tab after the 30 s freshness does: the stale lists are read again.
    const refocusStale = (p) => p.evaluate(() => { const now = Date.now; Date.now = () => now() + 31000; window.dispatchEvent(new Event('visibilitychange')); });
    const poll = async (p, test, ms = 10000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await test()) return true; await p.waitForTimeout(100); } return test(); };

    if (sn === 'desktop') await section('Bookings pane stays on the shown booking', async () => {
      // With nothing clicked the wide pane shows the first row. It must stay there until the user
      // chooses another or changes the filter: a list that reorders or loses the row must not swap it.
      const nameOf = (label) => label.split(', ')[1];
      const paneCase = async (how, n, run) => {
        const { c, p, e, go } = await fresh();
        try {
          await reset(backend);
          const names = ['First Client', 'Second Client', 'Third Client', ...Array.from({ length: Math.max(0, n - 3) }, (_, i) => `More Client ${i + 1}`)];
          const enquiries = names.slice(0, n).map((name, i) => ({ name, preferred_date: `2027-03-${String((i % 28) + 1).padStart(2, '0')}` }));
          const seeded = await seed(backend, { enquiries, bookings: enquiries.map((x, i) => ({ enquiry: i, state: i === 2 ? 'planning' : 'shoot', scheduled_date: x.preferred_date })) });
          const idOf = (name) => seeded.bookings[names.indexOf(name)].id;
          await signInStaff(p, base);
          await go('/bookings');
          await waitBookingRows(p, (r) => r.length === Math.min(n, 25));
          await locationBox(p).waitFor({ timeout: 10000 });
          await run({ p, idOf, names });
        } catch (err) {
          res.push(`FAIL  [${sn}] bookings pane, ${how} ABORTED: ${String(err).split('\n').slice(0, 3).join(' | ').slice(0, 400)}`);
        } finally {
          ok(T(`bookings pane, ${how}: no runtime errors`), e.length === 0, e.slice(0, 3).join(' || '));
          await c.close();
        }
      };

      await paneCase('a stage move out of the filter', 3, async ({ p, idOf }) => {
        await p.getByRole('tab', { name: 'Shoot', exact: true }).click();
        const listed = (await waitBookingRows(p, (r) => r.length === 2)).map(nameOf);
        const [shown, other] = listed;
        await poll(p, async () => (await detailText(p)).includes(shown));
        const sent = bookingPatches(p);
        await action(p, 'Cancel booking').click();
        await waitBookingRows(p, (r) => r.length === 1);
        await p.waitForTimeout(1200); // fixed on purpose: proves the pane is NOT swapped
        const t = await detailText(p);
        ok(T('cancelling the shown booking on the "Shoot" filter keeps it in the pane'), t.includes(shown) && !t.includes(other), t.slice(0, 200));
        ok(T('and shows "Booking moved to Cancelled."'), t.includes('Booking moved to Cancelled.'), t.slice(0, 600));
        // The same button clicked again, if it is there, would cancel someone else's booking.
        if (await action(p, 'Cancel booking').count()) { await action(p, 'Cancel booking').click(); await p.waitForTimeout(800); }
        sent.stop();
        const [a, z] = await Promise.all([shown, other].map((name) => staff('GET', `/api/studio/bookings/${idOf(name)}`)));
        ok(T('a second click on "Cancel booking" cannot cancel the next client\'s booking'), a.state === 'cancelled' && z.state === 'shoot' && sent.sent.length === 1, `${shown}=${a.state} ${other}=${z.state} patches=${sent.sent.length}`);
        await p.getByRole('tab', { name: 'Planning', exact: true }).click();
        ok(T('changing the filter shows its first booking'), await poll(p, async () => (await detailText(p)).includes('Third Client')), (await detailText(p)).slice(0, 200));
      });

      await paneCase('a colleague\'s edit', 3, async ({ p, idOf }) => {
        const [shown, , last] = (await bookingRowNames(p)).map(nameOf);
        const held = await staff('GET', `/api/studio/bookings/${idOf(last)}`);
        await staff('PATCH', `/api/studio/bookings/${idOf(last)}`, { expected_revision: held.revision, staff_note: 'Edited by a colleague' });
        await refocusStale(p);
        const now = (await waitBookingRows(p, (r) => nameOf(r[0]) === last)).map(nameOf);
        await p.waitForTimeout(800); // fixed on purpose: proves the pane is NOT swapped
        const t = await detailText(p);
        ok(T('a colleague\'s edit reorders the list and the pane keeps the booking it showed'), now[0] === last && t.includes(shown) && !t.includes(last), `list=${now} pane=${t.slice(0, 120)}`);
        // An unsaved edit still survives a filter change, as it did.
        await locationBox(p).fill('Unsaved place');
        await p.getByRole('tab', { name: 'Delivered', exact: true }).click();
        await waitText(p, /No bookings match this filter\./);
        ok(T('an unsaved edit survives a filter change'), (await detailText(p)).includes(shown) && (await locationBox(p).inputValue()) === 'Unsaved place');
        // Narrower than the two panes, a booking nobody chose must not open as a sheet. (Crossing this
        // width swaps the app's whole frame, which starts the screen afresh, as it always has.)
        await action(p, 'Discard changes').click();
        await p.setViewportSize({ width: 390, height: 844 });
        await waitBookingRows(p, (r) => r.length > 0);
        await p.waitForTimeout(500); // fixed on purpose: proves no sheet opens
        ok(T('narrowing the window opens no sheet for a booking nobody chose'), (await detailPane(p).count()) === 0 && (await bookingRows(p).count()) === 3);
      });

      await paneCase('paging', 27, async ({ p }) => {
        const shown = nameOf((await bookingRowNames(p))[0]);
        await action(p, 'Next page').click();
        await waitBookingRows(p, (r) => r.length === 2);
        await p.waitForTimeout(500); // fixed on purpose: proves the pane is NOT swapped
        ok(T('the next page keeps the shown booking in the pane'), (await detailText(p)).includes(shown), (await detailText(p)).slice(0, 120));
      });

      await paneCase('an ?id= link', 3, async ({ p, idOf }) => {
        const last = nameOf((await bookingRowNames(p))[2]);
        await openBookingById(p, idOf(last));
        ok(T('an ?id= link shows its booking, not the first row'), (await detailText(p)).includes(last), (await detailText(p)).slice(0, 120));
        const first = nameOf((await waitBookingRows(p, (r) => r.length === 3))[0]);
        await bookingRows(p).first().click();
        ok(T('and another booking then opens on a click'), await poll(p, async () => (await detailText(p)).includes(first)));
      });
    });

    if (sn === 'desktop') await section('Inquiries pane stays on the shown enquiry', async () => {
      const [ANN, BEA, CY] = ['pane.ann@example.test', 'pane.bea@example.test', 'pane.cy@example.test'];
      const row = (p, name) => p.getByRole('button', { name: new RegExp(`^${name}, `) });
      const shows = async (p, email) => (await bodyText(p)).includes(email); // only the pane shows an email
      const paneCase = async (how, run, more = []) => {
        const { c, p, e, go } = await fresh();
        try {
          await reset(backend);
          const seeded = await seed(backend, { enquiries: [...more, { name: 'Pane Ann', email: ANN, preferred_date: '2027-05-01' }, { name: 'Pane Bea', email: BEA, preferred_date: '2027-05-02' }] });
          await signInStaff(p, base);
          await go('/inquiries');
          await noteBox(p).waitFor({ timeout: 10000 });
          await poll(p, () => shows(p, BEA));
          await run({ p, bea: seeded.enquiries[more.length + 1].id });
        } catch (err) {
          res.push(`FAIL  [${sn}] inquiries pane, ${how} ABORTED: ${String(err).split('\n').slice(0, 3).join(' | ').slice(0, 400)}`);
        } finally {
          ok(T(`inquiries pane, ${how}: no runtime errors`), e.length === 0, e.slice(0, 3).join(' || '));
          await c.close();
        }
      };

      await paneCase('a new enquiry arrives', async ({ p, bea }) => {
        const cy = (await seed(backend, { enquiries: [{ name: 'Pane Cy', email: CY, preferred_date: '2027-05-03' }] })).enquiries[0].id;
        await refocusStale(p);
        await row(p, 'Pane Cy').waitFor({ timeout: 10000 });
        await p.waitForTimeout(800); // fixed on purpose: proves the pane is NOT swapped
        ok(T('a newly arrived enquiry leads the list and the pane keeps the enquiry it showed'), (await shows(p, BEA)) && !(await shows(p, CY)), (await bodyText(p)).slice(0, 300));
        await createBtn(p).click();
        await openBtn(p).waitFor({ timeout: 10000 }).catch(() => {});
        const [mine, theirs] = [await bookingsFor(bea), await bookingsFor(cy)];
        ok(T('"Create planning booking" makes the booking for the enquiry that was shown'), mine.length === 1 && theirs.length === 0, `shown=${mine.length} new=${theirs.length}`);
        // One column below 900, in the same frame down to 760, so the screen keeps its state.
        await p.setViewportSize({ width: 800, height: 900 });
        await p.waitForTimeout(500); // fixed on purpose: proves the enquiry does not take over the list
        ok(T('narrowing the window shows the list, not an enquiry nobody chose'), (await row(p, 'Pane Ann').count()) === 1 && !(await shows(p, BEA)));
        await p.setViewportSize({ width: w, height: h });
        ok(T('widening it again shows the same enquiry'), await poll(p, () => shows(p, BEA)));
      });

      await paneCase('it leaves the filter', async ({ p }) => {
        await p.getByRole('tab', { name: 'New', exact: true }).click();
        await poll(p, () => shows(p, BEA));
        await p.getByRole('button', { name: 'Select', exact: true }).click();
        await p.getByRole('checkbox', { name: 'Select Pane Bea' }).click();
        await p.getByRole('radio', { name: 'In review', exact: true }).click();
        await p.getByRole('button', { name: 'Apply', exact: true }).click();
        await p.getByTestId('bulk-results').waitFor({ timeout: 10000 });
        await poll(p, async () => (await row(p, 'Pane Bea').count()) === 0);
        await p.waitForTimeout(800); // fixed on purpose: proves the pane is NOT swapped
        ok(T('an enquiry triaged out of the filter stays in the pane'), (await row(p, 'Pane Bea').count()) === 0 && (await shows(p, BEA)) && !(await shows(p, ANN)));
        await p.getByRole('textbox', { name: 'Search enquiries' }).fill('Ann');
        ok(T('a search shows its first enquiry'), await poll(p, () => shows(p, ANN)));
        await p.getByRole('button', { name: 'Clear search' }).click();
        await p.getByRole('tab', { name: 'In review', exact: true }).click();
        ok(T('changing the filter shows its first enquiry'), await poll(p, () => shows(p, BEA)));
      });

      await paneCase('paging', async ({ p }) => {
        await p.getByRole('button', { name: 'Next page' }).click();
        await waitRows(p, 7);
        await p.waitForTimeout(500); // fixed on purpose: proves the pane is NOT swapped
        ok(T('the next page keeps the shown enquiry in the pane'), await shows(p, BEA));
      }, INBOX);
    });

    await section('Offline', async () => {
      // Offline, a write fails at once with the retryable message; it is never held back and sent
      // later. A read says so too, and is read again on reconnect.
      const { c, p, e, go } = await fresh();
      const LATER_MS = 2500; // fixed on purpose: proves nothing is sent after the reconnect
      const said = () => poll(p, async () => (await bodyText(p)).includes(UNAVAILABLE), 12000);
      try {
        await reset(backend);
        const seeded = await seed(backend, {
          enquiries: [{ name: 'Offline Ada', preferred_date: '2027-06-14' }, { name: 'Offline Ben', preferred_date: '2027-06-15' }],
          bookings: [{ enquiry: 1, state: 'planning', scheduled_date: '2027-06-15' }],
        });
        const [ada, booking] = [seeded.enquiries[0].id, seeded.bookings[0].id];
        await signInStaff(p, base);
        await openEnquiry(p, go, 'Offline Ada');
        await quiet(p);
        await c.setOffline(true);
        await noteBox(p).fill('Written offline');
        await saveBtn(p).click();
        ok(T('offline, a triage save shows the retryable message'), await said(), (await bodyText(p)).slice(-600));
        ok(T('the draft stays, can be edited, and Save and Discard work'), (await noteBox(p).inputValue()) === 'Written offline' && (await noteBox(p).isEditable()) && !(await disabled(saveBtn(p))) && !(await disabled(action(p, 'Discard changes')))
          && !/Changes saved/.test(await bodyText(p)));
        await go('/dashboard'); // the user leaves the screen
        await p.waitForFunction(() => location.pathname === '/dashboard');
        const late = [];
        p.on('request', (r) => { if (r.method() !== 'GET') late.push(`${r.method()} ${new URL(r.url()).pathname}`); });
        await c.setOffline(false);
        await p.waitForTimeout(LATER_MS);
        let held = await staff('GET', `/api/studio/enquiries/${ada}`);
        ok(T('after reconnecting no triage write is sent'), late.length === 0 && held.studio_revision === 0 && held.studio_note === '', `${late} ${held.studio_note}`);

        await openBookingById(p, booking);
        await quiet(p);
        await c.setOffline(true);
        await action(p, 'Cancel booking').click();
        ok(T('offline, a stage move shows the retryable message and claims nothing'), (await said()) && !/Booking moved/.test(await detailText(p)), (await detailText(p)).slice(-400));
        late.length = 0;
        await c.setOffline(false);
        await p.waitForTimeout(LATER_MS);
        held = await staff('GET', `/api/studio/bookings/${booking}`);
        ok(T('after reconnecting no stage move is sent'), late.length === 0 && held.state === 'planning' && held.revision === 0, `${late} ${held.state}`);
        await action(p, 'Cancel booking').click({ timeout: 3000 }).catch(() => {});
        await waitText(p, /Booking moved to Cancelled\./);
        held = await staff('GET', `/api/studio/bookings/${booking}`);
        ok(T('a click after reconnecting sends it, once'), held.state === 'cancelled' && held.revision === 1 && late.length === 1, `${held.state} ${late}`);

        await p.goto(`${base}/contacts`);
        await quiet(p);
        await c.setOffline(true);
        await go('/inquiries');
        ok(T('a list opened offline says the studio is unavailable'), await said(), (await bodyText(p)).slice(0, 300));
        await c.setOffline(false);
        const back = await poll(p, async () => (await p.getByRole('button', { name: /^Offline (Ada|Ben), / }).count()) === 2);
        ok(T('and loads by itself on reconnect'), back && !(await bodyText(p)).includes(UNAVAILABLE), (await bodyText(p)).slice(0, 300));
      } finally {
        await c.setOffline(false).catch(() => {});
        ok(T('offline: no runtime errors'), e.length === 0, e.slice(0, 3).join(' || '));
        await c.close();
      }
    });

    await section('Public enquiry that is never answered', async () => {
      // The backend receives the enquiry but its answer never arrives. After 20 s the sheet says so
      // and can be closed; the answers are kept, and sending again makes no second enquiry.
      const { c, p, e } = await fresh();
      let letGo = () => {}; const never = new Promise((r) => { letGo = r; });
      try {
        await reset(backend);
        const NAME = `Unanswered Uma ${sn}`;
        const ids = [];
        await p.route((url) => url.pathname === '/api/bookings', async (route) => {
          ids.push(route.request().postDataJSON().request_id);
          if (ids.length > 1) return route.continue();
          await route.fetch(); // received and stored
          await never;
          await route.abort().catch(() => {});
        });
        await p.goto(`${base}/marketing`);
        const openPublic = async () => { await p.getByRole('button', { name: 'Begin an enquiry' }).first().click(); await p.getByText(/Step 1 of 3/i).first().waitFor(); };
        const nameBox = p.getByLabel('Full name · required');
        const consentTick = p.getByRole('checkbox', { name: 'I agree to Illuminate Studios contacting me about this enquiry' });
        await openPublic();
        await p.getByRole('button', { name: 'Next month' }).click();
        await p.getByRole('button', { name: /\b15 [A-Z][a-z]+ \d{4}/ }).first().click();
        await action(p, 'Continue').click();
        await nameBox.fill(NAME);
        await p.getByLabel('Email · required').fill('uma@example.test');
        await p.getByLabel('Venue or location').fill('Abbotsford Convent');
        await consentTick.click();
        const started = Date.now();
        await action(p, 'Send tentative request').click();
        const told = await poll(p, async () => (await bodyText(p)).includes(UNAVAILABLE), 30000);
        const took = Date.now() - started;
        ok(T('an enquiry never answered shows the retryable message after about 20 s'), told && took > 18000 && took < 26000, `told=${told} after ${took} ms`);
        ok(T('and does not claim that nothing was sent'), !/not sent|wasn't sent|nothing was sent|could not be sent/i.test(await bodyText(p)));
        await action(p, 'Close').click();
        ok(T('"Close" then closes the sheet'), await poll(p, async () => !/Step \d of 3/i.test(await bodyText(p)), 3000));
        if (/Step \d of 3/i.test(await bodyText(p))) throw new Error('the sheet is still open');
        await openPublic();
        await action(p, 'Continue').click();
        await nameBox.waitFor();
        ok(T('reopened, the answers are kept'), (await nameBox.inputValue()) === NAME && (await p.getByLabel('Venue or location').inputValue()) === 'Abbotsford Convent' && (await consentTick.getAttribute('aria-checked')) === 'true');
        await action(p, 'Send tentative request').click();
        await waitText(p, /IS-[0-9A-F]{12}/);
        const receipt = /IS-[0-9A-F]{12}/.exec(await bodyText(p));
        const stored = (await staff('GET', '/api/studio/enquiries?limit=100')).items.filter((x) => x.name === NAME);
        ok(T('sending again gives one enquiry, not two, and its reference'), ids.length === 2 && ids[0] === ids[1] && stored.length === 1 && !!receipt && receipt[0] === stored[0].reference, `sent=${ids.length} stored=${stored.length} receipt=${receipt}`);
      } finally {
        letGo();
        ok(T('unanswered enquiry: no runtime errors'), e.length === 0, e.slice(0, 3).join(' || '));
        await c.close();
      }
    });

    if (sn === 'desktop') await section('Bulk triage whose answer is lost', async () => {
      // The backend makes the change, but the answer never arrives: the lists and counts are read again.
      const { c, p, e, go } = await fresh();
      try {
        await reset(backend);
        await seed(backend, { enquiries: [{ name: 'Bulk Ann', preferred_date: '2027-05-01' }, { name: 'Bulk Bea', preferred_date: '2027-05-02' }] });
        await signInStaff(p, base);
        await go('/inquiries');
        await p.getByRole('button', { name: 'Bulk Bea, New' }).waitFor({ timeout: 10000 });
        await waitBadge(p, 2);
        await p.route('**/api/studio/operations/bulk-triage', async (route) => { await route.fetch(); await route.abort('connectionreset'); });
        await action(p, 'Select').click();
        await p.getByRole('checkbox', { name: 'Select Bulk Bea' }).click();
        await p.getByRole('radio', { name: 'Archived', exact: true }).click();
        const counts = []; p.on('request', (r) => { if (r.url().endsWith('/api/studio/reporting')) counts.push(r.url()); });
        await action(p, 'Apply').click();
        await waitText(p, new RegExp(UNAVAILABLE.replace(/\./g, '\\.')));
        ok(T('a bulk triage whose answer is lost shows the retryable message and keeps the selection'), (await bodyText(p)).includes(UNAVAILABLE) && /1 selected/i.test(await bodyText(p)));
        await waitBadge(p, 1);
        ok(T('and reads the counts again'), counts.length >= 1 && (await badgeCount(p)) === 1, `reads=${counts.length} badge=${await badgeCount(p)}`);
        await action(p, 'Cancel').click();
        ok(T('and the list, which shows what the backend holds'), await poll(p, async () => (await p.getByRole('button', { name: 'Bulk Bea, Archived' }).count()) === 1), JSON.stringify(await p.getByRole('button', { name: /^Bulk / }).evaluateAll((x) => x.map((y) => y.getAttribute('aria-label')))));
      } finally {
        ok(T('bulk triage, lost answer: no runtime errors'), e.length === 0, e.slice(0, 3).join(' || '));
        await c.close();
      }
    });

    // ── Shoot Tracker (Task 8) ──
    // The phase ladder is driven by booking state: planning → Inquiry Received; confirmed and
    // preparation → Date Confirmed; shoot → Shoot Day; gallery_preparation → Curating Your Gallery;
    // delivered → Gallery Delivered. Cancelled bookings sit apart. Cards are `tracker-booking-<id>`;
    // each holds its phase ("Phase n of 5: <label>") and the booking's one next move.
    const PHASE = { planning: 'Inquiry Received', confirmed: 'Date Confirmed', preparation: 'Date Confirmed (pre-shoot consultation)', shoot: 'Shoot Day', gallery_preparation: 'Curating Your Gallery', delivered: 'Gallery Delivered' };
    const PHASE_AT = { planning: 1, confirmed: 2, preparation: 2, shoot: 3, gallery_preparation: 4, delivered: 5 };
    const NEXT_ACTION = { planning: 'Confirm booking', confirmed: 'Move to preparation', preparation: 'Move to shoot', shoot: 'Move to gallery preparation', gallery_preparation: 'Mark delivered', cancelled: 'Reopen to planning' };
    const TRACKER_NOTE = 'New bookings stay at Inquiry Received until confirmation checks are available.';
    const TRIMMED_PHASES = /Agreement Sent|Deposit Pending|Archived/i;
    const trackCard = (p, id) => p.getByTestId(`tracker-booking-${id}`);
    const trackText = async (p, id) => ((await trackCard(p, id).count()) ? trackCard(p, id).innerText() : '');
    const ladderAt = (p, id, n, label) => trackCard(p, id).getByLabel(`Phase ${n} of 5: ${label}`, { exact: true });
    const inCancelled = async (p, id) => (await p.getByTestId('tracker-cancelled').getByTestId(`tracker-booking-${id}`).count()) === 1;
    const waitTrack = async (p, test) => { for (let i = 0; i < 100 && !(await test()); i++) await p.waitForTimeout(100); return test(); };

    await section('Shoot Tracker phases', async () => {
      const { c, p, e } = await fresh();
      try {
        await reset(backend);
        // One booking in each state, planned 1–7 March, then 20 more in September, so page 1 (by
        // planned date, 25 to a page) holds all seven and 18 others, and page 2 the last 2.
        const named = STATES.map((s, i) => ({ name: `Track ${STAGE[s]}`, preferred_date: `2027-03-0${i + 1}`, event_type: 'Portrait' }));
        const filler = Array.from({ length: 20 }, (_, i) => ({ name: `Track Filler ${String(i + 1).padStart(2, '0')}`, preferred_date: `2027-09-${String(i + 1).padStart(2, '0')}`, event_type: 'Family' }));
        const enquiries = [...named, ...filler];
        const seeded = await seed(backend, { enquiries, bookings: enquiries.map((x, i) => ({ enquiry: i, state: i < 7 ? STATES[i] : 'planning', scheduled_date: x.preferred_date })) });
        const id = Object.fromEntries(STATES.map((s, i) => [s, seeded.bookings[i].id]));
        await signInStaff(p, base);
        await p.goto(`${base}/tracker`);
        await waitTrack(p, async () => (await trackCard(p, id.cancelled).count()) === 1);
        const list = p.getByTestId('tracker-list');
        const t0 = (await list.count()) ? await list.innerText() : '';
        ok(T('the tracker shows the backend\'s bookings, none of the seeded ones'), STATES.every((s) => t0.includes(`Track ${STAGE[s]}`)) && !SEEDED_NAMES.test(t0), t0.slice(0, 300));
        for (const s of STATES.filter((x) => x !== 'cancelled')) {
          const text = await trackText(p, id[s]);
          ok(T(`a ${s} booking sits at "${PHASE[s]}" on the ladder`), text.toLowerCase().includes(PHASE[s].toLowerCase()) && (await ladderAt(p, id[s], PHASE_AT[s], PHASE[s]).count()) === 1 && !(await inCancelled(p, id[s])), text.slice(0, 200));
        }
        const ct = await trackText(p, id.cancelled);
        ok(T('a cancelled booking sits apart, in the "Cancelled" group, off the ladder'), (await inCancelled(p, id.cancelled)) && /Cancelled/i.test(ct) && (await trackCard(p, id.cancelled).getByLabel(/^Phase \d of 5/).count()) === 0, ct.slice(0, 200));
        ok(T('the ladder has no "Agreement Sent", "Deposit Pending" or "Archived"'), !TRIMMED_PHASES.test(t0), (TRIMMED_PHASES.exec(t0) || [''])[0]);
        ok(T('the tracker says new bookings stay at Inquiry Received'), (await bodyText(p)).includes(TRACKER_NOTE));
        let actions = true; const shown = [];
        for (const s of STATES) {
          const names = await trackCard(p, id[s]).getByRole('button').evaluateAll((els) => els.map((el) => (el.getAttribute('aria-label') || el.innerText).trim().toLowerCase()));
          const want = s === 'delivered' ? [] : [NEXT_ACTION[s].toLowerCase()];
          shown.push(`${s}:${names.join('/')}`);
          if (names.filter((n) => !/^show /.test(n)).join('|') !== want.join('|')) actions = false;
        }
        ok(T('each booking offers only its next move (none when delivered, reopen when cancelled)'), actions, shown.join(' '));
        if (sn === 'phone') {
          ok(T('the tracker\'s move buttons are at least 44×44'), await big(trackCard(p, id.preparation).getByRole('button', { name: NEXT_ACTION.preparation, exact: true })) && await big(trackCard(p, id.cancelled).getByRole('button', { name: NEXT_ACTION.cancelled, exact: true })));
        }
        ok(T('tracker: no horizontal overflow'), (await overflow(p)) <= 0, String(await overflow(p)));
        // Paging by planned date: page 2 holds the last two.
        const firstPage = await list.innerText();
        ok(T('page 1 holds 25 bookings and offers "Next page"'), (await p.locator('[data-testid^="tracker-booking-"]').count()) === 25 && (await action(p, 'Next page').count()) === 1 && !firstPage.includes('Track Filler 19'));
        await action(p, 'Next page').click();
        await waitTrack(p, async () => (await p.locator('[data-testid^="tracker-booking-"]').count()) === 2);
        const second = await list.innerText();
        ok(T('"Next page" shows the last two, then "First page" returns'), (await p.locator('[data-testid^="tracker-booking-"]').count()) === 2 && second.includes('Track Filler 19') && second.includes('Track Filler 20') && (await action(p, 'Next page').count()) === 0);
        await action(p, 'First page').click();
        await waitTrack(p, async () => (await trackCard(p, id.planning).count()) === 1);
        // With nothing on file the tracker says so.
        await reset(backend);
        await p.goto(`${base}/tracker`);
        await waitText(p, /No bookings yet\./);
        ok(T('with no bookings the tracker says "No bookings yet."'), /No bookings yet\./.test(await bodyText(p)) && !SEEDED_NAMES.test(await bodyText(p)));
      } finally {
        ok(T('tracker phases: no runtime errors'), e.length === 0, e.slice(0, 3).join(' || '));
        await c.close();
      }
    });

    await section('Shoot Tracker moves', async () => {
      const { c, p, e } = await fresh();
      try {
        await reset(backend);
        const seeded = await seed(backend, {
          enquiries: [{ name: 'Track Pia', preferred_date: '2027-04-01' }, { name: 'Track Rex', preferred_date: '2027-04-02' }, { name: 'Track Uma', preferred_date: '2027-04-03' }],
          bookings: [{ enquiry: 0, state: 'planning', scheduled_date: '2027-04-01' }, { enquiry: 1, state: 'preparation', scheduled_date: '2027-04-02' }, { enquiry: 2, state: 'cancelled', scheduled_date: '2027-04-03' }],
        });
        const [pia, rex, uma] = seeded.bookings.map((x) => x.id);
        await signInStaff(p, base);
        await p.goto(`${base}/tracker`);
        await waitTrack(p, async () => (await trackCard(p, uma).count()) === 1);
        // "Confirm booking" is a live request; the backend refuses it and its words are shown.
        const sent = bookingPatches(p);
        await trackCard(p, pia).getByRole('button', { name: 'Confirm booking', exact: true }).click();
        await waitText(p, /Confirmation is unavailable/);
        sent.stop();
        const alerts = await trackCard(p, pia).getByRole('alert').allInnerTexts();
        let held = await staff('GET', `/api/studio/bookings/${pia}`);
        ok(T('tracker "Confirm booking" sends the real PATCH'), sent.sent.length === 1 && JSON.stringify(sent.sent[0]) === JSON.stringify({ expected_revision: 0, state: 'confirmed' }), JSON.stringify(sent.sent));
        ok(T('tracker "Confirm booking" shows the backend\'s 409 message as an alert'), alerts.some((a) => a.includes(CONFIRM_REFUSED)), JSON.stringify(alerts));
        ok(T('after the refused confirmation the booking stays at Inquiry Received'), held.state === 'planning' && (await ladderAt(p, pia, 1, 'Inquiry Received').count()) === 1 && !/Moved to/.test(await trackText(p, pia)));
        // Advancing a preparation booking moves it to Shoot Day; two clicks in the same tick, before
        // any re-render can disable the button, send one PATCH (only the mutation's guard stops it).
        const before = await staff('GET', `/api/studio/bookings/${rex}`);
        const twice = bookingPatches(p);
        await trackCard(p, rex).getByRole('button', { name: NEXT_ACTION.preparation, exact: true }).evaluate((el) => { el.click(); el.click(); });
        await waitTrack(p, async () => (await ladderAt(p, rex, 3, 'Shoot Day').count()) === 1);
        await p.waitForTimeout(400); // fixed on purpose: proves no second PATCH is sent
        twice.stop();
        held = await staff('GET', `/api/studio/bookings/${rex}`);
        ok(T('the refusal on one booking stays shown after another booking moves'), (await trackCard(p, pia).getByRole('alert').allInnerTexts()).some((a) => a.includes(CONFIRM_REFUSED)));
        ok(T('advancing a preparation booking moves it to Shoot Day'), held.state === 'shoot' && (await ladderAt(p, rex, 3, 'Shoot Day').count()) === 1 && /Moved to Shoot Day\./.test(await trackText(p, rex)), held.state);
        ok(T('a double-clicked tracker move (two clicks in the same tick) sends one PATCH'), twice.sent.length === 1 && JSON.stringify(twice.sent[0]) === JSON.stringify({ expected_revision: before.revision, state: 'shoot' }) && held.revision === before.revision + 1, `patches=${twice.sent.length} revision=${held.revision}`);
        ok(T('then its next move is "Move to gallery preparation"'), (await trackCard(p, rex).getByRole('button', { name: NEXT_ACTION.shoot, exact: true }).count()) === 1);
        await p.reload();
        await waitTrack(p, async () => (await trackCard(p, rex).count()) === 1);
        ok(T('the move to Shoot Day persists across a reload'), (await ladderAt(p, rex, 3, 'Shoot Day').count()) === 1, await trackText(p, rex));
        // A cancelled booking reopens to Inquiry Received, back on the ladder.
        await trackCard(p, uma).getByRole('button', { name: NEXT_ACTION.cancelled, exact: true }).click();
        await waitTrack(p, async () => !(await inCancelled(p, uma)) && (await ladderAt(p, uma, 1, 'Inquiry Received').count()) === 1);
        held = await staff('GET', `/api/studio/bookings/${uma}`);
        ok(T('a cancelled booking reopens to Inquiry Received'), held.state === 'planning' && !(await inCancelled(p, uma)) && (await ladderAt(p, uma, 1, 'Inquiry Received').count()) === 1 && /Moved to Inquiry Received\./.test(await trackText(p, uma)), held.state);
        ok(T('with none cancelled, no "Cancelled" group shows'), (await p.getByTestId('tracker-cancelled').count()) === 0);
        // A dropped move never claims the move.
        await p.route('**/api/studio/bookings/*', (route) => (route.request().method() === 'PATCH' ? route.abort('connectionreset') : route.continue()));
        await trackCard(p, rex).getByRole('button', { name: NEXT_ACTION.shoot, exact: true }).click();
        await waitText(p, new RegExp(UNAVAILABLE.replace(/\./g, '\\.')));
        held = await staff('GET', `/api/studio/bookings/${rex}`);
        const rt = await trackText(p, rex);
        ok(T('a dropped tracker move shows the retry message and claims nothing'), rt.includes(UNAVAILABLE) && !/Moved to Curating/.test(rt) && held.state === 'shoot' && (await ladderAt(p, rex, 3, 'Shoot Day').count()) === 1, rt.slice(0, 300));
        await p.unroute('**/api/studio/bookings/*');
        // A stale move (changed elsewhere) shows the backend's message, then the stage it holds.
        await staff('PATCH', `/api/studio/bookings/${rex}`, { expected_revision: held.revision, state: 'cancelled' });
        await trackCard(p, rex).getByRole('button', { name: NEXT_ACTION.shoot, exact: true }).click();
        await waitText(p, /This booking changed\. Review the latest version before saving\./);
        await waitTrack(p, () => inCancelled(p, rex));
        ok(T('a stale tracker move shows the backend\'s message, then the booking as the backend holds it'), (await inCancelled(p, rex)) && /This booking changed\./.test(await bodyText(p)));
        if (sn === 'desktop') {
          // The summary beside the list follows the chosen booking.
          await staff('PATCH', `/api/studio/bookings/${pia}`, { expected_revision: 0, location: 'Fitzroy Gardens' });
          await p.reload();
          await waitTrack(p, async () => (await trackCard(p, pia).count()) === 1);
          await p.getByRole('button', { name: 'Show Track Pia in the summary', exact: true }).click();
          const aside = p.getByTestId('tracker-summary');
          await waitTrack(p, async () => /Fitzroy Gardens/.test((await aside.count()) ? await aside.innerText() : ''));
          const at = (await aside.count()) ? await aside.innerText() : '';
          ok(T('the summary is headed "Phase history"'), /Phase history/i.test(at) && (await aside.getByText('Phase history', { exact: true }).count()) === 1, at.slice(0, 400));
          ok(T('the summary shows the chosen booking, its location and its phase\'s words'), at.includes('Track Pia') && /1 Apr 2027/.test(at) && /Fitzroy Gardens/.test(at) && at.includes('We\'ve received your enquiry and are reviewing dates.') && !TRIMMED_PHASES.test(at), at.slice(0, 400));
        }
      } finally {
        ok(T('tracker moves: no runtime errors'), e.length === 0, e.slice(0, 3).join(' || '));
        await c.close();
      }
    });

    await section('Shoot Tracker stale notice', async () => {
      // A success notice belongs to the revision it reported: once the booking changes elsewhere
      // and the list shows the newer revision, "Moved to …" must not linger on it.
      const { c, p, e } = await fresh();
      try {
        await reset(backend);
        const seeded = await seed(backend, {
          enquiries: [{ name: 'Track Bea', preferred_date: '2027-05-01' }, { name: 'Track Cal', preferred_date: '2027-05-02' }],
          bookings: [{ enquiry: 0, state: 'preparation', scheduled_date: '2027-05-01' }, { enquiry: 1, state: 'confirmed', scheduled_date: '2027-05-02' }],
        });
        const [bea, cal] = seeded.bookings.map((x) => x.id);
        await signInStaff(p, base);
        await p.goto(`${base}/tracker`);
        await waitTrack(p, async () => (await trackCard(p, cal).count()) === 1);
        await trackCard(p, bea).getByRole('button', { name: NEXT_ACTION.preparation, exact: true }).click();
        await waitTrack(p, async () => /Moved to Shoot Day\./.test(await trackText(p, bea)));
        ok(T('a move says "Moved to Shoot Day."'), /Moved to Shoot Day\./.test(await trackText(p, bea)));
        // Cancelled elsewhere; then another move refetches the list.
        const held = await staff('GET', `/api/studio/bookings/${bea}`);
        await staff('PATCH', `/api/studio/bookings/${bea}`, { expected_revision: held.revision, state: 'cancelled' });
        await trackCard(p, cal).getByRole('button', { name: NEXT_ACTION.confirmed, exact: true }).click();
        await waitTrack(p, () => inCancelled(p, bea));
        await waitTrack(p, async () => /Moved to Date Confirmed/.test(await trackText(p, cal)));
        const bt = await trackText(p, bea);
        ok(T('after a change elsewhere the old "Moved to" notice is gone from that booking'), (await inCancelled(p, bea)) && !/Moved to/.test(bt), bt.slice(0, 300));
        ok(T('the other booking keeps its own "Moved to" notice'), /Moved to Date Confirmed \(pre-shoot consultation\)\./.test(await trackText(p, cal)), await trackText(p, cal));
      } finally {
        ok(T('tracker stale notice: no runtime errors'), e.length === 0, e.slice(0, 3).join(' || '));
        await c.close();
      }
    });

    await section('Bookings in Los Angeles', async () => {
      // Review Focus 5: a viewer in Los Angeles sees the planned date exactly as stored.
      const c = await b.newContext({ viewport: { width: w, height: h }, timezoneId: 'America/Los_Angeles' }); const p = await c.newPage(); p.setDefaultTimeout(8000);
      const e = pageErrors(p);
      try {
        await reset(backend);
        const seeded = await seed(backend, { enquiries: [{ name: 'Zone Mae', preferred_date: '2027-06-14' }], bookings: [{ enquiry: 0, state: 'planning', scheduled_date: '2027-06-14' }] });
        await signInStaff(p, base);
        ok(T('the browser runs in Los Angeles time'), (await p.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone)) === 'America/Los_Angeles');
        await p.goto(`${base}/bookings`);
        await bookingRows(p).first().waitFor({ timeout: 15000 }).catch(() => {});
        let t = await bodyText(p);
        ok(T('in Los Angeles the list shows a booking stored as 2027-06-14 as "14 Jun 2027"'), /14 Jun 2027/.test(t) && !/13 Jun 2027/.test(t), t.slice(0, 300));
        await openBookingById(p, seeded.bookings[0].id);
        t = await detailText(p);
        ok(T('in Los Angeles the detail shows "14 Jun 2027" and the date field holds 2027-06-14'), /14 Jun 2027/.test(t) && !/13 Jun 2027/.test(t) && (await dateBox(p).inputValue()) === '2027-06-14', t.slice(0, 300));
        await p.goto(`${base}/tracker`);
        await trackCard(p, seeded.bookings[0].id).waitFor({ timeout: 15000 }).catch(() => {});
        t = await trackText(p, seeded.bookings[0].id);
        ok(T('in Los Angeles the tracker shows the booking stored as 2027-06-14 as "14 Jun 2027"'), /14 Jun 2027/.test(t) && !/13 Jun 2027/.test(t), t.slice(0, 300));
        // The dashboard: the planned date as stored, and "Observed at" in the viewer's own time.
        const observed = p.waitForResponse((r) => /\/api\/studio\/reporting$/.test(r.url()) && r.status() === 200).then((r) => r.json());
        await p.goto(`${base}/dashboard`);
        const at = new Date((await observed).observed_at);
        await p.getByTestId(`upcoming-${seeded.bookings[0].id}`).waitFor({ timeout: 15000 }).catch(() => {});
        t = await bodyText(p);
        ok(T('in Los Angeles the dashboard shows the shoot stored as 2027-06-14 as "14 Jun 2027"'), /14 Jun 2027/.test(t) && !/13 Jun 2027/.test(t), t.slice(0, 600));
        const f = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }).formatToParts(at).map((x) => [x.type, x.value]));
        const wantAt = `Observed at ${f.day} ${f.month} ${f.year}, ${f.hour}:${f.minute} ${f.dayPeriod.toLowerCase()}`;
        ok(T('in Los Angeles "Observed at" is the reporting observed_at in local time'), t.includes(wantAt), `${wantAt} not in ${t.slice(0, 600)}`);
      } finally {
        ok(T('bookings in Los Angeles: no runtime errors'), e.length === 0, e.slice(0, 3).join(' || '));
        await c.close();
      }
    });

    // ── Dashboard (Task 10) ──
    // Tiles carry testID "kpi-<name>"; upcoming rows "upcoming-<booking id>"; phase columns
    // "phase-lane-<ladder key>". Dates are set from Melbourne's today, because the panel starts there.
    const melbourneToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Melbourne', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    const plusDays = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
    const dateLabel = (iso) => { const [y, m, d] = iso.split('-').map(Number); return `${d} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]} ${y}`; };
    const KPIS = ['active-enquiries', 'new', 'in-review', 'archived', 'bookings', 'planning', 'clients', 'grants', 'unclassified'];
    const KPI_LABEL = { 'active-enquiries': 'Active enquiries', new: 'New', 'in-review': 'In review', archived: 'Archived', bookings: 'Bookings', planning: 'Planning', clients: 'Clients with access', grants: 'Active access grants', unclassified: 'Unclassified' };
    // A tile's label and value, or null when it is not shown.
    const kpi = async (p, name) => {
      const tile = p.getByTestId(`kpi-${name}`);
      if (!(await tile.count())) return null;
      const [label, value] = (await tile.innerText()).split('\n').map((x) => x.trim()).filter(Boolean);
      return { label, value };
    };
    const kpiValue = async (p, name) => (await kpi(p, name))?.value ?? null;
    const until = async (p, test, ms = 10000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await test()) return true; await p.waitForTimeout(100); } return test(); };
    const upcomingRows = (p) => p.locator('[data-testid^="upcoming-"]:not([data-testid="upcoming-shoots"])');
    const upcomingIds = async (p) => upcomingRows(p).evaluateAll((els) => els.map((el) => el.getAttribute('data-testid').slice('upcoming-'.length)));
    const panelText = async (p) => { const x = p.getByTestId('upcoming-shoots'); return (await x.count()) ? x.innerText() : ''; };
    const counts = async () => {
      const [d, r] = [await staff('GET', '/api/studio/dashboard'), await staff('GET', '/api/studio/reporting')];
      return {
        'active-enquiries': d.active_enquiries, new: r.new_enquiries, 'in-review': r.in_review_enquiries, archived: r.archived_enquiries,
        bookings: Object.values(d.bookings).reduce((a, n) => a + n, 0), planning: d.bookings.planning ?? 0,
        clients: r.enabled_clients, grants: r.active_access_grants, unclassified: r.unclassified_enquiries,
      };
    };

    await section('Dashboard', async () => {
      const { c, p, e } = await fresh();
      try {
        await reset(backend);
        const today = melbourneToday();
        // Seeded out of date order. [name, state, days from today]
        const PLAN = [
          ['Dash Ten', 'planning', 10], ['Dash Today', 'planning', 0], ['Dash Gone', 'planning', -3], ['Dash Eight', 'preparation', 8],
          ['Dash Dropped', 'cancelled', 2], ['Dash One', 'shoot', 1], ['Dash Done', 'delivered', 3], ['Dash Five', 'confirmed', 5],
          ['Dash Twenty', 'planning', 20], ['Dash Thirty', 'planning', 30], ['Dash Forty', 'planning', 40],
        ];
        // 13 enquiries: 5 new, 3 in review, 4 archived, 1 with a legacy status. Two carry grants.
        const statuses = ['new', 'new', 'new', 'new', 'new', 'in_review', 'in_review', 'in_review', 'archived', 'archived', 'archived', 'archived', 'legacy_waiting'];
        const eventOf = (i) => (PLAN[i] && PLAN[i][0] === 'Dash Eight' ? 'Brand / Commercial' : i % 2 ? 'Portrait' : 'Family');
        const seeded = await seed(backend, {
          enquiries: statuses.map((studio_status, i) => ({ name: PLAN[i] ? PLAN[i][0] : `Dash Extra ${i}`, preferred_date: '2027-06-14', event_type: eventOf(i), studio_status })),
          bookings: PLAN.map(([, state, days], i) => ({ enquiry: i, state, scheduled_date: plusDays(today, days) })),
          grants: [{ enquiry: 0 }, { enquiry: 1 }],
        });
        const idOf = (name) => seeded.bookings[PLAN.findIndex(([n]) => n === name)].id;
        await signInStaff(p, base);
        await until(p, async () => (await kpiValue(p, 'grants')) === '2' && (await kpiValue(p, 'bookings')) === '11' && (await upcomingRows(p).count()) === 5);
        const want = await counts();
        const got = {}; for (const k of KPIS) got[k] = await kpi(p, k);
        ok(T('dashboard: every tile equals GET /api/studio/dashboard and /reporting'), KPIS.every((k) => got[k] && got[k].value === String(want[k])), `${JSON.stringify(got)} vs ${JSON.stringify(want)}`);
        ok(T('dashboard: the backend counts are the seeded ones'), JSON.stringify(want) === JSON.stringify({ 'active-enquiries': 9, new: 5, 'in-review': 3, archived: 4, bookings: 11, planning: 6, clients: 1, grants: 2, unclassified: 1 }), JSON.stringify(want));
        ok(T('dashboard: the tiles carry the plan\'s names'), KPIS.every((k) => got[k] && got[k].label.toLowerCase() === KPI_LABEL[k].toLowerCase()), JSON.stringify(got));
        ok(T('dashboard: "Unclassified" shows 1 for one legacy status'), !!got.unclassified && got.unclassified.value === '1');
        // Upcoming shoots: the soonest 5 from today, in date order.
        const five = ['Dash Today', 'Dash One', 'Dash Five', 'Dash Eight', 'Dash Ten'];
        const ids = await upcomingIds(p);
        ok(T('upcoming shoots are the 5 soonest from today, in date order'), JSON.stringify(ids) === JSON.stringify(five.map(idOf)), await panelText(p));
        const rowsText = await upcomingRows(p).allInnerTexts();
        const PHASE = ['Inquiry Received', 'Shoot Day', 'Date Confirmed', 'Date Confirmed (pre-shoot consultation)', 'Inquiry Received'];
        const DAYS = [0, 1, 5, 8, 10];
        ok(T('an upcoming shoot shows its planned date, client, event and phase'), rowsText.length === 5 && rowsText.every((r, i) => r.includes(five[i]) && r.includes(dateLabel(plusDays(today, DAYS[i])))
          && r.includes(eventOf(PLAN.findIndex(([n]) => n === five[i]))) && r.toLowerCase().includes(PHASE[i].toLowerCase())), JSON.stringify(rowsText));
        // innerText holds clipped words too, so measure: the date is never cut off by an ellipsis.
        const clipped = await upcomingRows(p).evaluateAll((els) => els.flatMap((el) => [...el.querySelectorAll('div')]).filter((d) => !d.children.length && /\d{1,2} \w{3} \d{4}/.test(d.textContent) && (d.scrollWidth > d.clientWidth + 1 || d.scrollHeight > d.clientHeight + 1)).map((d) => d.textContent));
        ok(T('an upcoming shoot\'s planned date is never cut off'), rowsText.length === 5 && clipped.length === 0, JSON.stringify(clipped));
        ok(T('an upcoming shoot says how far away it is'), rowsText.length === 5 && /\bToday\b/i.test(rowsText[0]) && /\bIn 1 day\b/i.test(rowsText[1]) && /\bIn 5 days\b/i.test(rowsText[2]), JSON.stringify(rowsText.slice(0, 3)));
        const panel = await panelText(p);
        ok(T('upcoming shoots omit cancelled, delivered and past bookings'), panel.length > 0 && !/Dash Dropped|Dash Done|Dash Gone/.test(panel), panel);
        // The phase lane: real counts and names, no money.
        const lane = async (key) => { const x = p.getByTestId(`phase-lane-${key}`); return (await x.count()) ? (await x.innerText()).split('\n').map((v) => v.trim()).filter(Boolean) : []; };
        await until(p, async () => (await lane('gallery_delivered')).includes('Dash Done') && (await lane('date_confirmed')).length === 4);
        const [confirmed, shoot, curating, delivered] = [await lane('date_confirmed'), await lane('shoot_day'), await lane('curating'), await lane('gallery_delivered')];
        ok(T('the phase lane counts the bookings at each phase, with their clients'), confirmed[1] === '2' && confirmed.includes('Dash Five') && confirmed.includes('Dash Eight') && shoot[1] === '1' && shoot.includes('Dash One')
          && curating[1] === '0' && curating.length === 2 && delivered[1] === '1' && delivered.includes('Dash Done'), JSON.stringify({ confirmed, shoot, curating, delivered }));
        const t = await bodyText(p);
        ok(T('the phase lane is headed with the active projects (delivered not counted)'), /In progress · 3 active projects/i.test(t), t.slice(-600));
        ok(T('the dashboard shows no revenue, value, activity feed or seeded booking'), !/Revenue|\bAUD\b|\$\s?\d|Recent activity|viewed her gallery/i.test(t) && !SEEDED_NAMES.test(t) && !TRIMMED_PHASES.test(t.replace(/Archived/gi, '')), t.slice(0, 600));
        ok(T('the dashboard shows when its counts were observed'), /Observed at \d{1,2} \w{3} \d{4}, \d{1,2}:\d\d [ap]m/.test(t), t.slice(0, 600));
        ok(T('dashboard: no horizontal overflow'), (await overflow(p)) <= 0, String(await overflow(p)));
        if (sn === 'phone') ok(T('an upcoming shoot is at least 44×44'), await big(upcomingRows(p).first()));
        // A row opens its booking.
        await upcomingRows(p).nth(1).click();
        await locationBox(p).waitFor({ timeout: 10000 }).catch(() => {});
        ok(T('an upcoming shoot opens that booking'), (await p.evaluate(() => location.pathname)) === '/bookings' && (await detailText(p)).includes('Dash One'), (await detailText(p)).slice(0, 200));
      } finally {
        ok(T('dashboard: no runtime errors'), e.length === 0, e.slice(0, 3).join(' || '));
        await c.close();
      }
    });

    await section('Dashboard after writes elsewhere', async () => {
      // No reload, and well inside the 30 s the counts stay fresh: only the invalidation map can
      // bring the new numbers.
      const { c, p, e, go } = await fresh();
      try {
        await reset(backend);
        const today = melbourneToday();
        const seeded = await seed(backend, {
          enquiries: [{ name: 'Refresh Ada', preferred_date: '2027-06-14' }, { name: 'Refresh Bo', preferred_date: plusDays(today, 9) }, { name: 'Refresh Cy', preferred_date: '2027-06-16' }],
          bookings: [{ enquiry: 2, state: 'planning', scheduled_date: plusDays(today, 4) }],
        });
        await signInStaff(p, base);
        await p.evaluate(() => { window.__noReload = true; });
        await until(p, async () => (await kpiValue(p, 'active-enquiries')) === '3' && (await kpiValue(p, 'new')) === '3' && (await upcomingRows(p).count()) === 1);
        ok(T('dashboard: 3 active enquiries, no "Unclassified" tile when no status is unknown'), (await kpiValue(p, 'active-enquiries')) === '3' && (await kpiValue(p, 'unclassified')) === null, `${await kpiValue(p, 'active-enquiries')} ${await kpiValue(p, 'unclassified')}`);
        await openEnquiry(p, go, 'Refresh Ada');
        await radio(p, 'Archived').click();
        await saveBtn(p).click();
        await waitText(p, /Changes saved\./);
        await go('/dashboard');
        await until(p, async () => (await kpiValue(p, 'active-enquiries')) === '2' && (await kpiValue(p, 'archived')) === '1');
        ok(T('after archiving an enquiry in Inquiries, "Active enquiries" is one lower without a reload'), (await kpiValue(p, 'active-enquiries')) === '2' && (await kpiValue(p, 'new')) === '2' && (await kpiValue(p, 'archived')) === '1'
          && (await p.evaluate(() => window.__noReload === true)), JSON.stringify([await kpiValue(p, 'active-enquiries'), await kpiValue(p, 'new'), await kpiValue(p, 'archived')]));
        // A planning booking made in Inquiries joins the counts and the upcoming shoots.
        await go(`/inquiries?inquiry=${seeded.enquiries[1].id}`);
        await createBtn(p).waitFor({ timeout: 10000 });
        await createBtn(p).click();
        await openBtn(p).waitFor({ timeout: 10000 });
        await go('/dashboard');
        await until(p, async () => (await upcomingRows(p).count()) === 2 && (await kpiValue(p, 'bookings')) === '2');
        ok(T('a planning booking made in Inquiries joins "Bookings", "Planning" and the upcoming shoots'), (await kpiValue(p, 'bookings')) === '2' && (await kpiValue(p, 'planning')) === '2' && /Refresh Cy[\s\S]*Refresh Bo/.test(await panelText(p)), await panelText(p));
        // Cancelling one in Bookings takes it out.
        await go(`/bookings?id=${seeded.bookings[0].id}`);
        await action(p, 'Cancel booking').click();
        await until(p, async () => (await staff('GET', `/api/studio/bookings/${seeded.bookings[0].id}`)).state === 'cancelled');
        await waitText(p, /Reopen to planning/);
        await go('/dashboard');
        await until(p, async () => (await upcomingRows(p).count()) === 1 && (await kpiValue(p, 'planning')) === '1');
        ok(T('a booking cancelled in Bookings leaves "Planning" and the upcoming shoots'), (await kpiValue(p, 'planning')) === '1' && (await kpiValue(p, 'bookings')) === '2' && !/Refresh Cy/.test(await panelText(p)) && /Refresh Bo/.test(await panelText(p))
          && (await p.evaluate(() => window.__noReload === true)), await panelText(p));
      } finally {
        ok(T('dashboard after writes: no runtime errors'), e.length === 0, e.slice(0, 3).join(' || '));
        await c.close();
      }
    });

    await section('Dashboard upcoming paging', async () => {
      const { c, p, e } = await fresh();
      const reads = [];
      p.on('request', (r) => { if (/\/api\/studio\/bookings\?.*order=scheduled/.test(r.url())) reads.push(r.url()); });
      // `n` cancelled bookings from tomorrow, then the named planning ones after them.
      const crowd = async (n, names) => {
        await reset(backend);
        const today = melbourneToday();
        const all = [...Array.from({ length: n }, (_, i) => [`Crowd ${i}`, 'cancelled', 1 + (i % 20)]), ...names.map((x, i) => [x, 'planning', 30 + i])];
        return seed(backend, { enquiries: all.map(([name]) => ({ name, preferred_date: '2027-06-14' })), bookings: all.map(([, state, days], i) => ({ enquiry: i, state, scheduled_date: plusDays(today, days) })) });
      };
      try {
        await crowd(101, ['Behind One', 'Behind Two']);
        await signInStaff(p, base);
        await until(p, async () => (await upcomingRows(p).count()) === 2);
        let t = await panelText(p);
        ok(T('behind 101 cancelled bookings, both planning bookings still appear, in order'), (await upcomingRows(p).count()) === 2 && /Behind One[\s\S]*Behind Two/.test(t), t);
        ok(T('when the whole list was read, nothing hints at more shoots'), t.length > 0 && !/may be more|first 300/i.test(t), t);
        // 300 cancelled fill all three pages: the panel must not claim there are none.
        await crowd(300, ['Beyond Cap']);
        reads.length = 0;
        await p.reload();
        await waitText(p, /Only the first 300 planned bookings were checked\./);
        t = await panelText(p);
        ok(T('at the 3-page cap the panel says what it checked, not that there are no shoots'), /Only the first 300 planned bookings were checked\. There may be more shoots\./.test(t) && !/No upcoming shoots/.test(t) && !/Beyond Cap/.test(t), t);
        ok(T('the panel reads at most 3 pages of 100'), reads.length === 3 && reads.every((u) => /limit=100/.test(u)), JSON.stringify(reads.map((u) => u.split('?')[1])));
        // None at all says so.
        await reset(backend);
        await p.reload();
        await waitText(p, /No upcoming shoots\./);
        ok(T('with no bookings the panel says "No upcoming shoots."'), /No upcoming shoots\./.test(await panelText(p)), await panelText(p));
        await until(p, async () => (await kpiValue(p, 'bookings')) === '0');
        ok(T('with no data the tiles show a real 0'), (await kpiValue(p, 'bookings')) === '0' && (await kpiValue(p, 'active-enquiries')) === '0' && (await kpiValue(p, 'planning')) === '0' && (await kpiValue(p, 'new')) === '0');
      } finally {
        ok(T('dashboard upcoming paging: no runtime errors'), e.length === 0, e.slice(0, 3).join(' || '));
        await c.close();
      }
    });

    await section('Dashboard partial failures', async () => {
      const { c, p, e } = await fresh();
      try {
        await reset(backend);
        const today = melbourneToday();
        await seed(backend, {
          enquiries: [{ name: 'Partial Ola', preferred_date: '2027-06-14' }, { name: 'Partial Pim', preferred_date: '2027-06-15', studio_status: 'in_review' }],
          bookings: [{ enquiry: 0, state: 'shoot', scheduled_date: plusDays(today, 3) }],
        });
        const REPORT = '**/api/studio/reporting', COUNTS = '**/api/studio/dashboard', LIST = /\/api\/studio\/bookings\?.*order=scheduled/, NAMES = /\/api\/studio\/bookings\?.*state=shoot/;
        const fail = (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{"detail":"Request failed"}' });
        const FAILED = 'The studio counts could not be loaded. Please try again.';
        const retry = (p2) => p2.getByRole('button', { name: 'Try again', exact: true });
        // While nothing has answered, no tile claims a number.
        let release; const gate = new Promise((r) => { release = r; });
        const hold = async (route) => { await gate; await route.continue().catch(() => {}); };
        for (const u of [REPORT, COUNTS, LIST]) await p.route(u, hold);
        await signInStaff(p, base);
        await p.getByTestId('kpi-new').waitFor({ timeout: 10000 }).catch(() => {});
        const waiting = await Promise.all(['new', 'active-enquiries', 'bookings', 'grants'].map((k) => kpiValue(p, k)));
        ok(T('while the counts load no tile shows a number'), waiting.every((v) => v !== null && !/\d/.test(v)), JSON.stringify(waiting));
        ok(T('while the shoots load the panel does not say there are none'), /Loading/.test(await panelText(p)) && !/No upcoming shoots/.test(await panelText(p)), await panelText(p));
        release(); for (const u of [REPORT, COUNTS, LIST]) await p.unroute(u, hold);
        // Reporting fails: its tiles show a dash, everything else is real.
        await p.route(REPORT, fail);
        await p.reload();
        await waitText(p, new RegExp(FAILED.replace(/\./g, '\\.')));
        await until(p, async () => (await kpiValue(p, 'bookings')) === '1' && (await upcomingRows(p).count()) === 1);
        ok(T('reporting failing leaves the dashboard counts and shoots in place'), (await kpiValue(p, 'active-enquiries')) === '2' && (await kpiValue(p, 'bookings')) === '1' && (await upcomingRows(p).count()) === 1);
        const dashes = await Promise.all(['new', 'in-review', 'archived', 'clients', 'grants'].map((k) => kpiValue(p, k)));
        ok(T('reporting failing shows no 0 in its tiles, and one alert with a retry'), dashes.every((v) => v === '—') && (await p.getByRole('alert').count()) === 1 && (await retry(p).count()) === 1 && !/Observed at/.test(await bodyText(p)), JSON.stringify(dashes));
        if (sn === 'phone') ok(T('the dashboard "Try again" is at least 44×44'), await big(retry(p)));
        await p.unroute(REPORT, fail);
        await retry(p).click();
        await until(p, async () => (await kpiValue(p, 'new')) === '1');
        ok(T('"Try again" brings the reporting tiles back'), (await kpiValue(p, 'new')) === '1' && (await kpiValue(p, 'in-review')) === '1' && (await p.getByRole('alert').count()) === 0);
        // The dashboard counts fail: reporting and the shoots stay.
        await p.route(COUNTS, fail);
        await p.reload();
        await until(p, async () => (await kpiValue(p, 'new')) === '1' && (await p.getByRole('alert').count()) === 1);
        ok(T('the dashboard counts failing leaves reporting and the shoots, and claims no projects'), (await kpiValue(p, 'new')) === '1' && (await kpiValue(p, 'active-enquiries')) === '—' && (await kpiValue(p, 'bookings')) === '—' && (await kpiValue(p, 'planning')) === '—'
          && (await upcomingRows(p).count()) === 1 && !/\d+ active project/i.test(await bodyText(p)), (await bodyText(p)).slice(0, 500));
        await p.unroute(COUNTS, fail);
        // The shoots fail: the tiles stay and the panel has its own retry.
        await p.route(LIST, fail);
        await p.reload();
        await waitText(p, /Bookings could not be loaded\. Please try again\./);
        await until(p, async () => (await kpiValue(p, 'bookings')) === '1');
        ok(T('the shoots failing leaves the tiles, with the alert and retry in the panel'), (await kpiValue(p, 'bookings')) === '1' && (await kpiValue(p, 'new')) === '1' && /Bookings could not be loaded\./.test(await panelText(p)) && !/No upcoming shoots/.test(await panelText(p))
          && (await p.getByTestId('upcoming-shoots').getByRole('button', { name: 'Try again', exact: true }).count()) === 1, await panelText(p));
        await p.unroute(LIST, fail);
        await p.getByTestId('upcoming-shoots').getByRole('button', { name: 'Try again', exact: true }).click();
        await until(p, async () => (await upcomingRows(p).count()) === 1);
        ok(T('the panel\'s "Try again" loads the shoots'), /Partial Ola/.test(await panelText(p)), await panelText(p));
        // The names in the phase lane fail: the counts stay.
        await p.route(NAMES, fail);
        await p.reload();
        await waitText(p, /Some client names could not be loaded\./);
        const shootLane = (await p.getByTestId('phase-lane-shoot_day').count()) ? await p.getByTestId('phase-lane-shoot_day').innerText() : '';
        ok(T('the phase lane keeps its count when its names cannot load, and says so'), /\n1\b/.test(shootLane) && !/Partial Ola/.test(shootLane) && /Some client names could not be loaded\./.test(await bodyText(p)), shootLane);
        await p.unroute(NAMES, fail);
        await retry(p).click();
        await until(p, async () => /Partial Ola/.test(await p.getByTestId('phase-lane-shoot_day').innerText()));
        ok(T('retrying brings the lane\'s names back'), /Partial Ola/.test(await p.getByTestId('phase-lane-shoot_day').innerText()) && !/could not be loaded/.test(await bodyText(p)));
      } finally {
        ok(T('dashboard partial failures: no runtime errors'), e.length === 0, e.slice(0, 3).join(' || '));
        await c.close();
      }
    });

    await section('Dashboard failed refresh', async () => {
      const { c, p, e } = await fresh();
      try {
        await reset(backend);
        const today = melbourneToday();
        const REPORT = '**/api/studio/reporting', COUNTS = '**/api/studio/dashboard', LIST = /\/api\/studio\/bookings\?.*order=scheduled/;
        const fail = (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{"detail":"Request failed"}' });
        const alerts = (n) => until(p, async () => (await p.getByRole('alert').count()) === n);
        const hint = async (name) => (await p.getByTestId(`kpi-${name}`).innerText()).split('\n').map((x) => x.trim()).filter(Boolean)[2];
        const FROM_COUNTS = ['active-enquiries', 'bookings', 'planning'], FROM_REPORT = ['new', 'in-review', 'archived', 'clients', 'grants'];
        const LAST = 'last loaded figure';
        const hints = async () => Object.fromEntries(await Promise.all([...FROM_COUNTS, ...FROM_REPORT].map(async (k) => [k, await hint(k)])));
        const marked = (h, stale) => Object.entries(h).every(([k, x]) => (x === LAST) === stale.includes(k));
        // What returning to the tab after the 30 s freshness does: no reload, so the old data is still held.
        const refocus = () => p.evaluate(() => { const now = Date.now; Date.now = () => now() + 31000; window.dispatchEvent(new Event('visibilitychange')); });
        await signInStaff(p, base);
        await waitText(p, /No upcoming shoots\./);
        await until(p, async () => (await kpiValue(p, 'bookings')) === '0' && (await kpiValue(p, 'new')) === '0');
        ok(T('failed refresh: loaded figures keep their own hints and "Observed at"'), marked(await hints(), []) && /Observed at/.test(await bodyText(p)) && /0 active projects/i.test(await bodyText(p)), JSON.stringify(await hints()));
        // A real shoot now exists, but the panel's refresh fails.
        await seed(backend, { enquiries: [{ name: 'Refetch Rae', preferred_date: '2027-06-14' }], bookings: [{ enquiry: 0, state: 'shoot', scheduled_date: plusDays(today, 5) }] });
        await p.route(LIST, fail);
        await refocus(); await alerts(1);
        let t = await panelText(p);
        ok(T('an empty panel whose refresh fails shows the alert, not "No upcoming shoots."'), /Bookings could not be loaded\. Please try again\./.test(t) && !/No upcoming shoots/.test(t), t);
        await p.unroute(LIST, fail);
        await p.getByTestId('upcoming-shoots').getByRole('button', { name: 'Try again', exact: true }).click();
        await until(p, async () => (await upcomingRows(p).count()) === 1);
        ok(T('and its "Try again" brings the new shoot'), /Refetch Rae/.test(await panelText(p)) && (await p.getByRole('alert').count()) === 0, await panelText(p));
        // The dashboard counts fail to refresh: their figures stay, marked as old.
        await until(p, async () => (await kpiValue(p, 'bookings')) === '1');
        await p.route(COUNTS, fail);
        await refocus(); await alerts(1);
        let h = await hints(); t = await bodyText(p);
        ok(T('counts that fail to refresh keep their figures, marked "last loaded figure"; the others are not marked'), (await kpiValue(p, 'bookings')) === '1' && marked(h, FROM_COUNTS), JSON.stringify(h));
        ok(T('"Observed at" is not shown beside counts it does not cover'), !/Observed at/.test(t), t.slice(0, 500));
        ok(T('the phase lane says its counts are old, and claims no active projects'), /Last loaded figures\./.test(t) && !/\d+ active project/i.test(t) && /\n1\b/.test(await p.getByTestId('phase-lane-shoot_day').innerText()), t.slice(-500));
        await p.unroute(COUNTS, fail);
        await p.getByRole('button', { name: 'Try again', exact: true }).click(); await alerts(0);
        h = await hints(); t = await bodyText(p);
        ok(T('once the counts load again nothing is marked old'), marked(h, []) && /Observed at/.test(t) && /1 active project\b/i.test(t) && !/Last loaded/i.test(t), JSON.stringify(h));
        // Reporting fails to refresh.
        await p.route(REPORT, fail);
        await refocus(); await alerts(1);
        h = await hints(); t = await bodyText(p);
        ok(T('reporting that fails to refresh marks only its own tiles, and "Observed at" goes'), marked(h, FROM_REPORT) && !/Observed at/.test(t), JSON.stringify(h));
        await p.unroute(REPORT, fail);
        // The counts and the names come from different requests: the counts here are one booking behind.
        await reset(backend);
        await seed(backend, {
          enquiries: ['Lane Ada', 'Lane Bo', 'Lane Cy'].map((name) => ({ name, preferred_date: '2027-06-14' })),
          bookings: ['shoot', 'shoot', 'confirmed'].map((state, i) => ({ enquiry: i, state, scheduled_date: plusDays(today, i + 2) })),
        });
        const behind = async (route) => { const r = await route.fetch(); const body = await r.json(); body.bookings.shoot = 1; await route.fulfill({ response: r, json: body }); };
        await p.route(COUNTS, behind);
        const named = p.waitForResponse((r) => /bookings\?.*state=shoot/.test(r.url()));
        await p.reload(); await named;
        const lane = p.getByTestId('phase-lane-shoot_day');
        await until(p, async () => /Lane/.test(await lane.innerText()));
        const column = await lane.innerText();
        ok(T('a phase column never names more clients than it counts'), /\n1\b/.test(column) && (column.match(/Lane/g) || []).length === 1 && !/more/.test(column), column);
        await p.unroute(COUNTS, behind);
      } finally {
        ok(T('dashboard failed refresh: no runtime errors'), e.length === 0, e.slice(0, 3).join(' || '));
        await c.close();
      }
    });

    await section('Kids sample-data label', async () => {
      const { c, p, e, go } = await fresh();
      try {
        await reset(backend);
        await signInStaff(p, base);
        for (const [path, heading] of [['/dashboard', 'Illuminate Kids'], ['/bookings', 'Illuminate Kids bookings'], ['/inquiries', 'Illuminate Kids inquiries'], ['/tracker', 'Illuminate Kids shoots']]) {
          await go(path);
          await p.getByText(heading, { exact: true }).last().waitFor({ timeout: 10000 }).catch(() => {});
          const label = p.getByText('Sample data until Illuminate Kids is connected.', { exact: true });
          ok(T(`${path}: the Kids panel keeps its heading and shows the sample-data label once`), (await p.getByText(heading, { exact: true }).count()) >= 1 && (await label.count()) === 1 && (await label.isVisible()), `labels=${await label.count()}`);
        }
      } finally {
        ok(T('kids label: no runtime errors'), e.length === 0, e.slice(0, 3).join(' || '));
        await c.close();
      }
    });

    if (sn === 'phone') await section('Touch targets', async () => {
      // Every visible button, checkbox, link and text box is at least 44×44 CSS px at phone width.
      // A link inside running text is exempt (WCAG 2.5.8): one drawn inline within a text block.
      const { c, p, e, go } = await fresh();
      const sweep = async (name) => {
        await quiet(p); // a sheet may still be sliding in
        const found = await p.evaluate(() => {
          const ROLES = ['button', 'checkbox', 'link', 'textbox'];
          const roleOf = (el) => {
            const given = el.getAttribute('role');
            if (given) return given;
            if (el.tagName === 'BUTTON') return 'button';
            if (el.tagName === 'A' && el.hasAttribute('href')) return 'link';
            if (el.tagName === 'TEXTAREA') return 'textbox';
            if (el.tagName === 'INPUT') return el.type === 'checkbox' ? 'checkbox' : ['button', 'submit'].includes(el.type) ? 'button' : 'textbox';
            return null;
          };
          const all = [...document.querySelectorAll('button, a[href], input, textarea, [role]')].filter((el) => ROLES.includes(roleOf(el)));
          const seen = all.filter((el) => { const s = getComputedStyle(el); const r = el.getBoundingClientRect(); return s.visibility !== 'hidden' && s.display !== 'none' && r.width > 0 && r.height > 0; });
          const inText = (el) => roleOf(el) === 'link' && getComputedStyle(el).display === 'inline' && [...el.parentElement.childNodes].some((n) => n !== el && n.textContent.trim());
          const small = seen.filter((el) => { const r = el.getBoundingClientRect(); return !inText(el) && (r.width < 43.99 || r.height < 43.99); });
          const label = (el) => (el.getAttribute('aria-label') || el.innerText || el.getAttribute('placeholder') || '(no name)').replace(/\s+/g, ' ').slice(0, 60);
          return { n: seen.length, small: small.map((el) => { const r = el.getBoundingClientRect(); return `${roleOf(el)} "${label(el)}" ${r.width.toFixed(1)}×${r.height.toFixed(1)}`; }) };
        });
        ok(T(`touch targets: ${name} (every control at least 44×44)`), found.n > 0 && found.small.length === 0, `${found.n} controls; too small: ${found.small.join('; ')}`);
      };
      try {
        await reset(backend);
        const seeded = await seed(backend, {
          enquiries: [{ name: 'Touch Una', preferred_date: '2027-06-14' }, { name: 'Touch Val', preferred_date: '2027-06-15' }],
          bookings: [{ enquiry: 1, state: 'planning', scheduled_date: '2027-06-15' }],
          grants: [{ enquiry: 1 }],
        });
        await signInStaff(p, base);
        await until(p, async () => (await upcomingRows(p).count()) === 1);
        await sweep('Dashboard');
        await go('/inquiries');
        const una = p.getByRole('button', { name: 'Touch Una, New' });
        await una.waitFor({ timeout: 10000 });
        await sweep('Inquiries list');
        await p.getByRole('textbox', { name: 'Search enquiries' }).fill('Una');
        await until(p, async () => (await p.getByRole('button', { name: /^Touch Val, / }).count()) === 0 && (await una.count()) === 1);
        await sweep('Inquiries search results');
        await p.getByRole('button', { name: 'Select', exact: true }).click();
        await p.getByRole('checkbox', { name: 'Select Touch Una' }).click();
        await sweep('Inquiries select mode');
        await p.getByRole('button', { name: 'Cancel', exact: true }).click();
        await una.click();
        await noteBox(p).fill('My draft');
        await staff('PATCH', `/api/studio/enquiries/${seeded.enquiries[0].id}`, { expected_revision: 0, studio_note: 'Saved elsewhere' });
        await saveBtn(p).click();
        await waitText(p, /Saved elsewhere/);
        ok(T('touch targets: the reconcile panel is open'), (await p.getByTestId('reconcile-panel').count()) === 1);
        await sweep('Inquiries detail with the reconcile panel');
        await openBookingById(p, seeded.bookings[0].id);
        await sweep('Bookings detail');
        await p.goto(`${base}/tracker`);
        await trackCard(p, seeded.bookings[0].id).waitFor({ timeout: 10000 });
        await sweep('Shoot Tracker');
        await p.goto(`${base}/contacts`);
        await p.getByRole('button', { name: `${CLIENT_NAME}, Access enabled` }).click();
        await p.getByRole('button', { name: 'Revoke access', exact: true }).click();
        ok(T('touch targets: the revoke confirmation is open'), (await p.getByRole('button', { name: 'End access', exact: true }).count()) === 1);
        await sweep('Contacts detail with the revoke confirmation');
        await p.goto(`${base}/marketing`);
        await p.getByRole('button', { name: 'Begin an enquiry' }).first().click();
        const month = async () => p.getByRole('button', { name: 'Next month' }).click();
        await p.getByText(/Step 1 of 3/i).first().waitFor();
        await month();
        await p.getByRole('button', { name: /\b15 [A-Z][a-z]+ \d{4}/ }).first().click();
        await p.getByRole('button', { name: 'Continue', exact: true }).click();
        await p.getByLabel('Full name · required').waitFor({ timeout: 10000 });
        await sweep('public enquiry sheet, details step');
      } finally {
        ok(T('touch targets: no runtime errors'), e.length === 0, e.slice(0, 3).join(' || '));
        await c.close();
      }
    });

    ok(`[${sn}] no runtime errors`, errs.length === 0, errs.slice(0, 3).join(' || '));
    await ctx.close();
  }

  console.log(res.join('\n')); const bad = res.filter((r) => r.startsWith('FAIL')).length;
  console.log(`\n${res.length - bad} passed, ${bad} failed`); await b.close(); close(); process.exit(bad ? 1 : 0);
})();
