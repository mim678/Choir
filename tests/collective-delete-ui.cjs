const assert = require('node:assert/strict');
const {chromium, webkit} = require('playwright');

// This test registers an account and deletes groups. Run on a disposable server.
const base = process.env.BASE_URL || 'http://127.0.0.1:18610';
assert.ok(['127.0.0.1', 'localhost'].includes(new URL(base).hostname));
const engine = process.env.BROWSER === 'webkit' ? webkit : chromium;

async function check(browser, language, width) {
  const {tr} = await import('../lib/i18n.mjs');
  const label = (source, ...params) => tr(source, params, language);
  const context = await browser.newContext({locale:language, viewport:{width, height:800}, serviceWorkers:'block'});
  try {
    await context.addInitScript(() => Object.defineProperty(navigator, 'onLine', {get:() => true}));
    const auth = await context.request.post(base+'/auth/login', {
      headers:{Origin:base}, maxRedirects:0,
      form:{action:'register', language, email:crypto.randomUUID()+'@example.test', password:'disposable-password'},
    });
    assert.equal(auth.status(), 303);
    await context.addCookies((await context.cookies()).map(cookie => ({...cookie, expires:-1})));
    const post = async (path, data, status=200) => {
      const result = await context.request.post(base+'/api/'+path, {data, headers:{Origin:base}});
      assert.equal(result.status(), status, path);
      return result.json();
    };
    const get = path => context.request.get(base+'/api/'+path);
    const read = async id => (await get('choirs/'+id)).json();
    const command = async (id, type, payload) => post('choirs/'+id+'/command', {
      id:crypto.randomUUID(), revision:(await read(id)).revision, type, payload,
    });
    const targetName = 'Группа «А»', otherName = 'Группа «Б»';
    const target = (await post('choirs', {name:targetName, collectiveType:'choir'}, 201)).id;
    const other = (await post('choirs', {name:otherName, collectiveType:'children'}, 201)).id;
    await command(target, 'member', {name:'Аня', from:'2025-01-01'});
    await command(target, 'share', {enabled:true});
    await command(other, 'member', {name:'Вера', from:'2025-01-01'});
    const savedOther = await read(other);
    const publicPath = 'public/'+(await read(target)).state.share.token;
    assert.equal((await get(publicPath)).status(), 200);

    const page = await context.newPage();
    page.setDefaultTimeout(7500);
    const errors = [], deletes = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('request', r => {if(r.method()==='DELETE') deletes.push(new URL(r.url()).pathname);});
    await page.addLocatorHandler(page.locator('.pwa-install-close'), el => el.click());
    const button = (parent, text) => parent.getByRole('button', {name:label(text), exact:true});
    const navSettings = async () => {
      const menu = page.locator('.mobile-menu');
      if(await menu.isVisible() && await menu.getAttribute('aria-expanded') === 'false') await menu.click();
      await button(page.locator('.sidebar'), 'Настройки').click();
    };
    await page.goto(base);
    await page.locator('.topbar').waitFor();
    await navSettings();

    const dialog = page.locator('dialog.collective-delete-dialog');
    const confirmLabels = ['Да, продолжить', 'Да, подтверждаю', 'Удалить навсегда'];
    const begin = () => button(page, 'Удалить коллектив').click();
    const step = async (number, name) => {
      await dialog.getByText(label('Подтверждение {0} из 3', number), {exact:true}).waitFor();
      assert.ok((await dialog.innerText()).includes(name));
      return button(dialog, confirmLabels[number-1]);
    };

    for(let cancelAt=1; cancelAt<=3; cancelAt++){
      await begin();
      for(let n=1; n<=cancelAt; n++){
        const confirm = await step(n, targetName);
        if(n < cancelAt) await confirm.click();
        else await button(dialog, 'Отмена').click();
      }
      await dialog.waitFor({state:'hidden'});
      assert.deepEqual(deletes, []);
      assert.equal((await read(target)).state.members[0].name, 'Аня');
    }
    const finish = async (id, name, beforeFinal) => {
      await begin();
      for(let n=1; n<3; n++) await (await step(n, name)).click();
      const last = await step(3, name);
      if(beforeFinal) await beforeFinal();
      const response = page.waitForResponse(r => r.request().method()==='DELETE' && new URL(r.url()).pathname==='/api/choirs/'+id);
      await last.click();
      const status = (await response).status();
      await dialog.waitFor({state:'hidden'});
      return status;
    };
    assert.equal(await finish(target, targetName, () => command(target,'member',{name:'Ира',from:'2025-01-01'})), 409);
    assert.equal((await read(target)).state.members.length, 2);
    const otherTab = await context.newPage();
    await otherTab.goto(base);
    const currentGroup = name => document.querySelector('.topbar>span')?.textContent === name;
    await otherTab.waitForFunction(currentGroup, targetName);
    const owner = (await (await get('me')).json()).id;
    const cachedDocument = ([user,id,evict])=>new Promise((resolve,reject)=>{
      const req=indexedDB.open('choir-offline');
      req.onsuccess=()=>{
        const db=req.result,tx=db.transaction('documents',evict?'readwrite':'readonly');
        const store=tx.objectStore('documents'),read=store.get([user,id]);
        if(evict)store.delete([user,id]);
        tx.oncomplete=()=>{db.close();resolve(read.result?.id||null);};tx.onabort=()=>reject(tx.error);
      };
    });
    // Evicting a snapshot must never be interpreted as a group deletion in another tab.
    assert.equal(await page.evaluate(cachedDocument,[owner,target,true]),target);
    assert.ok(await otherTab.evaluate(currentGroup, targetName));
    assert.equal(await finish(target, targetName), 200);
    await Promise.all([page, otherTab].map(tab => tab.waitForFunction(currentGroup, otherName, {timeout:7500})));
    await otherTab.close();
    assert.deepEqual(await read(other), savedOther);
    assert.equal((await get(publicPath)).status(), 404);
    assert.equal((await get('choirs/'+target)).status(), 404);
    assert.equal(await page.evaluate(cachedDocument,[owner,target,false]), null);

    await page.reload();
    await page.locator('.topbar').waitFor();
    await navSettings();
    assert.equal(await finish(other, otherName), 200);
    await page.getByRole('button', {name:label('Создать коллектив'), exact:true}).waitFor();
    await page.reload();
    await page.getByRole('button', {name:label('Создать коллектив'), exact:true}).waitFor();
    assert.deepEqual((await (await get('choirs')).json()).choirs, []);
    assert.deepEqual(deletes, [target, target, other].map(id => '/api/choirs/'+id));
    assert.deepEqual(errors, []);
    console.log(engine.name(), language, width, 'cancel 1/2/3, conflict, remaining and last group OK');
  } finally { await context.close(); }
}

(async () => {
  const browser = await engine.launch({headless:true});
  try {
    for(const [language,width] of [['ru',390],['en',1200],['de',390]]) await check(browser,language,width);
  } finally { await browser.close(); }
})().catch(err => {console.error(err); process.exitCode = 1;});
