import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync, mkdirSync, writeFileSync, rmSync, readdirSync, utimesSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createProgress, createHealth} from '../standalone/health.mjs';
import {makeBackup} from '../standalone/backups.mjs';
import {recoveryDecision} from '../standalone/watchdog.mjs';
import {pollTelegram} from '../standalone/telegram-polling.mjs';
import {handleMonitorUpdate as routeObserver} from '../standalone/telegram-monitor.mjs';
const handleMonitorUpdate = (update, health, send) => routeObserver(update, health, send, 700001);

function fixture(t) {
  const root = mkdtempSync(path.join(tmpdir(), 'choir-health-'));
  mkdirSync(root + '/assets'); writeFileSync(root + '/assets/app.js', 'ok');
  writeFileSync(root + '/index.html', '<script src="/assets/app.js"></script>');
  const db = new DatabaseSync(root + '/db.sqlite');
  db.exec(`CREATE TABLE accounts(id TEXT PRIMARY KEY); CREATE TABLE choirs(id TEXT PRIMARY KEY);
    CREATE TABLE registration_notifications(registered_at TEXT, sent_at INTEGER);
    INSERT INTO accounts VALUES('existing'); INSERT INTO choirs VALUES('choir');`);
  t.after(() => {db.close(); rmSync(root, {recursive: true, force: true});});
  let time = 10000000; const now = () => time;
  const polling = createProgress({now});
  const notifications = createProgress({now, enabled: false});
  const health = createHealth({db, root, polling, notifications, now});
  return {db, root, health, polling, notifications, now, advance: n => time += n};
}

