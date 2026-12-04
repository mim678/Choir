const {chromium,webkit}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
const base=process.env.BASE_URL||'http://127.0.0.1:18610',stage=process.env.STAGE||'preview',live=stage==='live',out='outputs/autosave-1737';
assert.ok(live||new URL(base).hostname==='127.0.0.1','Real writes are allowed only in the disposable runtime');
(async()=>{
 const {initial,applyCommand}=await import('../lib/domain.mjs'),{permissionsAt}=await import('../lib/permissions.mjs');
 const results=[];fs.mkdirSync(out,{recursive:true});
 for(const engine of [chromium,webkit]){
  const browser=await engine.launch({headless:true,args:engine===chromium?['--no-sandbox']:[]});
  try{
   const context=await browser.newContext({viewport:{width:390,height:950},hasTouch:true,serviceWorkers:'block',reducedMotion:'reduce'}),page=await context.newPage();
   page.setDefaultTimeout(15000);await page.clock.setFixedTime(new Date('2026-11-22T12:00:00Z'));
   await context.addInitScript(()=>Object.defineProperty(navigator,'onLine',{get:()=>window.testOnline!==false}));
   async function network(online){
    await context.setOffline(!online);
    await page.evaluate(value=>{window.testOnline=value;window.dispatchEvent(new Event(value?'online':'offline'));},online);
   }
   const errors=[],dialogs=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',async d=>{dialogs.push(d.message());await d.accept()});
   let id='qa',mock={id,owner:true,revision:0,state:initial('Проверка автосохранения'),songTitles:[]},delay=0,failNext=false,requests=0,concurrent=0,maxConcurrent=0;
   const request=async(path,data)=>context.request.fetch(base+'/api/'+path,{method:data?'POST':'GET',headers:{Origin:base},data});
   const api=async(path,data)=>{const r=await request(path,data);assert.ok(r.ok(),await r.text());return r.json()};
   const doc=async()=>live?structuredClone(mock):api('choirs/'+id);
   function mockCommand(cmd){mock={...mock,revision:mock.revision+1,state:applyCommand(mock.state,cmd,'qa',true)}}
   const command=async(type,payload)=>{const d=await doc(),cmd={id:crypto.randomUUID(),revision:d.revision,type,payload};if(live)mockCommand(cmd);else await api('choirs/'+id+'/command',cmd)};
   if(!live){
    const auth=await context.request.post(base+'/auth/login',{headers:{Origin:base},form:{email:`repertoire-autosave-${engine.name()}-${Date.now()}@example.test`,password:'test-password-2026',action:'register'},maxRedirects:0});assert.equal(auth.status(),303);await context.addCookies((await context.cookies()).map(c=>({...c,expires:-1})));
    ({id}=await api('choirs',{collectiveType:'choir',name:'Проверка автосохранения'}));
   }
   await command('event',{eventId:'a',date:'2026-11-22',time:'10:00',kind:'service',title:'Собрание'});
   await command('event',{eventId:'b',date:'2026-11-26',time:'19:00',kind:'rehearsal',title:'Спевка'});
   await command('event',{eventId:'c',date:'2026-11-22',time:'17:00',kind:'service',title:'Собрание'});
   await page.route('**/api/**',async route=>{
    const req=route.request(),path=new URL(req.url()).pathname;
    if(req.method()==='POST'){
     assert.equal(path,'/api/choirs/'+id+'/command');requests++;concurrent++;maxConcurrent=Math.max(maxConcurrent,concurrent);
     const wait=delay;delay=0;
     try{
      if(wait)await new Promise(r=>setTimeout(r,wait));
      if(failNext){failNext=false;return await route.fulfill({status:422,json:{error:'Проверка ошибки связи'}})}
      if(live){try{mockCommand(req.postDataJSON());return await route.fulfill({json:{ok:true}})}catch(e){return await route.fulfill({status:e.status||400,json:{error:e.message}})}}
      const response=await route.fetch();return await route.fulfill({response});
     }finally{concurrent--}
    }
    if(!live)return route.continue();
    assert.equal(req.method(),'GET');return route.fulfill({json:path==='/api/me'?{id:'qa'}:path==='/api/choirs'?{choirs:[{id,name:mock.state.name}]}:mock});
   });
   const nav=async name=>{if(page.viewportSize().width<=760&&!await page.locator('.sidebar').evaluate(e=>e.classList.contains('open')))await page.getByRole('button',{name:'Открыть меню',exact:true}).click();await page.locator('.sidebar').getByRole('button',{name,exact:true}).click();await page.waitForFunction(()=>innerWidth>760||!document.querySelector('.sidebar').classList.contains('open'))};
   const editor=page.getByRole('region',{name:'Репертуар на дату'}),input=n=>editor.getByRole('combobox',{name:'Произведение '+n,exact:true}),conductor=n=>editor.getByLabel('Дирижер '+n,{exact:true});
   const day=date=>page.locator('.repertoire-day[data-date="'+date+'"]');
   const saved=async()=>{await editor.getByRole('status').filter({hasText:/^Сохранено автоматически$/}).waitFor()};
   const current=async eventId=>(await doc()).state.repertoire?.meetings.find(m=>m.eventId===eventId);
   async function open(){await page.goto(base);await page.addLocatorHandler(page.locator('.pwa-install-close'),el=>el.click());await page.locator('.sidebar').waitFor({state:'attached'});await nav('Исполняемый репертуар')}
   async function addSong(title,name=''){await editor.getByRole('button',{name:'Добавить произведение',exact:true}).click();const n=await editor.locator('tbody tr').count();await input(n).fill(title);if(name)await conductor(n).fill(name);await saved()}
   await open();await day('2026-11-22').click();assert.equal(await editor.getByRole('button',{name:'Сохранить репертуар',exact:true}).count(),0);
   // A virtual attendance meeting becomes a durable repertoire entry without a save button.
   await addSong('Первая песня','Анна');assert.equal((await current('a')).items[0].conductedBy,'Анна');assert.equal((await doc()).state.repertoire.meetings.length,1);
   for(const width of [320,390,1440]){
    await page.setViewportSize({width,height:950});await conductor(1).fill('Дирижёр '+width);await editor.getByLabel('Примечание',{exact:true}).fill('Примечание '+width);await saved();
    assert.equal((await current('a')).notes,'Примечание '+width);assert.equal((await current('a')).items[0].conductedBy,'Дирижёр '+width);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    if(width!==320)await editor.screenshot({path:`${out}/${stage}-${engine.name()}-${width}.png`});
   }
   // Later typing remains enabled and cannot be replaced by an older response.
   delay=950;await input(1).fill('Первая правка');await editor.getByRole('status').filter({hasText:'Сохраняем…'}).waitFor();assert.equal(await input(1).isEnabled(),true);
   await input(1).fill('Последняя правка');await conductor(1).fill('Павел');await editor.getByLabel('Примечание',{exact:true}).fill('Во время запроса');await saved();
   assert.equal((await current('a')).items[0].title,'Последняя правка');assert.equal((await current('a')).items[0].conductedBy,'Павел');assert.equal((await current('a')).notes,'Во время запроса');assert.equal(await input(1).inputValue(),'Последняя правка');
   // Immediate day/meeting/month/subtab navigation flushes pending edits.
   await input(1).fill('Перед переходом');await day('2026-11-26').click();await editor.getByRole('heading',{name:/26 ноября/}).waitFor();assert.equal((await current('a')).items[0].title,'Перед переходом');
   await addSong('Песня спевки','Иван');assert.equal((await current('b')).items[0].rehearsedBy,'Иван');
   await day('2026-11-22').click();await input(1).fill('Первое собрание');await editor.getByRole('group',{name:'Встречи на дату'}).getByRole('button',{name:/^Собрание 2/}).click();await editor.getByText('Произведения пока не добавлены.',{exact:true}).waitFor();assert.equal((await current('a')).items[0].title,'Первое собрание');
   await addSong('Второе собрание');assert.equal((await current('c')).items[0].title,'Второе собрание');assert.equal((await doc()).state.repertoire.meetings.length,3);
   await input(1).fill('Перед новым месяцем');await page.getByRole('button',{name:'Следующий месяц',exact:true}).click();await editor.waitFor({state:'hidden'});assert.equal((await current('c')).items[0].title,'Перед новым месяцем');
   await page.getByRole('button',{name:'Предыдущий месяц',exact:true}).click();await day('2026-11-22').click();await input(1).fill('Перед отчётом');await page.getByRole('navigation',{name:'Разделы репертуара'}).getByRole('button',{name:'Общий репертуар',exact:true}).click();await editor.waitFor({state:'hidden'});assert.equal((await current('a')).items[0].title,'Перед отчётом');
   await page.getByRole('button',{name:'К календарю',exact:true}).click();await day('2026-11-22').click();
   // Main tabs keep the dirty editor mounted until the background save settles.
   delay=700;await input(1).fill('После смены раздела');await nav('Посещаемость');await page.waitForTimeout(1500);await open();await day('2026-11-22').click();assert.equal(await input(1).inputValue(),'После смены раздела');
   // Definitive server rejection: no retry loop, no discarded draft, explicit retry works.
   failNext=true;await input(1).fill('После повторной отправки');await editor.getByRole('alert').waitFor();const count=requests;await page.waitForTimeout(800);assert.equal(requests,count);assert.equal(await input(1).inputValue(),'После повторной отправки');
   await editor.getByRole('button',{name:'Повторить',exact:true}).click();await saved();assert.equal((await current('a')).items[0].title,'После повторной отправки');
   // A conflicting device remains authoritative; navigation must keep the local draft.
   const before=await current('a');await command('repertoireSave',{meeting:{...before,notes:'Правка другого устройства'},beforeVersion:before.version});await editor.getByLabel('Примечание',{exact:true}).fill('Локальный конфликт');await editor.getByRole('alert').filter({hasText:'изменён на другом устройстве'}).waitFor();
   const conflictCount=requests;await page.waitForTimeout(800);assert.equal(requests,conflictCount);await day('2026-11-26').click();assert.equal(await editor.getByLabel('Примечание',{exact:true}).inputValue(),'Локальный конфликт');assert.equal((await current('a')).notes,'Правка другого устройства');
   assert.deepEqual(dialogs,[]);await editor.getByRole('button',{name:'Загрузить сохранённое',exact:true}).click();await page.waitForFunction(()=>document.querySelector('[aria-label="Примечание"]')?.value==='Правка другого устройства');
   // Clearing a title removes it from durable data, while its input row stays usable.
   await input(1).fill('');await saved();assert.equal((await current('a')).items.length,0);assert.equal(await input(1).count(),1);await input(1).fill('Возвращённая песня');await saved();assert.equal((await current('a')).items.length,1);
   if(!live){
    await network(false);await input(1).fill('После восстановления сети');await page.locator('.queue-banner').waitFor();await saved();assert.equal(await input(1).inputValue(),'После восстановления сети');await network(true);await page.locator('.queue-banner').waitFor({state:'hidden'});assert.equal((await current('a')).items[0].title,'После восстановления сети');
   }
   // Deleting while a save is in flight uses the acknowledged version and never resurrects.
   delay=850;await input(1).fill('Перед удалением');await editor.getByRole('status').filter({hasText:'Сохраняем…'}).waitFor();await editor.getByRole('button',{name:'Удалить встречу',exact:true}).click();await editor.getByRole('button',{name:'Подтвердить удаление',exact:true}).click();await editor.waitFor({state:'hidden'});await page.waitForTimeout(750);assert.equal(await current('a'),undefined);assert.equal((await doc()).state.events.find(e=>e.id==='a').deleted,true);
   await open();await day('2026-11-22').click();assert.equal(await input(1).inputValue(),'Перед новым месяцем');
   // A read-only helper receives no editable fields or autosave requests.
   const readOnlyDoc={...(await doc()),owner:false,access:permissionsAt('view')};
   await page.route('**/api/choirs/'+id,route=>route.fulfill({json:readOnlyDoc}));const beforeReadOnly=requests;await open();await day('2026-11-22').click();assert.equal(await input(1).isDisabled(),true);await page.waitForTimeout(600);assert.equal(requests,beforeReadOnly);
   assert.equal(maxConcurrent,1);assert.deepEqual(errors,[]);assert.equal(dialogs.length,1);
   results.push({engine:engine.name(),stage,requests,serial:true,rapidInput:true,dayAndMeetingNavigation:true,monthAndSubtabNavigation:true,mainTabAndReload:true,failureAndConflict:true,offline:!live,clearTitle:true,deleteDuringSave:true,readOnly:true,viewports:[320,390,1440]});await context.close();
  }finally{await browser.close()}
 }
 fs.writeFileSync(`${out}/${stage}-results.json`,JSON.stringify(results,null,2));console.log(JSON.stringify(results));
})().catch(e=>{console.error(e);process.exit(1)});
