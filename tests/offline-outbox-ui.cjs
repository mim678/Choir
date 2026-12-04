const assert = require('node:assert/strict');
const {chromium, webkit} = require('playwright');

// Exercise the real API and UI with a disposable local account. Shell caching
// has separate coverage; disabling the worker allows us to drop a POST reply.
const base = process.env.BASE_URL || 'http://127.0.0.1:18610';
assert.ok(['localhost','127.0.0.1'].includes(new URL(base).hostname));
const engine = process.env.BROWSER === 'webkit' ? webkit : chromium;

(async()=>{
 const browser=await engine.launch({headless:true});
 try {
  const ctx=await browser.newContext({locale:'ru',viewport:{width:1366,height:900},serviceWorkers:'block'});
  await ctx.addInitScript(()=>Object.defineProperty(navigator,'onLine',{get:()=>sessionStorage.getItem('test-offline')!=='1'}));
  const signup=await ctx.request.post(base+'/auth/login',{headers:{Origin:base},maxRedirects:0,form:{
   action:'register',language:'ru',email:crypto.randomUUID()+'@example.test',password:'test-password-1234'}});
  assert.equal(signup.status(),303);
  const api=async(path,data)=>{
   const response=await ctx.request.fetch(base+'/api/'+path,{method:data?'POST':'GET',headers:{Origin:base},data});
   assert.ok(response.ok(),await response.text());return response.json();
  };
  const id=(await api('choirs',{name:'Первый хор',collectiveType:'choir'})).id;
  const path='choirs/'+id,server=()=>api(path),initial=await server();
  const page=await ctx.newPage(),errors=[];
  page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));
  await page.addLocatorHandler(page.locator('.pwa-install-close'),el=>el.click());
  const open=async()=>{await page.goto(base);await page.locator('.topbar').getByText(/Первый хор|Правка/).waitFor()};
  const nav=(label,p=page)=>p.locator('.sidebar').getByRole('button',{name:label,exact:true}).click();
  const button=(area,label)=>area.getByRole('button',{name:label,exact:true});
  const connection=(online,p=page)=>p.evaluate(value=>{
   if(value)sessionStorage.removeItem('test-offline');else sessionStorage.setItem('test-offline','1');
   window.dispatchEvent(new Event(value?'online':'offline'));
  },online);
  const count=number=>page.waitForFunction(n=>Object.keys(localStorage).filter(k=>k.startsWith('choir:outbox:')).length===n,number);
  const newMember=async(name,p=page)=>{
   await nav('Состав',p);await button(p,'Добавить хориста').click();
   const form=p.getByRole('dialog');await form.locator('[name=name]').fill(name);
   await button(form,'Сохранить').click();await p.locator('.member-row').getByText(name,{exact:true}).waitFor();
  };
  const rename=async value=>{
   await nav('Настройки');
   const form=page.locator('.settings-grid form').filter({has:page.locator('input[name=name]')}).first();
   await form.locator('[name=name]').fill(value);await button(form,'Сохранить').click();
  };
  await open();await connection(false);await newMember('На устройстве');await count(1);
  await rename('Правка офлайн');await count(2);
  assert.equal((await server()).revision,initial.revision);
  await open();await nav('Состав');await page.locator('.member-row').getByText('На устройстве').waitFor();
  await connection(true);await count(0);
  let snapshot=await server();assert.equal(snapshot.state.name,'Правка офлайн');assert.equal(snapshot.state.members.length,1);
  assert.equal(snapshot.revision,initial.revision+2);

  let dropped=false;
  await page.route('**/api/'+path+'/command',async route=>{
   if(dropped)return route.continue();
   dropped=true;const result=await route.fetch();assert.equal(result.status(),200);
   await route.abort('failed');
  });
  await newMember('Потерянный ответ');await count(1);
  snapshot=await server();const acceptedRevision=snapshot.revision;
  assert.equal(snapshot.state.members.filter(m=>m.name==='Потерянный ответ').length,1);
  await page.unroute('**/api/'+path+'/command');await connection(false);await connection(true);await count(0);
  assert.equal((await server()).revision,acceptedRevision);

  await connection(false);await rename('Правка с телефона');await count(1);
  await api(path+'/command',{id:crypto.randomUUID(),revision:acceptedRevision,type:'settings',payload:{name:'Правка на сервере'}});
  await connection(true);
  await page.locator('.alert').getByText(/Данные изменились на другом устройстве/).waitFor();
  await button(page,'Разобрать очередь').click();await button(page.getByRole('dialog'),'Удалить').click();await count(0);
  assert.equal((await server()).state.name,'Правка на сервере');
  await page.getByRole('dialog').getByRole('button',{name:'Закрыть',exact:true}).click();
  const another=await ctx.newPage();another.setDefaultTimeout(10000);another.on('pageerror',e=>errors.push(e.message));
  await another.addLocatorHandler(another.locator('.pwa-install-close'),el=>el.click());
  await another.goto(base);await another.locator('.topbar').getByText('Правка на сервере').waitFor();
  await Promise.all([connection(false),connection(false,another)]);
  await Promise.all([newMember('Первая вкладка'),newMember('Вторая вкладка',another)]);
  await count(2);
  await Promise.all([connection(true),connection(true,another)]);
  await count(0);
  snapshot=await server();
  for(const name of ['Первая вкладка','Вторая вкладка'])assert.equal(snapshot.state.members.filter(m=>m.name===name).length,1);
  assert.equal(snapshot.revision,acceptedRevision+3);
  await another.close();
  // Simulate v3: it wrote the already-marked document and a separate array.
  // The new client must show the pending mark and submit it once on reconnect.
  const owner=(await api('me')).id,member=snapshot.state.members.find(m=>m.name==='На устройстве');
  const eventId=crypto.randomUUID();
  await api(path+'/command',{id:crypto.randomUUID(),revision:snapshot.revision,type:'event',
   payload:{eventId,date:member.history[0].from,time:'19:00',title:'Проверка старой отметки'}});
  const old=await server(),legacyId=crypto.randomUUID();
  const command={id:legacyId,type:'marks',payload:{eventId,changes:[{memberId:member.id,before:null,value:['present',false,null]}]}};
  old.state.marks[eventId]={[member.id]:['present',false,null]};old.state.applied.push(legacyId);
  await connection(false);
  await page.evaluate(async({owner,old,command})=>{
   const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('choir-offline',1);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
   const tx=db.transaction('documents','readwrite');tx.objectStore('documents').delete([owner,old.id]);
   await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error)});db.close();
   localStorage.setItem('choir:doc:'+owner+':'+old.id,JSON.stringify(old));
   localStorage.setItem('choir:queue:'+owner,JSON.stringify([{choirId:old.id,command}]));
  },{owner,old,command});
  await open();await count(1);
  assert.equal(await button(page,'Присутствует: На устройстве').getAttribute('aria-pressed'),'true');
  assert.equal((await server()).state.marks[eventId]?.[member.id],undefined);
  await connection(true);await count(0);
  snapshot=await server();assert.equal(snapshot.revision,old.revision+1);
  assert.deepEqual(snapshot.state.marks[eventId][member.id],['present',false,null]);
  // Another login's journal must survive this account signing out.
  await page.evaluate(()=>localStorage.setItem('choir:outbox:other-account:pending',JSON.stringify({order:1,choirId:'other',command:{id:'pending',type:'marks'}})));
  await button(page.locator('.sidebar'),'Выйти').click();await page.locator('.topbar').waitFor({state:'hidden'});
  assert.equal(await page.evaluate(()=>localStorage.getItem('choir:last-user')),null);
  assert.ok(await page.evaluate(()=>localStorage.getItem('choir:outbox:other-account:pending')));
  assert.deepEqual(errors,[]);
  console.log('PASS '+engine.name()+': offline dependent changes, reopen, reconnect, lost POST reply, conflict, discard, two-tab delivery, v3 marks migration and account-scoped logout');
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exit(1)});
