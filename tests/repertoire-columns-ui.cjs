const {chromium,webkit}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const base=process.env.BASE_URL||'http://127.0.0.1:18610';
assert.ok(['127.0.0.1','localhost'].includes(new URL(base).hostname),'Disposable runtime only');
const engine=process.env.BROWSER==='webkit'?webkit:chromium;
(async()=>{
 const browser=await engine.launch({headless:true,args:engine===chromium?['--no-sandbox']:[]});
 try{
  const context=await browser.newContext({viewport:{width:1440,height:1100}}),page=await context.newPage();page.setDefaultTimeout(10000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const signup=await context.request.post(base+'/auth/login',{headers:{Origin:base},form:{email:'columns-'+engine.name()+Date.now()+'@example.test',password:'password-test-2026',action:'register'},maxRedirects:0});assert.equal(signup.status(),303);
  async function api(path,data){const r=await context.request.fetch(base+'/api/'+path,{method:data?'POST':'GET',headers:{Origin:base},data});assert.ok(r.ok(),await r.text());return r.json();}
  const {id}=await api('choirs',{collectiveType:'choir',name:'Репертуар по месяцам'});
  async function cmd(type,payload){const doc=await api('choirs/'+id);return api('choirs/'+id+'/command',{id:crypto.randomUUID(),revision:doc.revision,type,payload});}
  const scheduleFrom=new Date().toLocaleDateString('en-CA',{timeZone:'Europe/Moscow'});
  await cmd('schedule',{from:scheduleFrom,weekday:4,time:'19:00'});
  for(const [i,date] of ['2026-11-22','2026-12-03','2027-01-03','2026-12-23'].entries()){
   await cmd('repertoireSave',{meeting:{id:'meeting-'+i,date,kind:i%2?'rehearsal':'service',label:'',participation:'unknown',notes:i===3?'Архивная встреча вне расписания':'',items:[{id:'piece-'+i,title:'Лишь один приходил 2 том 107',rehearsedBy:'Иван',conductedBy:'Архивный дирижёр'}]},beforeVersion:null});
  }
  const before=(await api('choirs/'+id)).state;
  async function closePwa(){await page.getByRole('button',{name:'Закрыть уведомление об установке'}).click();}
  async function nav(){if(page.viewportSize().width<=760)await page.getByRole('button',{name:'Открыть меню',exact:true}).click();await page.getByRole('button',{name:'Исполняемый репертуар',exact:true}).click();await page.waitForFunction(()=>!document.querySelector('.sidebar').classList.contains('open'));}
  async function november(){await page.getByRole('button',{name:'Выбрать месяц',exact:true}).click();const picker=page.getByRole('region',{name:'Выбор месяца'});while(Number(await picker.locator('strong').innerText())>2026)await picker.getByRole('button',{name:'Предыдущий год'}).click();while(Number(await picker.locator('strong').innerText())<2026)await picker.getByRole('button',{name:'Следующий год'}).click();await picker.getByRole('button',{name:'Ноябрь',exact:true}).click();}
  await page.goto(base);await closePwa();await nav();await november();
  const widths=[320,390,768,1024,1440,1920,2560],geometry=[];
  for(const width of widths){
   await page.setViewportSize({width,height:1100});
   const result=await page.locator('.repertoire-month-column').evaluateAll(months=>months.map(m=>{
    const h=m.querySelector('.repertoire-month-heading').getBoundingClientRect();
    const headings=[...m.querySelectorAll('.repertoire-column-heading')].map(e=>({day:Number(e.dataset.weekday),x:e.getBoundingClientRect().x}));
    const dates=[...m.querySelectorAll('.repertoire-day')].map(e=>({date:e.dataset.date,x:e.getBoundingClientRect().x,width:e.getBoundingClientRect().width,extra:!!e.closest('.repertoire-extra-date')}));
    return {heading:{text:m.querySelector('h3').textContent,x:h.x,y:h.y,width:h.width},headings,dates};
   }));
   assert.deepEqual(result.map(m=>m.heading.text),['Ноябрь 2026','Декабрь 2026','Январь 2027']);
   assert.deepEqual(result.map(m=>m.headings.map(h=>h.day)),[[0,4],[4,0],[0,4]]);
   assert.ok(result.every(m=>m.heading.y===result[0].heading.y),'Months share one horizontal row');
   assert.ok(result[0].heading.x<result[1].heading.x&&result[1].heading.x<result[2].heading.x);
   for(const month of result){
    assert.deepEqual(month.dates.map(d=>d.date),month.dates.map(d=>d.date).sort());
    for(const date of month.dates){
     if(date.extra){assert.equal(date.date,'2026-12-23');assert.ok(date.width>month.heading.width-2);continue;}
     const weekday=new Date(date.date+'T12:00:00Z').getUTCDay();
     assert.ok(Math.abs(date.x-month.headings.find(h=>h.day===weekday).x)<1,'Date stays in its weekday column');
    }
   }
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'Only calendar may scroll sideways');
   const extra=page.locator('.repertoire-day[data-date="2026-12-23"]');assert.equal(await extra.count(),1);
   const third=page.locator('.repertoire-day[data-date="2027-01-03"]');await third.click();await page.getByRole('region',{name:'Репертуар на дату'}).waitFor();
   assert.equal(await page.getByRole('combobox',{name:'Произведение 1',exact:true}).inputValue(),'Лишь Один приходил (т.2 №107)');
   assert.equal(await page.locator('.repertoire-month-heading').first().innerText(),'Ноябрь 2026');
   if(width===390||width===1440){await page.locator('.repertoire-quarter').evaluate(e=>e.scrollLeft=0);await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:`/work/outputs/columns-${engine.name()}-${width}.png`,fullPage:true});}
   geometry.push({width,months:result.map(m=>m.heading)});
  }
  await page.getByLabel('Дирижер 1',{exact:true}).fill('Иван, Павел');await page.getByRole('button',{name:'Сохранить репертуар',exact:true}).click();await page.locator('.repertoire-editor').getByText('Сохранено',{exact:true}).waitFor();
  await page.reload();await closePwa();await nav();await november();await page.locator('.repertoire-day[data-date="2027-01-03"]').click();assert.equal(await page.getByLabel('Дирижер 1',{exact:true}).inputValue(),'Иван, Павел');
  const after=(await api('choirs/'+id)).state;
  assert.deepEqual(after.members,before.members);assert.deepEqual(after.events,before.events);assert.deepEqual(after.marks,before.marks);
  assert.equal(after.repertoire.meetings.length,4);assert.equal(after.repertoire.meetings.find(m=>m.id==='meeting-2').items[0].conductedBy,'Архивный дирижёр');
  assert.deepEqual(after.repertoire.meetings.filter(m=>m.id!=='meeting-2'),before.repertoire.meetings.filter(m=>m.id!=='meeting-2'));
  await cmd('schedule',{from:scheduleFrom,weekdays:[2,4],time:'19:00'});
  await page.reload();await closePwa();await nav();await november();assert.equal(await page.locator('.repertoire-column-heading').count(),9);
  assert.deepEqual(errors,[]);fs.writeFileSync(`/work/outputs/columns-${engine.name()}.json`,JSON.stringify({passed:true,geometry,saveReload:true,archivePreserved:true,twoRehearsalDays:true},null,2));console.log('PASS monthly columns:',engine.name(),widths);
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
