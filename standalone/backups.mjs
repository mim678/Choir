import {DatabaseSync, backup} from 'node:sqlite';
import {mkdirSync, renameSync, readdirSync, unlinkSync, statSync} from 'node:fs';
import path from 'node:path';

export async function makeBackup(db, directory, now = Date.now()) {
  mkdirSync(directory, {recursive: true, mode: 0o700});
  const filename = `choir-${new Date(now).toISOString().replace(/[:.]/g, '-')}.sqlite`;
  const temporary = path.join(directory, filename + '.tmp');
  const destination = path.join(directory, filename);
  try {
    await backup(db, temporary);
    const copy = new DatabaseSync(temporary);
    try {
      // Produce one self-contained file, with no WAL/SHM sidecars needed on restore.
      copy.exec('PRAGMA journal_mode=DELETE');
      if (copy.prepare('PRAGMA quick_check').get().quick_check !== 'ok') throw Error('Invalid backup');
    } finally {copy.close();}
    renameSync(temporary, destination);
    // Delete only our own completed backups, only after a verified new copy exists.
    for (const name of readdirSync(directory)) {
      if (/^choir-\d{4}-\d{2}-\d{2}T[\dTZ-]+\.sqlite$/.test(name)
        && now - statSync(path.join(directory, name)).mtimeMs > 14 * 86400000) unlinkSync(path.join(directory, name));
    }
    return destination;
  } catch (error) {
    for (const suffix of ['', '-wal', '-shm']) {try {unlinkSync(temporary + suffix);} catch {}}
    throw error;
  }
}

export function startBackups({db, directory, now = Date.now}) {
  if (!directory) return {healthy: () => true, stop() {}};
  let lastSuccess = 0, busy = false;
  async function tick() {
    if (busy || now() - lastSuccess < 6 * 3600000) return;
    busy = true;
    try {await makeBackup(db, directory, now()); lastSuccess = now(); console.log('Verified SQLite backup completed');}
    catch {console.error('SQLite backup failed; retry in 5 minutes');}
    finally {busy = false;}
  }
  void tick(); const timer = setInterval(tick, 300000); timer.unref();
  return {healthy: () => lastSuccess > 0 && now() - lastSuccess < 7 * 3600000, stop: () => clearInterval(timer)};
}
