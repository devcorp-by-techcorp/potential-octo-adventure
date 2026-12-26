// Shared by the browser suites that need studio data (Tasks 4–10). The routes behind reset and seed
// exist only in backend/tests/app_server.py, never in the real app.
//   reset(backend)          empty enquiries, bookings, client grants and invitations, and start
//                           the public forms' per-minute allowance again
//   seed(backend, body)     { enquiries?, bookings?, grants? } -> { enquiries: [{ id, reference }], bookings: [{ id }], grants: [{ id }] }
//   signInStaff(pg, base)   sign in through the real sign-in screen and wait for /dashboard
const PASSWORD = 'app-test-password';
const STAFF = 'staff@example.test';

async function post(url, body) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });
  const text = await r.text();
  if (!r.ok) throw new Error(`${url} ${r.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : undefined;
}

const reset = (backend) => post(backend + '/__test/studio-reset');
const seed = (backend, body) => post(backend + '/__test/studio-fixture', body);

async function signInStaff(pg, base) {
  await pg.goto(base + '/sign-in');
  await pg.getByText(/^studio$/i).first().click();
  await pg.getByLabel('Email').fill(STAFF);
  await pg.getByLabel('Password').fill(PASSWORD);
  await pg.getByText(/^Enter .* portal$/i).click();
  await pg.waitForFunction(() => location.pathname === '/dashboard');
}

module.exports = { reset, seed, signInStaff, STAFF, PASSWORD };
