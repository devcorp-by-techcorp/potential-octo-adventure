// The public front page's slides: every kind of session, by arrow, marker, swipe and on their own.
const { chromium } = require('playwright');
const { attach } = require('./serve');
const { watch, quiet } = require('./waits');
const res = []; const ok = (name, cond, extra = '') => res.push(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : '  ' + extra}`);
const KINDS = ['The studio', 'Weddings', 'Events', 'Family portraits', 'Maternity', 'Newborn', 'Pets'];
const TURN = 6500;
const SHOTS = process.env.APP_SHOTS;

(async () => {
  const { base, close } = await attach();
  const b = await chromium.launch();
  const open = async (w, h, opts = {}) => {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, ...opts }); const pg = watch(await ctx.newPage()); pg.setDefaultTimeout(8000);
    const errs = []; pg.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
    await pg.goto(base + '/marketing'); await quiet(pg);
    return { ctx, pg, errs };
  };
  const at = (pg) => pg.evaluate(() => { const m = /(\d\d) \/ (\d\d)/.exec(document.body.innerText); return m ? Number(m[1]) : 0; });
  const buttonTop = async (pg) => (await pg.getByText('Ask Luma', { exact: true }).first().boundingBox()).y - (await pg.getByTestId('hero').boundingBox()).y;

  const byHand = async ([sn, w, h]) => {
    const T = (n) => `[${sn}] ${n}`;
    const { ctx, pg, errs } = await open(w, h, { reducedMotion: 'reduce' });
    try {
      const tops = [], seen = [], over = [];
      for (let i = 0; i < KINDS.length; i++) {
        if (i) await pg.getByLabel('Next session').click();
        await quiet(pg);
        seen.push((await at(pg)) === i + 1 && new RegExp(KINDS[i], 'i').test(await pg.evaluate(() => document.body.innerText)));
        tops.push(Math.round(await buttonTop(pg))); over.push(await pg.evaluate(() => document.documentElement.scrollWidth - innerWidth));
        if (SHOTS) await pg.screenshot({ path: `${SHOTS}/hero-${sn}-${i + 1}.png` });
      }
      ok(T('the arrow shows all seven kinds of session'), seen.every(Boolean), seen.join());
      ok(T('the buttons stay where they are as the slides turn'), new Set(tops).size === 1, tops.join());
      ok(T('no slide is wider than the screen'), over.every((o) => o <= 0), over.join());
      await pg.getByLabel('Next session').click(); await quiet(pg);
      ok(T('after the last comes the first'), (await at(pg)) === 1);
      await pg.getByLabel('Previous session').click(); await quiet(pg);
      ok(T('before the first comes the last'), (await at(pg)) === 7);
      if (w >= 560) {
        await pg.getByLabel('Show Maternity').click(); await quiet(pg);
        ok(T('a marker goes straight to its session'), /Maternity, unhurried/.test(await pg.evaluate(() => document.body.innerText)));
      } else ok(T('markers too small for a finger are not buttons'), (await pg.getByLabel('Show Maternity').count()) === 0);
      ok(T('no page errors'), !errs.length, errs.join());
    } catch (e) { ok(T('run'), false, String(e).slice(0, 300)); }
    await ctx.close();
  };
  const alone = async () => {
    const { ctx, pg } = await open(390, 844);
    try {
      await pg.waitForFunction(() => /02 \/ 07/.test(document.body.innerText), null, { timeout: TURN + 3000 });
      ok('the slides turn by themselves', true);
      await pg.getByLabel('Ask Luma').first().click(); await pg.getByLabel('Your message to Luma').waitFor();
      const before = await at(pg); await pg.waitForTimeout(TURN + 1000); // proves nothing moves
      ok('they wait while Luma is open', (await at(pg)) === before, `${before} to ${await at(pg)}`);
      await pg.getByLabel('Close Luma').first().click();
      await pg.waitForFunction((n) => !document.body.innerText.includes(`0${n} / 07`), before, { timeout: TURN + 3000 });
      ok('they carry on once Luma is closed', true);
    } catch (e) { ok('slides on their own', false, String(e).slice(0, 300)); }
    await ctx.close();
  };
  const stopped = async () => {
    const { ctx, pg } = await open(390, 844, { hasTouch: true, isMobile: true });
    try {
      const cdp = await ctx.newCDPSession(pg);
      const drag = async (x1, y1, x2, y2) => {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x1, y: y1 }] });
        for (let i = 1; i <= 5; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x1 + ((x2 - x1) * i) / 5, y: y1 + ((y2 - y1) * i) / 5 }] });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      };
      await drag(320, 200, 90, 210); await quiet(pg);
      ok('a swipe left shows the next session', (await at(pg)) === 2, String(await at(pg)));
      await drag(90, 200, 320, 210); await quiet(pg);
      ok('a swipe right shows the one before', (await at(pg)) === 1, String(await at(pg)));
      await pg.waitForTimeout(TURN + 1000); // proves nothing moves
      ok('the slides stay put once a visitor has chosen one', (await at(pg)) === 1, String(await at(pg)));
    } catch (e) { ok('swiping', false, String(e).slice(0, 300)); }
    await ctx.close();
  };
  const still = async () => {
    const { ctx, pg } = await open(390, 844, { reducedMotion: 'reduce' });
    await pg.waitForTimeout(TURN + 1000); // proves nothing moves
    ok('nothing moves by itself when the device asks for reduced motion', (await at(pg)) === 1, String(await at(pg)));
    await ctx.close();
  };
  await Promise.all([alone(), stopped(), still()]);
  await Promise.all([['phone', 390, 844], ['android', 360, 780], ['narrow', 320, 640], ['tablet', 820, 1180]].map(byHand));
  await Promise.all([['phone-land', 844, 390], ['desktop', 1280, 850]].map(byHand));
  console.log(res.join('\n')); const bad = res.filter((l) => l.startsWith('FAIL')).length;
  console.log(`\n${res.length - bad} passed, ${bad} failed`);
  await b.close(); close(); process.exit(bad ? 1 : 0);
})();
