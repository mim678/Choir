import http from 'node:http';
import https from 'node:https';
import tls from 'node:tls';
import {randomBytes} from 'node:crypto';

// The proxy only tunnels TLS; bot credentials never appear in proxy URLs or logs.
export function telegramApi(token, proxyUrl = '') {
  const agent = new https.Agent({keepAlive: false});
  if (proxyUrl) {
    const proxy = new URL(proxyUrl);
    if (proxy.protocol !== 'http:') throw new Error('Telegram proxy must use HTTP CONNECT');
    agent.createConnection = (options, callback) => {
      const connect = http.request({hostname: proxy.hostname, port: proxy.port || 80,
        method: 'CONNECT', path: 'api.telegram.org:443', timeout: 10000});
      let finished = false;
      const done = (error, socket) => {if (!finished) {finished = true; callback(error, socket);}};
      connect.on('timeout', () => connect.destroy(new Error('Telegram proxy timeout')));
      connect.on('error', () => done(new Error('Telegram proxy unavailable')));
      connect.on('connect', (response, socket, head) => {
        if (response.statusCode !== 200) {socket.destroy(); done(new Error('Telegram proxy rejected connection')); return;}
        if (head.length) socket.unshift(head);
        const secure = tls.connect({socket, servername: 'api.telegram.org', rejectUnauthorized: true});
        secure.setTimeout(10000, () => secure.destroy(new Error('Telegram TLS timeout')));
        secure.once('secureConnect', () => {secure.setTimeout(0); done(null, secure);});
        secure.on('error', () => done(new Error('Telegram TLS unavailable')));
      });
      connect.end();
    };
  }
  const call = (method, data = {}, file = null) => new Promise((resolve, reject) => {
    let body = JSON.stringify(data), contentType = 'application/json';
    if (file) {
      const boundary = 'choir-' + randomBytes(20).toString('hex');
      const parts = Object.entries(data).map(([key,value]) => Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${typeof value === 'object' ? JSON.stringify(value) : value}\r\n`));
      const filename = String(file.name).replace(/["\\\r\n]/g, '_');
      parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${file.field}"; filename="${filename}"\r\nContent-Type: application/octet-stream\r\n\r\n`), Buffer.from(file.bytes), Buffer.from(`\r\n--${boundary}--\r\n`));
      body = Buffer.concat(parts); contentType = `multipart/form-data; boundary=${boundary}`;
    }
    const request = https.request({hostname: 'api.telegram.org', path: `/bot${token}/${method}`,
      method: 'POST', agent, headers: {'Content-Type': contentType, 'Content-Length': Buffer.byteLength(body)}}, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('error', () => reject(new Error('Telegram response interrupted')));
      response.on('end', () => {
        try {
          const result = JSON.parse(Buffer.concat(chunks).toString());
          if (!result.ok) {const error = new Error(`Telegram ${method} failed (${response.statusCode})`); error.apiCode = result.error_code; error.retryAfter = result.parameters?.retry_after; reject(error); return;}
          resolve(result.result);
        } catch {reject(new Error(`Telegram ${method} failed (${response.statusCode})`));}
      });
    });
    const timeout = file ? 90000 : method === 'getUpdates' ? (Math.min(Number(data.timeout) || 25, 30) + 15) * 1000 : method === 'setWebhook' ? 45000 : 15000;
    const timer = setTimeout(() => request.destroy(new Error('Telegram request timeout')), timeout);
    request.on('close', () => clearTimeout(timer));
    request.on('error', error => reject(Object.assign(new Error(`Telegram ${method} unavailable`),{transportCode:String(error.code||''),transportStage:/^Telegram (proxy|TLS|request)/.test(error.message)?error.message:'socket',timedOut:error.message==='Telegram request timeout'})));
    request.end(body);
  });
  call.download = (filePath, maxBytes = 20 * 1024 * 1024) => new Promise((resolve,reject) => {
    if (!/^[a-zA-Z0-9_./-]+$/.test(filePath) || filePath.includes('..')) {reject(new Error('Invalid Telegram file path')); return;}
    const request = https.get({hostname:'api.telegram.org',path:`/file/bot${token}/${filePath}`,agent},response => {
      if (response.statusCode !== 200) {response.resume(); reject(Object.assign(new Error('Telegram file unavailable'),{apiCode:response.statusCode})); return;}
      let size=0; const chunks=[];
      response.on('data',chunk => {size+=chunk.length;if(size>maxBytes){request.destroy();reject(Object.assign(new Error('Telegram file too large'),{permanent:true}));}else chunks.push(chunk);});
      response.on('error',()=>reject(new Error('Telegram file interrupted')));
      response.on('end',()=>{if(size<=maxBytes)resolve(Buffer.concat(chunks));});
    });
    const timer=setTimeout(()=>request.destroy(new Error('Telegram file timeout')),90000);
    request.on('close',()=>clearTimeout(timer));
    request.on('error',error=>reject(Object.assign(new Error('Telegram file unavailable'),{transportStage:/^Telegram (proxy|TLS|file)/.test(error.message)?error.message:'socket',transportCode:String(error.code||'')})));
  });
  return call;
}
