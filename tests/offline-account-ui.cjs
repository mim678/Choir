const assert = require('node:assert/strict');
const {chromium,webkit} = require('playwright');
const base = process.env.BASE_URL || 'http://127.0.0.1:18610';
assert.ok(['localhost','127.0.0.1'].includes(new URL(base).hostname),'Use a disposable server');
const engine = process.env.BROWSER === 'webkit' ? webkit : chromium;

(async () => {
  const browser=await engine.launch();
  try {
    const client=await browser.newContext({serviceWorkers:'block',locale:'ru'});
    await client.addInitScript(()=>Object.defineProperty(navigator,'onLine',{get:()=>true}));
    async function register() {
      const result=await client.request.post(base+'/auth/login',{
        form:{email:crypto.randomUUID()+'@example.test',password:'Disposable-Password',action:'register'},
        headers:{Origin:base},maxRedirects:0,
      });
      assert.equal(result.status(),303);
      const headers=result.headersArray().filter(h=>h.name.toLowerCase()==='set-cookie').map(h=>h.value);
      assert.equal(headers.length,2);
      assert.match(headers[0],/^choir_session=.*HttpOnly/);
      assert.match(headers[1],/^choir_offline_account=/);
      return (await (await client.request.get(base+'/api/me')).json()).id;
    }
    const userA=await register();
    const created=await client.request.post(base+'/api/choirs',{
      data:{name:'Только для А',collectiveType:'choir'},headers:{Origin:base},
    });
    assert.equal(created.status(),201);
    const page=await client.newPage();
    page.setDefaultTimeout(8000);
    await page.addLocatorHandler(page.locator('.pwa-install-close'),el=>el.click());
    await page.goto(base);
    await page.locator('.topbar').getByText('Только для А',{exact:true}).waitFor();
    await page.waitForFunction(async user=>{
      const db=await new Promise(resolve=>{const req=indexedDB.open('choir-offline');req.onsuccess=()=>resolve(req.result)});
      if(!db.objectStoreNames.contains('documents')){db.close();return false;}
      const keys=await new Promise(resolve=>{const req=db.transaction('documents').objectStore('documents').getAllKeys();req.onsuccess=()=>resolve(req.result)});
      db.close();return keys.some(key=>key[0]===user);
    },userA);
    assert.ok(!(await page.evaluate(()=>document.cookie)).includes('choir_session='));
    await page.close();

    // A session created before this release has no readable marker.
    await client.clearCookies({name:'choir_offline_account'});
    async function openWithApiDown() {
      const tab=await client.newPage();
      tab.setDefaultTimeout(8000);
      await tab.route('**/api/**',route=>route.abort('failed'));
      await tab.goto(base);
      return tab;
    }
    const legacy=await openWithApiDown();
    await legacy.locator('.topbar').getByText('Только для А',{exact:true}).waitFor();
    await legacy.close();

    const userB=await register();
    const switched=await openWithApiDown();
    await switched.getByRole('link',{name:'Войти / зарегистрироваться',exact:true}).waitFor();
    assert.equal(await switched.evaluate(()=>localStorage.getItem('choir:last-user')),null);
    assert.equal(await switched.locator('.workspace').count(),0);
    await switched.close();

    const cookie=(await client.cookies()).find(c=>c.name==='choir_offline_account');
    assert.equal(cookie.value,userB);
    const outsider=await browser.newContext();
    await outsider.addCookies([cookie]);
    assert.equal((await outsider.request.get(base+'/api/me')).status(),401);
    await outsider.close();

    // The logout marker closes offline fallback even if the UI never received the
    // response and the normal local cleanup did not run.
    const active=await client.newPage();
    await active.goto(base);
    await active.locator('.workspace').waitFor();
    assert.equal(await active.evaluate(()=>localStorage.getItem('choir:last-user')),userB);
    await active.close();
    const logout=await client.request.post(base+'/auth/logout',{headers:{Origin:base}});
    assert.equal(logout.status(),204);
    assert.equal((await client.cookies()).find(c=>c.name==='choir_offline_account').value,'signed-out');
    const ended=await openWithApiDown();
    await ended.getByRole('link',{name:'Войти / зарегистрироваться',exact:true}).waitFor();
    assert.equal(await ended.locator('.workspace').count(),0);
    console.log(engine.name()+': legacy user, interrupted account switch, interrupted logout and marker without session OK');
  } finally {
    await browser.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1});
