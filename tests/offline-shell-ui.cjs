const assert = require('node:assert/strict');
const {readFile} = require('node:fs/promises');
const http = require('node:http');
const {resolve, join, extname} = require('node:path');
const {chromium, webkit} = require('playwright');

// All requests use this in-process fixture. No account, external origin or live server.
const root = resolve(process.env.CLIENT_DIR || 'dist-local/client');
const cloud = process.env.CLOUD === '1';
const mime = {'.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.webmanifest':'application/manifest+json', '.png':'image/png', '.svg':'image/svg+xml'};
let version = 'original', unavailable = false;
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (unavailable) return req.socket.destroy();
  res.setHeader('Cache-Control', 'no-store');
  if (url.pathname === '/api/me') {
    res.writeHead(401, {'Content-Type':'application/json'}); return res.end('{"error":"Login"}');
  }
  if (url.pathname.startsWith('/api/')) {res.writeHead(403); return res.end();}
  const file = url.pathname === '/' ? (cloud ? 'offline-client/index.html' : 'index.html') : url.pathname.slice(1);
  try {
    let bytes = await readFile(join(root, file));
    if (file === 'sw.js' && version !== 'original') {
      bytes = bytes.toString().replace(/("version":")([0-9a-f]+)(")/, '$1' + version + '$3');
    }
    if (file === 'help/de/archive-v1.png' && version === 'broken') bytes = Buffer.from('Corrupt image');
    res.writeHead(200, {'Content-Type':mime[extname(file)] || 'application/octet-stream'}); res.end(bytes);
  } catch {res.writeHead(404); res.end();}
});

async function ready(page) {
  return page.evaluate(async () => {
    const reg = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((_, reject) => setTimeout(() => reject(Error('Worker did not activate')), 20000))
    ]);
    const channel = new MessageChannel();
    return new Promise(resolve => {
      const timeout = setTimeout(() => resolve(false), 5000);
      channel.port1.onmessage = ({data}) => {clearTimeout(timeout); resolve(data);};
      reg.active.postMessage({type:'CHOIR_OFFLINE_READY'}, [channel.port2]);
    });
  });
}

async function update(page) {
  return page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Update did not settle')), 15000);
      reg.addEventListener('updatefound', () => {
        const worker = reg.installing;
        worker.addEventListener('statechange', () => {
          if (worker.state === 'installed' || worker.state === 'redundant') {
            clearTimeout(timer); resolve(worker.state);
          }
        });
      }, {once:true});
      reg.update().catch(reject);
    });
  });
}

(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const engine = process.env.BROWSER === 'webkit' ? webkit : chromium;
  let browser;
  try {
    browser = await engine.launch({args:engine === chromium ? ['--no-sandbox'] : []});
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(base);
    assert.equal(await ready(page), true);
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    assert.equal(await page.evaluate(async () => (await fetch('/api/me')).status), 401);
    unavailable = true;
    await page.reload();
    await page.getByRole('link', {name:/Войти|Sign in/}).waitFor();
    assert.equal(await page.evaluate(() => window.CHOIR_LOCAL), !cloud);
    assert.equal(await page.evaluate(async () => {
      const rootCache = (await caches.keys()).find(key => key.startsWith('choir-shell-'));
      const cache = await caches.open(rootCache);
      const urls = (await cache.keys()).map(r => new URL(r.url).pathname);
      if (urls.some(url => url === '/' || url.startsWith('/api/') || url.startsWith('/auth/'))) return false;
      for (const prefix of ['archive-pdf-', 'statistics-charts-']) {
        const path = urls.find(name => name.includes('/' + prefix));
        await import(path);
      }
      const font = await fetch('/fonts/ArchiveSans-Bold.ttf');
      const image = new Image(); image.src = '/help/de/archive-v1.png'; await image.decode();
      return (await font.arrayBuffer()).byteLength > 10000 && image.width > 0;
    }), true);
    for (const path of ['/?share=example', '/?invite=example', '/auth/login', '/api/anything.png']) {
      const tab = await context.newPage();
      const protectedResponse = await tab.goto(base + path).catch(() => null);
      assert.ok(!protectedResponse || !protectedResponse.ok(), 'Network required for ' + path);
      await tab.close();
    }
    const lostPath = '/help/de/archive-v1.png';
    await page.evaluate(async path => {
      const cache = await caches.open((await caches.keys()).find(key => key.startsWith('choir-shell-')));
      await cache.delete(path);
    }, lostPath);
    assert.equal(await ready(page), false);
    unavailable = false;
    assert.equal(await ready(page), true);
    version = 'broken';
    assert.equal(await update(page), 'redundant');
    assert.equal(await ready(page), true);
    version = 'next';
    assert.equal(await update(page), 'installed');
    assert.equal(await page.evaluate(async () => !!(await navigator.serviceWorker.ready).waiting), true);
    await page.close();
    const fresh = await context.newPage();
    await fresh.goto(base);
    await fresh.waitForFunction(async () => (await caches.keys()).join() === 'choir-shell-next');
    assert.equal(await ready(fresh), true);
    console.log('PASS', engine.name(), 'offline cold launch, lazy reports, fonts, help, private URL isolation, failed and successful upgrades');
  } finally {
    if (browser) await browser.close();
    server.closeAllConnections();
    server.close();
  }
})().catch(err => {console.error(err); process.exitCode = 1;});
