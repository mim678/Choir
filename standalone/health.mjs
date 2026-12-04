import {readFileSync, accessSync, constants} from 'node:fs';
import path from 'node:path';

// Memory belongs to this process: a previous process's persisted poll cannot prove health.
export function createProgress({now = Date.now, enabled = true} = {}) {
  let progress = now(), success = null, stopped = false;
  return {
    mark(ok = false) {progress = now(); if (ok) success = progress;},
    stop() {stopped = true;},
    status() {
      if (!enabled) return {live: true, ready: true, state: 'disabled'};
      const live = !stopped && now() - progress < 120000;
      const ready = live && success !== null && now() - success < 180000;
      return {live, ready, state: !live ? 'stalled' : ready ? 'ok' : 'waiting'};
    },
  };
}

export function createHealth({db, root, polling, notifications, telegramConfigured = true,
  backupStatus = () => true, now = Date.now}) {
  db.exec('CREATE TABLE IF NOT EXISTS health_probe(id INTEGER PRIMARY KEY CHECK(id=1), checked_at INTEGER NOT NULL)');
  let checked = -Infinity, storage = false, assets = false;
  return ({fresh = false} = {}) => {
    if (fresh || now() - checked >= 20000) {
      checked = now(); storage = false; assets = false;
      try {
        // Exercises the real DB, including writes and WAL, without touching user records.
        db.prepare('SELECT id FROM accounts LIMIT 1').get();
        db.prepare('SELECT id FROM choirs LIMIT 1').get();
        db.prepare('INSERT INTO health_probe VALUES(1,?) ON CONFLICT(id) DO UPDATE SET checked_at=excluded.checked_at').run(now());
        storage = true;
      } catch { /* return status only, never SQL/data/secrets */ }
      try {
        const html = readFileSync(path.join(root, 'index.html'), 'utf8');
        const files = [...html.matchAll(/(?:src|href)="(\/assets\/[^"?#]+)[^\"]*"/g)].map(m => m[1]);
        if (!files.some(f => f.endsWith('.js'))) throw Error('Missing JS bundle');
        for (const file of files) {
          const target = path.resolve(root, '.' + file);
          if (!target.startsWith(root + path.sep)) throw Error('Invalid asset');
          accessSync(target, constants.R_OK);
        }
        assets = true;
      } catch { /* status only */ }
    }
    const poll = polling.status(), worker = notifications.status();
    let outbox = true;
    try {
      const table = db.prepare("SELECT 1 FROM sqlite_master WHERE name='registration_notifications'").get();
      if (table) outbox = !db.prepare(`SELECT 1 FROM registration_notifications
        WHERE sent_at IS NULL AND julianday(registered_at)<julianday(?)-10.0/1440 LIMIT 1`).get(new Date(now()).toISOString());
    } catch {outbox = false;}
    const live = storage && assets && telegramConfigured && poll.live && worker.live;
    return {ok: live && poll.ready && worker.ready && outbox && backupStatus(), live,
      checks: {database: storage, assets, telegram: telegramConfigured && poll.ready,
        polling: poll.state, notifications: worker.state, outbox, backup: backupStatus()}};
  };
}
