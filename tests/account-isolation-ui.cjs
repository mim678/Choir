const {chromium,webkit}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const base=process.env.BASE_URL||'http://127.0.0.1:18610';
assert.ok(['localhost','127.0.0.1'].includes(new URL(base).hostname),'Disposable runtime only');
(async()=>{
 const engine=process.env.BROWSER_NAME==='webkit'?webkit:chromium;
 const browser=await engine.launch({headless:true,args:engine===chromium?['--no-sandbox']:[]});
 try{
  const context=await browser.newContext({viewport:{width:engine===webkit?390:1440,height:1000},serviceWorkers:'block'});
  await context.addInitScript(()=>Object.defineProperty(navigator,'onLine',{get:()=>window.testOnline!==false}));
  const page=await context.newPage();page.setDefaultTimeout(12000);await page.addLocatorHandler(page.getByRole('button',{name:'Закрыть уведомление об установке'}),async locator=>{await locator.click()});const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const stamp=engine.name()+'-'+Date.now(),password='Isolation-test-1768',emailA='alice-'+stamp+'@example.test',emailB='bob-'+stamp+'@example.test';
  async function auth(email,action='register'){const r=await context.request.post(base+'/auth/login',{headers:{Origin:base},form:{email,password,action},maxRedirects:0});assert.equal(r.status(),303)}
  async function api(path,data,headers={}){const r=await context.request.fetch(base+'/api/'+path,{method:data?'POST':'GET',headers:{Origin:base,...headers},data});assert.ok(r.ok(),await r.text());return r.json()}
  async function nav(name,p=page){if(await p.locator('.mobile-menu').isVisible()&&!await p.locator('.sidebar').evaluate(e=>e.classList.contains('open')))await p.getByRole('button',{name:'Открыть меню',exact:true}).click();await p.locator('.sidebar').getByRole('button',{name,exact:true}).click();if(await p.locator('.mobile-menu').isVisible())await p.waitForFunction(()=>document.querySelector('.sidebar').getBoundingClientRect().right<=0)}
  async function open(p=page){await p.goto(base);await p.locator('.choir-list').waitFor({state:'attached'});const close=p.getByRole('button',{name:'Закрыть уведомление об установке'});if(await close.isVisible())await close.click();await p.locator('.workspace').waitFor()}
  async function select(id,waitForSelection=true){
   const mobile=await page.locator('.mobile-menu').isVisible();
   if(mobile&&!await page.locator('.sidebar').evaluate(e=>e.classList.contains('open')))await page.getByRole('button',{name:'Открыть меню'}).click();
   await page.locator(`.choir-list button[value="${id}"]`).click();
   if(waitForSelection){
    await page.locator(`.choir-list button[value="${id}"][aria-current="true"]`).waitFor({state:'attached'});
    if(mobile)await page.waitForFunction(()=>!document.querySelector('.sidebar').classList.contains('open'));
   }
  }
  await auth(emailA);const userA=(await api('me')).id;
  const a=(await api('choirs',{collectiveType:'choir',name:'Личный хор А'})).id,a2=(await api('choirs',{collectiveType:'choir',name:'Второй хор А'})).id;
  await open();await nav('Состав');const roster=page.getByRole('region',{name:'Дирижёры',exact:true});await roster.waitFor();assert.equal(await roster.locator('.conductor-card').count(),0);
  await roster.getByLabel('Имя дирижёра',{exact:true}).fill('Дирижёр аккаунта А');await roster.getByRole('button',{name:'Добавить дирижёра',exact:true}).click();await roster.getByText('Дирижёр аккаунта А',{exact:true}).waitFor();assert.equal(await roster.locator('.conductor-card').count(),1);
  await select(a2);await nav('Состав');await roster.waitFor();assert.equal(await roster.locator('.conductor-card').count(),0);
  await select(a);await nav('Состав');await roster.getByText('Дирижёр аккаунта А',{exact:true}).waitFor();
  // A late response from the previous choir must not restore it after switching.
  let release,seen,done;const waiting=new Promise(r=>{seen=r}),delivered=new Promise(r=>{done=r});
  await page.route('**/api/choirs/'+a2,async route=>{const response=await route.fetch();seen();await new Promise(r=>{release=r});await route.fulfill({response});done()});
  await select(a2,false);await waiting;await select(a);release();await delivered;await page.unroute('**/api/choirs/'+a2);
  await nav('Состав');await roster.getByText('Дирижёр аккаунта А',{exact:true}).waitFor();assert.equal(await page.locator('.choir-list [aria-current="true"]').getAttribute('value'),a);
  const snapshotA=await api('choirs/'+a),cookiesA=await context.cookies();
  // Another tab signs in to B while A still displays its old data.
  await auth(emailB);const userB=(await api('me')).id,b=(await api('choirs',{collectiveType:'choir',name:'Личный хор Б'})).id;
  const stale=await context.request.post(base+'/api/choirs/'+a+'/command',{headers:{Origin:base,'X-Choir-Account':userA},data:{id:'stale-command',revision:snapshotA.revision,type:'conductorAdd',payload:{name:'Чужая запись'}}});assert.equal(stale.status(),401);
  const staleExport=await context.request.get(base+'/api/choirs/'+b+'/export',{headers:{'X-Choir-Account':userA}});assert.equal(staleExport.status(),401);
  const staleUpload=await context.request.post(base+'/api/table-import/uploads?choir='+b+'&name=test.csv',{headers:{Origin:base,'X-Choir-Account':userA},data:'private'});assert.equal(staleUpload.status(),401);
  const other=await context.newPage();other.setDefaultTimeout(12000);await other.addLocatorHandler(other.getByRole('button',{name:'Закрыть уведомление об установке'}),async locator=>{await locator.click()});await open(other);
  await page.waitForFunction(id=>localStorage.getItem('choir:last-user')===id,userB);
  await page.waitForFunction(id=>document.querySelector('.choir-list [aria-current="true"]')?.value===id,b);
  await nav('Состав');await roster.waitFor();assert.equal(await roster.locator('.conductor-card').count(),0);assert.ok(!(await page.locator('body').innerText()).includes('Дирижёр аккаунта А'));
  const cached=await page.evaluate(async ([user,id])=>{
   const db=await new Promise(resolve=>{const req=indexedDB.open('choir-offline');req.onsuccess=()=>resolve(req.result)});
   const doc=await new Promise(resolve=>{const req=db.transaction('documents').objectStore('documents').get([user,id]);req.onsuccess=()=>resolve(req.result)});
   db.close();return {list:JSON.parse(localStorage.getItem('choir:list:'+user)),doc};
  },[userB,b]);
  assert.deepEqual(cached.list.map(c=>c.id),[b]);assert.equal(cached.doc.id,b);assert.ok(!JSON.stringify(cached).includes('Дирижёр аккаунта А'));
  await page.screenshot({path:`outputs/isolation-${engine.name()}.png`,fullPage:true});
  await nav('Настройки');await page.getByRole('button',{name:'Выгрузка и печать',exact:true}).click();
  const downloading=page.waitForEvent('download');await page.getByRole('button',{name:'Скачать все данные JSON',exact:true}).click();
  const archive=JSON.parse(fs.readFileSync(await (await downloading).path(),'utf8'));assert.equal(archive.name,'Личный хор Б');assert.ok(!JSON.stringify(archive).includes('Дирижёр аккаунта А'));
  await nav('Импортировать таблицы');const uploading=page.waitForResponse(r=>r.url().includes('/api/table-import/uploads?'));
  await page.getByLabel('Выбрать файлы таблиц').setInputFiles({name:'own.csv',mimeType:'text/csv',buffer:Buffer.from('Имя;Дата\nАнна Учебная;2026-01-01')});
  const uploaded=await uploading;assert.equal(uploaded.status(),201);assert.equal(uploaded.request().headers()['x-choir-account'],userB);
  await page.getByText(/заполненных ячеек · загружен/).waitFor();await page.getByLabel('Пожелания и уточнения',{exact:true}).fill('Личный черновик Б');
  // Logout clears cached account data and import drafts and closes other open tabs.
  await page.evaluate(()=>sessionStorage.setItem('choir:import-draft:test','private'));
  await nav('Состав',other);
  if(await page.locator('.mobile-menu').isVisible())await page.getByRole('button',{name:'Открыть меню',exact:true}).click();
  await page.getByRole('button',{name:'Выйти',exact:true}).click();
  await page.waitForFunction(()=>!localStorage.getItem('choir:last-user'));
  await other.locator('.sidebar').waitFor({state:'detached'});
  assert.equal(await page.evaluate(()=>Object.keys(sessionStorage).filter(k=>k.startsWith('choir:')).length),0);
  assert.equal(await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('choir:')).length),0);
  // An offline shell after logout must not resurrect either account.
  await context.addInitScript(()=>{window.testOnline=false});await page.reload();await page.getByRole('link',{name:'Войти / зарегистрироваться',exact:true}).waitFor();assert.ok(!(await page.locator('body').innerText()).includes('Дирижёр аккаунта А'));
  const copies=await page.evaluate(()=>new Promise(resolve=>{
   const db=indexedDB.open('choir-offline');db.onsuccess=()=>{const req=db.result.transaction('documents').objectStore('documents').count();req.onsuccess=()=>{db.result.close();resolve(req.result)}};
  }));
  assert.equal(copies,0);
  const verify=await browser.newContext();await verify.addCookies(cookiesA);const unchanged=await verify.request.get(base+'/api/choirs/'+a);assert.deepEqual(await unchanged.json(),snapshotA);await verify.close();
  assert.deepEqual(errors,[]);
  fs.writeFileSync(`outputs/isolation-${engine.name()}.json`,JSON.stringify({passed:true,emptyNewChoir:true,ownConductor:true,choirSwitch:true,lateResponse:true,twoAccountTabs:true,staleWriteExportUploadDenied:true,ownExportUpload:true,cacheSeparated:true,logout:true,offlineAfterLogout:true,originalUnchanged:true}));
  console.log('PASS '+engine.name()+': names, choir switches, delayed response, independent accounts, old-tab guards, cache, logout and offline shell');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
