// Read-only browser fixtures; never sends writes to the application server.
const {chromium,webkit}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs');
const base=process.env.BASE_URL||'http://127.0.0.1:18610',stage=process.env.STAGE||'preview',out='outputs/analytics-1732';
(async()=>{
 const {initial,publicReport}=await import('../lib/domain.mjs');
 const state=initial('Проверка аналитики');state.lateEnabled=true;
 const voices=['Сопрано','Альт','Тенор','Бас'];
 state.members=Array.from({length:16},(_,i)=>({id:'m'+i,name:i===0?'Александра Константинопольская':`${voices[i%4]} Участник ${String(i).padStart(2,'0')}`,voice:voices[i%4],history:[{from:'2024-01-01',status:'active',level:i===1?'trial':'main'}]}));
 state.members[15].history.push({from:'2026-01-01',status:'left',level:'main'});
 state.events=[];state.marks={};state.repertoire={meetings:[]};state.singing={days:[]};
 for(const year of [2024,2025,2026])for(let month=1;month<=11;month++){
  const date=`${year}-${String(month).padStart(2,'0')}-05`,id=`e${year}-${month}`;
  state.events.push({id,date,time:'19:00',kind:'rehearsal',status:month===4?'cancelled':'held',source:'extra',title:'Спевка'});
  state.marks[id]=Object.fromEntries(state.members.map((m,i)=>[m.id,[i%5===2?'absent':'present',i===0||(year===2025&&i===3),i===0?(month%3?7:null):null]]));
  state.repertoire.meetings.push({id:'r'+id,date,kind:'service',participation:'yes',items:[{id:'s1',title:'Великий Бог'},{id:'s2',title:month%2?'Господь — Пастырь мой':'Слава Господу'}]});
  state.singing.days.push({id:'s'+id,date,items:[{id:'x',value:'1 Том 5 — Песня общего пения'}]});
 }
 state.repertoire.meetings.push({id:'old-repertoire',date:'2022-01-02',kind:'service',participation:'yes',items:[{id:'old-song',title:'Архивное произведение'}]});
 state.singing.days.push({id:'old-singing',date:'2021-02-01',items:[{id:'old-common',value:'Общее пение из архива'}]});
 const results=[];
 for(const engine of [chromium,webkit]){
  const browser=await engine.launch({args:engine===chromium?['--no-sandbox']:[]});
  try{for(const width of [320,390,1024,1440]){
   const context=await browser.newContext({viewport:{width,height:1000},serviceWorkers:'block',reducedMotion:'reduce',hasTouch:width<=390});
   const page=await context.newPage(),errors=[],writes=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(15000);
   await page.clock.setFixedTime(new Date('2026-11-22T12:00:00Z'));
   await context.addInitScript(()=>{sessionStorage.setItem('choir:pwa-dismissed','1')});
   await context.route('**/api/**',route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname;
    if(req.method()!=='GET'){writes.push(path);return route.fulfill({status:500,json:{error:'Writes forbidden'}})}
    if(path==='/api/me')return route.fulfill({json:{id:'analytics-demo'}});
    if(path==='/api/choirs')return route.fulfill({json:{choirs:[{id:'c',name:state.name,owner:true}]}});
    if(path==='/api/choirs/c')return route.fulfill({json:{id:'c',revision:1,owner:true,state,songTitles:[],singingTitles:[]}});
    if(path==='/api/public/demo')return route.fulfill({json:publicReport(state,url.searchParams.get('from'),url.searchParams.get('to'))});
    return route.fulfill({status:404,json:{error:'Unexpected '+path}});
   });
   await page.goto(base);await page.locator('.sidebar').waitFor({state:'attached'});
   await page.getByRole('button',{name:'Закрыть уведомление об установке',exact:true}).click();
   const nav=async name=>{if(width<=760)await page.getByRole('button',{name:'Открыть меню'}).click();await page.locator('.sidebar').getByRole('button',{name,exact:true}).click()};
   await nav('Состав');await page.getByRole('heading',{name:'Состав хора'}).waitFor();
   assert.equal(await page.locator('.members-grid .member-row').count(),15);
   assert.equal(await page.locator('.members-grid').evaluate(e=>getComputedStyle(e).gridTemplateColumns.split(' ').length),width>=1024?4:width<359?1:2);
   const filters=page.getByRole('group',{name:'Фильтр состава по партии'});
   if(width>=1024){const a=await page.getByLabel('Поиск участника',{exact:true}).boundingBox(),b=await filters.boundingBox();assert.ok(Math.abs(a.y-b.y)<5,'search and voices on one row')}
   await filters.getByRole('button',{name:'Сопрано',exact:true}).click();assert.equal(await page.locator('.members-grid .member-row').count(),4);
   await page.getByLabel('Поиск участника',{exact:true}).fill('Александра');assert.equal(await page.locator('.members-grid .member-row').count(),1);
   await page.getByLabel('Поиск участника',{exact:true}).fill('несуществующее');await page.getByText('Никого не найдено',{exact:true}).waitFor();
   await page.getByLabel('Поиск участника',{exact:true}).fill('');await filters.getByRole('button',{name:'Сопрано',exact:true}).click();
   await page.getByLabel('Показать выбывших',{exact:true}).check();assert.equal(await page.locator('.members-grid .member-row').count(),16);
   assert.ok((await page.locator('.members-grid .badge').allTextContents()).includes('Активный'));
   if(width===1440||width===390)await page.screenshot({path:`${out}/${stage}-${engine.name()}-${width}-roster.png`,fullPage:true});
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'roster overflow');
   await nav('Статистика');assert.equal(await page.getByRole('button',{name:'2021',exact:true}).count(),1);assert.equal(await page.getByRole('tab').count(),5);await page.getByRole('tab',{name:'Опоздания',exact:true}).click();await page.locator('.late-table').waitFor();
   assert.equal(await page.locator('.late-table tbody tr').count(),2);
   assert.match(await page.locator('.late-table tbody tr').first().innerText(),/Александра/);
   await page.getByRole('button',{name:'Улучшились',exact:true}).click();assert.match(await page.locator('.late-table tbody tr').first().innerText(),/Бас Участник 03/);
   await page.getByLabel('Поиск в опозданиях').fill('Александра');assert.equal(await page.locator('.late-table tbody tr').count(),1);
   await page.locator('.late-table summary').click();assert.equal(await page.locator('.late-table li').count(),10);
   if(width===1440||width===390)await page.screenshot({path:`${out}/${stage}-${engine.name()}-${width}-late.png`,fullPage:true});
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'late overflow');
   await page.getByRole('tab',{name:'Графики',exact:true}).click();await page.getByRole('heading',{name:'Динамика посещаемости',exact:true}).waitFor();await page.locator('.recharts-surface').first().waitFor();
   await page.getByRole('button',{name:'Показать значения',exact:true}).first().click();assert.equal(await page.locator('.chart-data tbody tr').count(),11);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'charts overflow');
   await page.getByRole('button',{name:'По годам',exact:true}).click();assert.equal(await page.locator('.chart-data tbody tr').count(),1);
   await page.getByRole('button',{name:'Вся история',exact:true}).click();assert.equal(await page.getByRole('tab',{name:'Графики',exact:true}).getAttribute('aria-selected'),'true');
   await page.getByLabel('Первый год').selectOption('2026');await page.getByLabel('Второй год').selectOption('2025');await page.getByLabel('Показатель сравнения лет').selectOption('lateRate');
   await page.getByRole('button',{name:'По месяцам',exact:true}).click();
   assert.ok(await page.locator('.chart-card').count()>=15);await page.locator('.charts-report').scrollIntoViewIfNeeded();
   if(width===1440||width===390){await page.evaluate(()=>window.scrollTo(0,350));await page.screenshot({path:`${out}/${stage}-${engine.name()}-${width}-charts.png`});await page.locator('.chart-card').first().screenshot({path:`${out}/${stage}-${engine.name()}-${width}-chart-detail.png`});}
   await page.getByRole('button',{name:'2025',exact:true}).click();assert.equal(await page.getByRole('tab',{name:'Графики',exact:true}).getAttribute('aria-selected'),'true');
   assert.equal(await page.getByRole('heading',{name:'Сравнение лет по месяцам',exact:true}).count(),1);
   await page.getByRole('button',{name:'2022',exact:true}).click();await page.getByRole('heading',{name:'Репертуар: спели и разучивали',exact:true}).waitFor();assert.equal(await page.getByText('В этом периоде нет завершённых встреч',{exact:true}).count(),0);
   await page.goto(base+'/?share=demo&from=2025-01-01&to=2025-12-31');await page.getByRole('button',{name:'Закрыть уведомление об установке',exact:true}).click();await page.getByRole('tab',{name:'Опоздания',exact:true}).click();assert.equal(await page.locator('.late-table').count(),0);assert.equal(await page.getByText('Александра Константинопольская',{exact:true}).count(),0);
   await page.getByRole('tab',{name:'Графики',exact:true}).click();await page.getByRole('heading',{name:'Динамика посещаемости',exact:true}).waitFor();assert.equal(await page.getByText('Чаще всего исполняли',{exact:true}).count(),0);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'public overflow');
   assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);results.push({engine:engine.name(),width,roster:true,late:true,charts:true,privacy:true,errors,writes});await context.close();
  }}finally{await browser.close()}
 }
 fs.writeFileSync(`${out}/${stage}-ui-results.json`,JSON.stringify(results,null,2));console.log(JSON.stringify(results));
})().catch(e=>{console.error(e);process.exit(1)});
