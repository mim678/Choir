import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createRegistrationNotifications} from '../standalone/registration-notifications.mjs';

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  db.exec(`PRAGMA foreign_keys=ON; CREATE TABLE accounts(id TEXT PRIMARY KEY,email TEXT UNIQUE,password TEXT,created_at TEXT);`);
  let clock = Date.parse('2026-11-24T12:00:00Z');
  const sent = [];
  const options = {db, chatId: '123456789', origin: 'https://choir.example.org', now: () => clock,
    send: async (method, data) => {sent.push({method, ...data}); return {message_id: sent.length};}};
  const queue = createRegistrationNotifications(options);
  function account(id) {
    const data = {id, email: id + '@example.test', createdAt: new Date(clock).toISOString()};
    db.prepare('INSERT INTO accounts VALUES(?,?,?,?)').run(data.id, data.email, 'SECRET-password-hash', data.createdAt);
    return data;
  }
  t.after(() => db.close());
  return {db, options, queue, sent, account, advance: ms => clock += ms,
    row: id => db.prepare('SELECT * FROM registration_notifications WHERE account_id=?').get(id)};
}

test('Only new queued accounts notify the configured admin; content has login/date/ID and no secrets', async t => {
  const f = fixture(t);
  f.account('old');
  await f.queue.flush();
  assert.equal(f.sent.length, 0);
  f.queue.enqueue(f.account('new'));
  await f.queue.flush();
  const message = f.sent[0];
  assert.equal(message.method, 'sendMessage');
  assert.equal(message.chat_id, '123456789');
  assert.match(message.text, /Логин \(email\): new@example.test/);
  assert.match(message.text, /ID аккаунта: new/);
  assert.match(message.text, /24.11.2026.*UTC/);
  assert.match(message.text, /https:\/\/choir.example.org/);
  assert.doesNotMatch(message.text, /SECRET|password|token|session/i);
  assert.equal(message.parse_mode, undefined);
  assert.ok(f.row('new').sent_at);
  assert.equal(f.row('new').telegram_message_id, 1);
  await createRegistrationNotifications(f.options).flush();
  assert.equal(f.sent.length, 1);
});

test('Queue failures roll back account creation with the surrounding transaction', t => {
  const f = fixture(t);
  f.db.exec('BEGIN');
  const data = f.account('rolled-back');
  f.queue.enqueue(data);
  assert.throws(() => f.queue.enqueue(data));
  f.db.exec('ROLLBACK');
  assert.equal(f.row(data.id), undefined);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM accounts').get().n, 0);
});

test('Transport failure persists safe error/backoff; restart retries and confirmed success is not resent', async t => {
  const f = fixture(t);
  f.queue.enqueue(f.account('retry'));
  const failed = createRegistrationNotifications({...f.options, send: async () => {throw Error('secret-token-and-user-data');}});
  await failed.flush();
  assert.equal(f.row('retry').attempts, 1);
  assert.equal(f.row('retry').sent_at, null);
  assert.equal(f.row('retry').last_error, 'Telegram delivery unavailable');
  await f.queue.flush();
  assert.equal(f.sent.length, 0);
  f.advance(30000);
  await createRegistrationNotifications(f.options).flush();
  assert.equal(f.sent.length, 1);
  assert.equal(f.row('retry').attempts, 2);
  assert.equal(f.row('retry').last_error, null);
});

test('Concurrent worker kicks cannot send the same pending notice twice', async t => {
  const f = fixture(t);
  f.queue.enqueue(f.account('concurrent'));
  let release, calls = 0;
  const queue = createRegistrationNotifications({...f.options, send: () => {calls++; return new Promise(r => release = r);}});
  const work = queue.flush();
  await queue.flush();
  assert.equal(calls, 1);
  release({message_id: 42});
  await work;
  await queue.flush();
  assert.equal(calls, 1);
});

test('Rate-limit retry_after delays the entire pending queue and survives restart', async t => {
  const f = fixture(t);
  for (const id of ['one', 'two']) f.queue.enqueue(f.account(id));
  let calls = 0;
  await createRegistrationNotifications({...f.options, send: async () => {
    calls++; throw Object.assign(Error('limit'), {apiCode: 429, retryAfter: 120});
  }}).flush();
  assert.equal(calls, 1);
  assert.equal(f.row('one').last_error, 'Telegram API 429');
  f.queue.enqueue(f.account('arrived-during-cooldown'));
  f.advance(119999);
  await createRegistrationNotifications(f.options).flush();
  assert.equal(f.sent.length, 0);
  f.advance(1);
  await createRegistrationNotifications(f.options).flush();
  assert.equal(f.sent.length, 3);
});

test('Disabled transport retains pending notices; missing success receipt is not marked sent', async t => {
  const f = fixture(t);
  f.queue.enqueue(f.account('pending'));
  await createRegistrationNotifications({...f.options, send: null}).flush();
  assert.equal(f.row('pending').attempts, 0);
  await createRegistrationNotifications({...f.options, send: async () => true}).flush();
  assert.equal(f.row('pending').sent_at, null);
  assert.equal(f.row('pending').attempts, 1);
});
