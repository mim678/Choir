const {chromium,webkit}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const base=process.env.BASE_URL||'http://127.0.0.1:18610';
assert.ok(['localhost','127.0.0.1'].includes(new URL(base).hostname),'Disposable runtime only');
(async()=>{
 const engine=process.env.BROWSER_NAME==='webkit'?webkit:chromium;
 const browser=await engine.launch({headless:true,args:engine===chromium?['--no-sandbox']:[]});
 try{
  const context=await browser.newContext({viewport:{width:390,height:1000},serviceWorkers:'block'});
  await context.addInitScript(()=>Object.defineProperty(navigator,'onLine',{get:()=>true}));
  const page=await context.newPage();page.setDefaultTimeout(12000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.addLocatorHandler(page.getByRole('button',{name:'Закрыть уведомление об установке'}),l=>l.click());
  const auth=await context.request.post(base+'/auth/login',{headers:{Origin:base},form:{email:'delete-'+engine.name()+Date.now()+'@example.test',password:'Delete-test-1770',action:'register'},maxRedirects:0});assert.equal(auth.status(),303);
  async function api(path,data){const r=await context.request.fetch(base+'/api/'+path,{method:data?'POST':'GET',headers:{Origin:base},data});assert.ok(r.ok(),await r.text());return r.json()}
  const {id}=await api('choirs',{collectiveType:'choir',name:'Проверка удаления',timezone:'UTC'}),doc=()=>api('choirs/'+id);
  async function cmd(type,payload){const d=await doc();return api('choirs/'+id+'/command',{id:crypto.randomUUID(),revision:d.revision,type,payload})}
  const today=new Date().toISOString().slice(0,10),day=page.locator('.calendar-day[data-date="'+today+'"]'),modal=page.getByRole('dialog'),attendance=page.locator('.attendance');
  await cmd('member',{name:'Анна',from:'2020-01-01'});
  const member=(await doc()).state.members[0].id;
  for(const eventId of ['first','second'])await cmd('event',{eventId,date:today,time:'19:00',title:eventId==='first'?'Удаляемая встреча':'Соседняя встреча'});
  await cmd('marks',{eventId:'first',changes:[{memberId:member,value:['present',false,null]}]});
  await cmd('eventStatus',{eventId:'first',status:'held'});
  async function open(){await page.goto(base);await page.locator('.month-calendar').waitFor()}
  const first=()=>day.getByRole('button',{name:/Удаляемая встреча/});
  async function confirm(){await modal.getByRole('button',{name:'Удалить мероприятие',exact:true}).click();await modal.waitFor({state:'hidden'})}
  await open();await first().click();
  for(const width of [320,390,1440]){
   await page.setViewportSize({width,height:1000});await attendance.getByRole('button',{name:'Удалить',exact:true}).click();
   assert.ok((await modal.innerText()).includes('19:00'));assert.ok((await modal.innerText()).includes('Удаляемая встреча'));
   await page.screenshot({path:`outputs/delete-${engine.name()}-${width}.png`,fullPage:true});
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   await modal.getByRole('button',{name:'Назад',exact:true}).click();assert.equal((await doc()).state.events[0].deleted,undefined);
  }
  await page.setViewportSize({width:390,height:1000});
  // A server failure keeps the selected event and the confirmation open.
  await attendance.getByRole('button',{name:'Удалить',exact:true}).click();
  await page.route('**/api/choirs/'+id+'/command',r=>r.fulfill({status:500,contentType:'application/json',body:JSON.stringify({error:'Проверка ошибки удаления'})}),{times:1});
  await modal.getByRole('button',{name:'Удалить мероприятие',exact:true}).click();await modal.getByRole('alert').waitFor();assert.equal((await doc()).state.events[0].deleted,undefined);
  await confirm();await first().waitFor({state:'hidden'});assert.equal(await day.locator('.calendar-meeting').count(),1);
  assert.ok((await doc()).state.events.find(e=>e.id==='first').deleted);assert.deepEqual((await doc()).state.marks.first[member],['present',false,null]);
  await open();assert.equal(await day.locator('.calendar-meeting').count(),1);
  // Concurrent changes are rejected even though the client refreshes the revision before POST.
  await attendance.getByRole('button',{name:'Удалить',exact:true}).click();await cmd('eventStatus',{eventId:'second',status:'cancelled',reason:'Изменено параллельно'});
  await modal.getByRole('button',{name:'Удалить мероприятие',exact:true}).click();await modal.getByRole('alert').waitFor();assert.equal((await doc()).state.events.find(e=>e.id==='second').deleted,undefined);
  await modal.getByRole('button',{name:'Назад',exact:true}).click();await attendance.getByRole('button',{name:'Удалить',exact:true}).click();await confirm();
  assert.equal(await day.locator('.calendar-meeting').count(),0);assert.equal(await attendance.count(),0);
  // A generated schedule entry stays gone after reload; other dates are untouched.
  await cmd('schedule',{from:today,weekday:new Date(today+'T12:00:00Z').getUTCDay(),time:'19:00'});await open();
  const before=await page.locator('.calendar-meeting').count();await attendance.getByRole('button',{name:'Удалить',exact:true}).click();await modal.getByText('Удалится только эта дата. Остальное расписание сохранится.',{exact:true}).waitFor();await confirm();
  await open();assert.equal(await day.locator('.calendar-meeting').count(),0);assert.equal(await page.locator('.calendar-meeting').count(),before-1);
  // A linked repertoire warning is explicit, and deletion removes both entries.
  await cmd('event',{eventId:'linked',date:today,time:'20:00',title:'С репертуаром'});
  await cmd('repertoireSave',{meeting:{id:'songs',eventId:'linked',date:today,kind:'rehearsal',participation:'yes',items:[{id:'song',title:'Песня',rehearsedBy:'Дирижёр',conductedBy:''}]}});
  await open();await day.getByRole('button',{name:/С репертуаром/}).click();await attendance.getByRole('button',{name:'Удалить',exact:true}).click();await modal.getByText(/Связанный репертуар этой встречи тоже будет удалён/).waitFor();await confirm();
  assert.equal((await doc()).state.repertoire.meetings.length,0);await open();assert.equal(await day.locator('.calendar-meeting').count(),0);
  assert.deepEqual(errors,[]);fs.writeFileSync(`outputs/delete-${engine.name()}.json`,JSON.stringify({passed:true,widths:[320,390,1440],cancel:true,errorRetry:true,sameDay:true,marksArchived:true,conflict:true,cancelled:true,regular:true,linked:true,reload:true}));
  console.log('PASS '+engine.name()+': delete confirmation/cancel/error/retry/conflict/reload, exact same-day meeting, regular and linked repertoire; 320/390/1440');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
