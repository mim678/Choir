const {chromium,webkit}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const base=process.env.BASE_URL||'http://127.0.0.1:18610';
assert.ok(['127.0.0.1','localhost'].includes(new URL(base).hostname),'Disposable runtime only');
(async()=>{
 const type=process.env.BROWSER_NAME==='webkit'?webkit:chromium;
 const browser=await type.launch({headless:true,args:type===chromium?['--no-sandbox']:[]});
 try{
 const context=await browser.newContext({viewport:{width:390,height:1000},serviceWorkers:'block'}),page=await context.newPage();
 page.setDefaultTimeout(12000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const signup=await context.request.post(base+'/auth/login',{headers:{Origin:base},form:{email:'date-add-'+type.name()+Date.now()+'@example.test',password:'test-password-2026',action:'register'},maxRedirects:0});assert.equal(signup.status(),303);
 async function api(path,data){const r=await context.request.fetch(base+'/api/'+path,{method:data?'POST':'GET',headers:{Origin:base},data});assert.ok(r.ok(),await r.text());return r.json()}
 const {id}=await api('choirs',{collectiveType:'choir',name:'Спевки по выбранной дате'});
 const doc=()=>api('choirs/'+id);
 async function cmd(type,payload){const d=await doc();return api('choirs/'+id+'/command',{id:crypto.randomUUID(),revision:d.revision,type,payload})}
 await cmd('member',{name:'Анна',voice:'Сопрано',from:'2020-01-01'});
 await cmd('member',{name:'Иван',voice:'Бас',from:'2020-01-01'});
 const today=new Date().toLocaleDateString('en-CA',{timeZone:'Europe/Moscow'}),month=today.slice(0,7);
 const prev=new Date(month+'-15T12:00:00Z');prev.setUTCMonth(prev.getUTCMonth()-1);const past=prev.toISOString().slice(0,7)+'-12';
 const next=new Date(month+'-15T12:00:00Z');next.setUTCMonth(next.getUTCMonth()+1);const future=next.toISOString().slice(0,7)+'-12';
 const modal=page.locator('.modal[role=dialog]'),attendance=page.locator('.attendance');
 async function open(){await page.goto(base);await page.getByRole('button',{name:'Закрыть уведомление об установке'}).click();await page.locator('.month-calendar').waitFor()}
 async function save(){await modal.getByRole('button',{name:'Добавить',exact:true}).click();await modal.waitFor({state:'hidden'});await page.waitForFunction(()=>document.activeElement?.classList.contains('attendance'))}
 const day=d=>page.locator('.calendar-day[data-date="'+d+'"]');
 await open();
 for(const width of [320,390,1440]){
  await page.setViewportSize({width,height:1000});
  const count=new Date(+month.slice(0,4),+month.slice(5),0).getDate();
  assert.equal(await page.locator('.calendar-add-date').count(),count);
  assert.equal(await page.locator('.calendar-blank button').count(),0);
  await day(today).locator('.calendar-add-date').focus();await page.keyboard.press('Enter');
  assert.equal(await modal.getByLabel('Дата',{exact:true}).inputValue(),today);
  await modal.getByRole('button',{name:'Назад',exact:true}).click();
  assert.equal((await doc()).state.events.length,0);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 }
 await page.setViewportSize({width:390,height:1000});
 await page.getByRole('button',{name:'Предыдущий месяц',exact:true}).click();
 await day(past).locator('.calendar-add-date').click({position:{x:10,y:10}});
 assert.equal(await modal.getByLabel('Дата',{exact:true}).inputValue(),past);
 await save();
 assert.equal(await day(past).locator('.calendar-meeting[aria-pressed=true]').count(),1);
 await page.getByRole('button',{name:'Присутствует: Анна',exact:true}).click();
 await page.waitForFunction(()=>document.querySelector('[aria-label="Присутствует: Анна"]').getAttribute('aria-pressed')==='true');
 let state=(await doc()).state;const first=state.events[0],anna=state.members.find(m=>m.name==='Анна').id;
 assert.equal(first.date,past);assert.deepEqual(state.marks[first.id][anna],['present',false,null]);
 await open();await page.getByRole('button',{name:'Предыдущий месяц',exact:true}).click();
 assert.equal(await page.getByRole('button',{name:'Присутствует: Анна',exact:true}).getAttribute('aria-pressed'),'true');
 // Existing meeting selects attendance, while the date still adds another meeting.
 await day(past).locator('.calendar-meeting').click();assert.equal(await modal.count(),0);
 await page.getByRole('button',{name:'Сопрано',exact:true}).click();
 await day(past).locator('.calendar-add-date').click({position:{x:10,y:10}});
 // A concurrent writer creates an identical event before this POST: retry must keep our exact ID.
 let ownId,competed=false;
 await page.route('**/api/choirs/'+id+'/command',async route=>{
  const body=route.request().postDataJSON();
  if(body.type==='event'){ownId=body.payload.eventId;if(!competed){competed=true;await cmd('event',{date:past,time:'19:00',title:'Спевка'})}}
  await route.continue();
 });
 await save();await page.unroute('**/api/choirs/'+id+'/command');
 assert.equal(await day(past).locator('.calendar-meeting').count(),3);
 assert.equal(await page.getByRole('button',{name:'Сопрано',exact:true}).getAttribute('aria-pressed'),'false');
 assert.equal(await attendance.locator('.singer').count(),2);
 await page.getByRole('button',{name:'Отсутствует: Анна',exact:true}).click();
 await page.waitForFunction(()=>document.querySelector('[aria-label="Отсутствует: Анна"]').getAttribute('aria-pressed')==='true');
 state=(await doc()).state;assert.deepEqual(state.marks[ownId][anna],['absent',false,null]);assert.deepEqual(state.marks[first.id][anna],['present',false,null]);
 assert.equal(Object.keys(state.marks).length,2);
 // Change the form to another month: new event is selected in that month, future marks stay locked.
 await day(past).locator('.calendar-add-date').click({position:{x:10,y:10}});await modal.getByLabel('Дата',{exact:true}).fill(future);await save();
 assert.equal(await day(future).locator('.calendar-meeting[aria-pressed=true]').count(),1);
 assert.equal(await page.getByRole('button',{name:'Присутствует: Анна',exact:true}).isDisabled(),true);
 await page.getByText('Отметки откроются в день спевки.',{exact:true}).waitFor();
 // Server failure keeps the form and chosen date; retry creates one event.
 await day(future).locator('.calendar-add-date').click({position:{x:10,y:10}});await modal.getByLabel('Дата',{exact:true}).fill(today);
 const before=(await doc()).state.events.length;
 await page.route('**/api/choirs/'+id+'/command',route=>route.fulfill({status:500,contentType:'application/json',body:JSON.stringify({error:'Проверка ошибки сохранения'})}),{times:1});
 await modal.getByRole('button',{name:'Добавить',exact:true}).click();await modal.getByRole('alert').waitFor();
 assert.equal(await modal.getByLabel('Дата',{exact:true}).inputValue(),today);assert.equal((await doc()).state.events.length,before);
 await save();assert.equal((await doc()).state.events.length,before+1);
 assert.equal(await day(today).locator('.calendar-meeting[aria-pressed=true]').count(),1);
 assert.equal(await page.getByRole('button',{name:'Присутствует: Анна',exact:true}).isEnabled(),true);
 // A scheduled meeting also keeps its own selectable button alongside the added event.
 await cmd('schedule',{from:today,weekday:new Date(today+'T12:00:00Z').getUTCDay(),time:'19:00'});
 await open();assert.equal(await day(today).locator('.calendar-meeting').count(),2);
 await day(today).locator('.calendar-meeting').first().click();assert.equal(await modal.count(),0);
 for(const width of [390,1440]){await page.setViewportSize({width,height:1000});await page.locator('.month-calendar').screenshot({path:'/work/outputs/date-add-'+type.name()+'-'+width+'.png'});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)}
 assert.deepEqual(errors,[]);
 fs.writeFileSync('/work/outputs/date-add-'+type.name()+'.json',JSON.stringify({passed:true,viewports:[320,390,1440],anyDate:true,keyboard:true,cancel:true,pastMarkReload:true,sameDay:true,concurrentRetry:true,exactEventMarks:true,changedMonth:true,futureGuard:true,failureRetry:true,regularSchedule:true}));
 console.log('PASS '+type.name()+': date → add → exact attendance; past/today/future, same-day concurrency, cancel/error/reload, keyboard/mobile/desktop');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
