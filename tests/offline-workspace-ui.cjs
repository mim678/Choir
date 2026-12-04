const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const {chromium, webkit} = require('playwright');

// Requires a disposable standalone server. No production data or external APIs.
const upstream = process.env.BASE_URL || 'http://127.0.0.1:18610';
assert.ok(['localhost', '127.0.0.1'].includes(new URL(upstream).hostname));
const engine = process.env.BROWSER === 'webkit' ? webkit : chromium;
(async () => {
 // Cutting the origin also exercises service-worker requests. Some browser
 // automation offline switches abort navigations before dispatching the worker.
 let connected=true;
 const proxy=http.createServer((request,response)=>{
  if(!connected){request.socket.destroy();return;}
  const headers={...request.headers,host:new URL(upstream).host};
  if(headers.origin===base)headers.origin=upstream;
  const forwarded=http.request(upstream+request.url,{method:request.method,headers},incoming=>{
   response.writeHead(incoming.statusCode,incoming.headers);incoming.pipe(response);
  });
  forwarded.on('error',()=>response.destroy());request.pipe(forwarded);
 });
 await new Promise(resolve=>proxy.listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+proxy.address().port;
 const browser = await engine.launch();
 try {
  const context = await browser.newContext({locale:'ru', viewport:{width:1250,height:850}});
  // The test server has only loopback. Model the device connectivity flag as
  // well as cutting the browser's actual transport below.
  await context.addInitScript(()=>Object.defineProperty(navigator,'onLine',{get:()=>localStorage.getItem('test-offline')!=='1'}));
  const auth = await context.request.post(base+'/auth/login', {headers:{Origin:base}, maxRedirects:0,
   form:{email:crypto.randomUUID()+'@example.test',password:'offline-acceptance',action:'register',language:'ru'}});
  assert.equal(auth.status(),303);
  await context.addCookies((await context.cookies()).map(cookie=>({...cookie,expires:-1})));
  const create = async name => {
   const r=await context.request.post(base+'/api/choirs',{headers:{Origin:base},data:{name,collectiveType:'choir'}});
   assert.equal(r.status(),201);return (await r.json()).id;
  };
  await create('Первый учебный хор');
  const second = await create('Второй учебный хор');
  let page = await context.newPage();
  const errors=[];
  async function open() {
   page.on('pageerror',e=>errors.push(e.message));
   await page.addLocatorHandler(page.getByRole('button',{name:'Закрыть уведомление об установке'}),async btn=>btn.click());
   await page.goto(base);
   await page.locator('.workspace').waitFor({timeout:12000}).catch(async e=>{console.error(await page.locator('body').innerText(),errors);throw e;});
  }
  const nav = name=>page.locator('.sidebar').getByRole('button',{name,exact:true}).click();
  const pending = n => page.waitForFunction(count =>
   Object.keys(localStorage).filter(key => key.startsWith('choir:outbox:')).length === count, n);
  await open();
  // Normal launch prepares all groups. No settings interaction or storage prompt.
  await page.waitForFunction(async () => {
   if (!navigator.serviceWorker.controller) return false;
   const db=await new Promise(resolve=>{const r=indexedDB.open('choir-offline');r.onsuccess=()=>resolve(r.result)});
   if(!db.objectStoreNames.contains('documents')){db.close();return false;}
   const count=await new Promise(resolve=>{const r=db.transaction('documents').objectStore('documents').count();r.onsuccess=()=>resolve(r.result)});
   db.close();return count===2;
  });
  assert.equal(await page.getByRole('button',{name:/Разобрать очередь|Синхронизировать/}).count(),0);
  connected=false;
  await page.evaluate(()=>{localStorage.setItem('test-offline','1');dispatchEvent(new Event('offline'));});
  // Cold start offline, including a group that has never been visited.
  await page.close();page=await context.newPage();await open();
  await page.locator('.choir-list button').filter({hasText:'Второй учебный хор'}).click();
  await nav('Состав');await page.getByRole('button',{name:'Добавить хориста'}).click();
  const modal=page.getByRole('dialog');
  await modal.getByLabel('Имя и фамилия').fill('Локальная запись');
  await modal.getByRole('button',{name:'Сохранить',exact:true}).click();
  await pending(1);await page.close();page=await context.newPage();await open();await pending(1);
  await nav('Состав');await page.getByRole('button',{name:'Редактировать Локальная запись'}).waitFor();
  await page.evaluate(()=>localStorage.removeItem('test-offline'));
  await page.reload();await pending(1);
  await nav('Настройки');await page.getByRole('button',{name:'Выгрузка и печать',exact:true}).click();
  async function download(label){
   const got=page.waitForEvent('download');await page.getByRole('button',{name:label,exact:true}).click();
   return fs.readFile(await (await got).path());
  }
  const archive=JSON.parse(await download('Скачать все данные JSON'));
  assert.deepEqual(archive.members.map(m=>m.name),['Локальная запись']);
  const pdf=await download('Скачать PDF: Состав');assert.equal(pdf.subarray(0,4).toString(),'%PDF');
  // Switch away from the edited group and close every app window. Chromium's
  // scheduler can now run the site's real sync event with no application page.
  await page.locator('.choir-list button').filter({hasText:'Первый учебный хор'}).click();
  await page.locator('.topbar').getByText('Первый учебный хор',{exact:true}).waitFor();
  let cdp, registrationId;
  if(engine===chromium) {
   const observer=await context.newPage();
   cdp=await context.newCDPSession(observer);
   const registration=new Promise(resolve=>cdp.on('ServiceWorker.workerRegistrationUpdated',event=>{
    const row=event.registrations.find(r=>r.scopeURL===base+'/');if(row)resolve(row.registrationId);
   }));
   await cdp.send('ServiceWorker.enable');
   registrationId=await registration;
  }
  await page.close();
  connected=true;
  if(cdp) {
   await cdp.send('ServiceWorker.dispatchSyncEvent',{origin:base,registrationId,tag:'choir-send-changes',lastChance:false});
   await require('node:timers/promises').setTimeout(100);
   const deadline=Date.now()+10000;
   while(true){
    const doc=await (await context.request.get(base+'/api/choirs/'+second)).json();
    if(doc.revision===1)break;
    assert.ok(Date.now()<deadline,'Background sync must reach the server with every app window closed');
    await require('node:timers/promises').setTimeout(100);
   }
  }
  page=await context.newPage();await open();await pending(0);
  const read = async ()=>(await context.request.get(base+'/api/choirs/'+second)).json();
  assert.deepEqual((await read()).state.members.map(m=>m.name),['Локальная запись']);
  assert.equal((await read()).revision,1);
  assert.deepEqual(errors,[]);
  console.log(engine.name(), 'first load, cold offline restart, unvisited group, offline edit/reload, PDF/JSON, automatic replay and single server commit passed');
 } finally { await browser.close();proxy.closeAllConnections();proxy.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