test('Health requires this process to poll; transient outage stays live, a hang does not', t => {
  const f = fixture(t);
  assert.equal(f.health().live, true); assert.equal(f.health().ok, false);
  f.polling.mark(true); assert.equal(f.health().ok, true);
  for (let n = 0; n < 10; n++) {f.advance(30000); f.polling.mark();}
  assert.equal(f.health().live, true); assert.equal(f.health().ok, false);
  f.polling.mark(true); assert.equal(f.health().ok, true);
  f.advance(120001); assert.equal(f.health().live, false);
  f.polling.mark(true); f.polling.stop(); assert.equal(f.health().live, false);
});
test('Readiness tests writable DB and real bundles, with no changes to account/choir data', t => {
  const f = fixture(t); f.polling.mark(true);
  assert.equal(f.health().ok, true);
  assert.deepEqual({...f.db.prepare('SELECT * FROM accounts').get()}, {id: 'existing'});
  f.db.exec('PRAGMA query_only=ON'); f.advance(20001);
  assert.equal(f.health().checks.database, false); assert.equal(f.health().live, false);
  f.db.exec('PRAGMA query_only=OFF'); rmSync(f.root + '/assets/app.js'); f.advance(20001);
  assert.equal(f.health().checks.assets, false); assert.equal(f.health().live, false);
});
test('Overdue registration notices degrade readiness without causing restart storms', t => {
  const f = fixture(t); f.polling.mark(true);
  f.db.prepare('INSERT INTO registration_notifications VALUES(?,NULL)').run(new Date(f.now() - 601000).toISOString());
  assert.equal(f.health().checks.outbox, false); assert.equal(f.health().live, true); assert.equal(f.health().ok, false);
  f.db.exec('UPDATE registration_notifications SET sent_at=1'); assert.equal(f.health().ok, true);
});
test('Missing required Telegram config and a stuck notification worker are visible', t => {
  const f = fixture(t); f.polling.mark(true);
  const worker = createProgress({now: f.now}); worker.mark(true);
  const health = createHealth({...f, notifications: worker, telegramConfigured: false});
  assert.equal(health().live, false);
  const configured = createHealth({...f, notifications: worker});
  assert.equal(configured().ok, true);
  f.advance(120001); f.polling.mark(true); assert.equal(configured().live, false);
});
test('Polling errors keep the loop heartbeat fresh and successful recovery restores readiness', async t => {
  const f = fixture(t); let run = true, calls = 0;
  await pollTelegram({db: f.db, progress: f.polling.mark, running: () => run,
    wait: async () => {f.advance(30000); assert.equal(f.polling.status().live, true);},
    call: async method => {if (method === 'getWebhookInfo') return {url: ''}; if (++calls < 10) throw Error('network'); run = false; return [];},
    processUpdate: async () => assert.fail('no updates')});
  assert.equal(f.polling.status().ready, true);
});
test('Online backup restores committed WAL data; rotation preserves unrelated files', async t => {
  const f = fixture(t), directory = f.root + '/backups';
  f.db.exec('PRAGMA journal_mode=WAL'); mkdirSync(directory);
  const old = directory + '/choir-2020-01-01T00-00-00-000Z.sqlite';
  writeFileSync(old, 'expired'); utimesSync(old, new Date(0), new Date(0));
  writeFileSync(directory + '/keep.sqlite', 'unrelated');
  const file = await makeBackup(f.db, directory, Date.now());
  const restored = new DatabaseSync(file, {readOnly: true});
  try {
    assert.equal(restored.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    assert.equal(restored.prepare('SELECT id FROM accounts').get().id, 'existing');
    assert.equal(restored.prepare('SELECT id FROM choirs').get().id, 'choir');
  } finally {restored.close();}
  assert.ok(!readdirSync(directory).some(f => f.includes('.tmp')));
  assert.ok(!readdirSync(directory).includes(path.basename(old)));
  assert.ok(readdirSync(directory).includes('keep.sqlite'));
});

const container = (state = {}) => ({Id: 'fixed-id', Config: {Labels: {
  'com.docker.compose.project': 'choir-attendance', 'com.docker.compose.service': 'app'}},
  State: {Running: true, Paused: false, Restarting: false, Health: {Status: 'healthy'}, ...state}});
test('Observer confirms failures twice, respects startup and never restarts healthy network outages', () => {
  const state = {};
  assert.equal(recoveryDecision(container({Health: {Status: 'starting'}}), state), 'wait');
  assert.equal(recoveryDecision(container(), state), 'wait');
  const failed = container({Health: {Status: 'unhealthy'}});
  assert.equal(recoveryDecision(failed, state), 'wait');
  assert.equal(recoveryDecision(failed, state), 'restart');
  assert.equal(recoveryDecision(container(), state), 'wait'); assert.equal(state.failures, 0);
  const down = container({Running: false});
  assert.equal(recoveryDecision(down, state), 'wait'); assert.equal(recoveryDecision(down, state), 'start');
});
test('Observer rate limits survive serialization and reject foreign containers / pause / active Docker restart', () => {
  const now = Date.now(), failed = container({Health: {Status: 'unhealthy'}});
  const state = JSON.parse(JSON.stringify({failures: 2, attempts: [now - 10000]}));
  assert.equal(recoveryDecision(failed, state, now), 'cooldown');
  state.attempts = [now - 600000, now - 1000000, now - 2000000];
  assert.equal(recoveryDecision(failed, state, now), 'cooldown');
  assert.equal(recoveryDecision(failed, state, now + 3600001), 'restart');
  assert.equal(recoveryDecision({...failed, Config: {Labels: {}}}, state, now), 'identity-mismatch');
  assert.equal(recoveryDecision(container({Paused: true}), state), 'wait');
  assert.equal(recoveryDecision(container({Restarting: true}), state), 'wait');
});

test('Telegram observer checks fresh readiness and echoes the exact nonce', async t => {
  const f = fixture(t);
  const from = {id: 700001, is_bot: true};
  const incoming = nonce => ({message: {from, chat: {id: from.id, type: 'private'}, text: '/health ' + nonce}});
  const replies = [];
  const send = async (method, body) => {
    assert.equal(method, 'sendMessage'); assert.equal(body.chat_id, from.id); replies.push(body.text);
  };
  f.polling.mark(true);
  for (const nonce of ['-_ZA09', 'X'.repeat(64), 'a6b3d029e3c1072b']) {
    assert.equal(await handleMonitorUpdate(incoming(nonce), f.health, send), true);
    assert.equal(replies.pop(), 'HEALTH_OK ' + nonce);
  }
  f.db.exec('PRAGMA query_only=ON');
  await handleMonitorUpdate(incoming('brokenDB'), f.health, send);
  assert.equal(replies.pop(), 'HEALTH_ERROR brokenDB');
  f.db.exec('PRAGMA query_only=OFF');
  f.polling.stop();
  await handleMonitorUpdate(incoming('pollingDown'), f.health, send);
  assert.equal(replies.pop(), 'HEALTH_ERROR pollingDown');
  await handleMonitorUpdate(incoming('dbClosed'), () => { throw Error('closed'); }, send);
  assert.equal(replies.pop(), 'HEALTH_ERROR dbClosed');
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM accounts').get().n, 1);
});

test('Observer traffic, foreign probes and bot callbacks are isolated from normal handlers', async () => {
  const id = 700001;
  const observer = {id, is_bot: true}, human = {id: 42, is_bot: false};
  const msg = (text, from = observer, chat = {id: from.id, type: 'private'}) => ({message: {text, from, chat}});
  let checks = 0, sends = 0;
  const route = update => handleMonitorUpdate(update, () => {checks++; return {ok: true};}, () => {sends++;});
  for (const update of [
    ...['/health', '/health abc12', '/health ' + 'X'.repeat(65), '/health абвгде', '/health abcDEF\n', '/health  abcDEF', '/health abcDEF x', '/start', 'HEALTH_OK abcDEF', 'HEALTH_ERROR abcDEF'].map(text => msg(text)),
    msg('/health abcDEF', human), msg('/health abcDEF', {id, is_bot: false}), msg('/start', {id: 10, is_bot: true}),
    msg('/health abcDEF', {id: 10, is_bot: true}), msg('/health abcDEF', observer, {id: 10, type: 'private'}),
    msg('/health abcDEF', observer, {id: -123, type: 'group'}), {callback_query: {from: observer, data: 'admin'}},
  ]) assert.equal(await route(update), true);
  assert.equal(checks, 0); assert.equal(sends, 0);
  assert.equal(await route(msg('/start', human)), false);
});
