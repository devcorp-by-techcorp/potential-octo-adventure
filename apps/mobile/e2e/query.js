// Data-layer checks: query keys, the invalidation map, retry policy and identity-rooted keys.
// Transpiles the TypeScript modules that import nothing from react-native or expo; needs only `typescript`.
const ts = require('typescript'), fs = require('fs'), path = require('path'), os = require('os');
const assert = require('assert');
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'query-'));
const sources = [['api', 'client'], ['query', 'keys'], ['query', 'invalidation'], ['query', 'retry'], ['query', 'placeholder']];
for (const [dir, f] of sources) {
  const src = fs.readFileSync(path.join(__dirname, '../src', dir, f + '.ts'), 'utf8')
    .replace(/(["'])~\/api\/client\1/g, '"./client"'); // the transpiled files sit side by side
  fs.writeFileSync(path.join(out, f + '.js'), ts.transpileModule(src, { compilerOptions: { module: 'commonjs', target: 'es2020' } }).outputText);
}
const { ApiError } = require(path.join(out, 'client.js'));
const { keys, rootedKey } = require(path.join(out, 'keys.js'));
const { isolatePlaceholder } = require(path.join(out, 'placeholder.js'));
// TanStack's own matcher (what invalidateQueries uses) and observer, from the installed query-core.
const { QueryClient, QueryObserver, keepPreviousData, matchQuery } = require('@tanstack/query-core');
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

// Review Focus 3: two identities never share a full key, through the real prefixing helper.
const MUTATIONS = [
  { kind: 'triageSave', enquiryId: 'e1' }, { kind: 'bulkTriage', enquiryIds: ['e1', 'e2'] }, { kind: 'createBooking', enquiryId: 'e1' },
  { kind: 'bookingUpdate', bookingId: 'b1' }, { kind: 'grantRevoke', clientId: 'c1' },
];
const REL_KEYS = [
  keys.enquiryList({ status: 'new' }), keys.enquirySearch({ query: 'q', offset: 0 }), keys.enquiryDetail('e1'),
  keys.bookingList({ order: 'scheduled' }), keys.bookingDetail('b1'), keys.contactList({}), keys.contactDetail('c1', {}),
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

(async () => {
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

  console.log(res.join('\n')); const bad = res.filter((r) => r.startsWith('FAIL')).length;
  console.log(`\n${res.length - bad} passed, ${bad} failed`); fs.rmSync(out, { recursive: true, force: true }); process.exit(bad ? 1 : 0);
})();
