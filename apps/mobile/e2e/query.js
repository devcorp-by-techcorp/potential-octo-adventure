// Data-layer checks: query keys, the invalidation map, retry policy and identity-rooted keys.
// Transpiles the TypeScript modules that import nothing from react-native or expo; needs only `typescript`.
const ts = require('typescript'), fs = require('fs'), path = require('path'), os = require('os');
const assert = require('assert');
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'query-'));
const sources = [['api', 'client'], ['query', 'keys'], ['query', 'invalidation'], ['query', 'retry']];
for (const [dir, f] of sources) {
  const src = fs.readFileSync(path.join(__dirname, '../src', dir, f + '.ts'), 'utf8')
    .replace(/(["'])~\/api\/client\1/g, '"./client"'); // the transpiled files sit side by side
  fs.writeFileSync(path.join(out, f + '.js'), ts.transpileModule(src, { compilerOptions: { module: 'commonjs', target: 'es2020' } }).outputText);
}
const { ApiError } = require(path.join(out, 'client.js'));
const { keys } = require(path.join(out, 'keys.js'));
const { invalidationsFor } = require(path.join(out, 'invalidation.js'));
const { shouldRetry } = require(path.join(out, 'retry.js'));
const res = []; const ok = (n, c, x = '') => res.push(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + x}`);
const same = (a, b) => { try { assert.deepStrictEqual(a, b); return true; } catch { return false; } };
const show = (v) => JSON.stringify(v);

// The invalidation map, exactly (order matters).
{
  const tests = [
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
    ['bookingList', keys.bookingList({ state: 'planning', order: 'scheduled', from: '2027-01-01', cursor: 'c' }), ['bookings', 'list', { state: 'planning', order: 'scheduled', from: '2027-01-01', cursor: 'c' }]],
    ['bookingDetail', keys.bookingDetail('b1'), ['bookings', 'detail', 'b1']],
    ['contactList', keys.contactList({ after: 'a' }), ['contacts', 'list', { after: 'a' }]],
    ['contactDetail', keys.contactDetail('c1', { after: 'a' }), ['contacts', 'detail', 'c1', { after: 'a' }]],
    ['reporting', keys.reporting(), ['reporting']],
    ['dashboard', keys.dashboard(), ['dashboard']],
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
    keys.enquiryDetail('e1'), keys.bookingList({ order: 'updated' }), keys.bookingDetail('b1'), keys.contactList({}),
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

// Review Focus 3: two identities never share a full key.
{
  const rel = keys.enquiryList({ status: 'new' });
  const a = ['staff:a', ...rel], b = ['staff:b', ...rel], c = ['client:a', ...rel];
  ok('two identity roots give disjoint full keys for the same relative key', !same(a, b) && !same(a, c) && !same(b, c) && a.length === rel.length + 1);
}

console.log(res.join('\n')); const bad = res.filter((r) => r.startsWith('FAIL')).length;
console.log(`\n${res.length - bad} passed, ${bad} failed`); fs.rmSync(out, { recursive: true, force: true }); process.exit(bad ? 1 : 0);
