import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as sleep} from 'node:timers/promises';
import {DatabaseSync} from 'node:sqlite';

async function until(check) {
  for (let n = 0; n < 100; n++) {if (await check()) return; await sleep(30);}
  assert.fail('Timed out waiting for disposable server');
}

test('Actual signup: one notice, duplicate/login/rejected requests silent, pending survives process restart', async t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'choir-registration-test-'));
  let child, db, logs = '';
  async function stop() {
    if (child && child.exitCode === null) {const ended = once(child, 'exit'); child.kill('SIGTERM'); await ended;}
    child = null;
  }
  t.after(async () => {await stop(); db?.close(); rmSync(dir, {recursive: true, force: true});});
  const socket = net.createServer(); socket.listen(0, '127.0.0.1'); await once(socket, 'listening');
  const port = socket.address().port; await new Promise(r => socket.close(r));
  const origin = `http://127.0.0.1:${port}`;
  const state = value => writeFileSync(path.join(dir, 'transport.json'), JSON.stringify(value));
  const attempts = () => existsSync(path.join(dir, 'attempts.jsonl'))
    ? readFileSync(path.join(dir, 'attempts.jsonl'), 'utf8').trim().split('\n').map(s => JSON.parse(s)) : [];
  async function start() {
    logs = '';
    child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '--import', './tests/registration-fake-api.mjs', 'standalone/server.mjs'], {
      cwd: process.cwd(), env: {PATH: process.env.PATH, DATA_DIR: dir, APP_ORIGIN: origin, PORT: String(port),
        COOKIE_SECURE: 'false', TELEGRAM_BOT_TOKEN: 'test-registration-token', TELEGRAM_REGISTRATION_ADMIN_ID: '123456789'},
      stdio: ['ignore', 'pipe', 'pipe']});
    child.stdout.on('data', c => logs += c); child.stderr.on('data', c => logs += c);
    await until(() => {assert.equal(child.exitCode, null, logs); return logs.includes('Созвучие: порт');});
  }
  async function post(email, action = 'register', password = 'Disposable-password-1756', extra = {}) {
    return fetch(origin + '/auth/login', {method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(2000),
      headers: {Origin: origin, ...extra}, body: new URLSearchParams({email, password, action})});
  }
  state({}); await start();
  db = new DatabaseSync(path.join(dir, 'choir.sqlite')); db.exec('PRAGMA busy_timeout=5000');
  const notice = email => db.prepare('SELECT * FROM registration_notifications WHERE login=?').get(email);
  const first = await post(' New@Example.Test ');
  assert.equal(first.status, 303); assert.match(first.headers.get('set-cookie'), /choir_session=/);
  await until(() => notice('new@example.test')?.sent_at);
  assert.equal(attempts().length, 1);
  assert.match(attempts()[0].text, /Логин \(email\): new@example.test/);
  assert.equal(attempts()[0].chat_id, '123456789');
  assert.equal((await post('new@example.test')).status, 409);
  assert.equal((await post('new@example.test', 'login')).status, 303);
  assert.equal((await post('new@example.test', 'login', 'incorrect-password')).status, 401);
  assert.equal((await post('bad-address')).status, 400);
  assert.equal((await post('csrf@example.test', 'register', 'Disposable-password-1756', {Origin: 'https://evil.test'})).status, 403);
  assert.equal(attempts().length, 1);
  const race = await Promise.all([post('race@example.test'), post('race@example.test')]);
  assert.deepEqual(race.map(r => r.status).sort(), [303, 409]);
  await until(() => notice('race@example.test')?.sent_at);
  assert.equal(attempts().length, 2);
  // A DB-side queue failure must roll back the new account, not silently lose the event.
  db.exec(`CREATE TRIGGER reject_test_notice BEFORE INSERT ON registration_notifications
    WHEN NEW.login='rollback@example.test' BEGIN SELECT RAISE(ABORT,'test queue failure'); END;`);
  assert.equal((await post('rollback@example.test')).status, 500);
  assert.equal(db.prepare("SELECT 1 FROM accounts WHERE email='rollback@example.test'").get(), undefined);
  db.exec('DROP TRIGGER reject_test_notice');
  // A network request that never resolves still permits immediate signup.
  state({hold: true});
  assert.equal((await post('restart@example.test')).status, 303);
  await until(() => attempts().length === 3);
  assert.equal(notice('restart@example.test').sent_at, null);
  await stop();
  // Restart sees an API rate limit; the real adapter must preserve retry_after.
  state({fail: 429, retryAfter: 120}); await start();
  await until(() => notice('restart@example.test').attempts === 1);
  assert.ok(notice('restart@example.test').next_attempt_at > Date.now() + 110000);
  assert.equal(notice('restart@example.test').last_error, 'Telegram API 429');
  await stop();
  state({});
  db.prepare('UPDATE registration_notifications SET next_attempt_at=0 WHERE sent_at IS NULL').run();
  await start(); await until(() => notice('restart@example.test').sent_at);
  assert.equal(attempts().length, 5);
  await stop(); await start(); await sleep(120);
  assert.equal(attempts().length, 5);
  assert.equal(db.prepare('SELECT count(*) AS n FROM accounts').get().n, 3);
  assert.equal(db.prepare('SELECT count(*) AS n FROM registration_notifications WHERE sent_at IS NOT NULL').get().n, 3);
  assert.doesNotMatch(readFileSync(path.join(dir, 'attempts.jsonl'), 'utf8'), /Disposable-password|test-registration-token|choir_session/);
});
