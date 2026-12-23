// Tests of the e2e harness itself: run.js (which Python it starts, and that no backend outlives it)
// and serve.js (failed and aborted requests). No MongoDB, browser or web build is needed: a stand-in
// backend answers, or refuses to answer, /api/ready.
const { spawn } = require('child_process');
const fs = require('fs'), http = require('http'), net = require('net'), os = require('os'), path = require('path');
const { start } = require('./serve');
const res = []; const ok = (n, c, x = '') => res.push(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + x}`);
const until = async (test, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await test()) return true; await new Promise((r) => setTimeout(r, 50)); } return !!(await test()); };
const within = (promise, ms) => Promise.race([promise, new Promise((r) => setTimeout(() => r('timed out'), ms))]);

// The stand-in "Python". It logs its pid and what happens to it. MODE:
//   ready      /api/ready answers 200, so run.js goes on (these tests name no real suite) and ends
//   waiting    /api/ready answers 503, so run.js is still waiting when a signal arrives
//   stubborn   as waiting, and SIGTERM is ignored
//   crash      exits 3 at once
const STUB = `#!${process.execPath}
const fs = require('fs'); const say = (x) => fs.appendFileSync(process.env.STUB_LOG, x + '\\n');
say('pid ' + process.pid);
process.on('SIGTERM', () => { say('SIGTERM'); if (process.env.MODE !== 'stubborn') setTimeout(() => { say('clean exit'); process.exit(0); }, 200); });
if (process.env.MODE === 'crash') process.exit(3);
require('http').createServer((q, r) => { r.writeHead(process.env.MODE === 'ready' ? 200 : 503); r.end(); }).listen(+process.env.APP_TEST_BACKEND_PORT, '127.0.0.1', () => say('listening'));
`;

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'e2e-harness-'));
fs.writeFileSync(path.join(dir, 'stub-python'), STUB, { mode: 0o755 });
const running = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const repo = path.resolve(__dirname, '../../..');
const BY_PATH = path.relative(repo, path.join(dir, 'stub-python')); // as in APP_TEST_PYTHON=backend/.venv/bin/python
let n = 0;

// Runs run.js on the stub; `signal` is sent to run.js once the stub is listening.
async function run(mode, { python = BY_PATH, signal } = {}) {
  const log = path.join(dir, `log-${++n}`); fs.writeFileSync(log, '');
  const lines = () => fs.readFileSync(log, 'utf8').split('\n').filter(Boolean);
  const child = spawn(process.execPath, [path.join(__dirname, 'run.js'), 'no-such-suite'], {
    env: { ...process.env, PATH: dir + path.delimiter + process.env.PATH, APP_TEST_PYTHON: python, BROWSER_MONGODB_URI: 'unused', MODE: mode, STUB_LOG: log },
  });
  let out = ''; child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { out += d; });
  const ended = new Promise((r) => child.on('exit', (code, sig) => r({ code, sig })));
  if (signal) { await until(() => lines().includes('listening'), 10000); child.kill(signal); }
  const end = await within(ended, 20000);
  if (end === 'timed out') child.kill('SIGKILL');
  const pid = Number((lines().find((l) => l.startsWith('pid ')) || '').slice(4)) || null;
  // Look at once: run.js must not leave before its backend has.
  const orphan = !!pid && running(pid);
  if (orphan) process.kill(pid, 'SIGKILL');
  return { ...(end === 'timed out' ? { code: end } : end), out, lines: lines(), pid, orphan };
}
const show = (r) => JSON.stringify({ code: r.code, sig: r.sig, orphan: r.orphan, lines: r.lines, out: r.out.slice(-300) });

const get = (base, p) => new Promise((resolve) => http.get(base + p, (r) => { let body = ''; r.on('data', (d) => { body += d; }); r.on('close', () => resolve({ status: r.statusCode, body, complete: r.complete })); r.on('error', () => {}); }).on('error', (e) => resolve({ error: e.code })));

(async () => {
  let r;
  // ── APP_TEST_PYTHON ──
  r = await run('ready', { python: 'stub-python' });
  ok('a bare command is found through PATH', r.code === 0 && !!r.pid, show(r));
  r = await run('ready');
  ok('a value with a path separator resolves against the repo root', r.code === 0 && !!r.pid, show(r));
  ok('after success: SIGTERM, a clean exit, no orphan', r.lines.includes('SIGTERM') && r.lines.includes('clean exit') && !!r.pid && !r.orphan, show(r));
  ok('teardown is not reported as "backend exited early"', !!r.pid && !/exited early/.test(r.out), show(r));
  r = await run('ready', { python: 'no-such-python-here' });
  ok('a command that does not exist fails with a message, not a crash', r.code === 1 && /could not start the backend/i.test(r.out) && !/at ChildProcess|Unhandled/.test(r.out), show(r));

  // ── Teardown ──
  r = await run('crash');
  ok('a backend that dies early is reported and fails the run', r.code === 1 && /backend exited early with 3/.test(r.out), show(r));
  for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143]]) {
    r = await run('waiting', { signal });
    ok(`${signal}: run.js exits ${code} after its backend exits cleanly, no orphan`, r.code === code && r.lines.includes('clean exit') && !r.orphan, show(r));
    ok(`${signal}: no "backend exited early"`, !!r.pid && !/exited early/.test(r.out), show(r));
  }
  r = await run('stubborn', { signal: 'SIGTERM' });
  ok('a backend that ignores SIGTERM is killed after the limit, no orphan', r.code === 143 && r.lines.includes('SIGTERM') && !r.lines.includes('clean exit') && !r.orphan, show(r));

  // ── serve.js: a server in this process, so a crash there would end this test ──
  const crashes = []; process.on('uncaughtException', (e) => crashes.push(String(e)));
  fs.writeFileSync(path.join(dir, 'index.html'), 'app');
  let uploadClosed = false, uploading = false;
  const up = http.createServer((q, s) => {
    if (q.url === '/api/upload') { uploading = true; q.on('error', () => {}); q.on('close', () => { uploadClosed = !q.complete; }); q.resume(); return; }
    if (q.url === '/api/dies') { s.writeHead(200, { 'content-length': 1000 }); s.write('part'); setTimeout(() => s.destroy(), 50); return; }
    s.end('fine');
  });
  await new Promise((done) => up.listen(0, '127.0.0.1', done));
  const web = await start(dir, 'http://127.0.0.1:' + up.address().port);
  const alive = async (after) => { const a = await within(get(web.base, '/'), 3000), b = await within(get(web.base, '/api/x'), 3000); ok(`${after}: the server still answers`, a.body === 'app' && b.body === 'fine' && !crashes.length, JSON.stringify({ a, b, crashes })); };
  // The browser gives up part way through sending a request body.
  const sock = net.connect(Number(new URL(web.base).port), '127.0.0.1'); sock.on('error', () => {});
  sock.write('POST /api/upload HTTP/1.1\r\nHost: x\r\nContent-Length: 1000\r\n\r\npart');
  await until(() => uploading, 3000); sock.destroy();
  ok('an aborted upload also ends the upstream request', await until(() => uploadClosed, 3000));
  await alive('after an aborted upload');
  r = await within(get(web.base, '/api/dies'), 3000);
  ok('an upstream that dies part way ends the response, incomplete', r.status === 200 && r.complete === false, JSON.stringify(r));
  await alive('after an upstream failure');
  r = await within(get(web.base, '/%E0%A4%A'), 3000);
  ok('a malformed address is refused with 400', r.status === 400, JSON.stringify(r));
  await alive('after a malformed address');
  up.closeAllConnections(); await new Promise((done) => up.close(done));
  r = await within(get(web.base, '/api/x'), 3000);
  ok('an unreachable backend is answered with 502', r.status === 502 && !crashes.length, JSON.stringify({ r, crashes }));
  web.close();

  fs.rmSync(dir, { recursive: true, force: true });
  console.log(res.join('\n')); const bad = res.filter((l) => l.startsWith('FAIL')).length;
  console.log(`\n${res.length - bad} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
})();
