// Auth: the web build against a real backend (started by run.js). Needs APP_BASE_URL and APP_BACKEND_URL.
// Task 10 adds the 401 while a studio screen is open, and cache isolation between sign-ins. The final
// review adds Luma: nothing of one person's conversation reaches the next; and a late 401 meant for
// an earlier session, which must not end the current one.
const { chromium } = require('playwright');
const { reset, seed } = require('./fixtures');
const { watch, quiet } = require('./waits');
const base = process.env.APP_BASE_URL, backend = process.env.APP_BACKEND_URL;
if (!base || !backend) { console.error('auth.js needs APP_BASE_URL and APP_BACKEND_URL (run it through e2e/run.js)'); process.exit(2); }
const PASSWORD = 'app-test-password';
const STAFF = 'staff@example.test', CLIENT = 'client@example.test';
const res = []; const ok = (n, c, x = '') => res.push(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + x}`);
const SESSION_URL = /\/api\/auth\/(client\/)?session$/;
const LOGIN_URL = /\/api\/auth\/(client\/)?login$/;
const LOGOUT_URL = /\/api\/auth\/(client\/)?logout$/;

(async () => {
  const b = await chromium.launch();
  for (const [sn, w, h] of [['phone', 390, 844], ['desktop', 1280, 800]]) {
    const T = (x) => `[${sn}] ${x}`;
    const fresh = async () => {
      const ctx = await b.newContext({ viewport: { width: w, height: h } }); const pg = watch(await ctx.newPage()); pg.setDefaultTimeout(8000);
      pg.on('pageerror', (e) => ok(T('no page errors'), false, String(e).slice(0, 200)));
      return { ctx, pg };
    };
    const text = (pg) => pg.evaluate(() => document.body.innerText);
    const path = (pg) => pg.evaluate(() => location.pathname);
    // Wait to arrive at `want`, then for the page to finish, so a further redirect would show.
    const settle = async (pg, want, except) => { await pg.waitForFunction((p) => location.pathname === p, want).catch(() => {}); await quiet(pg, { except }); return path(pg); };
    const signIn = async (pg, role, email, password = PASSWORD) => {
      await pg.goto(base + '/sign-in');
      if (role === 'staff') await pg.getByText(/^studio$/i).first().click();
      await pg.getByLabel('Email').fill(email); await pg.getByLabel('Password').fill(password);
      await Promise.all([pg.waitForResponse((r) => LOGIN_URL.test(r.url())), pg.getByText(/^Enter .* portal$/i).click()]); await quiet(pg);
    };
    const signOut = async (pg, except) => {
      if (!(await pg.getByText('Sign out').first().isVisible().catch(() => false))) await pg.getByRole('button', { name: /^More/ }).click().catch(() => {});
      await pg.getByText('Sign out').first().click(); await settle(pg, '/marketing', except);
    };
    const expireSessions = async () => { const r = await fetch(backend + '/__test/expire-sessions', { method: 'POST' }); if (!r.ok) throw new Error('expire-sessions ' + r.status); };
    try {
      // Staff: sign in, land on the dashboard, survive a reload.
      { const { ctx, pg } = await fresh();
        await signIn(pg, 'staff', STAFF);
        ok(T('staff signs in and lands on /dashboard'), (await settle(pg, '/dashboard')) === '/dashboard', await path(pg));
        await pg.reload(); await settle(pg, '/dashboard');
        ok(T('staff session survives a reload'), (await path(pg)) === '/dashboard' && /ACTIVE ENQUIRIES/i.test(await text(pg)), await path(pg));
        await ctx.close(); }

      // Double submit: two rapid clicks create exactly one staff session.
      { const { ctx, pg } = await fresh();
        const count = async () => { const r = await fetch(backend + '/__test/session-count'); if (!r.ok) throw new Error('session-count ' + r.status); return r.json(); };
        const before = await count();
        await pg.goto(base + '/sign-in');
        await pg.getByText(/^studio$/i).first().click();
        await pg.getByLabel('Email').fill(STAFF); await pg.getByLabel('Password').fill(PASSWORD);
        await pg.getByText(/^Enter .* portal$/i).dblclick();
        const landed = await settle(pg, '/dashboard');
        const after = await count();
        ok(T('double-clicking sign-in creates exactly one staff session'), after.staff - before.staff === 1 && after.client === before.client, JSON.stringify({ before, after }));
        ok(T('double-click sign-in lands on /dashboard with no error alert'), landed === '/dashboard' && (await pg.getByRole('alert').count()) === 0, landed);
        await ctx.close(); }

      // Client: sign in, land on home, survive a reload; guarded from the studio.
      { const { ctx, pg } = await fresh();
        await signIn(pg, 'client', CLIENT);
        ok(T('client signs in and lands on /home'), (await settle(pg, '/home')) === '/home', await path(pg));
        await pg.reload(); await settle(pg, '/home');
        ok(T('client session survives a reload'), (await path(pg)) === '/home', await path(pg));
        await pg.goto(base + '/dashboard'); await settle(pg, '/home');
        ok(T('a signed-in client visiting /dashboard is redirected to /home'), (await path(pg)) === '/home', await path(pg));
        await ctx.close(); }

      // Staff guarded from the client portal.
      { const { ctx, pg } = await fresh();
        await signIn(pg, 'staff', STAFF); await settle(pg, '/dashboard');
        await pg.goto(base + '/home'); await settle(pg, '/dashboard');
        ok(T('a signed-in staff user visiting /home is redirected to /dashboard'), (await path(pg)) === '/dashboard', await path(pg));
        await ctx.close(); }

      // Wrong password.
      { const { ctx, pg } = await fresh();
        await signIn(pg, 'client', CLIENT, 'not-the-password');
        ok(T('a wrong password shows the backend message'), (await text(pg)).includes('Email or password is incorrect.'), (await text(pg)).slice(0, 200));
        ok(T('a wrong password stays on /sign-in'), (await path(pg)) === '/sign-in', await path(pg));
        await ctx.close(); }

      // Sign out.
      { const { ctx, pg } = await fresh();
        await signIn(pg, 'staff', STAFF); await settle(pg, '/dashboard');
        await signOut(pg);
        ok(T('sign-out returns to the marketing page'), (await path(pg)) === '/marketing', await path(pg));
        await pg.goto(base + '/dashboard'); await settle(pg, '/sign-in');
        ok(T('/dashboard then redirects to /sign-in'), (await path(pg)) === '/sign-in', await path(pg));
        await ctx.close(); }

      // Sign-out race (Codex, PR #7): while the logout request is still pending, the app does not
      // navigate, shows no studio data, and refuses a new sign-in; the sign-out then lands on
      // /marketing and nothing is restored. The sign-in page is reached in-app (no reload), so the
      // pending sign-out keeps running.
      { const { ctx, pg } = await fresh();
        const count = async () => { const r = await fetch(backend + '/__test/session-count'); if (!r.ok) throw new Error('session-count ' + r.status); return r.json(); };
        await signIn(pg, 'staff', STAFF); await settle(pg, '/dashboard');
        let release; const held = new Promise((r) => { release = r; });
        await pg.route(LOGOUT_URL, async (route) => { await held; await route.continue(); });
        if (!(await pg.getByText('Sign out').first().isVisible().catch(() => false))) await pg.getByRole('button', { name: 'More studio surfaces' }).click();
        await pg.getByText('Sign out').first().click();
        await pg.waitForTimeout(700); // fixed on purpose: proves the app does NOT navigate meanwhile
        const during = await text(pg);
        ok(T('while the logout is pending the app has not navigated'), (await path(pg)) === '/dashboard', await path(pg));
        ok(T('while the logout is pending no studio data is shown'), !/ACTIVE ENQUIRIES/i.test(during), during.slice(0, 200));
        await pg.evaluate(() => { history.pushState(null, '', '/sign-in?role=staff'); window.dispatchEvent(new PopStateEvent('popstate')); });
        await settle(pg, '/sign-in', LOGOUT_URL);
        const before = await count();
        await pg.getByLabel('Email').fill(STAFF); await pg.getByLabel('Password').fill(PASSWORD);
        await pg.getByText(/^Enter studio portal$/i).click();
        await pg.getByText("You're still being signed out.", { exact: false }).first().waitFor().catch(() => {});
        const refused = await text(pg);
        ok(T('a sign-in during a pending sign-out is refused with a message'), (await path(pg)) === '/sign-in' && refused.includes("You're still being signed out."), `${await path(pg)} ${refused.slice(0, 200)}`);
        const after = await count();
        ok(T('a refused sign-in creates no session'), after.staff === before.staff && after.client === before.client, JSON.stringify({ before, after }));
        release();
        // Wait for the sign-out to finish (leave lands on /marketing) before reloading; a reload
        // mid-way would cut the remaining cross-portal logouts short.
        ok(T('the held sign-out then lands on /marketing'), (await settle(pg, '/marketing')) === '/marketing', await path(pg));
        await pg.unroute(LOGOUT_URL);
        await pg.goto(base + '/dashboard'); await settle(pg, '/sign-in');
        ok(T('after the held sign-out completes the studio is not restored'), (await path(pg)) === '/sign-in', await path(pg));
        await signIn(pg, 'staff', STAFF);
        ok(T('sign-in works again once the sign-out has finished'), (await settle(pg, '/dashboard')) === '/dashboard', await path(pg));
        await ctx.close(); }

      // A held sign-out from the dashboard lands on /marketing once the logout completes.
      { const { ctx, pg } = await fresh();
        await signIn(pg, 'staff', STAFF); await settle(pg, '/dashboard');
        let release; const held = new Promise((r) => { release = r; });
        await pg.route(LOGOUT_URL, async (route) => { await held; await route.continue(); });
        if (!(await pg.getByText('Sign out').first().isVisible().catch(() => false))) await pg.getByRole('button', { name: 'More studio surfaces' }).click();
        await Promise.all([pg.waitForRequest(LOGOUT_URL), pg.getByText('Sign out').first().click()]);
        release();
        ok(T('a held sign-out lands on /marketing once the logout completes'), (await settle(pg, '/marketing')) === '/marketing', await path(pg));
        await ctx.close(); }

      // A logout request that never answers: the sign-out gives up on the server after its 8 s
      // budget and still completes locally, so the user is not stranded on the splash.
      { const { ctx, pg } = await fresh();
        await signIn(pg, 'staff', STAFF); await settle(pg, '/dashboard');
        await pg.route(LOGOUT_URL, () => { /* never answer */ });
        if (!(await pg.getByText('Sign out').first().isVisible().catch(() => false))) await pg.getByRole('button', { name: 'More studio surfaces' }).click();
        const started = Date.now();
        await pg.getByText('Sign out').first().click();
        await pg.waitForFunction(() => location.pathname === '/marketing', null, { timeout: 15000 }).catch(() => {});
        const took = Date.now() - started;
        ok(T('a hanging logout still lands on /marketing within the budget'), (await path(pg)) === '/marketing' && took < 12000, `${await path(pg)} after ${took} ms`);
        await ctx.close(); }

      // A sign-in request that never answers gives up after 15 s with an error, so the button (and
      // any sign-out waiting on it) is not held indefinitely.
      { const { ctx, pg } = await fresh();
        await pg.route(/\/api\/auth\/(client\/)?login$/, () => { /* never answer */ });
        await pg.goto(base + '/sign-in');
        await pg.getByLabel('Email').fill(CLIENT); await pg.getByLabel('Password').fill(PASSWORD);
        const started = Date.now();
        await pg.getByText(/^Enter .* portal$/i).click();
        await pg.getByText('Could not reach the server').first().waitFor({ timeout: 20000 }).catch(() => {});
        const took = Date.now() - started;
        ok(T('a hanging sign-in gives up with an error and stays on /sign-in'), (await path(pg)) === '/sign-in' && (await text(pg)).includes('Could not reach the server') && took < 19000, `${await path(pg)} after ${took} ms`);
        await ctx.close(); }

      // Sign out then reload: stays signed out, with no expiry message.
      { const { ctx, pg } = await fresh();
        await signIn(pg, 'staff', STAFF); await settle(pg, '/dashboard');
        await signOut(pg);
        await pg.goto(base + '/sign-in'); await settle(pg, '/sign-in');
        const t = await text(pg);
        ok(T('after sign-out and reload the user is still signed out'), (await path(pg)) === '/sign-in', await path(pg));
        ok(T('after sign-out and reload there is no expiry message'), !t.includes('Your session has expired'), t.slice(0, 200));
        await pg.goto(base + '/dashboard'); await settle(pg, '/sign-in');
        ok(T('after sign-out and reload /dashboard redirects to /sign-in'), (await path(pg)) === '/sign-in', await path(pg));
        await ctx.close(); }

      // Portal switch then sign out: neither portal is restored on reload.
      { const { ctx, pg } = await fresh();
        await signIn(pg, 'staff', STAFF); await settle(pg, '/dashboard');
        await signIn(pg, 'client', CLIENT);
        ok(T('switching portals signs the client in'), (await settle(pg, '/home')) === '/home', await path(pg));
        await signOut(pg);
        await pg.goto(base + '/sign-in'); await settle(pg, '/sign-in');
        const t = await text(pg);
        ok(T('after a portal switch and sign-out the reload is signed out'), (await path(pg)) === '/sign-in' && !t.includes('Your session has expired'), await path(pg));
        await pg.goto(base + '/dashboard'); await settle(pg, '/sign-in');
        ok(T('the staff portal is not restored after sign-out'), (await path(pg)) === '/sign-in', await path(pg));
        await pg.goto(base + '/home'); await settle(pg, '/sign-in');
        ok(T('the client portal is not restored after sign-out'), (await path(pg)) === '/sign-in', await path(pg));
        await ctx.close(); }

      // The account menu (Task 12). The phone "More" sheet speaks as the studio to staff and as the
      // client portal to clients. Widths: a phone, a wider compact screen, and the icon-only rail.
      if (sn === 'phone') {
        const at = async (width, height) => {
          const ctx = await b.newContext({ viewport: { width, height } }); const pg = watch(await ctx.newPage()); pg.setDefaultTimeout(8000);
          pg.on('pageerror', (e) => ok(T('no page errors'), false, String(e).slice(0, 200)));
          return { ctx, pg };
        };
        const sheet = (pg) => pg.getByRole('dialog');
        const openSheet = async (pg) => { await pg.getByRole('button', { name: /^More/ }).click(); await sheet(pg).getByText('Sign out').waitFor(); };
        const sheetGone = (pg) => sheet(pg).waitFor({ state: 'detached' }).then(() => true, () => false);
        // Everything a keyboard can stop on, with its accessible name and size.
        const stops = (root) => root.evaluate((el) => [...el.querySelectorAll('button, a[href], input, [tabindex="0"]')].filter((e) => e.tabIndex >= 0 && e.getClientRects().length).map((e) => { const r = e.getBoundingClientRect(); return { name: (e.getAttribute('aria-label') || e.innerText || '').trim(), w: r.width, h: r.height }; }));
        const unnamed = (list) => list.filter((c) => !c.name || c.name.includes('\n'));
        const small = (list) => list.filter((c) => c.w < 44 || c.h < 44);
        const STUDIO_WORDS = /studio (manager|surfaces)|Victoria|\bVC\b|E&J/i;

        for (const [w2, h2] of [[390, 844], [700, 900]]) {
          const L = (x) => T(`client menu at ${w2}: ${x}`);
          const { ctx, pg } = await at(w2, h2);
          await signIn(pg, 'client', CLIENT); await settle(pg, '/home');
          const more = pg.getByRole('button', { name: /^More/ });
          const label = await more.getAttribute('aria-label');
          ok(L('the button names the account, not the studio'), label === 'More, including your account', label);
          const avatar = await pg.getByLabel('Your profile').innerText();
          ok(L("the header shows the client's own initials"), avatar.trim() === 'AC', avatar);
          await openSheet(pg);
          const t = await sheet(pg).innerText();
          ok(L("the sheet shows the signed-in client's name and initials"), t.includes('App Client') && /\bAC\b/.test(t) && /client portal/i.test(t), t);
          ok(L('the sheet says nothing as the studio'), !STUDIO_WORDS.test(t), t);
          ok(L('Prints is still in the sheet'), (await sheet(pg).getByText('Prints', { exact: true }).count()) === 1, t);
          const list = await stops(sheet(pg));
          ok(L('every control in the sheet has a name'), list.length >= 5 && !unnamed(list).length, JSON.stringify(list));
          ok(L('every control in the sheet is at least 44 by 44'), !small(list).length, JSON.stringify(small(list)));
          let inside = true;
          for (let i = 0; i < list.length + 3; i++) { await pg.keyboard.press('Tab'); inside = inside && (await pg.evaluate(() => !!document.activeElement.closest('[role="dialog"]') || document.activeElement.getAttribute('role') === 'none')); }
          ok(L('Tab stays in the open sheet'), inside);
          await pg.keyboard.press('Escape');
          ok(L('Escape closes the sheet'), await sheetGone(pg));
          ok(L('and focus returns to the More button'), await more.evaluate((e) => e === document.activeElement));
          await openSheet(pg);
          await sheet(pg).getByRole('button', { name: 'Your profile' }).click().catch(() => {});
          ok(L('Your profile opens the profile and closes the sheet'), (await settle(pg, '/profile')) === '/profile' && (await sheetGone(pg)), await path(pg));
          if (await sheet(pg).count()) await pg.keyboard.press('Escape');
          await openSheet(pg);
          await sheet(pg).getByRole('button', { name: 'Switch to studio portal' }).click();
          ok(L('Switch to studio portal opens the studio sign-in'), (await settle(pg, '/sign-in')) === '/sign-in' && (await pg.getByText(/^Enter studio portal$/i).count()) === 1, await path(pg));
          await pg.goto(base + '/home'); await openSheet(pg);
          await sheet(pg).getByText('Sign out').click();
          ok(L('Sign out lands on /marketing'), (await settle(pg, '/marketing')) === '/marketing', await path(pg));
          await pg.goto(base + '/home');
          ok(L('and the client is signed out'), (await settle(pg, '/sign-in')) === '/sign-in', await path(pg));
          await ctx.close();
        }

        // From 760 the rail replaces the sheet. Below 1000 it is icons only, so its names matter.
        { const L = (x) => T(`client rail at 820: ${x}`);
          const { ctx, pg } = await at(820, 1100);
          await signIn(pg, 'client', CLIENT); await settle(pg, '/home');
          const list = await stops(pg.locator('body'));
          const has = (n) => list.some((c) => c.name === n);
          ok(L('profile, portal switch and sign-out are all reachable by name'), has('Your profile') && has('Switch to studio portal') && has('Sign out'), JSON.stringify(list));
          ok(L('every control on the screen has a name of at least 44 by 44'), !list.filter((c) => !c.name).length && !small(list).length, JSON.stringify(list.filter((c) => !c.name || c.w < 44 || c.h < 44)));
          await pg.getByRole('button', { name: 'Sign out' }).click({ timeout: 3000 }).catch(() => {});
          ok(L('Sign out lands on /marketing'), (await settle(pg, '/marketing')) === '/marketing', await path(pg));
          await ctx.close(); }

        // Staff see what they always have.
        { const L = (x) => T(`staff menu: ${x}`);
          const { ctx, pg } = await at(390, 844);
          await signIn(pg, 'staff', STAFF); await settle(pg, '/dashboard');
          ok(L('the button is still "More studio surfaces"'), (await pg.getByRole('button', { name: 'More studio surfaces' }).count()) === 1);
          await openSheet(pg);
          const lines = (await sheet(pg).innerText()).split('\n').map((x) => x.trim()).filter(Boolean).join(' | ');
          ok(L('the sheet reads exactly as before'), lines.toLowerCase() === 'vc | victoria caine | studio manager | illuminate kids | contacts | studio staff | documents | finance | site content | switch to client portal | sign out', lines);
          const list = await stops(sheet(pg));
          ok(L('every control in the sheet has a name'), !unnamed(list).length, JSON.stringify(unnamed(list)));
          await pg.keyboard.press('Escape');
          ok(L('Escape closes the sheet and focus returns to the button'), (await sheetGone(pg)) && (await pg.getByRole('button', { name: 'More studio surfaces' }).evaluate((e) => e === document.activeElement)));
          await ctx.close(); }
      }

      // Expired staff session preselects the Studio role.
      { const { ctx, pg } = await fresh();
        await pg.goto(base + '/dashboard'); await settle(pg, '/sign-in');
        ok(T('a signed-out visit to /dashboard preselects the Studio role'), (await path(pg)) === '/sign-in' && (await pg.getByText(/^Enter studio portal$/i).count()) === 1, await path(pg));
        await ctx.close(); }

      // Expired session, staff and client.
      for (const [role, email, home] of [['staff', STAFF, '/dashboard'], ['client', CLIENT, '/home']]) {
        const { ctx, pg } = await fresh();
        await signIn(pg, role, email); await settle(pg, home);
        await expireSessions();
        await pg.reload(); await settle(pg, '/sign-in');
        const t = await text(pg);
        ok(T(`an expired ${role} session lands on /sign-in`), (await path(pg)) === '/sign-in', await path(pg));
        ok(T(`an expired ${role} session says so`), t.includes('Your session has expired. Please sign in again.'), t.slice(0, 200));
        await ctx.close(); }

      // Restore never renders seeded studio data.
      { const { ctx, pg } = await fresh();
        await signIn(pg, 'staff', STAFF); await settle(pg, '/dashboard');
        let release; const gate = new Promise((r) => { release = r; });
        await pg.route(SESSION_URL, async (route) => { await gate; await route.continue(); });
        await pg.reload();
        await pg.waitForTimeout(1200); // fixed on purpose: proves no studio data shows while the session is held
        const during = await text(pg);
        ok(T('restore renders no studio data before the session resolves'), !/ACTIVE ENQUIRIES|CLIENTS WITH ACCESS|UPCOMING SHOOTS|CONTACTS/i.test(during), during.slice(0, 200));
        release(); await settle(pg, '/dashboard');
        ok(T('restore completes into the dashboard'), (await path(pg)) === '/dashboard' && /ACTIVE ENQUIRIES/i.test(await text(pg)), await path(pg));
        await ctx.close(); }

      // Backend down during restore, then Retry.
      { const { ctx, pg } = await fresh();
        await signIn(pg, 'staff', STAFF); await settle(pg, '/dashboard');
        await pg.route(SESSION_URL, (route) => route.abort());
        await pg.reload(); await pg.getByRole('button', { name: 'Try again' }).waitFor().catch(() => {}); await quiet(pg);
        const t = await text(pg);
        ok(T('an unreachable backend shows the unavailable panel'), t.includes('The studio is temporarily unavailable. Please try again.') && !/ACTIVE ENQUIRIES/i.test(t), t.slice(0, 200));
        await pg.unroute(SESSION_URL);
        await pg.getByRole('button', { name: 'Try again' }).click(); await settle(pg, '/dashboard');
        ok(T('Try again restores the session'), (await path(pg)) === '/dashboard' && /ACTIVE ENQUIRIES/i.test(await text(pg)), await path(pg));
        await ctx.close(); }

      // In-app navigation, with no page load: a reload would empty the cache by itself.
      const go = (pg, p) => pg.evaluate((x) => { history.pushState(null, '', x); window.dispatchEvent(new PopStateEvent('popstate')); }, p);
      const openMore = async (pg) => { const more = pg.getByRole('button', { name: /^More/ }); if (await more.isVisible().catch(() => false)) await more.click(); };
      const signInHere = async (pg, role, email, home, except) => {
        await pg.getByLabel('Email').waitFor();
        await pg.getByText(role === 'staff' ? /^studio$/i : /^client$/i).first().click();
        await pg.getByLabel('Email').fill(email); await pg.getByLabel('Password').fill(PASSWORD);
        await pg.getByText(new RegExp(`^Enter ${role === 'staff' ? 'studio' : 'client'} portal$`, 'i')).click();
        return settle(pg, home, except);
      };
      const listed = (pg, name) => pg.getByRole('button', { name: new RegExp(`^${name}, `) }).first().waitFor({ timeout: 10000 }).then(() => true, () => false);

      // The session ends while a studio screen is open: its next request is refused (401), and the
      // app returns to sign-in with the reason.
      { const { ctx, pg } = await fresh();
        await reset(backend);
        await seed(backend, { enquiries: [{ name: 'Open During Expiry', preferred_date: '2027-06-14' }] });
        await signIn(pg, 'staff', STAFF); await settle(pg, '/dashboard');
        await go(pg, '/inquiries');
        ok(T('in-session 401: the enquiry list is open first'), await listed(pg, 'Open During Expiry'));
        await pg.evaluate(() => { window.__noReload = true; });
        // Let every read this screen started finish (on desktop the first enquiry opens by itself), so
        // the filter change is what meets the 401.
        await quiet(pg);
        await expireSessions();
        await pg.getByRole('tab', { name: 'Archived', exact: true }).click();
        const landed = await settle(pg, '/sign-in');
        const t = await text(pg);
        ok(T('a session that expires on /inquiries lands on /sign-in, without a reload'), landed === '/sign-in' && (await pg.evaluate(() => window.__noReload === true)), landed);
        ok(T('and says "Your session has expired. Please sign in again."'), t.includes('Your session has expired. Please sign in again.') && !t.includes('Open During Expiry'), t.slice(0, 200));
        await ctx.close(); }

      // A read sent under one session is refused (401) only after someone else has signed in. The new
      // session must not end, nor lose its unsaved work.
      for (const next of ['client', 'staff']) { const { ctx, pg } = await fresh();
        const who = next === 'client' ? 'the client' : 'another staff member';
        const HELD = /\/api\/studio\/enquiries\?.*status=archived/, NOTE = 'Not saved yet';
        await reset(backend);
        await seed(backend, { enquiries: [{ name: 'Open Across Sessions', preferred_date: '2027-06-14' }] });
        await signIn(pg, 'staff', STAFF); await settle(pg, '/dashboard');
        await go(pg, '/inquiries'); await listed(pg, 'Open Across Sessions'); await quiet(pg);
        await pg.evaluate(() => { window.__noReload = true; });
        let release; const gate = new Promise((r) => { release = r; });
        let old = null, sentAt = 0;
        await pg.route(HELD, async (route) => {
          if (old) return route.continue();
          old = route.request(); sentAt = Date.now(); await gate;
          await route.fulfill({ status: 401, contentType: 'application/json', body: '{"detail":"The last session ended"}' }).catch(() => {});
        });
        await pg.getByRole('tab', { name: 'Archived', exact: true }).click();
        for (let i = 0; i < 50 && !old; i++) await pg.waitForTimeout(100);
        await signOut(pg, HELD); await go(pg, '/sign-in');
        // The backend has one staff fixture, so the second one's identity is renamed on its way back.
        if (next === 'staff') await pg.route(LOGIN_URL, async (route) => { const r = await route.fetch(); const body = await r.json(); await route.fulfill({ response: r, json: { ...body, identity: { ...body.identity, id: 'other-staff', name: 'Other Staff' } } }); });
        const home = next === 'client' ? '/home' : '/dashboard';
        const landed = await signInHere(pg, next, next === 'client' ? CLIENT : STAFF, home, HELD);
        let here = home;
        const note = pg.getByLabel('Private studio note');
        if (next === 'staff') {
          here = '/inquiries'; await go(pg, here); await listed(pg, 'Open Across Sessions');
          await pg.getByRole('button', { name: /^Open Across Sessions, / }).first().click();
          await note.waitFor(); await note.fill(NOTE);
        }
        // Not yet ended by the client's own 20 s limit, or the 401 would prove nothing.
        const waiting = !!old && old.failure() === null && landed === home;
        const answered = pg.waitForEvent('requestfinished', { predicate: (r) => r === old, timeout: 5000 }).then(() => true, () => false);
        release();
        const got = await answered, heldMs = Date.now() - sentAt;
        ok(T(`late 401: the read held from the last session reaches the app as a 401 after ${who} signed in, before the 20 s limit`), waiting && got && (await old.response())?.status() === 401 && heldMs < 19000, `waiting=${waiting} got=${got} ms=${heldMs} ${landed}`);
        await pg.waitForTimeout(700); // fixed on purpose: proves the new session is not ended
        const stayed = (await path(pg)) === here;
        ok(T(`late 401: ${who} stays signed in`), stayed && !(await text(pg)).includes('The last session ended'), `${await path(pg)} ${(await text(pg)).slice(0, 120)}`);
        if (next === 'staff') {
          ok(T('late 401: and keeps the unsaved note'), (await note.count()) === 1 && (await note.inputValue()) === NOTE);
          // The new session's own 401 still ends it.
          await expireSessions();
          await pg.evaluate(() => { const now = Date.now; Date.now = () => now() + 31000; window.dispatchEvent(new Event('visibilitychange')); });
          ok(T("late 401: the new session's own 401 still signs it out"), stayed && (await settle(pg, '/sign-in')) === '/sign-in' && /session has expired|sign in/i.test(await text(pg)), await path(pg));
        }
        ok(T(`late 401: ${who}, the page was never reloaded`), await pg.evaluate(() => window.__noReload === true));
        await ctx.close(); }

      // Luma belongs to one person: when the signed-in identity changes, what the last person typed
      // or was told is gone, and the drawer is closed, with no frame that still shows it.
      { const { ctx, pg } = await fresh();
        const DRAFT = 'Unsent words about Whitney Hale', SENT = 'Is the Hale album ready', REPLY = 'Open the Gallery tab to add favourites';
        const box = pg.getByPlaceholder('Message Luma…');
        const closeLuma = pg.getByRole('button', { name: 'Close Luma' });
        const openLuma = async () => { await pg.getByLabel('Ask Luma').first().click(); await box.waitFor(); };
        const shut = async () => { await closeLuma.click(); await closeLuma.waitFor({ state: 'detached' }).catch(() => {}); };
        // Every frame from here on: where it was and which of the words it showed, in text or a box.
        const watchFrames = () => pg.evaluate((words) => {
          window.__frames = 0; window.__leaks = []; const run = (window.__run = (window.__run ?? 0) + 1);
          const look = () => {
            if (window.__run !== run) return;
            const t = [document.body.innerText, ...[...document.querySelectorAll('input, textarea')].map((x) => x.value)].join('\n');
            window.__frames++; for (const x of words) if (t.includes(x)) window.__leaks.push(`${location.pathname}: ${x}`);
            requestAnimationFrame(look);
          };
          look();
        }, [DRAFT, SENT, REPLY]);
        const leaks = () => pg.evaluate(() => ({ frames: window.__frames, leaks: [...new Set(window.__leaks)] }));
        const sentAndDraft = async () => { await openLuma(); await box.fill(SENT); await box.press('Enter'); await pg.getByText(REPLY).first().waitFor(); await box.fill(DRAFT); };
        const clean = async (label) => {
          await pg.waitForTimeout(500); // fixed on purpose: proves nothing of the last person's comes back
          const seen = await leaks();
          ok(T(`Luma: ${label}, the box is empty and no frame shows the last person's words or reply`), (await box.inputValue()) === '' && seen.frames > 5 && !seen.leaks.length, `box="${await box.inputValue()}" ${JSON.stringify(seen)}`);
        };
        await reset(backend);
        await signIn(pg, 'staff', STAFF); await settle(pg, '/dashboard');
        await pg.evaluate(() => { window.__noReload = true; });
        await sentAndDraft(); await watchFrames(); await pg.waitForTimeout(200); // a few frames, for the control
        ok(T('Luma: the frame watch sees the words while they are on screen'), (await leaks()).leaks.length === 3, JSON.stringify(await leaks()));
        await shut();
        await openLuma();
        ok(T('Luma: for the same person, closing and reopening keeps the unsent words'), (await box.inputValue()) === DRAFT);
        await shut();
        // Staff sign out, then the client signs in.
        await watchFrames();
        await signOut(pg);
        await go(pg, '/sign-in');
        await signInHere(pg, 'client', CLIENT, '/home');
        ok(T('Luma: after a sign-out the drawer is closed for the next person'), (await closeLuma.count()) === 0);
        await openLuma(); await clean('staff to client by sign-out');
        await shut(); await signOut(pg); await go(pg, '/sign-in');
        await signInHere(pg, 'staff', STAFF, '/dashboard');
        await openLuma();
        ok(T('Luma: staff signing in again start afresh'), (await box.inputValue()) === '' && !(await text(pg)).includes(REPLY));
        await shut();
        // Staff switch portals: the staff session stays until the client signs in over it.
        await sentAndDraft(); await shut(); await watchFrames();
        await openMore(pg);
        await pg.getByText('Switch to client portal').first().click(); await settle(pg, '/sign-in');
        await signInHere(pg, 'client', CLIENT, '/home');
        await openLuma(); await clean('staff to client by a portal switch');
        await shut(); await signOut(pg); await go(pg, '/sign-in');
        // One staff account straight to another: the backend has one staff fixture, so the second
        // sign-in's identity is renamed on its way back.
        await signInHere(pg, 'staff', STAFF, '/dashboard');
        await sentAndDraft(); await shut(); await watchFrames();
        await go(pg, '/sign-in?role=staff'); await settle(pg, '/sign-in');
        await pg.route(LOGIN_URL, async (route) => { const r = await route.fetch(); const body = await r.json(); await route.fulfill({ response: r, json: { ...body, identity: { ...body.identity, id: 'other-staff', name: 'Other Staff' } } }); });
        await signInHere(pg, 'staff', STAFF, '/dashboard');
        await pg.unroute(LOGIN_URL);
        await openLuma(); await clean('one staff account to another');
        await shut();
        // The session ends with the drawer open: it closes with the identity, before any other screen.
        await go(pg, '/inquiries'); await quiet(pg);
        await sentAndDraft();
        await expireSessions();
        await pg.evaluate((words) => {
          window.__late = []; const look = () => {
            const t = [document.body.innerText, ...[...document.querySelectorAll('input, textarea')].map((x) => x.value)].join('\n');
            if (location.pathname !== '/inquiries') for (const x of words) if (t.includes(x)) window.__late.push(`${location.pathname}: ${x}`);
            requestAnimationFrame(look);
          };
          look();
          const now = Date.now; Date.now = () => now() + 31000; window.dispatchEvent(new Event('visibilitychange'));
        }, [DRAFT, SENT, REPLY]);
        await pg.waitForFunction(() => location.pathname === '/sign-in').catch(() => {});
        await pg.waitForTimeout(500); // fixed on purpose: proves the drawer does not stay or return
        ok(T('Luma: a session that ends with the drawer open closes it, and no later frame shows its words'), (await path(pg)) === '/sign-in' && (await closeLuma.count()) === 0 && !(await pg.evaluate(() => window.__late.length)), `${await path(pg)} drawer=${await closeLuma.count()} ${await pg.evaluate(() => [...new Set(window.__late)].join('; '))}`);
        ok(T('Luma: the page was never reloaded'), await pg.evaluate(() => window.__noReload === true));
        await ctx.close(); }

      // Cache isolation (Review Focus 3): nothing the first sign-in loaded is ever on screen after
      // the identity changes, not for one frame. `sees` watches every frame for the name.
      { const { ctx, pg } = await fresh();
        const NAME = 'Visible To First Login';
        const sees = (timeout = 2000) => pg.waitForFunction((n) => document.body.innerText.includes(n), NAME, { timeout, polling: 'raf' })
          .then(() => true, (e) => { if (e.name === 'TimeoutError') return false; throw e; });
        await reset(backend);
        await seed(backend, { enquiries: [{ name: NAME, preferred_date: '2027-06-14' }] });
        await signIn(pg, 'staff', STAFF); await settle(pg, '/dashboard');
        await pg.evaluate(() => { window.__noReload = true; });
        await go(pg, '/inquiries');
        ok(T('isolation: the first sign-in sees the enquiry (the frame watch can see it)'), (await listed(pg, NAME)) && (await sees()));
        // Sign out, then sign in as the client.
        await signOut(pg); await settle(pg, '/marketing');
        await go(pg, '/sign-in');
        let watch = sees(6000);
        ok(T('isolation: after the sign-out the client signs in'), (await signInHere(pg, 'client', CLIENT, '/home')) === '/home', await path(pg));
        await go(pg, '/inquiries');
        ok(T('isolation: after a sign-out the client never sees the enquiry, in any frame'), (await watch) === false && (await path(pg)) === '/home', await path(pg));
        // The client leaves; staff sign in again and see it, then switch portals without signing out.
        await signOut(pg); await settle(pg, '/marketing');
        await go(pg, '/sign-in');
        await signInHere(pg, 'staff', STAFF, '/dashboard');
        await go(pg, '/inquiries');
        ok(T('isolation: staff see the enquiry again before the portal switch'), await listed(pg, NAME));
        await openMore(pg);
        await pg.getByText('Switch to client portal').first().click(); await settle(pg, '/sign-in');
        // The staff screen is gone from here on: watch from the client's sign-in.
        for (let i = 0; i < 30 && (await text(pg)).includes(NAME); i++) await pg.waitForTimeout(100);
        watch = sees(6000);
        ok(T('isolation: the client signs in over the staff session'), (await signInHere(pg, 'client', CLIENT, '/home')) === '/home', await path(pg));
        await go(pg, '/inquiries');
        ok(T('isolation: after a portal switch the client never sees the enquiry, in any frame'), (await watch) === false && (await path(pg)) === '/home', await path(pg));
        // Every staff member may see this enquiry, so the proof that the cache was emptied is a held
        // request: a surviving copy would be drawn at once. Once after the portal switch, once after
        // a sign-out.
        // The inbox's own list only: the Dashboard's Kids figures read enquiries too, and must settle.
        const LIST = /\/api\/studio\/enquiries(\?(?!event_type=)|$)/;
        const heldSignIn = async (label) => {
          let release; const gate = new Promise((r) => { release = r; });
          let asked = 0;
          await pg.route(LIST, async (route) => { asked++; await gate; await route.continue().catch(() => {}); });
          await signInHere(pg, 'staff', STAFF, '/dashboard');
          await go(pg, '/inquiries');
          const seen = await sees();
          ok(T(`isolation: ${label}, a new staff sign-in shows no cached enquiry while the list is held`), !seen && asked >= 1 && (await path(pg)) === '/inquiries', `seen=${seen} asked=${asked} ${await path(pg)}`);
          release();
          ok(T(`isolation: ${label}, the enquiry appears once the list answers`), await sees(10000));
          await pg.unroute(LIST);
        };
        await openMore(pg);
        await pg.getByText('Switch to studio portal').first().click().catch(() => {});
        if ((await path(pg)) !== '/sign-in') await go(pg, '/sign-in?role=staff');
        await settle(pg, '/sign-in');
        await heldSignIn('after a portal switch');
        await signOut(pg); await settle(pg, '/marketing');
        await go(pg, '/sign-in');
        await heldSignIn('after a sign-out');
        ok(T('isolation: the page was never reloaded'), await pg.evaluate(() => window.__noReload === true));
        await ctx.close(); }
      await reset(backend);
    } catch (e) { ok(T('suite ran to completion'), false, String(e).slice(0, 300)); }
  }
  await b.close();
  console.log(res.join('\n')); const bad = res.filter((l) => l.startsWith('FAIL')).length;
  console.log(`\n${res.length - bad} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
})();
