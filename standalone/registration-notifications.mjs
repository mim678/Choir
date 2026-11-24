export function registrationNotice({account_id, login, registered_at}, origin) {
  const date = new Date(registered_at).toLocaleString('ru-RU', {timeZone: 'UTC'});
  return `Новый пользователь — Созвучие\n\nСайт: ${origin}\nЛогин (email): ${login}\nID аккаунта: ${account_id}\nДата регистрации: ${date} UTC`;
}

// The single app process owns delivery. Queue writes share the account transaction.
export function createRegistrationNotifications({db, chatId, origin, send, now = Date.now, progress = () => {}}) {
  if (!/^[1-9]\d*$/.test(String(chatId))) throw new Error('Invalid registration admin chat ID');
  db.exec(`CREATE TABLE IF NOT EXISTS registration_notifications (
    account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
    chat_id TEXT NOT NULL, login TEXT NOT NULL, registered_at TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0, next_attempt_at INTEGER NOT NULL DEFAULT 0,
    sent_at INTEGER, telegram_message_id INTEGER, last_error TEXT);
    CREATE INDEX IF NOT EXISTS registration_notifications_pending
    ON registration_notifications(next_attempt_at) WHERE sent_at IS NULL;`);
  let busy = false;
  function enqueue({id, email, createdAt}) {
    db.prepare(`INSERT INTO registration_notifications(account_id,chat_id,login,registered_at,next_attempt_at)
      VALUES(?,?,?,?,coalesce((SELECT max(next_attempt_at) FROM registration_notifications
        WHERE sent_at IS NULL AND last_error='Telegram API 429'),0))`).run(id, String(chatId), email, createdAt);
  }
  async function flush() {
    if (busy || !send) return;
    busy = true;
    progress();
    try {
      const pending = db.prepare(`SELECT * FROM registration_notifications
        WHERE sent_at IS NULL AND next_attempt_at<=? ORDER BY next_attempt_at,registered_at LIMIT 20`).all(now());
      for (const row of pending) {
        progress();
        try {
          const message = await send('sendMessage', {chat_id: row.chat_id,
            text: registrationNotice(row, origin), link_preview_options: {is_disabled: true}});
          if (!Number.isSafeInteger(message?.message_id)) throw new Error('Missing Telegram message ID');
          db.prepare(`UPDATE registration_notifications SET sent_at=?,telegram_message_id=?,
            attempts=attempts+1,last_error=NULL WHERE account_id=?`).run(now(), message.message_id, row.account_id);
        } catch (error) {
          const retryAfter = Number(error.retryAfter);
          const delay = Math.max(30000 * 2 ** Math.min(row.attempts, 7),
            Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 0);
          // Never persist raw transport errors: they might contain tokens or user data.
          const code = Number.isInteger(error.apiCode) ? `Telegram API ${error.apiCode}` : 'Telegram delivery unavailable';
          db.prepare(`UPDATE registration_notifications SET attempts=attempts+1,
            next_attempt_at=?,last_error=? WHERE account_id=?`).run(now() + delay, code, row.account_id);
          if (error.apiCode === 429) {
            db.prepare(`UPDATE registration_notifications SET next_attempt_at=max(next_attempt_at,?)
              WHERE sent_at IS NULL`).run(now() + delay);
            break;
          }
        }
      }
      progress(true);
    } finally {busy = false;}
  }
  function kick() {void flush().catch(() => console.error('Registration notification worker failed'));}
  function start() {
    kick();
    const timer = setInterval(kick, 5000);
    timer.unref();
    return () => clearInterval(timer);
  }
  return {enqueue, flush, kick, start};
}
