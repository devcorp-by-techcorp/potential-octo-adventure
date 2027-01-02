// Runs the web-build suites against a real backend (backend/tests/app_server.py).
//   BROWSER_MONGODB_URI   MongoDB replica-set URI (required)
//   APP_TEST_PYTHON       Python with backend/requirements-dev.txt installed (default: python3).
//                         A bare command (python3.12) is found through PATH; a value with a path
//                         separator resolves against the repo root.
//                         Locally: APP_TEST_PYTHON=backend/.venv/bin/python
//   APP_SHOTS             Folder for the Kids suite's screenshots (optional)
// Ports are ephemeral. Expects the web export in dist-e2e (the e2e script builds it first).
const { spawn } = require('child_process');
const http = require('http'), net = require('net'), path = require('path');
const { start } = require('./serve');

const repo = path.resolve(__dirname, '../../..');
const dist = path.resolve(__dirname, '../dist-e2e');
const wanted = process.env.APP_TEST_PYTHON || 'python3';
const python = /[\\/]/.test(wanted) ? path.resolve(repo, wanted) : wanted;
if (!process.env.BROWSER_MONGODB_URI) { console.error('BROWSER_MONGODB_URI is required'); process.exit(2); }

const freePort = () => new Promise((res) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const ready = (url, deadline) => new Promise((resolve, reject) => {
  const tick = () => http.get(url, (r) => { r.resume(); r.statusCode === 200 ? resolve() : retry(); }).on('error', retry);
  const retry = () => (Date.now() > deadline ? reject(new Error('backend did not become ready')) : setTimeout(tick, 300));
  tick();
});
// Ask a child to stop, give it a short while, then kill it. Resolves once it has exited.
const STOP_LIMIT_MS = 5000;
const stopChild = (child) => new Promise((resolve) => {
  if (!child || !child.pid || child.exitCode !== null || child.signalCode !== null) return resolve();
  const timer = setTimeout(() => child.kill('SIGKILL'), STOP_LIMIT_MS);
  child.once('exit', () => { clearTimeout(timer); resolve(); });
  child.kill('SIGTERM');
});

(async () => {
  let backend, web, running, stopping = null, failed = false;
  // Every way out goes through here, once: the suite and the backend have exited before run.js does.
  const shutdown = (code) => {
    if (!stopping) stopping = (async () => { await stopChild(running); await stopChild(backend); if (web) web.close(); process.exit(code); })();
    return stopping;
  };
  const suite = (file, args, env) => new Promise((res) => { running = spawn('node', [path.join(__dirname, file), ...args], { stdio: 'inherit', env }); running.on('exit', (c) => res(c)); });
  process.on('SIGINT', () => shutdown(130));
  process.on('SIGTERM', () => shutdown(143));
  try {
    const backendPort = await freePort();
    const backendUrl = 'http://127.0.0.1:' + backendPort;
    web = await start(dist, backendUrl);
    backend = spawn(python, [path.join(repo, 'backend/tests/app_server.py')], {
      cwd: path.join(repo, 'backend'), stdio: 'inherit',
      env: { ...process.env, APP_TEST_ORIGIN: web.base, APP_TEST_BACKEND_PORT: String(backendPort) },
    });
    backend.on('error', (e) => { if (!stopping) { console.error(`could not start the backend with ${python}: ${e.message}`); shutdown(1); } });
    backend.on('exit', (c, signal) => { if (!stopping) { console.error('backend exited early with', c ?? signal); shutdown(1); } });
    await ready(backendUrl + '/api/ready', Date.now() + 90000);
    const env = { ...process.env, APP_BASE_URL: web.base, APP_BACKEND_URL: backendUrl };
    const only = process.argv.slice(2); // optional suite names, e.g. `node e2e/run.js auth`
    for (const [file, args] of [['auth.js', []], ['screens.js', [dist]], ['marketing.js', []], ['kids.js', [dist, ...(process.env.APP_SHOTS ? [process.env.APP_SHOTS] : [])]], ['luma.js', []], ['client.js', []], ['studio.js', [dist]], ['studio-data.js', []]].filter(([f]) => !only.length || only.includes(f.replace('.js', '')))) {
      if (stopping) break;
      console.log(`\n=== ${file} ===`);
      if ((await suite(file, args, env)) !== 0 && !stopping) { failed = true; console.error(`${file} failed`); }
    }
  } catch (e) { console.error(e.message); failed = true; }
  await shutdown(failed ? 1 : 0);
})();
