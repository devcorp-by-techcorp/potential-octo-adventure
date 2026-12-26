// Data-layer checks: query keys, the invalidation map, retry policy and identity-rooted keys; the
// public enquiry mapping and the calendar-date helpers (Task 4); the contacts endpoint module (Task 9);
// the enquiries, operations and reporting endpoint modules (Task 5); triage saves, the bookings
// module and the planning-booking lookup (Task 6); booking stages, detail, update and messages (Task 7);
// the Shoot Tracker's phase ladder (Task 8); the dashboard's upcoming shoots, its key and its words (Task 10).
// Transpiles the TypeScript modules that import nothing from react-native or expo; needs only `typescript`.
const ts = require('typescript'), fs = require('fs'), path = require('path'), os = require('os');
const assert = require('assert');
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'query-'));
const sources = [['api', 'client'], ['query', 'keys'], ['query', 'invalidation'], ['query', 'retry'], ['query', 'placeholder'], ['api', 'publicEnquiry'], ['api', 'luma'], ['api', 'kidsEnquiry'], ['api', 'clientPortal'], ['data', 'intake'], ['data', 'dates'], ['api/studio', 'contacts'], ['query', 'transition'], ['api/studio', 'enquiries'], ['api/studio', 'operations'], ['api/studio', 'reporting'], ['api/studio', 'bookings'], ['data', 'shootPhases'], ['data', 'seed'], ['data', 'greeting'], ['data', 'studio']];
for (const [dir, f] of sources) {
  const src = fs.readFileSync(path.join(__dirname, '../src', dir, f + '.ts'), 'utf8')
    .replace(/(["'])~\/api\/client\1/g, '"./client"') // the transpiled files sit side by side
    .replace(/(["'])~\/api\/studio\/enquiries\1/g, '"./enquiries"')
    .replace(/(["'])~\/query\/QueryProvider\1/g, '"./query-stub"')
    .replace(/(["'])~\/query\/keys\1/g, '"./keys"').replace(/(["'])~\/data\/dates\1/g, '"./dates"').replace(/(["'])~\/state\/session\1/g, '"./session-stub"');
  fs.writeFileSync(path.join(out, f + '.js'), ts.transpileModule(src, { compilerOptions: { module: 'commonjs', target: 'es2020' } }).outputText);
}
// reporting.ts's hook needs React; node checks only its request functions, so these stubs stand in.
fs.writeFileSync(path.join(out, 'query-stub.js'), 'exports.useStudioQuery = () => ({ data: undefined });');
fs.writeFileSync(path.join(out, 'session-stub.js'), 'exports.useSession = () => ({ api: null });');
const { ApiError, createApiClient } = require(path.join(out, 'client.js'));
const { keys, rootedKey } = require(path.join(out, 'keys.js'));
const { isolatePlaceholder, placeholderIsolator } = require(path.join(out, 'placeholder.js'));
const enquiry = require(path.join(out, 'publicEnquiry.js'));
const { dayGreeting, firstNames } = require(path.join(out, 'greeting.js'));
const luma = require(path.join(out, 'luma.js'));
const dates = require(path.join(out, 'dates.js'));
const contacts = require(path.join(out, 'contacts.js'));
const { dropOtherIdentities } = require(path.join(out, 'transition.js'));
const enquiries = require(path.join(out, 'enquiries.js'));
const operations = require(path.join(out, 'operations.js'));
const reporting = require(path.join(out, 'reporting.js'));
const bookings = require(path.join(out, 'bookings.js'));
const shootPhases = require(path.join(out, 'shootPhases.js'));
const seedData = require(path.join(out, 'seed.js'));
const { initialsOf } = require(path.join(out, 'studio.js'));
// TanStack's own matcher (what invalidateQueries uses) and observer, from the installed query-core.
const { QueryClient, QueryObserver, keepPreviousData, matchQuery } = require('@tanstack/query-core');
const { invalidationsFor } = require(path.join(out, 'invalidation.js'));
const { shouldRetry } = require(path.join(out, 'retry.js'));
const res = []; const ok = (n, c, x = '') => res.push(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + x}`);
const same = (a, b) => { try { assert.deepStrictEqual(a, b); return true; } catch { return false; } };
const show = (v) => JSON.stringify(v);
const pending = []; // async checks started above, awaited before the report

// Initials: a name keeps its accents, plain names read as they always have, and a name in a script
// without capital letters gives none, so the caller shows its fallback.
for (const [name, want] of [
  ['Élodie Martin', 'ÉM'], ['E\u0301lodie Martin', 'ÉM'], ['Åsa Öberg', 'ÅÖ'], ['ángel núñez', 'ÁN'], ['Иван Петров', 'ИП'], ['Ελένη Παππά', 'ΕΠ'],
  ['App Client', 'AC'], ['Eleanor & James Whitfield', 'EJ'], ['Victoria Caine', 'VC'], ['madonna', 'M'], ['Ann  Lee', 'AL'], ['Ann 2nd Lee', 'AL'],
  ['王小明', ''], ['محمد علي', ''], ['王 Wei', 'W'], ['🎉 Party', 'P'], ['2027', ''], ['', ''], [undefined, ''],
]) ok(`the initials of ${show(name) ?? 'no name'} are ${show(want)}`, initialsOf(name) === want, show(initialsOf(name)));

// The invalidation map, exactly (order matters).
{
  const tests = [
    ['myMessage', { kind: 'myMessage', enquiryId: 'e1' }, [['my', 'conversation', 'e1']]],
    ['triageSave', { kind: 'triageSave', enquiryId: 'e1' },
      [['enquiries', 'detail', 'e1'], ['enquiries', 'list'], ['enquiries', 'search'], ['reporting'], ['dashboard']]],
    ['bulkTriage', { kind: 'bulkTriage', enquiryIds: ['e1', 'e2'] },
      [['enquiries', 'detail', 'e1'], ['enquiries', 'detail', 'e2'], ['enquiries', 'list'], ['enquiries', 'search'], ['reporting'], ['dashboard']]],
    ['createBooking', { kind: 'createBooking', enquiryId: 'e1' },
      [['bookings', 'list'], ['dashboard'], ['enquiries', 'detail', 'e1']]],
    ['bookingUpdate', { kind: 'bookingUpdate', bookingId: 'b1' },
      [['bookings', 'detail', 'b1'], ['bookings', 'list'], ['dashboard']]],
    ['grantRevoke', { kind: 'grantRevoke', clientId: 'c1' },
      [['contacts', 'detail', 'c1'], ['contacts', 'list'], ['reporting']]],
  ];
  for (const [name, m, want] of tests) {
    const got = invalidationsFor(m);
    ok(`${name} invalidates exactly ${show(want)}`, same(got, want), show(got));
  }
}

// Key shapes.
{
  const shapes = [
    ['enquiryList', keys.enquiryList({ status: 'new', cursor: 'c' }), ['enquiries', 'list', { status: 'new', cursor: 'c' }]],
    ['enquirySearch', keys.enquirySearch({ query: 'ada', status: 'in_review', offset: 20 }), ['enquiries', 'search', { query: 'ada', status: 'in_review', offset: 20 }]],
    ['enquiryDetail', keys.enquiryDetail('e1'), ['enquiries', 'detail', 'e1']],
    ['bookingList', keys.bookingList({ state: 'planning', order: 'scheduled', from: '2027-01-01', cursor: 'c', limit: 25 }), ['bookings', 'list', { state: 'planning', order: 'scheduled', from: '2027-01-01', cursor: 'c', limit: 25 }]],
    ['bookingList (the enquiry detail\'s booking lookup)', keys.bookingList({ order: 'updated', limit: 100 }), ['bookings', 'list', { state: undefined, order: 'updated', from: undefined, cursor: undefined, limit: 100 }]],
    ['upcomingBookings', keys.upcomingBookings({ from: '2027-01-01' }), ['bookings', 'list', 'upcoming', { from: '2027-01-01' }]],
    ['bookingDetail', keys.bookingDetail('b1'), ['bookings', 'detail', 'b1']],
    ['contactList', keys.contactList({ after: 'a' }), ['contacts', 'list', { after: 'a' }]],
    ['contactDetail', keys.contactDetail('c1', { after: 'a' }), ['contacts', 'detail', 'c1', { after: 'a' }]],
    ['reporting', keys.reporting(), ['reporting']],
    ['dashboard', keys.dashboard(), ['dashboard']],
    ['myConversation', keys.myConversation('e1', 100), ['my', 'conversation', 'e1', { count: 100 }]],
  ];
  for (const [name, got, want] of shapes) ok(`keys.${name} is ${show(want)}`, same(got, want), show(got));
}

// Every key is reachable by some invalidation prefix.
{
  const prefixes = [
    { kind: 'triageSave', enquiryId: 'e1' }, { kind: 'bulkTriage', enquiryIds: ['e1'] }, { kind: 'createBooking', enquiryId: 'e1' },
    { kind: 'bookingUpdate', bookingId: 'b1' }, { kind: 'grantRevoke', clientId: 'c1' },
  ].flatMap((m) => invalidationsFor(m));
  const starts = (key, prefix) => prefix.length <= key.length && prefix.every((p, i) => same(key[i], p));
  const all = [
    keys.enquiryList({}), keys.enquiryList({ status: 'archived', cursor: 'x' }), keys.enquirySearch({ query: 'q', offset: 0 }),
    keys.enquiryDetail('e1'), keys.bookingList({ order: 'updated' }), keys.upcomingBookings({ from: '2027-01-01' }), keys.bookingDetail('b1'), keys.contactList({}),
    keys.contactDetail('c1', {}), keys.reporting(), keys.dashboard(),
  ];
  for (const key of all) ok(`key ${show(key)} starts with an invalidation prefix`, prefixes.some((p) => starts(key, p)));
}

// Retry: only "unavailable", at most twice.
{
  const err = (kind, status) => new ApiError(status, kind, 'x');
  ok('unavailable retries at failure count 0', shouldRetry(0, err('unavailable', 503)) === true);
  ok('unavailable retries at failure count 1', shouldRetry(1, err('unavailable', 0)) === true);
  ok('unavailable stops at failure count 2', shouldRetry(2, err('unavailable', 503)) === false);
  for (const [kind, status] of [['unauthorized', 401], ['forbidden', 403], ['not_found', 404], ['conflict', 409], ['invalid', 422]]) {
    ok(`${kind} never retries`, [0, 1, 2].every((n) => shouldRetry(n, err(kind, status)) === false));
  }
  ok('a non-ApiError never retries', shouldRetry(0, new Error('boom')) === false);
}

// Review Focus 3: two identities never share a full key, through the real prefixing helper.
const MUTATIONS = [
  { kind: 'triageSave', enquiryId: 'e1' }, { kind: 'bulkTriage', enquiryIds: ['e1', 'e2'] }, { kind: 'createBooking', enquiryId: 'e1' },
  { kind: 'bookingUpdate', bookingId: 'b1' }, { kind: 'grantRevoke', clientId: 'c1' },
];
const REL_KEYS = [
  keys.enquiryList({ status: 'new' }), keys.enquirySearch({ query: 'q', offset: 0 }), keys.enquiryDetail('e1'),
  keys.bookingList({ order: 'scheduled' }), keys.upcomingBookings({ from: '2027-01-01' }), keys.bookingDetail('b1'), keys.contactList({}), keys.contactDetail('c1', {}),
  keys.reporting(), keys.dashboard(),
];
// invalidateQueries({ queryKey: prefix }) refreshes a query exactly when this is true.
const invalidates = (prefix, key) => matchQuery({ queryKey: prefix }, { queryKey: key });
{
  const rel = keys.enquiryList({ status: 'new' });
  ok('rootedKey puts the root first, then the relative key', same(rootedKey('staff:a', rel), ['staff:a', ...rel]), show(rootedKey('staff:a', rel)));
  const roots = ['staff:a', 'staff:b', 'client:a'];
  const distinct = roots.every((r1, i) => roots.every((r2, j) => i === j || !same(rootedKey(r1, rel), rootedKey(r2, rel))));
  ok('different roots give different full keys for the same relative key', distinct);
  ok('a client: root never equals a staff: key with the same id', !same(rootedKey('client:a', rel), rootedKey('staff:a', rel)));
  const prefixes = MUTATIONS.flatMap((m) => invalidationsFor(m));
  let crossed = []; let reached = 0;
  for (const key of REL_KEYS) {
    for (const prefix of prefixes) {
      for (const [mine, other] of [['staff:a', 'staff:b'], ['staff:a', 'client:a'], ['client:a', 'staff:a']]) {
        if (invalidates(rootedKey(other, prefix), rootedKey(mine, key))) crossed.push(`${other}${show(prefix)} -> ${mine}${show(key)}`);
      }
    }
    if (prefixes.some((prefix) => invalidates(rootedKey('staff:a', prefix), rootedKey('staff:a', key)))) reached++;
  }
  ok('no invalidation under one root ever matches a key under another root', crossed.length === 0, crossed.slice(0, 3).join('; '));
  ok('every key is still reached by an invalidation under its own root', reached === REL_KEYS.length, `${reached}/${REL_KEYS.length}`);
}

// Task 10: every write refreshes each dashboard read it can change, matched as TanStack matches it.
{
  const reads = {
    counts: keys.dashboard(), reporting: keys.reporting(), upcoming: keys.upcomingBookings({ from: '2027-01-01' }),
    'phase names': keys.bookingList({ state: 'shoot', order: 'updated', limit: 3 }),
  };
  const want = {
    triageSave: ['counts', 'reporting'], bulkTriage: ['counts', 'reporting'], createBooking: ['counts', 'upcoming', 'phase names'],
    bookingUpdate: ['counts', 'upcoming', 'phase names'], grantRevoke: ['reporting'],
  };
  for (const m of MUTATIONS) {
    const got = Object.keys(reads).filter((r) => invalidationsFor(m).some((prefix) => invalidates(rootedKey('staff:a', prefix), rootedKey('staff:a', reads[r]))));
    ok(`${m.kind} refreshes the dashboard's ${want[m.kind].join(', ')}`, same(got, want[m.kind]), show(got));
  }
}

// Placeholder data never carries one identity's data into another's key (Review Focus 3).
{
  const data = { rows: ['A'] };
  const queryUnder = (root) => ({ queryKey: rootedKey(root, ['enquiries', 'list', {}]) });
  const wrapped = isolatePlaceholder('staff:b', keepPreviousData);
  ok('placeholder from a previous query under another root is undefined', wrapped(data, queryUnder('staff:a')) === undefined);
  ok('placeholder from a previous client: query is undefined under staff:', isolatePlaceholder('staff:a', keepPreviousData)(data, queryUnder('client:a')) === undefined);
  ok('placeholder with no previous query is undefined', wrapped(data, undefined) === undefined);
  ok('placeholder from the same root passes through', isolatePlaceholder('staff:a', keepPreviousData)(data, queryUnder('staff:a')) === data);
  ok('no placeholder stays no placeholder', isolatePlaceholder('staff:a', undefined) === undefined);
}

// The memoised re-wrap: one isolated function per root, stable while root and placeholder stay.
{
  const isolate = placeholderIsolator();
  const a1 = isolate('staff:a', keepPreviousData), a2 = isolate('staff:a', keepPreviousData), b = isolate('staff:b', keepPreviousData);
  ok('placeholderIsolator returns the same function for the same root and placeholder', a1 === a2);
  ok('placeholderIsolator returns a different function for another root', a1 !== b && typeof b === 'function');
  ok('placeholderIsolator returns a different function when the placeholder changes', isolate('staff:a', (d) => d) !== a1);
  ok('placeholderIsolator passes a plain value through', isolate('staff:a', 'constant') === 'constant' && isolate('staff:a', undefined) === undefined);
}

// Task 4: the public enquiry mapping (spec "Public enquiry sheet mapping").
{
  const want = { Essentials: 'essentials', Signature: 'signature', Atelier: 'atelier', 'Not sure yet': 'undecided' };
  for (const [choice, value] of Object.entries(want)) ok(`collectionValue("${choice}") is "${value}"`, enquiry.collectionValue(choice) === value, show(enquiry.collectionValue(choice)));
  ok('the collection choices are exactly the four, in order', same([...enquiry.COLLECTION_CHOICES], Object.keys(want)), show(enquiry.COLLECTION_CHOICES));
  ok('the event types follow the backend list, with "Other"', same([...enquiry.EVENT_TYPES], ['Wedding', 'Editorial', 'Family', 'Portrait', 'Brand / Commercial', 'Other']), show(enquiry.EVENT_TYPES));
  const form = { name: ' Quinn Tester ', email: ' quinn@example.test ', phone: ' +61 400 111 222 ', eventType: 'Other', date: '2027-06-14', collection: 'Not sure yet', venue: 'Abbotsford Convent', message: ' A small garden wedding. ' };
  const id = '3f0c9a8e-1b2d-4c5e-8f70-123456789abc';
  const body = enquiry.buildSubmission(form, id);
  const KEYS = ['collection', 'consent', 'email', 'event_type', 'message', 'name', 'phone', 'preferred_date', 'request_id', 'venue'];
  ok('a built EnquirySubmission has exactly the backend keys', same(Object.keys(body).sort(), KEYS), show(Object.keys(body).sort()));
  ok('the submission maps the form values', body.request_id === id && body.consent === true && body.event_type === 'Other' && body.collection === 'undecided'
    && body.preferred_date === '2027-06-14' && body.name === 'Quinn Tester' && body.email === 'quinn@example.test'
    && body.phone === '+61 400 111 222' && body.message === 'A small garden wedding.' && body.venue === 'Abbotsford Convent', show(body));
  const ids = new Set(Array.from({ length: 50 }, () => enquiry.newRequestId()));
  ok('newRequestId gives distinct v4 UUIDs', ids.size === 50 && [...ids].every((x) => /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(x)), [...ids][0]);
  const msg = (status, kind, m) => enquiry.enquiryErrorMessage(new ApiError(status, kind, m));
  ok('a 422 shows the joined field messages', msg(422, 'invalid', 'Provide a valid email address. Preferred date must be today or later.') === 'Provide a valid email address. Preferred date must be today or later.');
  ok('a 429 shows "Please wait a minute before trying again."', msg(429, 'rate_limited', 'Please wait a minute before trying again.') === 'Please wait a minute before trying again.');
  ok('unavailable shows the retry message', msg(0, 'unavailable', 'Could not reach the server') === 'The studio is temporarily unavailable. Please try again.'
    && msg(503, 'unavailable', 'x') === 'The studio is temporarily unavailable. Please try again.');
  ok('a 409 shows the app\'s resend copy, not the backend\'s "Reopen the form"', msg(409, 'conflict', 'This enquiry reference has already been used. Reopen the form to send a new enquiry.') === 'This enquiry was already received. Send again to make a new one.');
  ok('guests are greeted by the time of day', [[0, 'morning'], [11, 'morning'], [12, 'afternoon'], [17, 'afternoon'], [18, 'evening'], [23, 'evening']].every(([h, p]) => dayGreeting(new Date(2027, 0, 1, h)) === `Good ${p}`));
  ok('clients are greeted by the first names on the account', [['Whitney Hale', 'Whitney'], ['Ana & Ben Costa', 'Ana and Ben'], ['Ana Costa and Ben Lee', 'Ana and Ben'], ['Ana, Ben & Cy Lee', 'Ana, Ben and Cy'], ['Andy Sands', 'Andy'], ['', ''], [undefined, ''], ['a@example.test', '']].every(([n, f]) => firstNames(n) === f));
  const kids = require(path.join(out, 'kidsEnquiry.js')), L = kids.KIDS_ENQUIRY_LIMITS;
  const full = kids.buildKidsSubmission({ organisation: 'o'.repeat(L.organisation), type: 'Early childhood centre', children: '9'.repeat(L.children), date: '2027-06-14', otherDates: 'd'.repeat(L.otherDates), name: 'n', email: 'e@example.test', phone: '', notes: 'x'.repeat(L.notes) }, id);
  ok('the longest Kids enquiry fits the backend limits and keys', same(Object.keys(full).sort(), KEYS) && full.message.length <= enquiry.ENQUIRY_LIMITS.message && full.venue.length <= enquiry.ENQUIRY_LIMITS.venue, String(full.message.length));
  ok('a typed date is read day first, and only if it exists', [['14/6/2027', '2027-06-14'], [' 01-12-2027 ', '2027-12-01'], ['29.2.2028', '2028-02-29'], ['29/2/2027', null], ['31/4/2027', null], ['6/14/2027', null], ['14/6/27', null], ['Term 2', null], ['', null]].every(([typed, iso]) => dates.parseTypedDate(typed) === iso));
  const portal = require(path.join(out, 'clientPortal.js')), intake = require(path.join(out, 'intake.js'));
  const bk = (id, state, scheduled_date) => ({ id, state, scheduled_date, enquiry_id: 'e' + id });
  const lead = (...list) => portal.leadBooking(list, '2027-06-14')?.id;
  ok('the home screen leads with the soonest booking to come, today included', lead(bk('a', 'confirmed', '2028-01-01'), bk('b', 'planning', '2027-06-14'), bk('c', 'shoot', '2027-06-13')) === 'b');
  ok('then the latest under way, then the latest delivered, and never a cancelled one', lead(bk('a', 'shoot', '2027-01-01'), bk('b', 'gallery_preparation', '2027-05-01'), bk('c', 'delivered', '2027-06-01')) === 'b'
    && lead(bk('a', 'delivered', '2026-01-01'), bk('b', 'delivered', '2027-01-01')) === 'b' && lead(bk('a', 'cancelled', '2028-01-01')) === undefined && lead() === undefined);
  ok('an enquiry with a booking is not awaiting', same(portal.awaitingEnquiries([{ id: 'e1' }, { id: 'e2' }], [bk('1', 'planning', '2027-06-14')]).map((e) => e.id), ['e2']));
  const letters = (n) => 'x'.repeat(n);
  const longest = intake.intakeMessage({ ...Object.fromEntries(['names', 'email', 'date', 'venue', 'guests'].map((k) => [k, letters(intake.FIELD_LIMIT)])), moments: Object.fromEntries(intake.INTAKE_STEPS[2].fields[0].options.map((o) => [o, true])), notes: letters(intake.NOTES_LIMIT) });
  ok('the longest questionnaire fits one message', longest.length <= portal.MESSAGE_LIMIT, String(longest.length));
  ok('unanswered questions are left out', intake.intakeMessage({ names: 'Ana', email: ' ', moments: {}, notes: '' }) === 'Pre-shoot questionnaire\nNames: Ana');
  async function conversationChecks() {
    // A conversation of 250, answered as conversations.py answers it.
    const total = 250, calls = [];
    const api = { request: async (_m, p) => { const after = Number(/after=(\d+)/.exec(p)[1]), limit = Number(/limit=(\d+)/.exec(p)[1]); calls.push(after); const left = Array.from({ length: total }, (_, i) => ({ sequence: i + 1 })).filter((m) => m.sequence > after); return { items: left.slice(0, limit), next_cursor: left.length > limit ? after + limit : null, latest_sequence: total, unread_count: 3 }; } };
    const seen = async (count) => { const c = await portal.getConversation(api, 'e1', count); return [c.messages.length, c.messages[0].sequence, c.latest, c.hasEarlier, c.unread]; };
    ok('a long conversation opens at its newest messages', same(await seen(100), [100, 151, 250, true, 3]), show(await seen(100)));
    ok('earlier messages are added until the first', same(await seen(200), [200, 51, 250, true, 3]) && same(await seen(300), [250, 1, 250, false, 3]), show(await seen(300)));
  }
  pending.push(conversationChecks());
  const said = (status, kind, m) => luma.lumaErrorMessage(new ApiError(status, kind, m));
  ok("Luma shows the server's own words for 409, 429 and 503", [409, 429, 503].every((n) => said(n, 'other', 'Please wait.') === 'Please wait.'));
  const wire = 'data: {"type":"delta","text":"Hi."}\n\ndata: {"type":"done","reply":"Hi."}\n\n', part = luma.readLumaEvents(wire.slice(0, 50), 0);
  ok('a streamed reply is read event by event, wherever it is cut', part.events.length === 1 && part.events[0].text === 'Hi.' && luma.readLumaEvents(wire, part.next).events[0].type === 'done' && luma.readLumaEvents(wire, part.next).next === wire.length);
  ok('Luma never shows a raw status, or words the server did not write for the visitor', [said(500, 'other', 'Request failed (500)'), said(503, 'unavailable', 'Request failed (503)'), said(0, 'unavailable', 'Could not reach the server'), said(422, 'invalid', 'String should have at most 2000 characters'), luma.lumaErrorMessage(new Error('boom'))].every((m) => m === luma.LUMA_UNREACHABLE_MESSAGE));
  ok('anything else never shows a raw status', !/\d{3}/.test(enquiry.enquiryErrorMessage(new Error('boom'))) && !/500/.test(msg(500, 'other', 'Request failed (500)')));
}

// Task 4: calendar dates are strings; Melbourne decides "today" (Review Focus 5).
{
  const today = dates.melbourneToday();
  ok('melbourneToday returns YYYY-MM-DD', /^\d{4}-\d{2}-\d{2}$/.test(today), today);
  const mel = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Melbourne', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  ok('melbourneToday is the date in Melbourne', today === mel, `${today} vs ${mel}`);
  ok('calendarLabel("2027-06-14") is "14 Jun 2027"', dates.calendarLabel('2027-06-14') === '14 Jun 2027', dates.calendarLabel('2027-06-14'));
  ok('calendarLabel keeps the first and last days', dates.calendarLabel('2027-01-01') === '1 Jan 2027' && dates.calendarLabel('2026-12-31') === '31 Dec 2026');
  ok('longDateLabel("2027-06-14") is "Monday 14 June 2027"', dates.longDateLabel('2027-06-14') === 'Monday 14 June 2027', dates.longDateLabel('2027-06-14'));
  ok('monthLabel("2027-06") is "June 2027"', dates.monthLabel('2027-06') === 'June 2027', dates.monthLabel('2027-06'));
  ok('monthGrid("2027-06") starts on Tuesday with 30 days', same(dates.monthGrid('2027-06'), { lead: 1, days: 30 }), show(dates.monthGrid('2027-06')));
  ok('monthGrid("2028-02") knows the leap day', dates.monthGrid('2028-02').days === 29 && dates.monthGrid('2027-02').days === 28);
  ok('addMonths crosses years both ways', dates.addMonths('2026-12', 1) === '2027-01' && dates.addMonths('2027-01', -1) === '2026-12' && dates.addMonths('2026-12', 24) === '2028-12');
  // The same helpers in a Los Angeles process give the same answers: nothing goes through local time.
  const probe = `const d=require(${JSON.stringify(path.join(out, 'dates.js'))});console.log(JSON.stringify([d.melbourneToday(),d.calendarLabel('2027-06-14'),d.longDateLabel('2027-06-14'),d.monthGrid('2027-06')]))`;
  const la = JSON.parse(require('child_process').execFileSync(process.execPath, ['-e', probe], { env: { ...process.env, TZ: 'America/Los_Angeles' } }).toString());
  ok('a Los Angeles process gets the same dates', same(la, [dates.melbourneToday(), '14 Jun 2027', 'Monday 14 June 2027', { lead: 1, days: 30 }]), show(la));
}

// Task 5: the enquiries, operations and reporting modules send exactly the backend's routes,
// parameters and bodies, and the screen's words never show a raw status code.
{
  const calls = [];
  const api = { request: async (method, p, body) => { calls.push([method, p, body]); return { items: [], next_cursor: null }; }, resetUnauthorized() {} };
  const last = () => calls[calls.length - 1];
  const run = async () => {
    await enquiries.listEnquiries(api, {});
    ok('listEnquiries() sends GET /api/studio/enquiries', same(last(), ['GET', '/api/studio/enquiries', undefined]), show(last()));
    await enquiries.listEnquiries(api, { status: 'in_review', cursor: 'abc-_', limit: 25 });
    ok('listEnquiries passes status, cursor and limit', same(last(), ['GET', '/api/studio/enquiries?status=in_review&cursor=abc-_&limit=25', undefined]), show(last()));
    await enquiries.getEnquiry(api, 'e/1');
    ok('getEnquiry sends GET /api/studio/enquiries/{id}, encoded', same(last(), ['GET', '/api/studio/enquiries/e%2F1', undefined]), show(last()));
    await enquiries.updateEnquiry(api, 'e1', { expected_revision: 3, studio_status: 'archived' });
    ok('updateEnquiry sends PATCH with expected_revision', same(last(), ['PATCH', '/api/studio/enquiries/e1', { expected_revision: 3, studio_status: 'archived' }]), show(last()));
    await operations.searchEnquiries(api, { query: 'Ada Lovelace', status: 'new', limit: 25, offset: 50 });
    ok('searchEnquiries sends GET /api/studio/operations/enquiries with query, status, limit and offset', same(last(), ['GET', '/api/studio/operations/enquiries?query=Ada%20Lovelace&status=new&limit=25&offset=50', undefined]), show(last()));
    await operations.searchEnquiries(api, { query: 'x' });
    ok('searchEnquiries leaves out what is not given', same(last(), ['GET', '/api/studio/operations/enquiries?query=x', undefined]), show(last()));
    const items = [{ id: 'e1', expected_revision: 0 }, { id: 'e2', expected_revision: 4 }];
    await operations.bulkTriage(api, { studio_status: 'in_review', items });
    ok('bulkTriage sends POST /api/studio/operations/bulk-triage with each item\'s expected_revision', same(last(), ['POST', '/api/studio/operations/bulk-triage', { studio_status: 'in_review', items }]), show(last()));
    await reporting.getReporting(api);
    ok('getReporting sends GET /api/studio/reporting', same(last(), ['GET', '/api/studio/reporting', undefined]), show(last()));
    await reporting.getDashboard(api);
    ok('getDashboard sends GET /api/studio/dashboard', same(last(), ['GET', '/api/studio/dashboard', undefined]), show(last()));
  };
  pending.push(run());
  ok('the triage labels are New, In review and Archived', enquiries.statusLabel('new') === 'New' && enquiries.statusLabel('in_review') === 'In review' && enquiries.statusLabel('archived') === 'Archived');
  ok('an unknown stored status is shown as its raw value', enquiries.statusLabel('legacy_waiting') === 'legacy_waiting' && enquiries.statusLabel('contacted') === 'contacted');
  ok('the collection names follow the public sheet', enquiries.collectionLabel('signature') === 'Signature' && enquiries.collectionLabel('undecided') === 'Not sure yet' && enquiries.collectionLabel('bespoke') === 'bespoke');
  const words = operations.OUTCOME_LABELS;
  ok('each bulk outcome reads in plain words', same(words, { updated: 'Updated', conflict: 'Changed by someone else', not_found: 'Not found', unavailable: 'Temporarily unavailable', authorization_lost: 'Stopped: sign in again', not_attempted: 'Not attempted' }), show(words));
  ok('a bulk selection holds at most 50', operations.BULK_LIMIT === 50);
  ok('an enquiry received late on 10 December UTC was received on 11 December in Melbourne', dates.melbourneDate('2026-12-10T14:30:00Z') === '2026-12-11' && dates.melbourneDate('2026-12-10T12:59:00Z') === '2026-12-10', dates.melbourneDate('2026-12-10T14:30:00Z'));
  const UNAVAILABLE = 'The studio is temporarily unavailable. Please try again.';
  const load = (status, kind, m) => enquiries.enquiriesLoadMessage(new ApiError(status, kind, m));
  ok('a list that cannot load shows the retry message when unavailable', load(503, 'unavailable', 'x') === UNAVAILABLE && load(0, 'unavailable', 'x') === UNAVAILABLE && load(502, 'other', 'Request failed (502)') === UNAVAILABLE);
  const listLoad = (e) => enquiries.enquiriesLoadMessage(e, { cursorList: true });
  const refused = new ApiError(422, 'invalid', 'Invalid enquiry cursor. Refresh the inbox.');
  ok('a refused cursor (422) on the paged list reads "out of date", never the backend\'s message', /out of date/.test(listLoad(refused)) && !/cursor|Refresh the inbox|422/.test(listLoad(refused)), listLoad(refused));
  ok('a search or detail 422 gets the generic message, not "out of date"', load(422, 'invalid', 'Enter search words or clear the search field.') === 'Enquiries could not be loaded. Please try again.', load(422, 'invalid', 'x'));
  ok('a missing enquiry reads "This enquiry is no longer on file."', load(404, 'not_found', 'Enquiry not found.') === 'This enquiry is no longer on file.');
  ok('other load errors never show a raw status', !/\d{3}|Request failed/.test(load(500, 'other', 'Request failed (500)')) && !/\d{3}/.test(enquiries.enquiriesLoadMessage(new Error('x'))));
  const bulk = (status, kind, m) => operations.bulkErrorMessage(new ApiError(status, kind, m));
  ok('a bulk triage that cannot reach the studio shows the retry message', bulk(0, 'unavailable', 'x') === UNAVAILABLE && bulk(503, 'unavailable', 'x') === UNAVAILABLE);
  ok('a refused bulk triage shows the backend\'s words, never a raw status', bulk(422, 'invalid', 'Select each enquiry once.') === 'Select each enquiry once.' && !/\d{3}|Request failed/.test(bulk(500, 'other', 'Request failed (500)')) && !/\d{3}|Request failed/.test(bulk(422, 'invalid', 'Request failed (422)')));
}

// Task 6: triage saves send only what changed, with the revision the draft started from; the
// bookings module sends the backend's routes; failures never show a raw status.
{
  const calls = [];
  const api = { request: async (method, p, body) => { calls.push([method, p, body]); return { items: [], next_cursor: null }; }, resetUnauthorized() {} };
  const last = () => calls[calls.length - 1];
  const run = async () => {
    await bookings.createBooking(api, 'e1');
    ok('createBooking sends POST /api/studio/enquiries/{id}/booking with body {}', same(last(), ['POST', '/api/studio/enquiries/e1/booking', {}]), show(last()));
    await bookings.createBooking(api, 'a/b');
    ok('createBooking encodes the enquiry id', last()[1] === '/api/studio/enquiries/a%2Fb/booking', show(last()));
    await bookings.listBookings(api, {});
    ok('listBookings() sends GET /api/studio/bookings', same(last(), ['GET', '/api/studio/bookings', undefined]), show(last()));
    await bookings.listBookings(api, { order: 'updated', limit: 100 });
    ok('listBookings({ order: "updated", limit: 100 }) sends exactly those parameters', same(last(), ['GET', '/api/studio/bookings?order=updated&limit=100', undefined]), show(last()));
    await bookings.listBookings(api, { state: 'planning', order: 'scheduled', from: '2027-01-01', cursor: 'c1', limit: 25 });
    ok('listBookings passes state, order, from, cursor and limit', same(last(), ['GET', '/api/studio/bookings?state=planning&order=scheduled&from=2027-01-01&cursor=c1&limit=25', undefined]), show(last()));
  };
  pending.push(run());
  ok('the lookup page holds 100 bookings, the backend maximum', bookings.BOOKING_LOOKUP_LIMIT === 100);
  const page = { items: [{ id: 'b1', source_enquiry_id: 'e1' }, { id: 'b2', source_enquiry_id: 'e2' }], next_cursor: null };
  ok('bookingForEnquiry finds the booking whose source_enquiry_id is the enquiry', bookings.bookingForEnquiry(page, 'e2') === page.items[1] && bookings.bookingForEnquiry(page, 'e3') === null && bookings.bookingForEnquiry(undefined, 'e1') === null);

  const base = { studio_status: 'new', studio_note: '', studio_revision: 4 };
  ok('an unchanged draft has nothing to save', enquiries.triageChanges(base, { status: 'new', note: '' }) === null);
  ok('a changed status and note are sent with the draft\'s revision', same(enquiries.triageChanges(base, { status: 'archived', note: 'Called' }), { expected_revision: 4, studio_status: 'archived', studio_note: 'Called' }));
  ok('only what changed is sent', same(enquiries.triageChanges(base, { status: 'new', note: 'Called' }), { expected_revision: 4, studio_note: 'Called' }) && same(enquiries.triageChanges(base, { status: 'in_review', note: '' }), { expected_revision: 4, studio_status: 'in_review' }));
  ok('clearing a note sends the empty note', same(enquiries.triageChanges({ ...base, studio_note: 'old' }, { status: 'new', note: '' }), { expected_revision: 4, studio_note: '' }));
  const legacy = { studio_status: 'legacy_waiting', studio_note: '', studio_revision: 0 };
  ok('a legacy status is never sent back', same(enquiries.triageChanges(legacy, { status: 'legacy_waiting', note: 'x' }), { expected_revision: 0, studio_note: 'x' }) && enquiries.triageChanges(legacy, { status: 'legacy_waiting', note: '' }) === null);
  ok('a legacy status can be corrected to a triage status', same(enquiries.triageChanges(legacy, { status: 'in_review', note: '' }), { expected_revision: 0, studio_status: 'in_review' }));
  ok('the private note holds at most 2,000 characters', enquiries.NOTE_LIMIT === 2000);
  ok('the saved version is summarised with its revision, status and note', enquiries.savedSummary({ studio_revision: 3, studio_status: 'in_review', studio_note: 'Saved elsewhere' }) === 'Saved revision 3 · In review · “Saved elsewhere”'
    && enquiries.savedSummary({ studio_revision: 1, studio_status: 'legacy_waiting', studio_note: '' }) === 'Saved revision 1 · legacy_waiting · No note', enquiries.savedSummary({ studio_revision: 3, studio_status: 'in_review', studio_note: 'Saved elsewhere' }));

  const UNAVAILABLE = 'The studio is temporarily unavailable. Please try again.';
  const noStatus = (m) => !/\d{3}|Request failed/.test(m);
  const save = (status, kind, m) => enquiries.triageSaveMessage(new ApiError(status, kind, m));
  ok('a save that cannot reach the studio shows the retry message', save(0, 'unavailable', 'Could not reach the server') === UNAVAILABLE && save(503, 'unavailable', 'Studio access is temporarily unavailable. Please try again.') === UNAVAILABLE && save(502, 'other', 'Request failed (502)') === UNAVAILABLE && save(504, 'other', 'x') === UNAVAILABLE);
  ok('a save of a missing enquiry reads "This enquiry is no longer on file."', save(404, 'not_found', 'Enquiry not found.') === 'This enquiry is no longer on file.');
  ok('a refused save shows the backend\'s words', save(422, 'invalid', 'Provide a status or note.') === 'Provide a status or note.' && save(403, 'forbidden', 'Request verification failed. Reload and try again.') === 'Request verification failed. Reload and try again.');
  ok('a save error never shows a raw status', noStatus(save(500, 'other', 'Request failed (500)')) && noStatus(save(422, 'invalid', 'Request failed (422)')) && noStatus(enquiries.triageSaveMessage(new Error('boom'))) && save(401, 'unauthorized', 'x') === 'Your session has ended. Sign in again.');
  const create = (status, kind, m) => bookings.createBookingMessage(new ApiError(status, kind, m));
  ok('a create that cannot reach the studio shows the retry message', create(0, 'unavailable', 'x') === UNAVAILABLE && create(503, 'unavailable', 'x') === UNAVAILABLE && create(502, 'other', 'Request failed (502)') === UNAVAILABLE);
  ok('a create for a missing enquiry reads "This enquiry is no longer on file."', create(404, 'not_found', 'Enquiry not found.') === 'This enquiry is no longer on file.');
  ok('a create refused by the request check shows the backend\'s words', create(403, 'forbidden', 'Request verification failed. Reload and try again.') === 'Request verification failed. Reload and try again.');
  ok('a create conflict or other error asks to try again, never a raw status', create(409, 'conflict', 'Access changed. Sign in and check your enquiries.') === 'The planning booking could not be created. Please try again.'
    && noStatus(create(500, 'other', 'Request failed (500)')) && noStatus(create(403, 'forbidden', 'Request failed (403)')) && noStatus(bookings.createBookingMessage(new Error('x'))));
  const lookup = (status, kind, m) => bookings.bookingLookupMessage(new ApiError(status, kind, m));
  ok('a booking lookup that cannot load shows the retry message, never a raw status', lookup(503, 'unavailable', 'x') === UNAVAILABLE && noStatus(lookup(500, 'other', 'Request failed (500)')));
  ok('a studio timestamp reads in Melbourne time', dates.melbourneDateTime('2026-12-10T14:30:00Z') === '11 Dec 2026, 1:30 am' && dates.melbourneDateTime('2026-07-01T02:05:00Z') === '1 Jul 2026, 12:05 pm' && dates.melbourneDateTime('2026-12-10T13:00:00Z') === '11 Dec 2026, 12:00 am', dates.melbourneDateTime('2026-12-10T14:30:00Z'));
}

// Task 7: booking stages, the detail and update calls, revision-safe edits, and the words shown;
// planned dates read the same in any time zone.
{
  const calls = [];
  const api = { request: async (method, p, body) => { calls.push([method, p, body]); return {}; }, resetUnauthorized() {} };
  const last = () => calls[calls.length - 1];
  const run = async () => {
    await bookings.getBooking(api, 'b/1');
    ok('getBooking sends GET /api/studio/bookings/{id}, encoded', same(last(), ['GET', '/api/studio/bookings/b%2F1', undefined]), show(last()));
    await bookings.updateBooking(api, 'b1', { expected_revision: 3, state: 'confirmed' });
    ok('updateBooking sends PATCH /api/studio/bookings/{id} with the body', same(last(), ['PATCH', '/api/studio/bookings/b1', { expected_revision: 3, state: 'confirmed' }]), show(last()));
  };
  pending.push(run());
  ok('BOOKING_STATE_LABELS are exactly the seven stages', same(bookings.BOOKING_STATE_LABELS, { planning: 'Planning', confirmed: 'Confirmed', preparation: 'Preparation', shoot: 'Shoot', gallery_preparation: 'Selected-gallery preparation', delivered: 'Delivered', cancelled: 'Cancelled' }), show(bookings.BOOKING_STATE_LABELS));
  ok('NEXT_STATE is exactly the backend\'s forward moves and the reopen', same(bookings.NEXT_STATE, { planning: 'confirmed', confirmed: 'preparation', preparation: 'shoot', shoot: 'gallery_preparation', gallery_preparation: 'delivered', cancelled: 'planning' }), show(bookings.NEXT_STATE));
  const labels = (s) => bookings.stageActions(s).map((a) => `${a.label}>${a.to}`);
  ok('planning offers "Confirm booking" (a real move to confirmed) and "Cancel booking"', same(labels('planning'), ['Confirm booking>confirmed', 'Cancel booking>cancelled']), show(labels('planning')));
  ok('later stages offer "Move to <next>" and "Cancel booking"', same(labels('confirmed'), ['Move to Preparation>preparation', 'Cancel booking>cancelled']) && same(labels('shoot'), ['Move to Selected-gallery preparation>gallery_preparation', 'Cancel booking>cancelled']) && same(labels('gallery_preparation'), ['Move to Delivered>delivered', 'Cancel booking>cancelled']), show(labels('shoot')));
  ok('delivered offers nothing; cancelled offers "Reopen to planning"', same(labels('delivered'), []) && same(labels('cancelled'), ['Reopen to planning>planning']), show(labels('cancelled')));
  const base = { scheduled_date: '2027-03-03', location: 'Studio', staff_note: '', revision: 2 };
  ok('an unchanged booking draft has nothing to save', bookings.bookingChanges(base, { scheduled_date: '2027-03-03', location: 'Studio', staff_note: '' }) === null);
  ok('a booking save sends only what changed, with the draft\'s revision', same(bookings.bookingChanges(base, { scheduled_date: '2027-03-03', location: 'Fitzroy Gardens', staff_note: '' }), { expected_revision: 2, location: 'Fitzroy Gardens' })
    && same(bookings.bookingChanges(base, { scheduled_date: '2027-04-01', location: 'Studio', staff_note: 'n' }), { expected_revision: 2, scheduled_date: '2027-04-01', staff_note: 'n' }));
  ok('the booking fields hold at most 300 and 2,000 characters', bookings.LOCATION_LIMIT === 300 && bookings.STAFF_NOTE_LIMIT === 2000);
  ok('isCalendarDate accepts real dates only', bookings.isCalendarDate('2027-06-14') && bookings.isCalendarDate('2028-02-29') && !bookings.isCalendarDate('2027-02-29') && !bookings.isCalendarDate('2027-02-30') && !bookings.isCalendarDate('2027-13-01') && !bookings.isCalendarDate('14/06/2027') && !bookings.isCalendarDate('2027-6-14') && !bookings.isCalendarDate('') && !bookings.isCalendarDate('0000-01-01') && bookings.isCalendarDate('0001-01-01'));
  ok('the saved booking is summarised with its revision, stage, date, location and note', bookings.bookingSavedSummary({ ...base, state: 'planning', staff_note: 'Saved' }) === 'Saved revision 2 · Planning · 3 Mar 2027 · Studio · “Saved”'
    && bookings.bookingSavedSummary({ ...base, state: 'gallery_preparation', location: '' }) === 'Saved revision 2 · Selected-gallery preparation · 3 Mar 2027 · No location · No note', bookings.bookingSavedSummary({ ...base, state: 'planning', staff_note: 'Saved' }));

  const UNAVAILABLE = 'The studio is temporarily unavailable. Please try again.';
  const REFUSED = 'Confirmation is unavailable until resource capacity, scheduling, approval, contract and payment checks are implemented.';
  const noStatus = (m) => !/\d{3}|Request failed/.test(m);
  const move = (status, kind, m) => bookings.bookingMoveMessage(new ApiError(status, kind, m));
  ok('a refused stage move shows the backend\'s 409 message', move(409, 'conflict', REFUSED) === REFUSED && move(409, 'conflict', 'A delivered booking cannot move to planning.') === 'A delivered booking cannot move to planning.');
  ok('a stage move that cannot reach the studio shows the retry message', move(0, 'unavailable', 'x') === UNAVAILABLE && move(503, 'unavailable', 'x') === UNAVAILABLE && move(502, 'other', 'Request failed (502)') === UNAVAILABLE);
  ok('a stage move error never shows a raw status', noStatus(move(409, 'conflict', 'Request failed (409)')) && noStatus(move(500, 'other', 'Request failed (500)')) && noStatus(bookings.bookingMoveMessage(new Error('x'))) && move(404, 'not_found', 'Booking not found.') === 'This booking is no longer on file.');
  const save = (status, kind, m) => bookings.bookingSaveMessage(new ApiError(status, kind, m));
  ok('a booking save that cannot reach the studio shows the retry message', save(0, 'unavailable', 'x') === UNAVAILABLE && save(504, 'other', 'x') === UNAVAILABLE);
  ok('a refused booking save shows the backend\'s 422 words', save(422, 'invalid', 'Provide a booking change.') === 'Provide a booking change.' && save(422, 'invalid', 'Booking changes cannot be null. Omit unchanged fields.') === 'Booking changes cannot be null. Omit unchanged fields.');
  ok('a refused booking save with no words asks for valid details, never a raw status', save(422, 'invalid', 'Request failed (422)') === 'Check the booking details. Use a valid calendar date and stay within the field limits.' && save(422, 'invalid', '') === 'Check the booking details. Use a valid calendar date and stay within the field limits.'
    && noStatus(save(500, 'other', 'Request failed (500)')) && save(404, 'not_found', 'x') === 'This booking is no longer on file.');
  const load = (status, kind, m, o) => bookings.bookingsLoadMessage(new ApiError(status, kind, m), o);
  ok('a bookings page with a refused cursor asks to start from the first page', load(422, 'invalid', 'Invalid booking cursor. Refresh the list.', { cursorList: true }) === 'This page of bookings is out of date. Start again from the first page.');
  ok('a bookings list or detail that cannot load says so, never a raw status', load(503, 'unavailable', 'x') === UNAVAILABLE && load(404, 'not_found', 'Booking not found.') === 'This booking is no longer on file.' && noStatus(load(500, 'other', 'Request failed (500)')) && load(500, 'other', 'x') === 'Bookings could not be loaded. Please try again.');
  ok('a booking link the backend refuses (422) reads "This booking link is invalid."', load(422, 'invalid', 'x') === 'This booking link is invalid.' && bookings.bookingLinkInvalid(new ApiError(422, 'invalid', 'x')) && !bookings.bookingLinkInvalid(new ApiError(503, 'unavailable', 'x')));

  ok('daysBetween counts calendar days across months, years and leap days', dates.daysBetween('2027-06-13', '2027-06-14') === 1 && dates.daysBetween('2027-06-14', '2027-06-14') === 0
    && dates.daysBetween('2026-12-31', '2027-01-01') === 1 && dates.daysBetween('2028-02-28', '2028-03-01') === 2 && dates.daysBetween('2027-02-28', '2027-03-01') === 1 && dates.daysBetween('2027-06-14', '2026-06-14') === -365);
  // calendarLabel in processes far from Melbourne, either side of the date line.
  const probe = `const d=require(${JSON.stringify(path.join(out, 'dates.js'))});console.log(JSON.stringify([d.calendarLabel('2027-06-14'),d.calendarLabel('2027-01-01'),d.calendarLabel('2026-12-31')]))`;
  for (const tz of ['America/Los_Angeles', 'Pacific/Kiritimati']) {
    const got = JSON.parse(require('child_process').execFileSync(process.execPath, ['-e', probe], { env: { ...process.env, TZ: tz } }).toString());
    ok(`calendarLabel("2027-06-14") is "14 Jun 2027" with TZ=${tz}`, same(got, ['14 Jun 2027', '1 Jan 2027', '31 Dec 2026']), show(got));
  }
}

// Task 8: the Shoot Tracker's phase ladder, driven by booking state. "Agreement Sent", "Deposit
// Pending" and "Archived" have no booking state and are not on it.
{
  const { LADDER, phaseFor } = shootPhases;
  ok('LADDER is the five phases, in order', same(LADDER.map((p) => p.label), ['Inquiry Received', 'Date Confirmed', 'Shoot Day', 'Curating Your Gallery', 'Gallery Delivered']), show(LADDER.map((p) => p.label)));
  ok('LADDER maps the booking states to the phases', same(LADDER.map((p) => p.states), [['planning'], ['confirmed', 'preparation'], ['shoot'], ['gallery_preparation'], ['delivered']]), show(LADDER.map((p) => p.states)));
  ok('LADDER keys are unique', new Set(LADDER.map((p) => p.key)).size === 5 && LADDER.every((p) => typeof p.key === 'string' && p.key.length > 0), show(LADDER.map((p) => p.key)));
  ok('LADDER descriptions are the words the client portal shows', same(LADDER.map((p) => p.description), ["We've received your enquiry and are reviewing dates.", "You're booked. Pre-shoot consultation scheduled.", "The day of. We can't wait.", 'Carefully selecting your images. Allow 4–6 weeks.', 'Your private gallery is live. Select your favourites.']), show(LADDER.map((p) => p.description)));
  ok('no trimmed phase is on the ladder', !LADDER.some((p) => /Agreement Sent|Deposit Pending|Archived/.test(p.label)));
  const want = {
    planning: { index: 0, label: 'Inquiry Received' },
    confirmed: { index: 1, label: 'Date Confirmed' },
    preparation: { index: 1, label: 'Date Confirmed (pre-shoot consultation)' },
    shoot: { index: 2, label: 'Shoot Day' },
    gallery_preparation: { index: 3, label: 'Curating Your Gallery' },
    delivered: { index: 4, label: 'Gallery Delivered' },
    cancelled: { index: null, label: 'Cancelled' },
  };
  for (const [state, phase] of Object.entries(want)) ok(`phaseFor("${state}") is ${show(phase)}`, same(phaseFor(state), phase), show(phaseFor(state)));
  ok('every booking stage has a phase', Object.keys(bookings.BOOKING_STATE_LABELS).every((s) => Object.prototype.hasOwnProperty.call(want, s)));
  // The tracker's move words are the spec's "Studio action on the tracker" column; the target is NEXT_STATE.
  ok('TRACKER_ACTIONS are exactly the spec\'s tracker actions (none when delivered)', same(shootPhases.TRACKER_ACTIONS, { planning: 'Confirm booking', confirmed: 'Move to preparation', preparation: 'Move to shoot', shoot: 'Move to gallery preparation', gallery_preparation: 'Mark delivered', cancelled: 'Reopen to planning' }), show(shootPhases.TRACKER_ACTIONS));
  ok('every tracker action has a NEXT_STATE target, and only those', same(Object.keys(shootPhases.TRACKER_ACTIONS || {}).sort(), Object.keys(bookings.NEXT_STATE).sort()), show(Object.keys(shootPhases.TRACKER_ACTIONS || {})));
}

// Task 10: the dashboard's upcoming shoots follow the scheduled order across pages, at most 3 of 100.
{
  const booking = (id, state) => ({ id, state, scheduled_date: '2027-06-14' });
  const paged = (pages) => {
    const calls = [];
    const api = { request: async (method, p) => { calls.push([method, p]); const n = calls.length - 1; return { items: pages[n], next_cursor: n + 1 < pages.length ? `c${n + 1}` : null }; }, resetUnauthorized() {} };
    return { calls, api };
  };
  const ids = (r) => r.items.map((b) => b.id);
  const run = async () => {
    const off = [booking('x1', 'cancelled'), booking('x2', 'delivered')];
    const one = paged([[...off, booking('a', 'planning'), booking('b', 'shoot')]]);
    let r = await bookings.listUpcoming(one.api, '2027-06-14');
    ok('upcoming shoots leave out cancelled and delivered, and know the list ended', same(ids(r), ['a', 'b']) && r.complete === true, show(r));
    ok('upcoming shoots ask for 100 by planned date from the given day', same(one.calls, [['GET', '/api/studio/bookings?order=scheduled&from=2027-06-14&limit=100']]), show(one.calls));
    const two = paged([off, [booking('a', 'planning')], [booking('b', 'confirmed')]]);
    r = await bookings.listUpcoming(two.api, '2027-06-14');
    ok('upcoming shoots follow next_cursor', same(ids(r), ['a', 'b']) && r.complete === true && two.calls.length === 3 && two.calls[1][1] === '/api/studio/bookings?order=scheduled&from=2027-06-14&cursor=c1&limit=100', show(two.calls));
    const full = paged([['a', 'b', 'c', 'd', 'e', 'f'].map((id) => booking(id, 'planning')), [booking('g', 'planning')]]);
    r = await bookings.listUpcoming(full.api, '2027-06-14');
    ok('upcoming shoots stop at 5, with no further page', same(ids(r), ['a', 'b', 'c', 'd', 'e']) && full.calls.length === 1 && r.complete === true, show([ids(r), full.calls.length]));
    const capped = paged([off, off, [booking('a', 'planning')], [booking('b', 'planning')]]);
    r = await bookings.listUpcoming(capped.api, '2027-06-14');
    ok('upcoming shoots read at most 3 pages, and say the list did not end', same(ids(r), ['a']) && capped.calls.length === 3 && r.complete === false, show([r, capped.calls.length]));
  };
  pending.push(run().catch((e) => ok('listUpcoming runs', false, String(e))));
  const words = (status, kind) => reporting.countsLoadMessage(new ApiError(status, kind, 'Request failed (500)'));
  ok('counts that cannot load say so, never a raw status', words(503, 'unavailable') === 'The studio is temporarily unavailable. Please try again.' && words(500, 'other') === 'The studio counts could not be loaded. Please try again.'
    && words(401, 'unauthorized') === 'Your session has ended. Sign in again.');
  // The observed time is the viewer's own, unlike the studio timestamps, which stay in Melbourne.
  const probe = `const d=require(${JSON.stringify(path.join(out, 'dates.js'))});console.log(JSON.stringify(['2026-12-10T14:30:00Z','2026-12-10T08:05:00.123Z'].map(d.localDateTime)))`;
  for (const [tz, want] of [['America/Los_Angeles', ['10 Dec 2026, 6:30 am', '10 Dec 2026, 12:05 am']], ['Australia/Melbourne', ['11 Dec 2026, 1:30 am', '10 Dec 2026, 7:05 pm']]]) {
    const r = require('child_process').spawnSync(process.execPath, ['-e', probe], { env: { ...process.env, TZ: tz } });
    ok(`localDateTime reads in the viewer's time zone (${tz})`, r.status === 0 && same(JSON.parse(r.stdout.toString()), want), r.stdout.toString() || r.stderr.toString().slice(0, 200));
  }
}

// Task 9: the contacts endpoint module sends exactly the backend's routes, parameters and bodies.
{
  const calls = [];
  const api = { request: async (method, p, body) => { calls.push([method, p, body]); return { items: [], next_cursor: null }; }, resetUnauthorized() {} };
  const last = () => calls[calls.length - 1];
  const run = async () => {
    await contacts.listContacts(api, {});
    ok('listContacts() sends GET /api/studio/contacts with no body', same(last(), ['GET', '/api/studio/contacts', undefined]), show(last()));
    await contacts.listContacts(api, { after: '0a9c11e7-0000-4000-8000-000000000001', limit: 25 });
    ok('listContacts passes the cursor as `after`, and the limit', same(last(), ['GET', '/api/studio/contacts?after=0a9c11e7-0000-4000-8000-000000000001&limit=25', undefined]), show(last()));
    await contacts.getContact(api, 'c1', {});
    ok('getContact sends GET /api/studio/contacts/{id}', same(last(), ['GET', '/api/studio/contacts/c1', undefined]), show(last()));
    await contacts.getContact(api, 'c1', { after: 'g25' });
    ok('getContact passes the relationship cursor as `after`', same(last(), ['GET', '/api/studio/contacts/c1?after=g25', undefined]), show(last()));
    await contacts.getContact(api, 'a/b', {});
    ok('ids are encoded into the path', last()[1] === '/api/studio/contacts/a%2Fb', show(last()));
    await contacts.revokeGrant(api, 'e1', 'g1');
    ok('revokeGrant sends POST /api/studio/enquiries/{eid}/client-access/{gid}/revoke with body {}', same(last(), ['POST', '/api/studio/enquiries/e1/client-access/g1/revoke', {}]), show(last()));
  };
  pending.push(run());
  const msg = (status, kind, m) => contacts.revokeErrorMessage(new ApiError(status, kind, m));
  const UNAVAILABLE = 'The studio is temporarily unavailable. Please try again.';
  ok('a revoke that cannot reach the studio shows the retry message', msg(0, 'unavailable', 'Could not reach the server') === UNAVAILABLE && msg(502, 'other', 'Request failed (502)') === UNAVAILABLE && msg(504, 'other', 'x') === UNAVAILABLE);
  ok('a 404 revoke shows the backend message', msg(404, 'not_found', 'Client access not found.') === 'Client access not found.');
  ok('a 403 revoke shows the backend message', msg(403, 'forbidden', 'Request verification failed. Reload and try again.') === 'Request verification failed. Reload and try again.');
  ok('a revoke error never shows a raw status', !/\d{3}|Request failed/.test(msg(500, 'other', 'Request failed (500)')) && !/\d{3}/.test(contacts.revokeErrorMessage(new Error('boom'))) && !/\d{3}|Request failed/.test(msg(404, 'not_found', 'Request failed (404)')));
  const load = (status, kind, m) => contacts.contactsLoadMessage(new ApiError(status, kind, m));
  ok('a list that cannot load shows the retry message when unavailable', load(503, 'unavailable', 'x') === UNAVAILABLE && load(0, 'unavailable', 'x') === UNAVAILABLE);
  ok('a missing client reads "This client is no longer on file."', load(404, 'not_found', 'Client contact not found.') === 'This client is no longer on file.');
  ok('other load errors never show a raw status', !/\d{3}|Request failed/.test(load(500, 'other', 'Request failed (500)')) && !/\d{3}/.test(contacts.contactsLoadMessage(new Error('x'))));
}

(async () => {
  await Promise.all(pending);
  {
    // Through the real client: error bodies with no usable detail never surface a status code.
    const respond = (status, raw) => async () => ({ status, ok: false, headers: { get: () => null }, text: async () => raw });
    const via = async (status, raw) => {
      const api = createApiClient({ base: 'https://api.test', mode: 'bearer', fetch: respond(status, raw), getToken: () => null, getCsrf: () => null, onUnauthorized() {} });
      try { await api.request('POST', '/api/bookings', {}); return 'no error'; } catch (e) { return enquiry.enquiryErrorMessage(e); }
    };
    const noStatus = (m) => !/\d{3}/.test(m) && !/Request failed/.test(m);
    const m429 = await via(429, 'Too Many Requests');
    ok('a 429 with no JSON detail shows "Please wait a minute before trying again."', m429 === 'Please wait a minute before trying again.', m429);
    const m422 = await via(422, '');
    ok('a 422 with an empty body never shows a status code', noStatus(m422), m422);
    const m409 = await via(409, '{}');
    ok('a 409 with {} never shows a status code', noStatus(m409), m409);
    const m422detail = await via(422, JSON.stringify({ detail: [{ loc: ['body', 'email'], msg: 'Value error, Provide a valid email address' }] }));
    ok('a 422 with field messages still shows them', m422detail === 'Provide a valid email address.', m422detail);
    for (const status of [502, 504]) {
      const m = await via(status, '<html>Bad Gateway</html>');
      ok(`a proxy ${status} shows the retryable unavailable message`, m === 'The studio is temporarily unavailable. Please try again.', m);
    }
  }
  {
    const calls = [];
    const fakeApi = { request: async (method, p, b) => { calls.push({ method, p, b }); return { reference: 'IS-ABC', booking_state: 'awaiting_studio_confirmation' }; }, resetUnauthorized() {} };
    const body = enquiry.buildSubmission({ name: 'Q', email: 'q@example.test', phone: '', eventType: 'Wedding', date: '2027-06-14', collection: 'Signature', venue: '', message: '' }, enquiry.newRequestId());
    const r = await enquiry.submitEnquiry(fakeApi, body);
    ok('submitEnquiry sends POST /api/bookings with the submission', calls.length === 1 && calls[0].method === 'POST' && calls[0].p === '/api/bookings' && calls[0].b === body, show(calls));
    ok('submitEnquiry returns the reference', r.reference === 'IS-ABC');
  }

  // The memoised re-wrap, pinned against query-core's reuse: queryObserver keeps prevResult.data
  // when options.placeholderData is the same function object as last time (queryObserver.js:283),
  // without calling it. Staff A is on page 2 showing page 1 as placeholder; the cache is cleared
  // and the observer moves to staff B's key while B's fetch is in flight.
  const pageTwoThenSwitch = async (placeholderFor) => {
    const client = new QueryClient();
    const never = () => new Promise(() => {});
    const observer = new QueryObserver(client, { queryKey: rootedKey('staff:a', keys.enquiryList({})), queryFn: async () => 'staff A page 1', placeholderData: placeholderFor('staff:a') });
    const unsubscribe = observer.subscribe(() => {});
    for (let i = 0; i < 100 && observer.getCurrentResult().data !== 'staff A page 1'; i++) await new Promise((r) => setTimeout(r, 5));
    observer.setOptions({ queryKey: rootedKey('staff:a', keys.enquiryList({ cursor: 'p2' })), queryFn: never, placeholderData: placeholderFor('staff:a') });
    const page2 = observer.getCurrentResult();
    client.clear();
    observer.setOptions({ queryKey: rootedKey('staff:b', keys.enquiryList({ cursor: 'p2' })), queryFn: never, placeholderData: placeholderFor('staff:b') });
    const after = observer.getCurrentResult();
    unsubscribe(); client.clear();
    return { page2: page2.isPlaceholderData === true && page2.data === 'staff A page 1', data: after.data };
  };
  {
    // Control: one function object for both roots, which would itself refuse staff A's query under
    // staff B; query-core never calls it and shows staff A's page.
    let current = 'staff:a';
    const shared = (previous, query) => (query && query.queryKey[0] === current ? previous : undefined);
    const control = await pageTwoThenSwitch((root) => { current = root; return shared; });
    ok('control: staff A on page 2 shows page 1 as placeholder', control.page2);
    ok('control: the same placeholder function across roots shows staff A data under staff B', control.data === 'staff A page 1', show(control.data));
    const isolate = placeholderIsolator();
    const guarded = await pageTwoThenSwitch((root) => isolate(root, keepPreviousData));
    ok('placeholderIsolator: staff A on page 2 shows page 1 as placeholder', guarded.page2);
    ok('placeholderIsolator: nothing of staff A shows under staff B after page 2 and clear()', guarded.data === undefined, show(guarded.data));
  }

  // The real observer: staff A's list is loaded, the cache is cleared on the identity change, and
  // the same observer moves to staff B's key while B's fetch is still in flight.
  const switchIdentity = async (placeholderFor) => {
    const client = new QueryClient();
    const rel = keys.enquiryList({ status: 'new' });
    const observer = new QueryObserver(client, { queryKey: rootedKey('staff:a', rel), queryFn: async () => 'staff A data', placeholderData: placeholderFor('staff:a') });
    const unsubscribe = observer.subscribe(() => {});
    for (let i = 0; i < 100 && observer.getCurrentResult().data !== 'staff A data'; i++) await new Promise((r) => setTimeout(r, 5));
    client.clear();
    observer.setOptions({ queryKey: rootedKey('staff:b', rel), queryFn: () => new Promise(() => {}), placeholderData: placeholderFor('staff:b') });
    const result = observer.getCurrentResult();
    unsubscribe(); client.clear();
    return result.data;
  };
  const leaked = await switchIdentity(() => keepPreviousData);
  ok('control: bare keepPreviousData does show staff A data under staff B (the leak being guarded)', leaked === 'staff A data', show(leaked));
  const isolated = await switchIdentity((root) => isolatePlaceholder(root, keepPreviousData));
  ok('isolated keepPreviousData shows nothing of staff A under staff B', isolated === undefined, show(isolated));
  {
    // Paging inside one identity still keeps the previous page on screen.
    const client = new QueryClient();
    const ph = isolatePlaceholder('staff:a', keepPreviousData);
    const observer = new QueryObserver(client, { queryKey: rootedKey('staff:a', keys.enquiryList({})), queryFn: async () => 'page 1', placeholderData: ph });
    const unsubscribe = observer.subscribe(() => {});
    for (let i = 0; i < 100 && observer.getCurrentResult().data !== 'page 1'; i++) await new Promise((r) => setTimeout(r, 5));
    observer.setOptions({ queryKey: rootedKey('staff:a', keys.enquiryList({ cursor: 'p2' })), queryFn: () => new Promise(() => {}), placeholderData: ph });
    const r = observer.getCurrentResult();
    ok('within one root, the previous page stays as placeholder while the next loads', r.data === 'page 1' && r.isPlaceholderData === true, show(r.data));
    unsubscribe(); client.clear();
  }

  // A revoked row shows "Access ended" from the object it was revoked from, until fresh data
  // arrives; then the backend decides, so a grant restored later shows as active (Codex, PR #14).
  {
    const at = (active) => ({ grant_id: 'g1', access_active: active, enquiry: null });
    const revokedFrom = at(true);
    ok('a relationship never revoked here follows access_active', contacts.relationshipActive(at(true), null) === true && contacts.relationshipActive(at(false), null) === false);
    ok('right after the revoke (same object) the row shows ended', contacts.relationshipActive(revokedFrom, revokedFrom) === false);
    ok('refreshed data saying ended keeps it ended', contacts.relationshipActive(at(false), revokedFrom) === false);
    ok('refreshed data saying active (grant restored) shows active again', contacts.relationshipActive(at(true), revokedFrom) === true);
  }

  // An identity change drops other identities' queries but never cancels the new identity's own
  // query, which a screen mounted during session restore has already started (Codex, PR #14).
  {
    const tick = () => new Promise((r) => setTimeout(r, 20));
    const pendingUnder = (client) => {
      let release; const gate = new Promise((r) => { release = r; });
      const observer = new QueryObserver(client, { queryKey: rootedKey('staff:b', keys.contactList({})), queryFn: () => gate.then(() => 'B list') });
      return { observer, release, unsubscribe: observer.subscribe(() => {}) };
    };
    const client = new QueryClient();
    await client.fetchQuery({ queryKey: rootedKey('staff:a', keys.reporting()), queryFn: async () => 'A report' });
    const b = pendingUnder(client);
    dropOtherIdentities(client, 'staff:b');
    b.release(); await tick();
    ok('an identity change drops the previous identity\'s queries', client.getQueryCache().findAll({ queryKey: ['staff:a'] }).length === 0);
    const r = b.observer.getCurrentResult();
    ok('an identity change keeps the new identity\'s pending query running to its data', r.data === 'B list', show(`${r.status} ${r.data}`));
    b.unsubscribe();
    dropOtherIdentities(client, null);
    ok('signing out drops every identity\'s queries', client.getQueryCache().findAll().length === 0);
    // Control: a whole-cache clear() at that moment strands the new identity's query.
    const c2 = new QueryClient(); const b2 = pendingUnder(c2);
    c2.clear(); b2.release(); await tick();
    ok('control: a whole-cache clear() strands the new identity\'s pending query', b2.observer.getCurrentResult().data === undefined, show(b2.observer.getCurrentResult().data));
    b2.unsubscribe();
  }

  console.log(res.join('\n')); const bad = res.filter((r) => r.startsWith('FAIL')).length;
  console.log(`\n${res.length - bad} passed, ${bad} failed`); fs.rmSync(out, { recursive: true, force: true }); process.exit(bad ? 1 : 0);
})();
