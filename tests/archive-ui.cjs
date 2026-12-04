const {chromium,webkit}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
const base=process.env.BASE_URL||'http://127.0.0.1:18611',stage=process.env.STAGE||'preview',out='outputs/compact-pdf-1736';
(async()=>{
 const {sample}=await import('./archive-fixture.mjs'),{permissionsAt,visibleState,commandAllowed}=await import('../lib/permissions.mjs'),{exportArchive}=await import('../lib/archive-data.mjs'),{applyCommand,statistics}=await import('../lib/domain.mjs'),{choirAnalytics}=await import('../lib/choir-analytics.mjs');
 const {assistantDirectory}=await import('../lib/assistant-collectives.mjs');
 const results=[];
 for(const engine of [chromium,webkit]){const browser=await engine.launch({args:engine===chromium?['--no-sandbox']:[]});try{for(const width of [390,1440]){
  let state=sample(35,12),owner=true,access=permissionsAt('edit'),revision=1;const writes=[];state.editors=['helper'];state.editorPermissions={helper:permissionsAt('view')};state.editorLabels={helper:'Иван'};
  console.log('scenario',engine.name(),width);
  const context=await browser.newContext({viewport:{width,height:1000},serviceWorkers:'block',acceptDownloads:true,reducedMotion:'reduce'}),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(15000);await page.clock.setFixedTime(new Date('2026-01-05T12:00:00Z'));
  await context.addInitScript(()=>Object.defineProperty(navigator,'onLine',{get:()=>true}));
  await context.route('**/api/**',async route=>{
   const req=route.request(),u=new URL(req.url()),path=u.pathname,actor=owner?'owner':'helper';
   const doc=()=>({id:'c',revision,owner,access,state:visibleState(state,access,owner),songTitles:[],singingTitles:[]});
   if(path==='/api/choirs/c/assistants'){
    if(!owner)return route.fulfill({status:403,json:{error:'Нет доступа'}});
    if(req.method()==='POST'){const p=req.postDataJSON();state=applyCommand(state,{id:crypto.randomUUID(),type:'editorAccess',payload:{userId:p.userId,permissions:p.grants.c,label:p.label}},actor,true);revision++;}
    return route.fulfill({json:{...assistantDirectory([{...state,id:'c',revision}],'c'),invite:state.invite?{token:state.invite,label:state.inviteLabel,grants:state.inviteCollectives}:null}});
   }
   if(req.method()==='GET'){
    if(path==='/api/support/status')return route.fulfill({json:{unread:0,enabled:false}});
    if(path==='/api/table-import/notifications')return route.fulfill({json:{notifications:[]}});
    if(path==='/api/me')return route.fulfill({json:{id:actor}});
    if(path==='/api/choirs')return route.fulfill({json:{choirs:[{id:'c',name:state.name}]}});
    if(path==='/api/choirs/c')return route.fulfill({json:doc()});
    if(path==='/api/choirs/c/stats'){const s=statistics(state,u.searchParams.get('from'),u.searchParams.get('to'));return route.fulfill({json:{...s,analytics:choirAnalytics(state,s)}})}
    if(path==='/api/choirs/c/export')return route.fulfill({json:exportArchive(state,{access,owner,revision,from:u.searchParams.get('from'),to:u.searchParams.get('to'),exportedAt:'2026-01-05T12:00:00Z'})});
   }
   if(path==='/api/choirs/c/command'&&req.method()==='POST'){
    const cmd=req.postDataJSON();writes.push({owner,type:cmd.type});try{assert.equal(commandAllowed(state,cmd.type,cmd.payload,actor,owner),true);state=applyCommand(state,cmd,actor,owner);revision++;return route.fulfill({json:{ok:true,revision}})}catch(e){return route.fulfill({status:e.status||400,json:{error:e.message}})}
   }
   throw Error('Unexpected request '+req.method()+' '+path);
  });
  const reload=async()=>{await page.goto(base);await page.locator('.sidebar').waitFor({state:'attached'});await page.getByRole('button',{name:'Закрыть уведомление об установке',exact:true}).click()};
  const nav=async name=>{if(width<761)await page.getByRole('button',{name:'Открыть меню',exact:true}).click();await page.locator('.sidebar').getByRole('button',{name,exact:true}).click()};
  await reload();await nav('Настройки');
  await page.getByRole('button',{name:'Помощники',exact:true}).click();
  const helpers=page.locator('section').filter({has:page.getByRole('heading',{name:'Помощники дирижёра',exact:true})}).first();
  await helpers.getByText('Новое приглашение',{exact:true}).click();const invite=helpers.locator('details').filter({has:page.getByText('Новое приглашение',{exact:true})});
  await invite.getByLabel('Имя для списка помощников').fill('Мария');await invite.getByLabel('Доступ: Посещаемость',{exact:true}).selectOption('view');await invite.getByLabel('Доступ: Исполняемый репертуар',{exact:true}).selectOption('edit');await invite.getByLabel('Доступ: Общее пение',{exact:true}).selectOption('edit');await invite.getByLabel('Доступ: Состав',{exact:true}).selectOption('none');await invite.getByRole('button',{name:'Создать приглашение',exact:true}).click();await helpers.getByLabel('Ссылка приглашения').waitFor();assert.equal(state.invitePermissions.repertoire,'edit');assert.equal(state.invitePermissions.attendance,'view');
  await helpers.getByText('Иван',{exact:true}).click();const person=helpers.locator('details').filter({has:page.getByText('Иван',{exact:true})});await person.getByLabel('Доступ: Состав',{exact:true}).selectOption('none');await person.getByRole('button',{name:'Сохранить права'}).click();await page.getByText('Права помощника сохранены',{exact:true}).waitFor();assert.equal(state.editorPermissions.helper.members,'none');
  await nav('Настройки');assert.equal(await page.locator('.sidebar').getByRole('button',{name:'Выгрузка и печать',exact:true}).count(),0);await page.locator('.content').getByRole('button',{name:'Выгрузка и печать',exact:true}).click();await page.getByRole('button',{name:'Вся история',exact:true}).click();await page.getByLabel('Начало архива').fill('2026-01-01');await page.getByLabel('Конец архива').fill('2026-12-31');
  assert.equal(await page.getByRole('checkbox',{name:/Подробности и справочники/}).isChecked(),false);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'export overflow');
  await page.screenshot({path:`${out}/${stage}-${engine.name()}-${width}-exports.png`,fullPage:true});
  for(const name of (width===1440&&engine===chromium?['Посещаемость','Исполняемый репертуар','Общее пение','Состав','Статистика','Настройки']:['Посещаемость','Исполняемый репертуар'])){
   const dl=page.waitForEvent('download');await page.getByRole('button',{name:'Скачать PDF: '+name,exact:true}).click();const download=await dl;await download.saveAs(`${out}/${stage}-${engine.name()}-${width}-${name}.pdf`);assert.ok(fs.readFileSync(`${out}/${stage}-${engine.name()}-${width}-${name}.pdf`).subarray(0,4).toString()==='%PDF');await page.getByText('Формируем файл… Для большого архива потребуется немного времени.',{exact:true}).waitFor({state:'hidden'});
  }
  if(width===1440&&engine===chromium){await page.getByRole('checkbox',{name:/Подробности и справочники/}).check();const pending=page.waitForEvent('download');await page.getByRole('button',{name:'Скачать PDF: Исполняемый репертуар',exact:true}).click();await (await pending).saveAs(`${out}/${stage}-detailed.pdf`);await page.getByRole('checkbox',{name:/Подробности и справочники/}).uncheck();}
  await page.locator('.content').getByRole('button',{name:'Настройки',exact:true}).click();await page.getByRole('heading',{name:'Настройки',exact:true}).waitFor();await page.locator('.content').getByRole('button',{name:'Выгрузка и печать',exact:true}).click();
  const dj=page.waitForEvent('download');await page.getByRole('button',{name:'Скачать все данные JSON',exact:true}).click();const down=await dj;await down.saveAs(`${out}/${stage}-${engine.name()}-${width}.json`);const raw=JSON.parse(fs.readFileSync(`${out}/${stage}-${engine.name()}-${width}.json`));assert.equal(raw.members.length,35);assert.equal(raw.repertoire.meetings.length,12);assert.equal(JSON.stringify(raw).includes(state.share.token),false);
  owner=false;access={...permissionsAt('none'),attendance:'view',repertoire:'edit',singing:'edit'};state.editorPermissions.helper=access;const originalMarks=JSON.stringify(state.marks);await reload();
  assert.equal(await page.locator('.sidebar').getByRole('button',{name:'Состав',exact:true}).count(),0);assert.equal(await page.locator('.sidebar').getByRole('button',{name:'Статистика',exact:true}).count(),0);
  const mark=page.getByRole('button',{name:/^Присутствует:/}).first();assert.equal(await mark.isDisabled(),true);assert.equal(await page.getByRole('button',{name:'Отметить остальных',exact:true}).count(),0);
  await nav('Исполняемый репертуар');await page.locator('.repertoire-day[data-date="2026-01-02"]').first().click();await page.getByLabel('Произведение 1',{exact:true}).fill('Разрешённая правка');await page.getByText('Сохранено автоматически',{exact:true}).last().waitFor();assert.equal(state.repertoire.meetings.find(m=>m.date==='2026-01-02').items[0].title,'Разрешённая правка');assert.equal(JSON.stringify(state.marks),originalMarks);assert.equal(await page.getByRole('button',{name:'Удалить встречу',exact:true}).count(),0);assert.equal(await page.getByRole('button',{name:'Удалить запись репертуара',exact:true}).count(),1);
  const originalEvents=JSON.stringify(state.events);await page.getByRole('button',{name:'Добавить собрание',exact:true}).click();await page.getByRole('dialog').getByLabel('Дата',{exact:true}).fill('2026-01-05');await page.getByRole('dialog').getByRole('button',{name:'Добавить',exact:true}).click();await page.getByRole('dialog').waitFor({state:'hidden'});assert.equal(JSON.stringify(state.events),originalEvents);assert.equal(JSON.stringify(state.marks),originalMarks);
  await nav('Общее пение');await page.locator('.singing-day[data-date="2026-01-01"]').click();assert.equal(await page.getByLabel('Песня 1',{exact:true}).isEnabled(),true);
  access=permissionsAt('view');state.editorPermissions.helper=access;await reload();await nav('Исполняемый репертуар');await page.locator('.repertoire-day[data-date="2026-01-02"]').first().click();assert.equal(await page.getByLabel('Произведение 1',{exact:true}).isDisabled(),true);
  await nav('Общее пение');await page.locator('.singing-day[data-date="2026-01-01"]').click();assert.equal(await page.getByLabel('Песня 1',{exact:true}).isDisabled(),true);assert.equal(await page.getByRole('button',{name:'Удалить служение',exact:true}).isDisabled(),true);
  await nav('Состав');await page.getByRole('button',{name:/^Посмотреть Участник 001/}).click();await page.getByText('Только просмотр состава',{exact:true}).waitFor();await page.getByRole('button',{name:'Закрыть',exact:true}).click();
  await nav('Статистика');await page.getByRole('tab',{name:'По датам',exact:true}).waitFor();
  await nav('Настройки');assert.equal(await page.locator('.sidebar').getByRole('button',{name:'Выгрузка и печать',exact:true}).count(),0);await page.locator('.content').getByRole('button',{name:'Выгрузка и печать',exact:true}).click();assert.equal(await page.getByRole('button',{name:'Скачать PDF: Настройки',exact:true}).count(),0);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.deepEqual(errors,[]);assert.ok(writes.filter(w=>!w.owner).every(w=>w.type==='repertoireSave'));results.push({engine:engine.name(),width,downloads:true,accessUi:true,mixedRights:true,readonly:true,errors,writes});await context.close();
 }}finally{await browser.close()}}
 fs.writeFileSync(`${out}/${stage}-ui-results.json`,JSON.stringify(results,null,2));console.log(JSON.stringify(results));
})().catch(e=>{console.error(e);process.exit(1)});
