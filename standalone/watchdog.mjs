import http from 'node:http';
import https from 'node:https';
import tls from 'node:tls';
import {mkdirSync, readFileSync, writeFileSync, renameSync, existsSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {telegramApi} from './telegram-api.mjs';

export function recoveryDecision(container, state, now = Date.now()) {
  if (container.Config?.Labels?.['com.docker.compose.project'] !== 'choir-attendance'
    || container.Config?.Labels?.['com.docker.compose.service'] !== 'app') return 'identity-mismatch';
  if (container.State.Paused || container.State.Restarting) return 'wait';
  const failed = !container.State.Running || container.State.Health?.Status === 'unhealthy';
  state.failures = failed ? (state.failures || 0) + 1 : 0;
  if (!failed || state.failures < 2) return 'wait';
  state.attempts = (state.attempts || []).filter(t => t > now - 3600000);
  if (state.attempts.length >= 3 || now - (state.attempts.at(-1) || 0) < 300000) return 'cooldown';
  return container.State.Running ? 'restart' : 'start';
}

// TLS is always verified against the public hostname, including the local ingress probe.
export function probe(url, {host, proxy, marker, json = false, timeout = 10000} = {}) {
  return new Promise(resolve => {
    const target = new URL(url);
    let timer, request, tunnel, socket, finished = false;
    const done = value => {
      if (finished) return; finished = true;
      clearTimeout(timer); request?.destroy(); tunnel?.destroy(); socket?.destroy(); resolve(value);
    };
    const agent = new https.Agent({keepAlive: false});
    if (proxy) {
      const p = new URL(proxy);
      agent.createConnection = (_options, callback) => {
        tunnel = http.request({hostname: p.hostname, port: p.port || 80,
          method: 'CONNECT', path: target.hostname + ':443'});
        tunnel.on('error', () => {callback(Error('Proxy unavailable')); done(false);});
        tunnel.on('connect', (response, raw, head) => {
          socket = raw;
          if (finished || response.statusCode !== 200) {raw.destroy(); callback(Error('Proxy rejected')); done(false); return;}
          if (head.length) raw.unshift(head);
          socket = tls.connect({socket: raw, servername: target.hostname, rejectUnauthorized: true});
          socket.once('secureConnect', () => callback(null, socket));
          socket.on('error', () => done(false));
        });
        tunnel.end();
      };
    }
    timer = setTimeout(() => done(false), timeout);
    request = https.get(target, {agent, ...(host ? {hostname: host, servername: target.hostname} : {}),
      headers: {Host: target.host, 'Cache-Control': 'no-cache'}}, response => {
      let body = '';
      response.on('data', chunk => {body += chunk; if (body.length > 1000000) done(false);});
      response.on('error', () => done(false));
      response.on('end', () => {
        let valid = response.statusCode === 200;
        try {if (json) valid &&= JSON.parse(body).ok === true;} catch {valid = false;}
        if (marker) valid &&= body.includes(marker);
        const cert = response.socket?.getPeerCertificate();
        if (cert?.valid_to && Date.parse(cert.valid_to) - Date.now() < 7 * 86400000) valid = false;
        done(valid);
      });
    });
    request.on('error', () => done(false));
  });
}

async function jsonRequest(url, options = {}) {
  const r = await fetch(url, {...options, signal: AbortSignal.timeout(options.timeout || 8000)});
  if (!r.ok && !options.allowUnready) throw Error(`HTTP ${r.status}`);
  return r.status === 204 || r.status === 304 ? null : r.json();
}

export async function runWatchdog() {
  process.umask(0o077);
  const directory = process.env.WATCHDOG_STATE_DIR || '/monitor';
  mkdirSync(directory, {recursive: true, mode: 0o700});
  const file = directory + '/state.json';
  let state = {attempts: [], failures: 0, incidents: {}};
  try {state = {...state, ...JSON.parse(readFileSync(file, 'utf8'))};} catch {}
  const docker = (process.env.DOCKER_HOST || 'http://docker-socket-proxy:2375').replace(/^tcp:/, 'http:');
  const target = process.env.WATCHDOG_TARGET || 'choir-attendance-app-1';
  if (!/^choir-[a-z0-9-]+$/.test(target)) throw Error('Invalid watchdog target');
  const origin = process.env.APP_ORIGIN;
  if (!origin) throw Error('APP_ORIGIN is required for watchdog');
  const send = process.env.WATCHDOG_ALERT_CHAT_ID && process.env.TELEGRAM_BOT_TOKEN
    ? telegramApi(process.env.TELEGRAM_BOT_TOKEN, process.env.TELEGRAM_PROXY) : null;
  function save() {writeFileSync(file + '.tmp', JSON.stringify(state)); renameSync(file + '.tmp', file);}
  async function incident(key, ok) {
    const item = state.incidents[key] ||= {failures: 0, successes: 0, active: false, notified: false};
    item.failures = ok ? 0 : item.failures + 1;
    item.successes = ok ? item.successes + 1 : 0;
    if (!ok && item.failures >= 3 && !item.active) {
      item.active = true; item.since = Date.now(); item.notified = false;
      console.error(JSON.stringify({event: 'incident', check: key}));
    }
    if (ok && item.successes >= 2 && item.active) {
      item.active = false;
      console.log(JSON.stringify({event: 'recovered', check: key}));
      if (item.notified) item.recoveryPending = true;
    }
    if (!send || Date.now() < (item.nextSend || 0)) return;
    if ((item.active && !item.notified) || (!item.active && item.recoveryPending)) {
      try {
        await send('sendMessage', {chat_id: process.env.WATCHDOG_ALERT_CHAT_ID,
          text: `Созвучие: ${item.active ? 'сбой' : 'восстановлено'}\n${origin}\nПроверка: ${key}`});
        item.notified = item.active; item.recoveryPending = false; item.nextSend = 0;
      } catch {item.nextSend = Date.now() + 300000;}
    }
  }
  let lastTick = Date.now(), cycles = 0;
  // A stuck async cycle must terminate so Docker can restart this observer too.
  const guard = setInterval(() => {if (Date.now() - lastTick > 180000) process.exit(1);}, 10000);
  guard.unref();
  while (true) {
    try {
      state.paused = existsSync(directory + '/pause');
      if (!state.paused) {
        let container;
        try {
          container = await jsonRequest(`${docker}/containers/${target}/json`);
          await incident('Docker control', true);
          const action = recoveryDecision(container, state);
          await incident('Container identity', action !== 'identity-mismatch');
          if (action === 'start' || action === 'restart') {
            // Persist budget BEFORE the mutation: crashes cannot erase the rate limit.
            state.attempts.push(Date.now()); save();
            await jsonRequest(`${docker}/containers/${container.Id}/${action}?t=10`, {method: 'POST', timeout: 20000});
            state.failures = 0;
            console.log(JSON.stringify({event: 'auto-recovery', action, target}));
          }
        } catch {await incident('Docker control', false);}
        let status;
        try {status = await jsonRequest(`http://${target}:18610/readyz`, {allowUnready: true});} catch {}
        // Ready can be false during a Telegram outage; it NEVER triggers a restart.
        await incident('Application / Telegram / database / backup', status?.ok === true);
        if (cycles % 2 === 0) {
          const options = {host: 'nginx-proxy-manager'};
          const [health, page, login, external] = await Promise.all([
            probe(origin + '/healthz', {...options, json: true}),
            probe(origin + '/', {...options, marker: 'id="root"'}),
            probe(origin + '/auth/login', {...options, marker: 'Кабинет дирижёра'}),
            probe(origin + '/healthz', {proxy: process.env.TELEGRAM_PROXY, json: true, timeout: 12000}),
          ]);
          await incident('HTTPS ingress and certificate', health && page && login);
          await incident('Public HTTPS via external proxy', external);
          state.lastProbes = {at: Date.now(), health, page, login, external};
        }
        state.lastApplication = status || {ok: false};
      }
      state.checkedAt = Date.now(); save();
      writeFileSync(directory + '/heartbeat', String(Date.now()));
    } catch {console.error('Watchdog cycle failed');}
    lastTick = Date.now(); cycles++;
    await sleep(30000);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runWatchdog().catch(() => {console.error('Watchdog failed'); process.exit(1);});
}
