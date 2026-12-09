// Studio data: the step-2 studio screens on real backend data, at phone and desktop widths.
// Sections so far: Contacts (Task 9). Task 5 adds the Inquiries list here, and later tasks their
// screens. Every section starts from `reset` and seeds what it reads through `seed`.
const { chromium } = require('playwright');
const { attach } = require('./serve');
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
      await pg.waitForTimeout(300); // room for a second request, if one were sent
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

    ok(`[${sn}] no runtime errors`, errs.length === 0, errs.slice(0, 3).join(' || '));
    await ctx.close();
  }

  console.log(res.join('\n')); const bad = res.filter((r) => r.startsWith('FAIL')).length;
  console.log(`\n${res.length - bad} passed, ${bad} failed`); await b.close(); close(); process.exit(bad ? 1 : 0);
})();
