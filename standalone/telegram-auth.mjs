import {tr,tr as translate} from '../lib/i18n.mjs';
import {createHash, createHmac, randomBytes, randomInt, timingSafeEqual, scrypt} from 'node:crypto';
import {promisify} from 'node:util';
const derive = promisify(scrypt);
export const digest = value => createHash('sha256').update(String(value)).digest('hex');
export const randomToken = () => randomBytes(32).toString('base64url');
const same = (a, b) => typeof a === 'string' && typeof b === 'string' && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
export async function passwordMatches(password, stored) {
  if (typeof password !== 'string' || password.length < 10 || password.length > 200) return false;
  const [salt, expected] = (stored || ('0'.repeat(32) + ':' + '0'.repeat(128))).split(':');
  return same((await derive(password, salt, 64)).toString('hex'), expected) && !!stored;
}
export function createTelegramAuth({db, secret, send, origin = 'http://localhost:18610', now = Date.now}) {
  const languageFor=id=>db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='account_preferences'").get()?db.prepare('SELECT language FROM account_preferences WHERE account_id=?').get(id)?.language||'ru':'ru';
  db.exec(`CREATE TABLE IF NOT EXISTS telegram_links (
    account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
    telegram_id TEXT NOT NULL UNIQUE, chat_id TEXT NOT NULL, username TEXT NOT NULL, created_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS auth_challenges (
    id TEXT PRIMARY KEY, account_id TEXT REFERENCES accounts(id) ON DELETE CASCADE,
    purpose TEXT NOT NULL, proof TEXT NOT NULL, binding TEXT NOT NULL, expires INTEGER NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0, used INTEGER NOT NULL DEFAULT 0,
    telegram_id TEXT, chat_id TEXT, username TEXT);
  CREATE INDEX IF NOT EXISTS auth_challenge_account ON auth_challenges(account_id,purpose);
  CREATE TABLE IF NOT EXISTS auth_limits (key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS telegram_updates (id INTEGER PRIMARY KEY, expires INTEGER NOT NULL);`);
  const mac = value => createHmac('sha256', secret).update(value).digest('hex');
  const transaction = fn => {db.exec('BEGIN IMMEDIATE'); try {const result = fn(); db.exec('COMMIT'); return result;} catch (e) {db.exec('ROLLBACK'); throw e;}};
  function clean() {
    db.prepare('DELETE FROM auth_challenges WHERE expires<?').run(now() - 86400000);
    db.prepare('DELETE FROM auth_limits WHERE expires<?').run(now());
    db.prepare('DELETE FROM telegram_updates WHERE expires<?').run(now());
  }
  function limit(key, max, windowMs) {
    const id = mac('rate|' + key), row = db.prepare('SELECT * FROM auth_limits WHERE key=?').get(id);
    if (!row || row.expires <= now()) {db.prepare('INSERT OR REPLACE INTO auth_limits VALUES(?,1,?)').run(id, now() + windowMs); return true;}
    if (row.count >= max) return false;
    db.prepare('UPDATE auth_limits SET count=count+1 WHERE key=?').run(id); return true;
  }
  const link = accountId => db.prepare('SELECT * FROM telegram_links WHERE account_id=?').get(accountId);
  const pending = token => db.prepare('SELECT * FROM auth_challenges WHERE id=? AND used=0 AND expires>?').get(digest(token), now());
  function invalidate(accountId) {db.prepare('UPDATE auth_challenges SET used=1 WHERE account_id=?').run(accountId);}
  function issueLink(accountId, sessionToken) {
    clean();
    if (link(accountId)) throw new Error(tr("Telegram уже привязан. Сначала отвяжите его."));
    const token = randomToken();
    db.prepare("UPDATE auth_challenges SET used=1 WHERE account_id=? AND purpose='link'").run(accountId);
    db.prepare('INSERT INTO auth_challenges(id,account_id,purpose,proof,binding,expires) VALUES(?,?,?,?,?,?)')
      .run(digest(token), accountId, 'link', '', digest(sessionToken), now() + 300000);
    return token;
  }
  function startLink(token, sender) {
    return transaction(() => {
      const row = pending(token);
      if (!row || row.purpose !== 'link' || !db.prepare('SELECT 1 FROM sessions WHERE token=? AND user_id=? AND expires>?').get(row.binding, row.account_id, now())) return null;
      if (row.telegram_id && row.telegram_id !== sender.id) return null;
      if (db.prepare('SELECT 1 FROM telegram_links WHERE telegram_id=? OR account_id=?').get(sender.id, row.account_id)) return null;
      db.prepare('UPDATE auth_challenges SET telegram_id=?,chat_id=?,username=? WHERE id=?').run(sender.id, sender.chat, sender.username, row.id);
      return db.prepare('SELECT email FROM accounts WHERE id=?').get(row.account_id)?.email;
    });
  }
  function confirmLink(token, sender) {
    return transaction(() => {
      const row = pending(token);
      if (!row || row.purpose !== 'link' || row.telegram_id !== sender.id || row.chat_id !== sender.chat) return false;
      if (!db.prepare('SELECT 1 FROM sessions WHERE token=? AND user_id=? AND expires>?').get(row.binding, row.account_id, now())) return false;
      if (db.prepare('SELECT 1 FROM telegram_links WHERE telegram_id=? OR account_id=?').get(sender.id, row.account_id)) return false;
      db.prepare('INSERT INTO telegram_links VALUES(?,?,?,?,?)').run(row.account_id, sender.id, sender.chat, sender.username, now());
      invalidate(row.account_id); return true;
    });
  }
  function unlink(accountId) {
    transaction(() => {db.prepare('DELETE FROM telegram_links WHERE account_id=?').run(accountId); invalidate(accountId);});
  }
  function issueCode(email, purpose, browser, ip) {
    if (!['login','reset'].includes(purpose)) throw new Error('Invalid purpose');
    clean();
    // The same limits and response apply to absent, unlinked, and linked accounts.
    if (!limit('request-ip|' + ip, 20, 900000) || !limit('request-email|' + email, 5, 900000) || !limit('cooldown|' + email, 1, 60000)) return null;
    const account = db.prepare('SELECT id FROM accounts WHERE email=?').get(email), channel = account && link(account.id);
    const tr=(source,params=[])=>translate(source,params,account?languageFor(account.id):'ru');
    const token = randomToken(), code = String(randomInt(0, 1000000)).padStart(6, '0'), id = digest(token);
    if (account) db.prepare("UPDATE auth_challenges SET used=1 WHERE account_id=? AND purpose IN ('login','reset')").run(account.id);
    db.prepare('INSERT INTO auth_challenges(id,account_id,purpose,proof,binding,expires,telegram_id) VALUES(?,?,?,?,?,?,?)')
      .run(id, channel ? account.id : null, purpose, mac(id + '|' + code), digest(browser), now() + 300000, channel?.telegram_id || null);
    if (channel) {
      // Dispatch after a uniform HTTP response; account existence is not exposed via delivery latency.
      setImmediate(() => {
        Promise.resolve().then(() => send('sendMessage', {chat_id: channel.chat_id,
          text: tr("Созвучие: код {0} — {1}\nДействует 5 минут. Введите его только на {2}. Никому не сообщайте код. Если вы не запрашивали его, проигнорируйте сообщение.",[purpose === 'reset' ? tr("сброса пароля") : tr("входа"),code,new URL(origin).host]), protect_content: true}))
          .catch(() => {db.prepare('UPDATE auth_challenges SET used=1 WHERE id=?').run(id); console.error('Telegram code delivery failed');});
      });
    }
    return token;
  }
  async function verifyCode({token, code, purpose, browser, password = '', ip}) {
    if (!limit('verify-ip|' + ip, 50, 600000)) return {error: tr("Слишком много попыток. Подождите 10 минут.")};
    const invalid = {error: tr("Код неверен, истёк или уже использован. Запросите новый код.")};
    let row = pending(token);
    if (!row || row.purpose !== purpose || row.binding !== digest(browser) || row.attempts >= 5) return invalid;
    if (!/^\d{6}$/.test(code) || !same(row.proof, mac(row.id + '|' + code)) || !row.account_id) {
      db.prepare('UPDATE auth_challenges SET attempts=attempts+1 WHERE id=?').run(row.id); return invalid;
    }
    let encoded;
    if (purpose === 'reset') {
      if (password.length < 10 || password.length > 200) return {error: tr("Новый пароль должен содержать от 10 до 200 символов.")};
      const salt = randomBytes(16).toString('hex'); encoded = salt + ':' + (await derive(password, salt, 64)).toString('hex');
    }
    return transaction(() => {
      // Recheck after asynchronous password hashing; concurrent verification/reset/unlink cannot reuse the code.
      row = pending(token);
      if (!row || row.attempts >= 5 || link(row.account_id)?.telegram_id !== row.telegram_id) return invalid;
      db.prepare('UPDATE auth_challenges SET used=1 WHERE id=?').run(row.id);
      if (purpose === 'reset') {
        db.prepare('UPDATE accounts SET password=? WHERE id=?').run(encoded, row.account_id);
        db.prepare('DELETE FROM sessions WHERE user_id=?').run(row.account_id);
        invalidate(row.account_id);
      }
      return {accountId: row.account_id};
    });
  }
  const inflight = new Map();
  async function processUpdate(update) {
    if (!Number.isSafeInteger(update?.update_id)) return;
    if (inflight.has(update.update_id)) return inflight.get(update.update_id);
    const work = (async () => {
      if (db.prepare('SELECT 1 FROM telegram_updates WHERE id=?').get(update.update_id)) return;
      const callback = update.callback_query, message = callback?.message || update.message, from = callback?.from || message?.from;
      if (message?.chat?.type === 'private' && Number.isSafeInteger(from?.id) && from.id > 0 && from.id === message.chat.id && !from.is_bot) {
        const sender = {id: String(from.id), chat: String(message.chat.id), username: String(from.username || '').slice(0, 64)};
        const token=String(callback?.data||message?.text||'').match(/link_([A-Za-z0-9_-]{43})$/)?.[1];
        const accountId=db.prepare('SELECT account_id FROM telegram_links WHERE telegram_id=?').get(sender.id)?.account_id||(token?pending(token)?.account_id:null);
        const language=accountId?languageFor(accountId):String(from.language_code||'').startsWith('en')?'en':'ru';
        const tr=(source,params=[])=>translate(source,params,language);
        if (callback && /^link_[A-Za-z0-9_-]{43}$/.test(callback.data || '')) {
          const success = confirmLink(callback.data.slice(5), sender);
          const linked = !!db.prepare('SELECT 1 FROM telegram_links WHERE telegram_id=?').get(sender.id);
          await send('answerCallbackQuery', {callback_query_id: callback.id, text: success || linked ? tr("Telegram привязан") : tr("Ссылка истекла. Создайте новую на сайте.")});
          await send('sendMessage', {chat_id: sender.chat, text: success || linked ? tr("Telegram привязан к «Созвучию». Теперь на сайте можно получать коды входа и сброса пароля. Вернитесь в кабинет и обновите страницу.") : tr("Не удалось подтвердить привязку. Создайте новую ссылку в своём кабинете."), reply_markup: {inline_keyboard: [[{text: tr("Открыть Созвучие"), url: new URL('/auth/telegram',origin).href}]]}});
        } else if (message?.text?.match(/^\/start(?:@\w+)? link_([A-Za-z0-9_-]{43})$/)) {
          const token = message.text.match(/link_([A-Za-z0-9_-]{43})$/)[1], email = startLink(token, sender);
          await send('sendMessage', {chat_id: sender.chat, text: email ? tr("Привязать Telegram к аккаунту {0} в «Созвучии»?\nПодтверждайте только свой аккаунт, если вы сами начали привязку на сайте.",[email]) : tr("Ссылка недействительна, уже использована или Telegram привязан к другому аккаунту. Создайте новую ссылку в своём кабинете."),
            ...(email ? {reply_markup: {inline_keyboard: [[{text: tr("Подтвердить привязку"), callback_data: 'link_' + token}]]}} : {})});
        } else if (!callback) {
          await send('sendMessage', {chat_id: sender.chat, text: tr("Созвучие — помощник для входа в кабинет дирижёра.\nДля привязки войдите на сайт по почте и паролю, откройте «Настройки → Telegram» и нажмите «Привязать Telegram». После подтверждения здесь будут приходить одноразовые коды входа и сброса пароля."), reply_markup: {inline_keyboard: [[{text: tr("Открыть Созвучие"), url: new URL('/',origin).href}]]}});
        }
      }
      db.prepare('INSERT OR IGNORE INTO telegram_updates VALUES(?,?)').run(update.update_id, now() + 86400000);
    })();
    inflight.set(update.update_id, work);
    try {await work;} catch (error) {
      // A blocked chat or expired callback must not hold up every later update.
      if ([400,403].includes(error.apiCode)) db.prepare('INSERT OR IGNORE INTO telegram_updates VALUES(?,?)').run(update.update_id, now() + 86400000);
      else throw error;
    } finally {inflight.delete(update.update_id);}
  }
  return {limit, link, issueLink, startLink, confirmLink, unlink, issueCode, verifyCode, processUpdate};
}
