const { chromium } = require('playwright');
const { attach } = require('./serve');
const { watch, quiet } = require('./waits');
const { signInStaff } = require('./fixtures');
const root = process.argv[2], shots = process.argv[3];
const res = []; const ok = (name, cond, extra='') => res.push(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : '  ' + extra}`);
(async () => {
  const { base, close } = await attach(root);
  const b = await chromium.launch();
  for (const [sn,w,h] of [['phone',390,844],['tablet-land',1180,820]]) {
    const ctx = await b.newContext({ viewport:{width:w,height:h} }); const pg = watch(await ctx.newPage()); pg.setDefaultTimeout(8000);
    const errs = []; pg.on('pageerror', e => errs.push(String(e).slice(0,200))); pg.on('console', m => { if (m.type()==='error' && !/Failed to load resource|net::ERR/.test(m.text())) errs.push(m.text().slice(0,200)); });
    const nav = async (p) => { await pg.evaluate(p => { history.pushState({}, '', p); window.dispatchEvent(new PopStateEvent('popstate')); }, p); await quiet(pg); };
    const text = () => pg.evaluate(() => document.body.innerText);
    const ov = () => pg.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    const shot = (n) => (shots ? pg.screenshot({ path: `${shots}/kids-${sn}-${n}.png` }) : Promise.resolve());
    // The app scrolls inside the page, so a tall window shows all of it.
    const shotOf = async (page, n) => { if (!shots) return; await page.setViewportSize({ width: w, height: 2600 }); await quiet(page); await page.screenshot({ path: `${shots}/kids-${sn}-${n}.png` }); await page.setViewportSize({ width: w, height: h }); await quiet(page); };
    const T = (n) => `[${sn}] ${n}`;
    try {
      // 1 landing
      await pg.goto(base + '/kids'); await quiet(pg);
      let t = await text();
      ok(T('landing renders'), /handled with care/.test(t) && /Consent comes first/.test(t)); ok(T('landing no overflow'), (await ov()) <= 0, 'ov=' + await ov());
      ok(T('landing shows no prices'), !/\$\s?\d|AUD/.test(t));
      await shot('landing');
      // 2 enquiry
      await pg.getByRole('button', { name: "I'm an organisation" }).click(); await quiet(pg);
      await pg.getByRole('button', { name: 'Send enquiry' }).click();
      ok(T('enquiry validation blocks empty form'), /Add your organisation, your name and a valid email/.test(await text()));
      await pg.getByLabel('Organisation name').fill('QA Test Kinder ' + sn);
      await pg.getByRole('button', { name: 'Kinder / kindergarten' }).click();
      await pg.getByLabel('Approx. number of children (optional)').fill('60');
      await pg.getByLabel('Preferred date').fill('31/2/2099');
      await pg.getByLabel('Other dates that suit (optional)').fill('Term 2');
      await pg.getByLabel('Your name').fill('Quinn Tester');
      await pg.getByLabel('Email').fill('quinn@example.com');
      const sent = []; pg.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/api/bookings')) sent.push(r.postDataJSON()); });
      const sendEnquiry = () => pg.getByRole('button', { name: 'Send enquiry' }).click();
      await sendEnquiry(); ok(T('a date that does not exist is refused'), /as day\/month\/year/.test(await text()));
      await pg.getByLabel('Preferred date').fill('1/2/2020'); await sendEnquiry(); ok(T('a past date is refused'), /already passed/.test(await text()));
      await pg.getByLabel('Preferred date').fill('14/6/2099'); await sendEnquiry(); ok(T('nothing is sent without consent'), /agree that we may contact you/.test(await text()) && sent.length === 0);
      await pg.getByRole('checkbox').click();
      await shot('enquiry'); ok(T('enquiry form no overflow'), (await ov()) <= 0, 'ov=' + await ov());
      await pg.route('**/api/bookings', (r) => r.fulfill({ status: 503, json: { detail: 'x' } }));
      await sendEnquiry(); await pg.getByText(/temporarily unavailable/).waitFor();
      ok(T('a failed send keeps the form, shows the Kids email and claims nothing'), (await pg.getByLabel('Organisation name').inputValue()) === 'QA Test Kinder ' + sn && /enquiries@illuminatekids\.com\.au/.test(await text()) && !/Enquiry sent/.test(await text()));
      await pg.unroute('**/api/bookings');
      await sendEnquiry(); await pg.getByText(/Reference: IS-/).waitFor();
      t = await text();
      ok(T('enquiry confirmation is tentative, no hold'), /tentative request for QA Test Kinder/.test(t) && /Nothing is booked or held/.test(t));
      ok(T('the retry is the same enquiry, as the website sends it'), sent.length === 2 && JSON.stringify(sent[0]) === JSON.stringify(sent[1]) && sent[1].event_type === 'Illuminate Kids' && sent[1].preferred_date === '2099-06-14'
        && sent[1].message === `Organisation: QA Test Kinder ${sn}\nType: Kinder / kindergarten\nApprox. number of children: 60\nOther dates that suit: Term 2`, JSON.stringify(sent));
      await pg.getByRole('button', { name: 'Close' }).last().click(); await quiet(pg);
      // Luma: the Kids assistant on the server (answered here by the test), and no ready-made questions
      const asked = []; let answer = { status: 200, json: { session_id: '11111111-1111-4111-8111-111111111111', reply: 'The studio will go through scope and inclusions with you.', draft: {}, booking_state: 'collecting' } };
      await pg.route('**/api/luma/chat', (r) => { asked.push(r.request().postDataJSON()); return r.fulfill(answer); });
      await pg.getByRole('button', { name: 'Chat with Luma' }).click(); await quiet(pg);
      const kidsChat = pg.getByRole('dialog'), kidsBox = kidsChat.getByLabel('Message Luma');
      ok(T('luma shows no ready-made questions'), JSON.stringify((await kidsChat.getByRole('button').evaluateAll((b) => b.map((x) => x.getAttribute('aria-label') || x.textContent))).sort()) === '["Close","Send"]', JSON.stringify(await kidsChat.getByRole('button').evaluateAll((b) => b.map((x) => x.getAttribute('aria-label') || x.textContent))));
      await kidsBox.fill('How does it work?'); await kidsChat.getByRole('button', { name: 'Send', exact: true }).click(); await kidsChat.getByText(/go through scope and inclusions/).waitFor().catch(() => {});
      ok(T('luma asks the Kids assistant and shows its reply'), JSON.stringify(asked) === JSON.stringify([{ surface: 'kids', message: 'How does it work?', session_id: null }]) && /go through scope and inclusions/.test(await text()), JSON.stringify(asked));
      ok(T('luma says nothing about AI'), !/\bAI\b|OpenAI/.test(await text()));
      ok(T('luma asks people not to include children\'s names'), /don’t include children’s names/.test(await text()));
      await shot('luma');
      answer = { status: 503, json: { detail: 'Luma is unavailable right now. You can still use the enquiry form or email the studio.' } };
      await kidsBox.fill('And consent?'); await kidsBox.press('Enter'); await kidsChat.getByText(/unavailable right now/).waitFor().catch(() => {});
      ok(T('luma failure keeps the words and invents no answer'), (await kidsBox.inputValue()) === 'And consent?' && asked[1]?.session_id === '11111111-1111-4111-8111-111111111111' && /enquiries@illuminatekids\.com\.au/.test(await kidsChat.innerText()), JSON.stringify(asked[1]));
      await pg.unroute('**/api/luma/chat');
      await pg.getByRole('button', { name: 'Close' }).last().click(); await quiet(pg);
      // 3 staff add a school, then a parent registers with its code
      const staff = watch(await (await b.newContext({ viewport: { width: w, height: h } })).newPage()); staff.setDefaultTimeout(8000);
      staff.on('pageerror', (e) => errs.push('staff ' + String(e).slice(0, 200)));
      const staffText = () => staff.evaluate(() => document.body.innerText);
      const school = `QA Primary ${sn} ${Date.now()}`;
      await signInStaff(staff, base); await quiet(staff);
      await staff.evaluate(() => { history.pushState({}, '', '/illuminate-kids?seg=orgs'); window.dispatchEvent(new PopStateEvent('popstate')); }); await quiet(staff);
      await staff.getByRole('button', { name: 'Add a school or club' }).click();
      await staff.getByRole('button', { name: 'Save school or club' }).click();
      ok(T('a school needs a name'), /Add a name\./.test(await staffText()));
      await staff.getByLabel('Name', { exact: true }).fill(school); await staff.getByRole('radio', { name: 'Primary school' }).click();
      await staff.getByRole('button', { name: 'Save school or club' }).click(); await staff.getByText(/Registrations are closed/).waitFor(); await quiet(staff);
      const schoolCode = ((await staffText()).match(/ILK-[2-9A-Z]{6}/) || [])[0];
      ok(T('a new school is closed, and cannot open without a class'), !!schoolCode && await staff.getByRole('button', { name: 'Open registrations' }).isDisabled(), (await staffText()).slice(0, 400));
      const tile = (name) => staff.getByRole('button', { name: new RegExp(`^Open ${name}, M`) }), backToSchool = async () => { await staff.getByRole('button', { name: `Back to ${school}` }).click(); await quiet(staff); };
      for (const [group, lead, expected] of [['Prep A', 'Ms Hannah Lee', ''], ['3B', 'Mr James Carter', '24']]) {
        await staff.getByRole('button', { name: 'Add a class, group or team' }).click();
        await staff.getByLabel('Class, group or team name').fill(group); await staff.getByLabel('Teacher, coach or leader').fill(lead); await staff.getByLabel('Number of children expected (optional)').fill(expected);
        await staff.getByRole('button', { name: 'Save group' }).click(); await tile(group).waitFor(); await quiet(staff);
      }
      ok(T('the school shows its totals and a tile for each class'), /CLASSES\s+2\s+REGISTERED\s+0/i.test(await staffText()) && /3B\s+Mr James Carter\s+0\/24/.test(await staffText()), (await staffText()).slice(0, 900));
      await tile('3B').click(); await quiet(staff);
      ok(T('nobody has registered yet'), /No one has registered yet/.test(await staffText())); await backToSchool();

      await nav('/kids/register');
      ok(T('no demo codes are shown'), !/Demo codes|ILK-\d{4}\b/.test(await text()));
      const enterCode = async (value) => { await pg.getByLabel('Linking code').fill(value); await pg.getByRole('button', { name: 'Continue' }).click(); await quiet(pg); };
      await enterCode('ILK-0000'); ok(T('bad code rejected'), /doesn't match an open registration/.test(await text()));
      await enterCode(schoolCode); ok(T('a closed school looks like a bad code'), /doesn't match an open registration/.test(await text()) && !(await text()).includes(school));
      await staff.getByRole('button', { name: 'Open registrations' }).click(); await staff.getByText(/Registrations are open/).waitFor();
      await shotOf(staff, 'admin-kids-school');
      await enterCode(schoolCode.toLowerCase().replace('-', ' '));
      ok(T('code resolves organisation'), (await text()).includes(school));
      const checked = await pg.getByRole('switch').evaluateAll((all) => all.map((s) => s.getAttribute('aria-checked')));
      ok(T('consent: 4 tiers shown for one child, all off'), checked.length === 4 && checked.every((c) => c === 'false'), JSON.stringify(checked));
      ok(T('excluded warning shown with no consent'), /excluded from all photos/.test(await text()));
      const bodies = []; pg.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/api/kids/registrations')) bodies.push(r.postDataJSON()); });
      const saveIt = async () => { await pg.getByRole('button', { name: 'Save registration' }).click(); await quiet(pg); };
      await saveIt(); ok(T('save blocked without guardian'), /Add your full name and a valid email/.test(await text()));
      await pg.getByLabel('Full name').fill('Sam Thompson'); await pg.getByLabel('Email').fill('sam@example.com');
      await pg.getByRole('button', { name: /Class, group or team/ }).click(); await quiet(pg);
      t = await text(); ok(T('group dropdown lists the classes with their teachers'), /3B · Mr James Carter/.test(t) && /Prep A · Ms Hannah Lee/.test(t));
      await pg.getByRole('button', { name: '3B · Mr James Carter' }).click(); await quiet(pg);
      await pg.getByLabel('First name').fill('Oliver'); await pg.getByLabel('Last name').fill('Thompson'); await pg.getByLabel('Year level or age group').fill('Year 3');
      await pg.getByRole('switch', { name: 'Individual portrait' }).click(); await pg.getByRole('switch', { name: 'Class / group photo' }).click();
      await saveIt(); ok(T('save blocked without attestation, and nothing sent'), /Confirm you are the parent, guardian or caregiver/.test(await text()) && bodies.length === 0);
      await pg.getByRole('checkbox', { name: /I am the parent/ }).click();
      await shot('register'); ok(T('registration form no overflow'), (await ov()) <= 0, 'ov=' + await ov());
      await pg.route('**/api/kids/registrations', (r) => r.fulfill({ status: 503, json: { detail: 'x' } }));
      await saveIt(); ok(T('a failed save keeps the form and claims nothing'), /unavailable right now/.test(await text()) && (await pg.getByLabel('First name').inputValue()) === 'Oliver' && !/Registration saved/i.test(await text()));
      await pg.unroute('**/api/kids/registrations');
      await saveIt(); t = await text();
      const uid1 = (t.match(/IK-\d{6}/) || [])[0];
      ok(T('saved: unique number, class and consent'), !!uid1 && /Registration saved/i.test(t) && t.includes(`${school} · 3B · Mr James Carter`) && /Consent: Individual portrait, Class \/ group photo/.test(t), t.slice(0, 300));
      ok(T('the retry was the same registration'), bodies.length === 2 && JSON.stringify(bodies[0]) === JSON.stringify(bodies[1]), JSON.stringify(bodies));
      // sibling
      await pg.getByRole('button', { name: 'Register another child' }).click(); await quiet(pg);
      ok(T('sibling link offered for second child'), /Link these children as siblings/.test(await text()));
      await pg.getByRole('button', { name: /Class, group or team/ }).click(); await quiet(pg);
      await pg.getByRole('button', { name: 'Prep A · Ms Hannah Lee' }).click(); await quiet(pg);
      await pg.getByLabel('First name').fill('Mia'); await pg.getByLabel('Last name').fill('Thompson');
      ok(T('sibling linking starts unticked, so no sibling consent tier yet'), (await pg.getByRole('checkbox', { name: 'Link these children as siblings' }).getAttribute('aria-checked')) === 'false' && (await pg.getByRole('switch').count()) === 4);
      await pg.getByRole('checkbox', { name: 'Link these children as siblings' }).click();
      ok(T('sibling consent tier appears once linked'), (await pg.getByRole('switch').count()) === 5);
      await pg.getByRole('checkbox', { name: /I am the parent/ }).click();
      await saveIt(); t = await text();
      const uids = [...new Set(t.match(/IK-\d{6}/g) || [])];
      ok(T('each child keeps own number; siblings shown; no-consent child excluded'), uids.length === 2 && uids.includes(uid1) && /Siblings: Oliver Thompson/.test(t) && /Siblings: Mia Thompson/.test(t) && /Excluded from all photos/.test(t), uids.join());
      await shot('account');
      // what staff see
      await staff.reload(); await quiet(staff);
      await staff.getByRole('button', { name: school, exact: true }).click(); await quiet(staff);
      t = await staffText();
      ok(T('the school counts everyone, and names no child until a class is opened'), /REGISTERED\s+2/i.test(t) && /1\/24/.test(t) && !/Thompson/.test(t), t.slice(0, 900)); await shotOf(staff, 'admin-kids-classes');
      await tile('Prep A').click(); await quiet(staff); t = await staffText();
      ok(T('a class lists only its own children'), /Mia Thompson/.test(t) && !t.includes(`Photo consent for Oliver`) && !/PHOTO CONSENT FOR OLIVER/i.test(t) && /Excluded from all photos/.test(t), t.slice(0, 900)); await backToSchool();
      await tile('3B').click(); await quiet(staff); t = await staffText();
      ok(T('staff see who registered and what they agreed to'), t.includes(uid1) && /sam@example\.com/.test(t) && /1\/24/.test(t) && /Individual portrait\s+AGREED/i.test(t) && !/PHOTO CONSENT FOR MIA/i.test(t), t.slice(0, 900));
      const card = (t.match(/CHILD\s+Oliver Thompson[\s\S]*/i) || [''])[0];
      ok(T('a registration names every detail and links the child to school, class, teacher and sibling'), [/Child's number\s+IK-\d{6}/, /School or club\s+QA Primary/, /Class\s+3B/, /Teacher\s+Mr James Carter/, /Year level or age\s+Year 3/, /Linked siblings\s+Mia Thompson \(IK-\d{6}\)/, /Photo consent for Oliver/i, /Illuminate marketing\s+NOT AGREED/i, /Registered by \(parent or guardian\)\s+Name\s+Sam Thompson/i, /Phone\s+Not given/].every((r) => r.test(card)), card.slice(0, 900));
      await shotOf(staff, 'admin-kids-registrations');
      await staff.getByRole('button', { name: 'Remove 3B' }).click(); await staff.getByText(/Children are registered in this group/).waitFor();
      ok(T('a class page does not overflow'), (await staff.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 0); await backToSchool();
      await staff.getByRole('button', { name: 'Close registrations' }).click(); await staff.getByText(/Registrations are closed/).waitFor(); await quiet(staff);
      ok(T('staff organisations no overflow'), (await staff.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 0);
      await pg.getByRole('button', { name: 'Enter another linking code' }).click(); await enterCode(schoolCode);
      ok(T('closing registrations stops the code'), /doesn't match an open registration/.test(await text()));
      // the same school in every other Kids list, with its photo day
      const staffGo = async (path) => { await staff.evaluate((p) => { history.pushState({}, '', p); window.dispatchEvent(new PopStateEvent('popstate')); }, path); await quiet(staff); };
      const staffWide = () => staff.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      await staffGo('/illuminate-kids?seg=tracker');
      ok(T('a school without a photo day is still in the tracker'), (await staffText()).includes(school) && /No photo day booked yet/.test(await staffText()));
      await staffGo('/illuminate-kids?seg=bookings');
      await staff.getByRole('button', { name: `Add photo day for ${school}` }).click();
      await staff.getByLabel('Date', { exact: true }).fill('31/2/2098'); await staff.getByRole('button', { name: 'Save photo day' }).click();
      ok(T('a photo day needs a real date'), /as day\/month\/year/.test(await staffText()));
      await staff.getByLabel('Date', { exact: true }).fill('14/6/2098'); await staff.getByRole('radio', { name: 'Confirmed' }).click(); await staff.getByLabel('Children expected (optional)').fill('40');
      await staff.getByRole('button', { name: 'Save photo day' }).click(); await staff.getByRole('button', { name: `Change photo day for ${school}` }).waitFor(); await quiet(staff);
      ok(T('the photo day is booked'), /14 Jun 2098 · 2 of 40 registered/.test(await staffText())); await shotOf(staff, 'admin-kids-bookings');
      // two people edit the same photo day: the second save never replaces the first unseen
      const other = watch(await staff.context().newPage()); other.setDefaultTimeout(8000); other.on('pageerror', (e) => errs.push('other ' + String(e).slice(0, 200)));
      const expectedBox = (page) => page.getByLabel('Children expected (optional)'), saveDay = (page) => page.getByRole('button', { name: 'Save photo day' }).click(), change = (page) => page.getByRole('button', { name: `Change photo day for ${school}` });
      const theirs = async (count) => { await change(other).click(); await expectedBox(other).fill(count); await saveDay(other); await change(other).waitFor(); await quiet(other); };
      await other.goto(base + '/illuminate-kids?seg=bookings'); await quiet(other);
      await change(staff).click(); await expectedBox(staff).fill('60'); await theirs('55');
      await staff.evaluate(() => { const now = Date.now; Date.now = () => now() + 3600000; window.dispatchEvent(new Event('visibilitychange')); }); await quiet(staff); // the list refreshes behind the open form
      await saveDay(staff); await staff.getByRole('button', { name: 'Save mine instead' }).waitFor(); await quiet(staff);
      ok(T('a second editor sees what was saved, and nothing is replaced'), /The saved photo day is now Photo day, 14 Jun 2098, Confirmed, 55 children expected/.test(await staffText()) && (await expectedBox(staff).inputValue()) === '60', (await staffText()).slice(0, 900));
      await staff.getByRole('button', { name: 'Keep what is saved' }).click(); await quiet(staff);
      ok(T('keeping the saved photo day drops the edit'), /2 of 55 registered/.test(await staffText()));
      await change(staff).click(); await expectedBox(staff).fill('60'); await theirs('56'); await saveDay(staff);
      await staff.getByRole('button', { name: 'Save mine instead' }).click(); await change(staff).waitFor(); await quiet(staff);
      ok(T('choosing to replace it saves the edit'), /2 of 60 registered/.test(await staffText()));
      await change(staff).click(); await expectedBox(staff).fill('40'); await saveDay(staff); await change(staff).waitFor(); await quiet(staff); await other.close();
      await staff.getByRole('tab', { name: 'Shoot Tracker' }).first().click(); await quiet(staff);
      await staff.getByRole('button', { name: `${school}: set stage Shoot day` }).click(); await quiet(staff);
      await staff.reload(); await quiet(staff); await staffGo('/illuminate-kids?seg=tracker');
      ok(T('the stage is saved'), (await staff.getByRole('button', { name: `${school}: set stage Shoot day` }).getAttribute('aria-selected')) === 'true'); await shotOf(staff, 'admin-kids-tracker');
      // every school tile opens that school, and the numbers open the tab they count
      const openSchool = async (from, name) => {
        await staff.getByRole('tab', { name: from }).first().click(); await quiet(staff);
        await staff.getByRole('button', { name }).first().click(); await quiet(staff); t = await staffText();
        ok(T(`a school opens from ${from}`), (await staff.getByRole('tab', { name: 'Organisations' }).getAttribute('aria-selected')) === 'true' && t.includes(schoolCode) && /Prep A/.test(t), t.slice(0, 500));
      };
      await openSchool('Dashboard', new RegExp(`^Open ${school}, photo day`)); await openSchool('Dashboard', new RegExp(`^Open ${school}, Registrations`));
      await openSchool('Shoot Tracker', `Open ${school}`); await openSchool('Bookings', `Open ${school}`);
      // the running order for the photo day
      const setTime = async (name, time, minutes, verb = 'Set') => {
        await tile(name).click(); await quiet(staff); await staff.getByRole('button', { name: `${verb} photo time for ${name}` }).click();
        if (time !== null) { await staff.getByLabel('Start time').fill(time); await staff.getByLabel('Minutes needed').fill(minutes); }
        const offered = await staff.getByLabel('Start time').inputValue();
        await staff.getByRole('button', { name: 'Save time' }).click(); await staff.getByRole('button', { name: `Change photo time for ${name}` }).waitFor(); await quiet(staff); await backToSchool(); return offered;
      };
      await tile('3B').click(); await quiet(staff); await staff.getByRole('button', { name: 'Set photo time for 3B' }).click(); await staff.getByLabel('Start time').fill('25:00'); await staff.getByRole('button', { name: 'Save time' }).click();
      ok(T('a photo time must be a real time'), /Enter the start time/.test(await staffText())); await staff.getByRole('button', { name: 'Cancel' }).click(); await backToSchool();
      await setTime('3B', '9.30am', '20'); ok(T('the next class is offered the time after'), (await setTime('Prep A', null)) === '9:50 am');
      t = await staffText(); ok(T('the running order is in time order'), /9:30 am\s+20 min\s+3B\s+Mr James Carter · 1\/24\s+9:50 am\s+20 min\s+Prep A/.test(t) && !/Overlaps|No time yet/.test(t), t.slice(0, 1200));
      await shotOf(staff, 'admin-kids-school-open');
      await setTime('Prep A', '9:40', '20', 'Change'); ok(T('overlapping times are pointed out'), /Overlaps with 3B/.test(await staffText()));
      // someone else moves it while the form is open
      await tile('Prep A').click(); await quiet(staff); await staff.getByRole('button', { name: 'Change photo time for Prep A' }).click();
      const fourth = watch(await staff.context().newPage()); fourth.setDefaultTimeout(8000); await fourth.goto(base + '/illuminate-kids?seg=orgs'); await quiet(fourth);
      if (sn === 'phone') await fourth.getByRole('button', { name: school, exact: true }).click(); else await fourth.getByRole('button', { name: school, exact: true }).first().click();
      await fourth.getByRole('button', { name: /^Open Prep A, M/ }).click(); await quiet(fourth); await fourth.getByRole('button', { name: 'Change photo time for Prep A' }).click();
      await fourth.getByLabel('Start time').fill('11:00'); await fourth.getByRole('button', { name: 'Save time' }).click(); await fourth.getByRole('button', { name: 'Change photo time for Prep A' }).waitFor(); await quiet(fourth); await fourth.close();
      await staff.getByLabel('Start time').fill('1:15'); await staff.getByRole('button', { name: 'Save time' }).click(); await staff.getByText(/The saved time is now 11:00 am to 11:20 am/).waitFor(); await quiet(staff);
      ok(T('a time changed by someone else is shown before it is replaced'), /Someone else changed this photo time/.test(await staffText()) && (await staff.getByLabel('Start time').inputValue()) === '1:15');
      await staff.getByRole('button', { name: 'Save time' }).click(); await staff.getByText('1:15 pm to 1:35 pm').waitFor(); await quiet(staff); ok(T('saving again replaces it'), true);
      await shotOf(staff, 'admin-kids-class-open'); await backToSchool();
      if (sn === 'phone') {
        await staff.getByRole('button', { name: 'All schools and clubs' }).click(); await quiet(staff);
        ok(T('a phone shows the list, then one school'), !(await staffText()).includes(schoolCode) && (await staff.getByRole('button', { name: school, exact: true }).count()) === 1);
        await staff.getByRole('button', { name: school, exact: true }).click(); await quiet(staff); ok(T('tapping a school in the list opens it'), (await staffText()).includes(schoolCode));
      }
      for (const [tile, tab] of [['Upcoming photo days', /^Bookings/], ['New inquiries', /^Inquiries/], ['Children registered', /^Organisations/], ['Organisations', /^Organisations/]]) {
        await staff.getByRole('tab', { name: 'Dashboard' }).first().click(); await quiet(staff); await staff.getByRole('button', { name: new RegExp(`^${tile}: `) }).click(); await quiet(staff);
        // The menu has a Bookings tab too, so look only among the tabs beside Shoot Tracker's own.
        ok(T(`the ${tile} tile opens its tab`), await staff.getByRole('tab', { name: 'Finance', exact: true }).last().evaluate((el, re) => [...el.parentElement.children].some((x) => x.getAttribute('aria-selected') === 'true' && new RegExp(re, 'i').test(x.textContent)), tab.source));
      }
      for (const [path, expected] of [['/illuminate-kids?seg=dash', '2 of 40 registered'], ['/bookings', '14 Jun 2098 · Confirmed'], ['/tracker', '14 Jun 2098 · Shoot day']]) {
        await staffGo(path); t = await staffText();
        ok(T(`${path} lists the real school, and no made-up one`), t.includes(school) && t.includes(expected) && !/Northcote|Merri Creek|Little Wattle|Sample data/.test(t), t.slice(-500)); ok(T(`${path} no overflow`), (await staffWide()) <= 0);
        await shotOf(staff, 'staff' + path.replace(/\W+/g, '-'));
      }
      await staffGo('/illuminate-kids?seg=bookings'); await staff.getByRole('button', { name: `Change photo day for ${school}` }).click();
      // someone else changes it first: the refused removal shows their change, and confirming it still removes
      const third = watch(await staff.context().newPage()); third.setDefaultTimeout(8000); third.on('pageerror', (e) => errs.push('third ' + String(e).slice(0, 200)));
      await third.goto(base + '/illuminate-kids?seg=bookings'); await quiet(third);
      await change(third).click(); await expectedBox(third).fill('57'); await saveDay(third); await change(third).waitFor(); await quiet(third); await third.close();
      await staff.getByRole('button', { name: 'Remove photo day' }).click(); await staff.getByRole('button', { name: 'Remove it anyway' }).waitFor(); await quiet(staff);
      ok(T('a refused removal shows what was saved and never offers to save the old edit'), /The saved photo day is now Photo day, .*57 children expected/.test(await staffText()) && (await staff.getByRole('button', { name: 'Save mine instead' }).count()) === 0, (await staffText()).slice(0, 900));
      await staff.getByRole('button', { name: 'Remove it anyway' }).click(); await staff.getByRole('button', { name: `Add photo day for ${school}` }).waitFor();
      ok(T('a photo day can be removed'), true);
      await staff.context().close();
      // 4 org portal
      await nav('/kids/org');
      t = await text(); ok(T('org overview shows linking code'), /ILK-7305/.test(t) && /\d+ of \d+/.test(t), t.slice(0,200));
      await shot('org-overview');
      await pg.getByRole('button', { name: 'Classes, groups and teams' }).click(); await quiet(pg);
      await pg.getByRole('button', { name: /^3B/ }).click(); await quiet(pg);
      t = await text(); ok(T('org roster shows the sample roster, never a real registration'), /Awaiting registration/.test(t) && !t.includes(uid1));
      await pg.getByRole('button', { name: '+ New class, group or team' }).click();
      await pg.getByRole('button', { name: /Create and link to ILK-7305/ }).click();
      ok(T('new group validation'), /Add a name and a primary staff member/.test(await text()));
      await pg.getByLabel('Name', { exact: true }).fill('Grade 5K'); await pg.getByLabel('Primary staff member').fill('Ms Kim Lau');
      await pg.getByRole('button', { name: /Create and link to ILK-7305/ }).click(); await quiet(pg);
      await pg.getByLabel('First name').fill('Tess'); await pg.getByLabel('Last name').fill('Avery'); await pg.getByRole('button', { name: 'Add student' }).click();
      await pg.getByLabel('Add faculty, coach or assistant').fill('Mr Raj Iyer'); await pg.getByRole('button', { name: 'Add staff member' }).click(); await quiet(pg);
      t = await text(); ok(T('group created with staff and student'), /Grade 5K/.test(t) && /Tess Avery/.test(t) && /Mr Raj Iyer/.test(t) && /0 of 1 registered/.test(t));
      await shot('org-groups'); ok(T('org groups no overflow'), (await ov()) <= 0, 'ov=' + await ov());
      await pg.getByRole('button', { name: /^Inbox/ }).click(); await quiet(pg);
      await pg.getByRole('button', { name: /Registrations are ready to open/ }).click();
      await pg.getByLabel('Reply to Illuminate Kids').fill('Thanks, sharing the code Monday.'); await pg.getByRole('button', { name: 'Send reply' }).click(); await quiet(pg);
      ok(T('inbox reply appears in thread'), /sharing the code Monday/.test(await text()));
      await pg.getByRole('button', { name: 'Docs' }).click(); await quiet(pg);
      await pg.getByRole('button', { name: /Review and sign Service agreement/ }).click(); await quiet(pg);
      t = await text(); ok(T('doc signs'), /Signed/.test(t) && !/Review and sign/.test(t));
      // 5 admin
      await nav('/sign-in'); await pg.getByText(/^studio$/i).first().click(); await pg.getByLabel('Email').fill('staff@example.test'); await pg.getByLabel('Password').fill('app-test-password'); await pg.getByText(/^Enter .* portal$/i).click(); await pg.waitForFunction(() => location.pathname === '/dashboard'); await quiet(pg);
      t = await text(); ok(T('main dashboard carries Kids overview'), /Kids photo days/i.test(t) && /Open Kids/i.test(t));
      ok(T('main dashboard exposes no child names'), !/Oliver Thompson|Ruby Singh|Mia Thompson/.test(t));
      await shot('admin-dashboard');
      await nav('/bookings'); t = await text();
      ok(T('bookings page shows the Kids summary once, outside the rows'), (t.match(/ILLUMINATE KIDS BOOKINGS/gi) || []).length === 1, String((t.match(/ILLUMINATE KIDS BOOKINGS/gi) || []).length));
      await nav('/inquiries'); await pg.getByRole('button', { name: /Quinn Tester/ }).first().click(); await pg.getByText('QA Test Kinder ' + sn).first().waitFor().catch(() => {});
      ok(T('the enquiry reached the studio inbox'), (await text()).includes(`Organisation: QA Test Kinder ${sn}`), (await text()).slice(0, 600));
      await nav('/illuminate-kids'); t = await text();
      ok(T('kids workspace dashboard'), /New inquiries/i.test(t) && /Registration progress/i.test(t) && !/Sample data/.test(t)); ok(T('kids workspace no overflow'), (await ov()) <= 0, 'ov=' + await ov());
      await shot('admin-kids-dash');
      await pg.getByRole('tab', { name: /Inquiries ·/ }).click(); await quiet(pg);
      ok(T('kids inquiries are the real ones'), /Quinn Tester/.test(await text()) && !/Fitzroy|Brigid/.test(await text())); await shot('admin-kids-inquiries');
      await pg.getByRole('button', { name: /Quinn Tester/ }).first().click(); await pg.getByText('QA Test Kinder ' + sn).first().waitFor().catch(() => {});
      ok(T('a kids inquiry opens in the inbox'), (await text()).includes(`Organisation: QA Test Kinder ${sn}`));
      await nav('/illuminate-kids');
      await pg.getByRole('tab', { name: 'Finance' }).click(); await quiet(pg);
      t = await text(); ok(T('kids finance separate books'), /\$7,000/.test(t) && /1 overdue/i.test(t));
      await pg.getByRole('button', { name: /Mark paid/i }).first().click(); await quiet(pg);
      ok(T('mark paid updates received'), /\$6,100/.test(await text()));
      await shot('admin-kids-finance');
      // sample tiles open their record, and say they are samples
      const sheet = async (button, wanted, n) => {
        await pg.getByRole('button', { name: button }).first().click(); await pg.getByRole('button', { name: 'Close', exact: true }).waitFor(); await quiet(pg);
        t = await text(); ok(T(`${n} opens`), wanted.test(t), t.slice(-700)); ok(T(`${n} no overflow`), (await ov()) <= 0); await shot('open-' + n.replace(/\W+/g, '-'));
        await pg.getByRole('button', { name: 'Close', exact: true }).click(); await pg.getByRole('button', { name: 'Close', exact: true }).waitFor({ state: 'detached' }); await quiet(pg);
      };
      await sheet(/^Received: /, /RECEIVED[\s\S]*\$6,100[\s\S]*made up[\s\S]*KI-1004/i, 'kids received');
      await sheet(/^Open invoice KI-1006/, /INVOICE KI-1006[\s\S]*\$900/i, 'kids invoice');
      await pg.getByRole('tab', { name: 'Expenses' }).click(); await sheet(/^Open expense, Momento Pro/, /EXPENSE[\s\S]*Class photo prints/i, 'kids expense');
      await nav('/finance'); t = await text();
      ok(T('studio Finance shows no Kids data'), !/KI-100\d|Northcote|Little Wattle|Merri Creek/.test(t));
      await sheet(/^Outstanding: /, /OUTSTANDING[\s\S]*made up/i, 'studio outstanding'); await sheet(/^Open invoice /, /INVOICE [\s\S]*ISSUED[\s\S]*TOTAL/i, 'studio invoice');
      await nav('/documents');
      await sheet(/^Open template 05/, /TEMPLATE 05[\s\S]*WHAT IT COVERS[\s\S]*outline only/i, 'template'); await sheet(/^Open template 01/, /TEMPLATE 01[\s\S]*wording for this document has not been added/i, 'template without an outline');
      await pg.getByText('Filed', { exact: true }).first().click(); await sheet(/^Open Atelier Photography Agreement/, /FILED DOCUMENT[\s\S]*made up[\s\S]*awaiting signature/i, 'filed document');
      await nav('/kids/org'); await pg.getByRole('button', { name: 'Shoot tracker' }).click(); await quiet(pg);
      ok(T('org tracker shows the current phase'), (await pg.getByLabel('Registrations open, current phase').count()) === 1);
      await shot('org-tracker');
      await nav('/marketing'); t = await text();
      ok(T('marketing page links to Kids'), /Visit Illuminate Kids/.test(t)); ok(T('marketing no overflow'), (await ov()) <= 0);
    } catch (e) { res.push(`FAIL  [${sn}] ABORTED: ${String(e).split('\n').slice(0,3).join(' | ').slice(0,400)}`); await shot('abort').catch(()=>{}); }
    ok(`[${sn}] no runtime errors`, errs.length === 0, errs.slice(0,3).join(' || '));
    await ctx.close();
  }
  console.log(res.join('\n')); console.log(`\n${res.filter(r=>r.startsWith('PASS')).length} passed, ${res.filter(r=>r.startsWith('FAIL')).length} failed`);
  await b.close(); close(); process.exit(res.some(r => r.startsWith('FAIL')) ? 1 : 0);
})();
