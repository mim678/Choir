import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {DatabaseSync} from 'node:sqlite';
import net from 'node:net';
import {setTimeout as sleep} from 'node:timers/promises';
import {catalogTitles} from '../lib/song-catalog.mjs';

test('fresh installation has no private data and creates an empty choir with reference catalog only', async t => {
  const directory = mkdtempSync(path.join(tmpdir(), 'choir-publication-'));
  const socket = net.createServer();
  socket.listen(0, '127.0.0.1'); await once(socket, 'listening');
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  const origin = `http://127.0.0.1:${port}`;
  let logs = '', db;
  const child = spawn(process.execPath, ['standalone/server.mjs'], {
    env: {PATH: process.env.PATH, DATA_DIR: directory, APP_ORIGIN: origin,
      PORT: String(port), COOKIE_SECURE: 'false'},
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', chunk => logs += chunk);
  child.stderr.on('data', chunk => logs += chunk);
  t.after(async () => {
    if (child.exitCode === null) {const ended = once(child, 'exit'); child.kill(); await ended;}
    db?.close(); rmSync(directory, {recursive: true, force: true});
  });
  for (let i = 0; i < 100 && !logs.includes('Созвучие: порт'); i++) {
    assert.equal(child.exitCode, null, logs); await sleep(50);
  }
  assert.match(logs, /Созвучие: порт/);
  db = new DatabaseSync(path.join(directory, 'choir.sqlite'), {readOnly: true});
  for (const table of ['accounts', 'choirs', 'sessions', 'song_dictionaries',
    'singing_dictionaries', 'support_messages', 'support_files', 'table_import_jobs']) {
    assert.equal(db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n, 0, table);
  }
  assert.equal((await fetch(origin + '/healthz')).status, 200);
  assert.equal((await fetch(origin + '/readyz')).status, 200);
  assert.equal((await fetch(origin + '/api/choirs')).status, 401);
  const response = await fetch(origin + '/auth/login', {
    method: 'POST', redirect: 'manual', headers: {Origin: origin},
    body: new URLSearchParams({email: 'fresh@example.test', password: 'Fresh-test-password', action: 'register'}),
  });
  assert.equal(response.status, 303);
  const headers = {Origin: origin, Cookie: response.headers.get('set-cookie').split(';')[0]};
  assert.deepEqual(await (await fetch(origin + '/api/choirs', {headers})).json(), {choirs: []});
  const created = await fetch(origin + '/api/choirs', {
    method: 'POST', headers: {...headers, 'Content-Type': 'application/json'},
    body: JSON.stringify({name: 'Example choir', collectiveType: 'choir', timezone: 'Europe/Berlin'}),
  });
  assert.equal(created.status, 201);
  const {id} = await created.json();
  const choir = await (await fetch(origin + '/api/choirs/' + id, {headers})).json();
  for (const key of ['members', 'events', 'schedules']) assert.deepEqual(choir.state[key], []);
  assert.deepEqual(choir.state.conductors || [], []);
  assert.deepEqual(choir.state.marks, {});
  assert.deepEqual(choir.songTitles, []);
  assert.deepEqual(choir.singingTitles, []);
  assert.equal(catalogTitles.length, 1834);
});
