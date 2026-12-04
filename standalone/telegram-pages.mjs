import {tr,translated,uiLocale,getLanguage} from '../lib/i18n.mjs';
import {passwordMatches, randomToken} from './telegram-auth.mjs';
const escape = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const safeReturn = raw => raw && raw.startsWith('/') && !raw.startsWith('//') && !/[\\\r\n]/.test(raw) ? raw : '/';
const field = (name, value) => `<input type="hidden" name="${name}" value="${escape(value)}">`;
export const sessionToken = req => (req.headers.cookie || '').split(';').map(x => x.trim()).find(x => x.startsWith('choir_session='))?.slice(14) || '';
const browserToken = req => (req.headers.cookie || '').split(';').map(x => x.trim()).find(x => x.startsWith('choir_auth_flow='))?.slice(16) || '';
function page(title, body, status = 200, headers = {}) {
  return new Response(`<!doctype html><html lang="${getLanguage()}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(title)} — ${tr("Созвучие")}</title><link rel="stylesheet" href="/auth-motion.css"><style>body{font:16px system-ui;background:#f5f7f6;color:#18332f;margin:0}main{max-width:410px;margin:5vh auto;padding:24px;overflow-wrap:anywhere}h1{font:34px Georgia}p,small{line-height:1.6;color:#657873}label{display:block;margin:18px 0}input,button,.button{box-sizing:border-box;width:100%;padding:14px;font:inherit;border:1px solid #cbd8d1;border-radius:10px;margin-top:8px}input{background:white}button,.button{display:block;background:#174d46;color:white;cursor:pointer;text-align:center;text-decoration:none}small{display:block;margin:18px 0}.error{color:#a33}a{color:#174d46}.secondary{background:white;color:#174d46}.links a{display:block;margin:20px 0}.ok{padding:14px;background:#e3f0e9;border-radius:10px}</style></head><body><main><a href="/">${tr("Созвучие")}</a><h1>${escape(title)}</h1>${body}</main></body></html>`, {status, headers: {'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'same-origin',...headers}});
}
const passwordInput = () => tr("<label>Текущий пароль<input name=\"password\" type=\"password\" autocomplete=\"current-password\" minlength=\"10\" maxlength=\"200\" required></label>");
export function telegramRoutes({db, auth, enabled, username, current, createSession, secure}) {
  const ipOf = req => process.env.TRUST_PROXY === 'true' ? String(req.headers['x-real-ip'] || req.socket.remoteAddress) : req.socket.remoteAddress;
  function accountPage(account, error = '', token = '', status = 200) {
    const linked = auth.link(account.id);
    return page('Telegram', tr("<p>Аккаунт: {0}</p>{1}{2}<div class=\"links\"><a href=\"/\">Вернуться в кабинет</a></div>",[escape(account.email),error ? `<p class="error" role="alert">${escape(error)}</p>` : '',linked ? tr("<p class=\"ok\" role=\"status\">Telegram привязан{0}.</p><p>На экране входа можно получить код в Telegram или сбросить пароль.</p><form method=\"post\" action=\"/auth/telegram/unlink\">{1}<button class=\"secondary\">Отвязать Telegram</button></form>",[linked.username ? ': @' + escape(linked.username) : '',passwordInput()]) : token ? tr("<p>Откройте бота, нажмите «Запустить», затем «Подтвердить привязку». Ссылка действует 5 минут.</p><a class=\"button\" href=\"https://t.me/{0}?start=link_{1}\" target=\"_blank\" rel=\"noopener noreferrer\">Открыть бота в Telegram</a><a class=\"button secondary\" href=\"/auth/telegram\">Проверить привязку</a><small>Не пересылайте эту ссылку другим людям. Аккаунт и все коллективы сохранятся.</small>",[username,token]) : tr("<p>Привяжите Telegram, чтобы входить по одноразовому коду и восстанавливать пароль.</p><form method=\"post\" action=\"/auth/telegram/link\">{0}<button>Привязать Telegram</button></form><small>Один Telegram можно связать с одним аккаунтом. Подтверждение придёт в личный диалог с @{1}.</small>",[passwordInput(),username])]), status);
  }
  function requestPage(purpose, back, error = '', status = 200) {
    return page(purpose === 'reset' ? tr("Сброс пароля") : tr("Вход через Telegram"), tr("{0}<p>Код можно получить, если вы заранее привязали Telegram в настройках аккаунта.</p><form method=\"post\" action=\"/auth/telegram/code\">{1}{2}<label>Электронная почта<input name=\"email\" type=\"email\" autocomplete=\"username\" maxlength=\"200\" required></label><button>Получить код в Telegram</button></form><small>Если Telegram не привязан или доступ к нему потерян, восстановите доступ через администратора.</small><div class=\"links\"><a href=\"/auth/login?return_to={3}\">Войти по паролю</a></div>",[error ? `<p class="error" role="alert">${escape(error)}</p>` : '',field('purpose', purpose),field('return_to', back),encodeURIComponent(back)]), status);
  }
  function codePage(purpose, back, token, error = '', status = 200, headers = {}) {
    return page(purpose === 'reset' ? tr("Новый пароль") : tr("Введите код"), tr("<p>Если эта почта зарегистрирована и Telegram привязан, бот отправит код. Он действует 5 минут.</p>{0}<form method=\"post\" action=\"/auth/telegram/verify\">{1}{2}{3}<label>Код из Telegram<input name=\"code\" inputmode=\"numeric\" autocomplete=\"one-time-code\" pattern=\"[0-9]{6}\" minlength=\"6\" maxlength=\"6\" required autofocus></label>{4}<button>{5}</button></form><small>Проверьте личный диалог с @{6}. Если бот заблокирован, разблокируйте его. Новый код можно запросить через минуту; предыдущий перестанет действовать.</small><div class=\"links\"><a href=\"/auth/telegram/code?purpose={7}&return_to={8}\">Запросить новый код</a><a href=\"/auth/login?return_to={9}\">Войти по паролю</a></div>",[error ? `<p class="error" role="alert">${escape(error)}</p>` : '',field('purpose', purpose),field('return_to', back),field('challenge', token),purpose === 'reset' ? tr("<label>Новый пароль<input name=\"password\" type=\"password\" autocomplete=\"new-password\" minlength=\"10\" maxlength=\"200\" required></label>") : '',purpose === 'reset' ? tr("Сохранить пароль и войти") : tr("Войти"),username,purpose,encodeURIComponent(back),encodeURIComponent(back)]), status, headers);
  }
  return async (req, url, body) => {
    if (!url.pathname.startsWith('/auth/telegram')) return null;
    if (!enabled) return page('Telegram', tr("<p>Подключение Telegram временно недоступно. Войдите по паролю.</p><a href=\"/auth/login\">Войти по паролю</a>"), 503);
    if (!['GET','POST'].includes(req.method)) return new Response(null, {status:405});
    const form = new URLSearchParams(body.toString());
    const back = safeReturn(req.method === 'POST' ? form.get('return_to') : url.searchParams.get('return_to'));
    if (url.pathname === '/auth/telegram/code') {
      const purpose = (req.method === 'POST' ? form.get('purpose') : url.searchParams.get('purpose')) === 'reset' ? 'reset' : 'login';
      if (req.method === 'GET') return requestPage(purpose, back);
      const email = (form.get('email') || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) return requestPage(purpose, back, tr("Укажите электронную почту."), 400);
      const browser = randomToken(), token = auth.issueCode(email, purpose, browser, ipOf(req));
      if (!token) return requestPage(purpose, back, tr("Код уже запрошен или достигнут лимит. Подождите минуту; после нескольких запросов — 15 минут."), 429);
      return codePage(purpose, back, token, '', 200, {'Set-Cookie': `choir_auth_flow=${browser}; HttpOnly; SameSite=Strict; Path=/auth/telegram; Max-Age=600${secure ? '; Secure' : ''}`});
    }
    if (url.pathname === '/auth/telegram/verify') {
      if (req.method !== 'POST') return new Response(null, {status:405});
      const purpose = form.get('purpose'), token = form.get('challenge') || '';
      if (!['login','reset'].includes(purpose) || token.length > 100) return new Response(null, {status:400});
      const result = await auth.verifyCode({token, purpose, code: form.get('code') || '', browser: browserToken(req), password: form.get('password') || '', ip: ipOf(req)});
      if (result.error) return codePage(purpose, back, token, result.error, 400);
      return createSession(result.accountId, back);
    }
    if (!['/auth/telegram','/auth/telegram/link','/auth/telegram/unlink'].includes(url.pathname)) return new Response(null, {status:404});
    const identity = current(req);
    if (!identity) return new Response(null, {status:303,headers:{Location:'/auth/login?return_to=%2Fauth%2Ftelegram'}});
    const account = db.prepare('SELECT * FROM accounts WHERE id=?').get(identity.userId);
    if (url.pathname === '/auth/telegram' && req.method === 'GET') return accountPage(account);
    if (req.method !== 'POST' || url.pathname === '/auth/telegram') return new Response(null, {status:405});
    if (!auth.limit('link-ip|' + ipOf(req), 20, 600000) || !auth.limit('link-account|' + account.id, 10, 600000)) return accountPage(account, tr("Слишком много попыток. Подождите 10 минут."), '', 429);
    if (!await passwordMatches(form.get('password'), account.password)) return accountPage(account, tr("Текущий пароль не совпадает."), '', 400);
    if (current(req)?.userId !== account.id || db.prepare('SELECT password FROM accounts WHERE id=?').get(account.id)?.password !== account.password) return accountPage(account, tr("Войдите снова и повторите действие."), '', 401);
    if (url.pathname.endsWith('/unlink')) {auth.unlink(account.id); return accountPage(account);}
    try {return accountPage(account, '', auth.issueLink(account.id, sessionToken(req)));}
    catch (error) {return accountPage(account, error.message, '', 409);}
  };
}
