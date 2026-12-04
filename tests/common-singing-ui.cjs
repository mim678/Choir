const {chromium,webkit}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
const base=process.env.BASE_URL||'http://127.0.0.1:18610',stage=process.env.STAGE||'preview',live=stage==='live';
assert.ok(live||new URL(base).hostname==='127.0.0.1');
const piece=(value,id='a')=>({id,value,regent:'',pianist:''});
const initial={name:'Общее пение — проверка',timezone:'Europe/Moscow',lateEnabled:false,members:[],events:[],marks:{},schedules:[],share:{enabled:false,names:false},editors:[],applied:[],audit:[],singing:{regents:['Анна','Дирижёр Пятый','Владимир','Олег','Глеб','Марк'],pianists:['Пётр','Мария','Сергей','Илья','Николай','Елена','Валерий'],settingsVersion:0,days:[{date:'2025-12-01',version:1,items:[piece('1')]},{date:'2026-01-01',version:1,items:[piece('1'),piece('Песня вне сборника','b')]}]}};
(async()=>{const results=[],{applyCommand}=await import('../lib/domain.mjs');
for(const engine of [chromium,webkit].filter(e=>!(process.env.ENGINE||process.env.BROWSER)||e.name()===(process.env.ENGINE||process.env.BROWSER))){
 const browser=await engine.launch({headless:true,args:engine===chromium?['--no-sandbox']:[]});
 try{
  const context=await browser.newContext({viewport:{width:390,height:850},hasTouch:true,serviceWorkers:'block'}),page=await context.newPage(),errors=[],dialogs=[];
  await context.addInitScript(()=>Object.defineProperty(navigator,'onLine',{get:()=>window.testOnline!==false}));
   const queueEmpty=()=>page.waitForFunction(()=>!Object.keys(localStorage).some(k=>k.startsWith('choir:outbox:')));
   const waitForPost=async(started)=>{for(let i=0;i<200&&requests===started;i++)await page.waitForTimeout(100);assert.ok(requests>started,await editor.innerText())};
   async function network(online){
    await context.setOffline(!online);
    await page.evaluate(value=>{window.testOnline=value;window.dispatchEvent(new Event(value?'online':'offline'));},online);
   }
   let acceptDialogs=true;page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>{dialogs.push(d.message());acceptDialogs?d.accept():d.dismiss()});
  let id='qa',mock={id,owner:true,revision:0,state:structuredClone(initial),songTitles:[]},delay=0,requests=0;
  const request=async(path,data)=>context.request.fetch(base+'/api/'+path,{method:data?'POST':'GET',headers:{Origin:base},data});
  const api=async(path,data)=>{const r=await request(path,data);assert.ok(r.ok(),await r.text());return r.json()};
  function mockCommand(cmd){mock={...mock,revision:mock.revision+1,state:applyCommand(mock.state,cmd,'qa',true)}}
  const doc=async()=>live?structuredClone(mock):api('choirs/'+id);
  const command=async(type,payload)=>{const d=await doc(),cmd={id:crypto.randomUUID(),revision:d.revision,type,payload};if(live)mockCommand(cmd);else await api('choirs/'+id+'/command',cmd)};
  if(live){await page.route('**/api/**',async route=>{
   const req=route.request(),p=new URL(req.url()).pathname;
   if(req.method()==='POST'){
    assert.equal(p,'/api/choirs/qa/command');requests++;
    const wait=delay;delay=0;if(wait)await new Promise(r=>setTimeout(r,wait));
    try{mockCommand(req.postDataJSON());return route.fulfill({json:{ok:true}})}catch(e){return route.fulfill({status:e.status||400,json:{error:e.message}})}
   }
   assert.equal(req.method(),'GET');return route.fulfill({json:p==='/api/me'?{id:'qa'}:p==='/api/choirs'?{choirs:[{id:'qa',name:initial.name}]}:mock});
  })}
  else{
   const auth=await context.request.post(base+'/auth/login',{headers:{Origin:base},form:{email:`autosave-${engine.name()}-${Date.now()}@example.test`,password:'test-password-2026',action:'register'},maxRedirects:0});assert.equal(auth.status(),303);await context.addCookies((await context.cookies()).map(c=>({...c,expires:-1})));
   ({id}=await api('choirs',{collectiveType:'choir',name:initial.name}));await command('import',{data:{format:'choir-import-v1',...initial}});
   await page.route('**/api/choirs/*/command',async route=>{requests++;const wait=delay;delay=0;if(wait)await new Promise(r=>setTimeout(r,wait));const response=await route.fetch();await route.fulfill({response})});
  }
  async function nav(name){if(page.viewportSize().width<=760&&!await page.locator('.sidebar').evaluate(e=>e.classList.contains('open')))await page.getByRole('button',{name:'Открыть меню',exact:true}).click();await page.locator('.sidebar').getByRole('button',{name,exact:true}).click();await page.waitForFunction(()=>innerWidth>760||document.querySelector('.sidebar').getBoundingClientRect().right<=0)}
  const tabs=page.getByRole('navigation',{name:'Разделы общего пения'}),editor=page.getByRole('region',{name:'Песни выбранного служения'});
  const input=n=>editor.getByRole('combobox',{name:'Песня '+n,exact:true});
  const role=(title,name)=>editor.getByRole('group',{name:title+' служения',exact:true}).getByRole('button',{name,exact:true});
  const sub=async name=>tabs.getByRole('button',{name,exact:true}).click();
  const saved=async()=>{try{await page.waitForFunction(()=>document.querySelector('.singing-save')?.textContent==='Сохранено автоматически');if(await page.evaluate(()=>navigator.onLine))await queueEmpty()}catch(e){console.log('SAVE DEBUG',engine.name(),await editor.innerText(),JSON.stringify((await doc()).state.singing.days.filter(x=>x.date==='2026-11-22')),requests);throw e}};
  async function open(){await page.goto(base);await page.addLocatorHandler(page.locator('.pwa-install-close'),el=>el.click());await page.locator('.month-calendar').waitFor();await nav('Общее пение')}
  await open();
  for(const [index,width] of [320,390,768,1440].entries()){
   const height=width===320?568:width===1440?900:850;await page.setViewportSize({width,height});await sub('Календарь');await page.getByLabel('Месяц общего пения').fill('2026-08');
   await page.locator(`.singing-day[data-date="2026-08-0${index+1}"]`).tap();await editor.waitFor();
   assert.equal(await editor.locator('.singing-row').count(),5);assert.equal(await page.locator('.singing-date-add').count(),0);
   assert.equal(await editor.getByRole('button',{name:/Сохранить|не указан|не выбран|Ещё служение/}).count(),0);
   assert.equal(await editor.locator('.singing-input-note,.singing-row-number,.singing-rows [placeholder]').count(),0);
   assert.equal(await editor.getByText(/Номер из 1 тома/).count(),0);
   assert.equal(await editor.locator('.singing-person-options [aria-pressed=true]').count(),0);
   const [one,two,three]=await editor.locator('.singing-value input').evaluateAll(elements=>elements.slice(0,3).map(e=>e.getBoundingClientRect().toJSON()));
   assert.ok(Math.abs(one.y-two.y)<1&&two.x>one.x&&three.y>one.y,JSON.stringify({engine:engine.name(),width,one,two,three}));
   await editor.getByRole('button',{name:'Номера',exact:true}).tap();await input(1).tap();assert.equal(await input(1).evaluate(e=>document.activeElement===e),true);assert.equal(await input(1).getAttribute('inputmode'),'numeric');
   await input(1).fill('001');await saved();assert.equal(await input(1).inputValue(),'001');
   await role('Регент','Анна').tap();await saved();assert.equal(await role('Регент','Анна').getAttribute('aria-pressed'),'true');await role('Регент','Анна').tap();await saved();assert.equal(await editor.locator('.singing-person-options [aria-pressed=true]').count(),0);
   await editor.getByRole('button',{name:'Названия',exact:true}).tap();assert.equal(await input(2).getAttribute('inputmode'),'text');await input(2).fill('Новая свободная песня');await saved();
   await editor.getByRole('button',{name:'Добавить строку',exact:true}).tap();assert.equal(await editor.locator('.singing-row').count(),6);await saved();
   const add=editor.getByRole('button',{name:'Добавить служение',exact:true}),addBounds=await add.boundingBox(),rowsBounds=await editor.locator('.singing-rows').boundingBox();assert.ok(addBounds.y>=rowsBounds.y+rowsBounds.height);assert.ok(addBounds.height>=40);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   if(width===1440){const calendar=await page.locator('.singing-calendar').boundingBox(),edit=await editor.boundingBox();assert.ok(edit.x>calendar.x+calendar.width)}
   const sundayColors=await page.locator('.singing-date-cell.is-sunday .singing-day>span').evaluateAll(es=>es.map(e=>getComputedStyle(e).color));assert.ok(sundayColors.length>=4);assert.ok(sundayColors.every(c=>c==='rgb(195, 38, 53)'));
   const trash=await editor.getByRole('button',{name:'Удалить служение',exact:true}).boundingBox(),keyboard=await editor.locator('.singing-keyboard').boundingBox();assert.ok(Math.abs(trash.y+trash.height/2-keyboard.y-keyboard.height/2)<2);
   await sub('Настройки');const [left,right]=await page.locator('.singing-people').evaluateAll(es=>es.map(e=>e.getBoundingClientRect().toJSON()));assert.ok(Math.abs(left.y-right.y)<1&&right.x>=left.x+left.width);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   await page.locator('.singing-settings').screenshot({path:`outputs/statistics-1718-settings-${stage}-${engine.name()}-${width}.png`});await sub('Календарь');
   await editor.screenshot({path:`outputs/autosave-1714-${stage}-${engine.name()}-${width}.png`});
   results.push({engine:engine.name(),width,layout:'pass',autosave:'pass'});
  }
  await page.setViewportSize({width:390,height:850});await page.getByLabel('Месяц общего пения').fill('2026-11');await page.locator('.singing-day[data-date="2026-11-22"]').tap();
  // Input stays enabled and later keystrokes survive an earlier, slow response.
  const before=requests;delay=900;await input(1).fill('1');await waitForPost(before);
  assert.equal(await input(1).isEnabled(),true);await input(1).fill('2');await input(2).fill('Собственная песня');await role('Регент','Анна').tap();await role('Пианист','Пётр').tap();await saved();
  let d=await doc(),day=d.state.singing.days.find(x=>x.date==='2026-11-22');assert.equal(day.items[0].value,'2');assert.equal(day.items[1].value,'Собственная песня');assert.equal(day.regent,'Анна');assert.equal(day.pianist,'Пётр');assert.ok(requests>=before+2);const firstId=day.id;
  // One touch must flush typing and create the next service, without a discard dialog.
  await input(1).fill('3');await editor.getByRole('button',{name:'Добавить служение',exact:true}).tap();await editor.getByRole('button',{name:'Служение 2',exact:true}).waitFor();await saved();
  assert.equal(await input(1).inputValue(),'');assert.equal(await editor.locator('.singing-person-options [aria-pressed=true]').count(),0);
  await input(1).fill('1');await role('Регент','Дирижёр Пятый').tap();await saved();
  d=await doc();let both=d.state.singing.days.filter(x=>x.date==='2026-11-22');assert.equal(both.length,2);assert.equal(both[0].id,firstId);assert.equal(both[0].items[0].value,'3');assert.equal(both[0].regent,'Анна');assert.equal(both[1].items[0].value,'1');assert.equal(both[1].regent,'Дирижёр Пятый');assert.equal(both[1].pianist,'');
  await editor.getByRole('button',{name:'Служение 1',exact:true}).tap();assert.equal(await input(2).inputValue(),'Собственная песня');
  // Empty dates can also acquire two durable, separately selectable services.
  await page.locator('.singing-day[data-date="2026-11-23"]').tap();await editor.getByRole('button',{name:'Добавить служение',exact:true}).tap();await editor.getByRole('button',{name:'Служение 2',exact:true}).waitFor();await saved();assert.equal((await doc()).state.singing.days.filter(x=>x.date==='2026-11-23').length,2);
  await page.locator('.singing-day[data-date="2026-11-22"]').tap();await input(2).fill('Сохранилось при переходе');await nav('Посещаемость');await page.waitForTimeout(1100);await nav('Общее пение');
  await page.getByLabel('Месяц общего пения').fill('2026-11');await page.locator('.singing-day[data-date="2026-11-22"]').tap();await saved();assert.equal(await input(2).inputValue(),'Сохранилось при переходе');
  await open();await page.getByLabel('Месяц общего пения').fill('2026-11');await page.locator('.singing-day[data-date="2026-11-22"]').tap();assert.equal(await input(2).inputValue(),'Сохранилось при переходе');
  await sub('Что пели');await page.getByRole('textbox',{name:'Поиск песен общего пения'}).fill('сохранилось');assert.equal(await page.locator('.singing-result').count(),1);await page.locator('.singing-result summary').click();await page.getByRole('button',{name:'22.11.2026 · Служение 1',exact:true}).tap();assert.equal(await input(1).inputValue(),'3');
  // No invalid number reaches the server; correcting it resumes autosave.
  const previous=requests;await input(1).fill('99999');await page.waitForTimeout(700);assert.equal(requests,previous);try{await editor.getByText('Проверьте номер песни',{exact:true}).first().waitFor()}catch(e){console.log('INVALID DEBUG',await input(1).inputValue(),await editor.innerText());await page.screenshot({path:'outputs/autosave-1714-invalid-failure.png',fullPage:true});throw e};await input(1).fill('4');await saved();
  // Network loss keeps input; online event retries automatically.
  await network(false);await input(2).fill('После восстановления сети');await saved();assert.equal(await input(2).inputValue(),'После восстановления сети');await network(true);await queueEmpty();assert.equal((await doc()).state.singing.days.find(x=>x.id===firstId).items[1].value,'После восстановления сети');
  // The same row was changed differently on the server. Compare both values and adopt the server version.
  d=await doc();day=d.state.singing.days.find(x=>x.id===firstId);
  await command('singingSave',{day:{...day,items:[{...day.items[0],value:'5'}]},beforeVersion:day.version});
  await input(1).fill('6');
  const conflict=page.getByRole('dialog',{name:'Какую версию сохранить?'});
  await conflict.getByText('6',{exact:true}).first().waitFor();await conflict.getByText('5',{exact:true}).first().waitFor();
  assert.deepEqual(dialogs,[]);await conflict.getByRole('button',{name:'Оставить версию с сервера'}).tap();
  await page.waitForFunction(()=>document.querySelector('[aria-label="Песня 1"]')?.value==='5');await queueEmpty();
  await input(1).fill('7');await saved();assert.equal((await doc()).state.singing.days.find(x=>x.id===firstId).items[0].value,'7');
  await editor.getByRole('button',{name:'Очистить строку 1',exact:true}).tap();await saved();assert.equal((await doc()).state.singing.days.find(x=>x.id===firstId).items.length,0);
  // A future calendar date is still a performed song, with numeric and text entries and duplicate suppression.
  await page.getByLabel('Месяц общего пения').fill('2027-01');await page.locator('.singing-day[data-date="2027-01-03"]').tap();
  await input(1).fill('1');await input(2).fill('Будущая записанная песня');await input(3).fill('001');await role('Регент','Анна').tap();await role('Пианист','Пётр').tap();await saved();
  const futureId=(await doc()).state.singing.days.find(x=>x.date==='2027-01-03').id;
  assert.equal(await page.locator('.singing-date-cell.is-selected.is-sunday .singing-day>span').evaluate(e=>getComputedStyle(e).color),'rgb(195, 38, 53)');
  await sub('Что пели');await page.getByRole('textbox',{name:'Поиск песен общего пения'}).fill('');await page.getByLabel('Период статистики пения').selectOption('2027');
  assert.deepEqual(await page.locator('.singing-summary strong').allTextContents(),['2','2','1','2']);assert.equal(await page.locator('.singing-result').count(),2);assert.equal(await page.getByText('Пока не исполняли',{exact:true}).count(),0);assert.equal(await page.locator('.singing-result').filter({hasText:/план|дн. назад/}).count(),0);
  for(const title of ['Регенты','Пианисты','По месяцам'])await page.locator('.singing-breakdown').getByText(title,{exact:true}).click();
  for(const name of ['Анна','Пётр']){const row=page.locator('.singing-breakdown tr').filter({has:page.getByRole('rowheader',{name,exact:true})});assert.deepEqual(await row.locator('td').allTextContents(),['1','2'])}
  await page.locator('.singing-report').screenshot({path:`outputs/statistics-1718-report-${stage}-${engine.name()}.png`});
  await page.getByLabel('Период статистики пения').selectOption('2025');assert.deepEqual(await page.locator('.singing-summary strong').allTextContents(),['1','1','1','1']);
  await page.getByLabel('Период статистики пения').selectOption('2027');await page.getByRole('button',{name:'Редко исполняемые',exact:true}).click();await page.getByRole('textbox',{name:'Поиск песен общего пения'}).fill('Будущая');assert.equal(await page.locator('.singing-result').count(),1);
  await page.locator('.singing-result summary').click();await page.getByRole('button',{name:'03.01.2027 · Служение 1',exact:true}).tap();assert.equal(await input(1).inputValue(),'1');
  acceptDialogs=false;await editor.getByRole('button',{name:'Удалить служение',exact:true}).tap();assert.equal(await editor.count(),1);assert.equal((await doc()).state.singing.days.find(x=>x.id===futureId).deleted,undefined);acceptDialogs=true;
  // Wait for an in-flight save, delete, then allow the debounce window to pass: no resurrection.
  const deleting=requests;delay=900;await input(1).fill('2');await waitForPost(deleting);await editor.getByRole('button',{name:'Удалить служение',exact:true}).tap();await editor.waitFor({state:'hidden'});await page.waitForTimeout(1000);
  d=await doc();assert.equal(d.state.singing.days.find(x=>x.id===futureId).deleted,true);assert.equal(d.state.singing.days.find(x=>x.id===futureId).items.length,0);
  await open();await sub('Что пели');await page.getByRole('textbox',{name:'Поиск песен общего пения'}).fill('Будущая');assert.equal(await page.locator('.singing-result').count(),0);
  // Stale deletion preserves another device's edits; loading then retrying removes only this service.
  await sub('Календарь');await page.getByLabel('Месяц общего пения').fill('2026-11');await page.locator('.singing-day[data-date="2026-11-22"]').tap();await editor.getByRole('button',{name:'Служение 2',exact:true}).tap();
  d=await doc();const other=d.state.singing.days.find(x=>x.date==='2026-11-22'&&x.id!==firstId);await command('singingSave',{day:{...other,items:[piece('4')]},beforeVersion:other.version});
  await editor.getByRole('button',{name:'Удалить служение',exact:true}).tap();
  await conflict.getByRole('button',{name:'Оставить версию с сервера'}).tap();await queueEmpty();
  await page.locator('.singing-day[data-date="2026-11-22"]').tap();await editor.getByRole('button',{name:'Служение 2',exact:true}).tap();
  assert.equal(await input(1).inputValue(),'4');
  await network(false);await editor.getByRole('button',{name:'Удалить служение',exact:true}).tap();await editor.waitFor({state:'hidden'});
  await network(true);await queueEmpty();
  d=await doc();assert.equal(d.state.singing.days.find(x=>x.id===other.id).deleted,true);assert.equal(d.state.singing.days.find(x=>x.id===firstId).deleted,undefined);
  // An unsaved invalid draft can be discarded without materializing a service.
  await page.locator('.singing-day[data-date="2026-11-24"]').tap();await input(1).fill('99999');await editor.getByRole('button',{name:'Удалить служение',exact:true}).tap();await editor.waitFor({state:'hidden'});await page.waitForTimeout(600);assert.equal((await doc()).state.singing.days.some(x=>x.date==='2026-11-24'),false);
  results.push({engine:engine.name(),allDatesPerformed:'pass',periods:'pass',roleStatistics:'pass',deleteCancel:'pass',deletePendingSave:'pass',deleteConflict:'pass',deleteOfflineRetry:'pass',deleteInvalidDraft:'pass'});
  d=await doc();assert.equal(d.state.events.length,0);assert.equal(d.state.repertoire,undefined);assert.deepEqual(errors,[]);
  if(!live){
   // Kill before the 450 ms debounce. A fresh launch, on a different group and
   // without ever opening this editor, must send the last input exactly once.
   const another=(await api('choirs',{collectiveType:'choir',name:'Другой коллектив'})).id;
   await page.addInitScript(()=>{
    for(const kind of ['pagehide','beforeunload','visibilitychange'])window.addEventListener(kind,e=>{
     if(window.simulateKill)e.stopImmediatePropagation();
    },true);
    const timer=window.setTimeout;
    window.setTimeout=(fn,ms,...args)=>window.simulateKill&&ms===450?0:timer(fn,ms,...args);
   });
   await open();await page.getByLabel('Месяц общего пения').fill('2026-11');
   await page.locator('.singing-day[data-date="2026-11-25"]').tap();
   await network(false);
   await page.evaluate(id=>{
    window.simulateKill=true;localStorage.setItem('choir:selected:'+localStorage.getItem('choir:last-user'),id);
   },another);
   await input(1).fill('Последний ввод без связи');
   const crashCommand=await page.evaluate(()=>{
    const key=Object.keys(localStorage).find(k=>k.startsWith('choir:editor-draft:'));
    if(!key||Object.keys(localStorage).some(k=>k.startsWith('choir:outbox:')))throw Error('Crash test did not interrupt the debounce');
    return JSON.parse(localStorage.getItem(key)).id;
   });
   if(engine===chromium){
    const session=await context.newCDPSession(page),crashed=page.waitForEvent('crash');
    void session.send('Page.crash').catch(()=>{});await crashed;
   }
   await page.close();await context.setOffline(false);
   const fresh=await context.newPage();await fresh.goto(base);await fresh.locator('.topbar').getByText('Другой коллектив',{exact:true}).waitFor();
   await fresh.waitForFunction(id=>!Object.keys(localStorage).some(k=>(k.startsWith('choir:editor-draft:')||k.startsWith('choir:outbox:'))&&localStorage.getItem(k)?.includes(id)),crashCommand);
   const restored=(await doc()).state;
   assert.equal(restored.singing.days.find(d=>d.date==='2026-11-25')?.items[0]?.value,'Последний ввод без связи');
   assert.equal(restored.applied.filter(id=>id===crashCommand).length,1);
   await fresh.close();
   results.push({engine:engine.name(),closedBeforeDebounce:'pass',recoveredWithoutOpeningEditor:'pass',exactlyOnce:'pass'});
  }
  console.log(engine.name(),'layout and autosave scenarios PASS');results.push({engine:engine.name(),slowSave:'pass',touchAdd:'pass',emptyServices:'pass',reload:'pass',navigation:'pass',invalid:'pass',offlineRetry:'pass',conflict:'pass',realApi:!live});
 }finally{await browser.close()}
}
fs.writeFileSync(`outputs/statistics-1718-${stage}-ui.json`,JSON.stringify({stage,results,realApi:!live,productionWrites:0},null,2));console.log(JSON.stringify({stage,passed:results.length,realApi:!live}));
})().catch(e=>{console.error(e);process.exit(1)});
