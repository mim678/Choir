// Safe on a public URL: every API request is intercepted; all writes are rejected.
const {chromium,webkit}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs');
const engine=process.env.BROWSER_NAME==='webkit'?webkit:chromium;
const base=process.env.BASE_URL||'http://127.0.0.1:18610';
(async()=>{
 const {initial}=await import('../lib/domain.mjs');
 const event=(id,date,status='planned',kind='rehearsal')=>({id,date,status,kind,time:'19:00',title:id,reason:status==='cancelled'?'Отмена':''});
 const s=initial('Проверка календарей');s.schedules=[{from:'2026-11-01',weekday:4,time:'19:00'},{from:'2027-01-01',weekdays:[2,6],time:'18:00'}];
 s.events=[event('sunday-planned','2026-11-01','planned','service'),event('sunday-held','2026-11-08','held','service'),event('sunday-cancelled','2026-11-15','cancelled','service'),{...event('regular:2026-11-05','2026-11-05'),deleted:true},event('second','2026-11-01','planned','service'),event('concert','2026-11-10','planned','concert'),{...event('removed','2026-11-23'),deleted:true}];
 s.repertoire={meetings:[{id:'stale',eventId:'removed',date:'2026-11-23',kind:'rehearsal',participation:'unknown',items:[],notes:''},{id:'archive',date:'2026-11-27',kind:'rehearsal',participation:'unknown',items:[],notes:''}],imports:[],titles:[]};
 const states=[{name:'regression',state:s,expected:['2026-11-01','2026-11-08','2026-11-12','2026-11-15','2026-11-19','2026-11-26','2026-11-27','2026-12-03','2026-12-10','2026-12-17','2026-12-24','2026-12-31','2027-01-02','2027-01-05','2027-01-09','2027-01-12','2027-01-16','2027-01-19','2027-01-23','2027-01-26','2027-01-30']}];
 if(process.env.CALENDAR_SNAPSHOT){const data=JSON.parse(fs.readFileSync(process.env.CALENDAR_SNAPSHOT));states.push({name:'actual',state:{...initial('Проверка текущего календаря'),...data},expected:['2026-11-01','2026-11-05','2026-11-08','2026-11-12','2026-11-15','2026-11-19','2026-11-22','2026-11-26','2026-11-29','2026-12-03','2026-12-06','2026-12-10','2026-12-13','2026-12-17','2026-12-20','2026-12-24','2026-12-25','2026-12-27','2026-12-31','2027-01-07','2027-01-14','2027-01-21','2027-01-28']})}
 const browser=await engine.launch({headless:true,args:engine===chromium?['--no-sandbox']:[]});const results=[],errors=[];let writes=0;
 try{
  for(const scenario of states)for(const width of [320,390,1440]){
   const context=await browser.newContext({viewport:{width,height:1000},serviceWorkers:'block'}),page=await context.newPage();page.setDefaultTimeout(12000);page.on('pageerror',e=>errors.push(e.message));await page.clock.setFixedTime(new Date('2026-11-22T12:00:00Z'));
   await page.route('**/api/**',async route=>{
    const req=route.request(),url=new URL(req.url());if(req.method()!=='GET'){writes++;return route.abort()}
    const data=url.pathname==='/api/me'?{id:'qa'}:url.pathname==='/api/choirs'?{choirs:[{id:'qa',name:scenario.state.name,owner:'qa'}]}:url.pathname==='/api/choirs/qa'?{id:'qa',revision:1,owner:true,state:scenario.state,songTitles:[]}:null;
    assert.ok(data,url.pathname);await route.fulfill({json:data});
   });
   async function nav(name){if(await page.locator('.mobile-menu').isVisible())await page.locator('.mobile-menu').click();await page.locator('.sidebar nav').getByRole('button',{name,exact:true}).click()}
   await page.goto(base);await page.getByRole('button',{name:'Закрыть уведомление об установке'}).click();await page.locator('.calendar-day').first().waitFor();
   const sundays=page.locator('.calendar-day.is-sunday');
   assert.equal(await sundays.locator('.calendar-planned').count(),0);assert.equal(await sundays.getByText('Запланирована',{exact:true}).count(),0);
   assert.equal(await sundays.locator('.calendar-meeting[aria-label*="Запланирована"],.calendar-meeting[title*="Запланирована"]').count(),0);
   assert.ok(await page.locator('.calendar-day:not(.is-sunday) .calendar-planned').count()>0);
   if(scenario.name==='regression'){
    assert.equal(await page.locator('[data-date="2026-11-08"] .calendar-held').count(),1);assert.equal(await page.locator('[data-date="2026-11-15"] .calendar-cancelled').count(),1);
    const buttons=page.locator('[data-date="2026-11-01"] .calendar-meeting');assert.equal(await buttons.count(),2);await buttons.first().click();assert.equal(await buttons.first().getAttribute('aria-pressed'),'true');
   }
   if(width!==320)await page.screenshot({path:`outputs/calendar-1684-${process.env.STAGE||'preview'}-${engine.name()}-${scenario.name}-attendance-${width}.png`,fullPage:true,animations:'disabled'});
   await nav('Исполняемый репертуар');await page.locator('.repertoire-day').first().waitFor();
   assert.equal(await page.getByRole('button',{name:'Выбрать месяц',exact:true}).innerText(),'Ноябрь 2026 — Январь 2027');
   const dates=await page.locator('.repertoire-day').evaluateAll(es=>es.map(e=>e.dataset.date));assert.deepEqual(dates,scenario.expected);assert.equal(dates.length,new Set(dates).size);
   const geometry=await page.locator('.repertoire-month-column').evaluateAll(es=>es.map(e=>({headings:[...e.querySelectorAll('.repertoire-column-heading')].map(h=>({day:Number(h.dataset.weekday),x:h.getBoundingClientRect().x})),dates:[...e.querySelectorAll('.repertoire-day')].map(d=>({date:d.dataset.date,x:d.getBoundingClientRect().x,extra:!!d.closest('.repertoire-extra-date')}))})));
   for(const m of geometry)for(const d of m.dates)if(!d.extra)assert.ok(Math.abs(m.headings.find(h=>h.day===new Date(d.date+'T12:00:00Z').getUTCDay()).x-d.x)<1);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   await page.locator(`.repertoire-day[data-date="${scenario.name==='actual'?'2026-11-22':'2026-11-01'}"]`).click();await page.getByRole('region',{name:'Репертуар на дату'}).waitFor();
   if(scenario.name==='actual')assert.equal(await page.locator('.repertoire-editor tbody tr').count(),4);else assert.equal(await page.getByRole('group',{name:'Встречи на дату'}).getByRole('button').count(),2);
   await page.getByRole('button',{name:'Следующий месяц',exact:true}).click();assert.equal(await page.getByRole('button',{name:'Выбрать месяц',exact:true}).innerText(),'Декабрь 2026 — Февраль 2027');
   await page.getByRole('button',{name:'Предыдущий месяц',exact:true}).click();assert.deepEqual(await page.locator('.repertoire-day').evaluateAll(es=>es.map(e=>e.dataset.date)),scenario.expected);
   if(width!==320)await page.screenshot({path:`outputs/calendar-1684-${process.env.STAGE||'preview'}-${engine.name()}-${scenario.name}-repertoire-${width}.png`,fullPage:true,animations:'disabled'});
   results.push({scenario:scenario.name,width,dates:dates.length,sundayPlannedHidden:true,geometry:true,navigation:true});await context.close();
  }
  assert.equal(writes,0);assert.deepEqual(errors,[]);fs.writeFileSync(`outputs/calendar-1684-${process.env.STAGE||'preview'}-${engine.name()}.json`,JSON.stringify({passed:true,results,writes,errors}));console.log('PASS',engine.name(),results);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
