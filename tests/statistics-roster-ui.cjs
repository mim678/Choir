const {chromium,webkit}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const base=process.env.BASE_URL||'http://localhost:18610';
(async()=>{
 const {initial,publicReport}=await import('../lib/domain.mjs');
 const s=initial('Проверка таблицы'),phase=(from,status,level='main')=>({from,status,level,scope:'all',reason:''});
 s.share.names=true;s.share.enabled=true;
 s.members=[
  ['a','Анна Активная',[phase('2025-01-01','active')]],
  ['old','Олег Раньше',[phase('2025-01-01','active'),phase('2025-12-01','left')]],
  ['left','Лев Выбыл',[phase('2025-01-01','active'),phase('2026-06-01','left')]],
  ['new','Нина Новая',[phase('2026-06-01','active')]],
  ['pause','Полина Пауза',[phase('2025-01-01','active','trial'),phase('2026-06-01','paused','trial')]],
  ['trial','Тимофей Испытание',[phase('2025-01-01','active','trial')]],
  ['blank','Виктор Безотметок',[phase('2025-01-01','active'),phase('2026-06-01','left')]],
 ].map(([id,name,history])=>({id,name,voice:'Сопрано',history}));
 s.events=[['old','2025-01-09','rehearsal'],['jan','2026-01-09','rehearsal'],['jul','2026-07-30','rehearsal'],['concert','2026-08-01','concert']].map(([id,date,kind])=>({id,date,kind,time:'19:00',title:'Спевка',status:'held',source:'import'}));
 s.marks={old:{old:['present',false,null]},jan:{a:['present',false,null],left:['absent',false,null]},jul:{a:['present',false,null],new:['present',false,null],trial:['present',false,null]}};
 const engine=process.env.BROWSER_NAME==='webkit'?webkit:chromium,browser=await engine.launch({headless:true,args:engine===chromium?['--no-sandbox']:[]});
 const results=[],errors=[];let writes=0;
 try{
 for(const publicMode of [false,true]){
 const context=await browser.newContext({viewport:{width:390,height:1000},serviceWorkers:'block'}),page=await context.newPage();page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/api/**',async route=>{
  const req=route.request(),u=new URL(req.url());if(req.method()!=='GET'){writes++;return route.abort();}
  let data;if(u.pathname==='/api/me')data={id:'qa'};
  else if(u.pathname==='/api/choirs')data={choirs:[{id:'qa',name:s.name,owner:'qa'}]};
  else if(u.pathname==='/api/choirs/qa')data={id:'qa',revision:1,owner:true,state:s,songTitles:[]};
  else if(u.pathname.startsWith('/api/public/'))data=publicReport(s,u.searchParams.get('from')||'2026-01-01',u.searchParams.get('to')||'2026-12-31');
  else throw Error('Unexpected API '+u.pathname);
  return route.fulfill({json:data});
 });
 const nav=async name=>{await page.locator('.topbar').waitFor();if(await page.locator('.mobile-menu').isVisible())await page.locator('.mobile-menu').click();await page.locator('.sidebar nav').getByRole('button',{name,exact:true}).click()};
 await page.goto(base+(publicMode?'/?share='+s.share.token+'&from=2026-01-01&to=2026-12-31':'/'));
 await page.getByRole('button',{name:'Закрыть уведомление об установке'}).click();
 if(!publicMode)await nav('Статистика');await page.locator('.attendance-matrix').waitFor();
 const row=name=>page.locator('.attendance-matrix tbody tr').filter({hasText:name});
 for(const width of [320,390,1440]){
  await page.setViewportSize({width,height:1000});
  assert.equal(await row('Олег Раньше').count(),0);assert.equal(await row('Виктор Безотметок').count(),0);
  assert.equal(await row('Лев Выбыл').count(),1);assert.equal(await row('Лев Выбыл').locator('td').nth(1).innerText(),'×');
  for(const i of [2,3])assert.equal(await row('Лев Выбыл').locator('td').nth(i).innerHTML(),'');
  assert.equal(await row('Нина Новая').locator('td').nth(1).innerHTML(),'');
  assert.equal(await row('Тимофей Испытание').locator('td').nth(3).innerHTML(),'');
  if(!publicMode)assert.equal(await row('Полина Пауза').locator('td').nth(2).innerText(),'П');
  assert.equal(await page.locator('.attendance-matrix tbody .mark-left,.attendance-matrix tbody .mark-notJoined,.attendance-matrix tbody .mark-excluded,.attendance-matrix tbody .mark-trial').count(),0);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.screenshot({path:path.join(process.cwd(),'outputs',`roster-1678-${process.env.STAGE||'preview'}-${engine.name()}-${publicMode?'public':'private'}-${width}.png`),fullPage:true,animations:'disabled'});
 }
 await page.getByRole('button',{name:'На весь экран',exact:true}).click();assert.equal(await row('Нина Новая').locator('td').nth(1).innerHTML(),'');assert.equal(await row('Олег Раньше').count(),0);await page.keyboard.press('Escape');
 await page.getByLabel('Найти участника в статистике').fill('Олег');assert.equal(await page.locator('.attendance-matrix tbody tr').count(),0);
 await page.getByLabel('Найти участника в статистике').fill('');
 await page.getByRole('button',{name:'2025',exact:true}).click();await row('Олег Раньше').waitFor();assert.equal(await row('Лев Выбыл').count(),0);
 await page.getByRole('button',{name:'2026',exact:true}).click();await row('Лев Выбыл').waitFor();assert.equal(await row('Олег Раньше').count(),0);
 if(!publicMode){
  await page.getByRole('tab',{name:'По участникам',exact:true}).click();await page.getByRole('button',{name:'Даты посещений: Олег Раньше',exact:true}).click();await page.locator('.person-history').getByText('Выбыл',{exact:true}).first().waitFor();
  await nav('Состав');await page.getByRole('heading',{name:'Состав хора',exact:true}).waitFor();
  for(const width of [320,390,1440]){await page.setViewportSize({width,height:1000});assert.match(await page.getByLabel('Статистика состава').innerText(),/На испытательном сроке: 1/);assert.match(await page.getByLabel('Статистика состава').innerText(),/Всего в составе: 3/);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.screenshot({path:path.join(process.cwd(),'outputs',`roster-1678-${process.env.STAGE||'preview'}-${engine.name()}-roster-${width}.png`),fullPage:true,animations:'disabled'})}
  await page.getByLabel('Поиск участника',{exact:true}).fill('Нина');assert.match(await page.getByLabel('Статистика состава').innerText(),/На испытательном сроке: 1/);
 }
 results.push({publicMode,widths:[320,390,1440],blankCells:true,yearFilter:true,search:true,fullscreen:true,historyPreserved:true});await context.close();
 }
 assert.equal(writes,0);assert.deepEqual(errors,[]);fs.writeFileSync(`outputs/roster-1678-${process.env.STAGE||'preview'}-${engine.name()}.json`,JSON.stringify({passed:true,results,writes,errors}));console.log('PASS '+engine.name()+': blank cells, empty former members by year, trial count, private/public, 320/390/1440, no writes');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
