// All API traffic is intercepted. This can verify deployed assets without
// creating accounts, collectives, messages, or attendance on the server.
const {chromium,webkit}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const base=process.env.BASE_URL||'http://127.0.0.1:18610';
const engine=process.env.BROWSER==='webkit'?webkit:chromium;
(async()=>{
 const {initial,publicReport,applyCommand}=await import('../lib/domain.mjs');
 const {tr}=await import('../lib/i18n.mjs');
 const copy=(source,language,type='choir')=>tr(source,[],language,type);
 const {permissionsAt}=await import('../lib/permissions.mjs');
 const {sample}=await import('./archive-fixture.mjs');
 const browser=await engine.launch({headless:true,args:engine===chromium?['--no-sandbox']:[]});
 const results=[];let currentPage;
 fs.mkdirSync('outputs/collective-ui',{recursive:true});
 try{
  for(const language of ['ru','en','de'])for(const width of [390,1440]){
   const state=sample(4,4);delete state.collectiveType;state.name='Legacy';
   state.members.forEach((m,i)=>{m.name='Member '+(i+1);m.history.forEach(h=>h.reason='');});
   state.members[0].voice='Sunflowers';state.members[1].voice='sunflowers';
   state.repertoire.meetings.forEach(m=>{m.notes='';m.items=[{id:'piece',title:'Example work',rehearsedBy:'Conductor',conductedBy:''}];});
   const longName='Ensemble '+ 'A'.repeat(100);
   const legacyBefore=JSON.stringify(state),docs={legacy:state,long:initial(longName)};
   const writes=[];let created=0,activeType='choir';
   const context=await browser.newContext({locale:'ru-RU',viewport:{width,height:900},serviceWorkers:'block'});
   await context.addInitScript(()=>Object.defineProperty(navigator,'onLine',{get:()=>true}));
   let publicType='',helper=false;
   await context.route('**/api/**',async route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname;
    if(path==='/api/me')return route.fulfill({json:{id:'browser-only',language}});
    if(path==='/api/support/status')return route.fulfill({json:{unread:0,enabled:false}});
    if(path==='/api/table-import/notifications')return route.fulfill({json:{notifications:[]}});
    if(path==='/api/table-import'||path.startsWith('/api/table-import/'))return route.fulfill({json:{jobs:[],uploads:[],workerOnline:true,telegramLinked:false}});
    if(path.startsWith('/api/public/'))return route.fulfill({json:publicReport({...state,collectiveType:publicType},'2026-01-01','2026-12-31')});
    if(path==='/api/choirs'){
     if(req.method()==='POST'){
      const input=req.postDataJSON(),type=input.collectiveType;assert.ok(['orchestra','children','youth','other'].includes(type));
      docs[type]=initial(input.name,input.timezone,type);created++;
      return route.fulfill({status:201,json:{id:type}});
     }
     return route.fulfill({json:{choirs:Object.entries(docs).map(([id,s])=>({id,name:s.name,owner:'browser-only'}))}});
    }
    const id=path.split('/')[3];
    if(docs[id]&&req.method()==='GET'&&path==='/api/choirs/'+id)return route.fulfill({json:{id,owner:!helper,revision:1,state:docs[id],access:permissionsAt(helper?'view':'edit'),songTitles:[],singingTitles:[]}});
    if(docs[id]&&req.method()==='POST'&&path.endsWith('/command')){
     const cmd=req.postDataJSON();assert.ok(['settings','event'].includes(cmd.type));assert.equal(helper,false);
     docs[id]=applyCommand(docs[id],cmd,'browser-only');writes.push({id,payload:cmd.payload});
     return route.fulfill({json:{ok:true}});
    }
    if(docs[id]&&path.endsWith('/assistants'))return route.fulfill({json:{collectives:Object.entries(docs).map(([id,s])=>({id,name:s.name})),helpers:[],invites:[],invite:null}});
    if(docs[id]&&path.endsWith('/stats'))return route.fulfill({json:publicReport(docs[id],'2026-01-01','2026-12-31').stats});
    throw Error('Unexpected API request: '+req.method()+' '+path);
   });
   const page=await context.newPage(),errors=[];currentPage=page;page.on('pageerror',e=>{errors.push(e.message);console.error('PAGE ERROR',e.stack)});page.setDefaultTimeout(10000);
   await page.addLocatorHandler(page.locator('.pwa-install-close'),l=>l.click());
   await page.goto(base);await page.locator('.choir-list').waitFor({state:'attached'});
   async function sidebar(){await page.locator('.topbar').waitFor();if(await page.locator('.mobile-menu').isVisible()&&!await page.locator('.sidebar').evaluate(e=>e.classList.contains('open')))await page.locator('.mobile-menu').click();}
   async function nav(label){await sidebar();await page.locator('.sidebar').getByRole('button',{name:copy(label,language,activeType),exact:true}).click();}
   const singingTab=()=>page.locator('.sidebar nav').getByRole('button',{name:copy('Общее пение',language,activeType),exact:true,includeHidden:true});
   const list=page.locator('.choir-list');
   async function checkList(currentName){
    await sidebar();
    const names=Object.values(docs).map(s=>s.name);
    assert.deepEqual(await list.getByRole('button').allTextContents(),names);
    assert.equal(await list.locator('[aria-current="true"]').textContent(),currentName);
    assert.ok(await list.evaluate(el=>el.scrollWidth<=el.clientWidth));
   }
   async function select(id){
    await sidebar();
    const name=docs[id].name;
    await list.getByRole('button',{name,exact:true}).click();
    await page.waitForFunction(name=>document.querySelector('.topbar>span')?.textContent===name,name);
    if(width<=760)await page.waitForFunction(()=>!document.querySelector('.sidebar').classList.contains('open'));
    await checkList(name);activeType=docs[id].collectiveType||'choir';
   }
   await checkList('Legacy');
   assert.equal(await singingTab().count(),1);
   await nav('Состав');await page.getByRole('heading',{name:copy('Состав хора',language),exact:true}).waitFor();
   await sidebar();await page.locator('.sidebar').getByRole('button',{name:copy('Новый коллектив',language),exact:true}).click();
   const modal=page.locator('.modal');await modal.locator('[name=collectiveType]').waitFor();
   const chooser=modal.locator('[name=collectiveType]');
   assert.equal(await chooser.inputValue(),'');
   assert.deepEqual(await chooser.locator('option').evaluateAll(options=>options.map(o=>o.value)),['','choir','orchestra','children','youth','other']);
   await modal.locator('[name=name]').fill('Required check');
   await modal.locator('.modal-actions .primary').click();
   assert.equal(await chooser.evaluate(el=>el.validity.valueMissing),true);assert.equal(created,0);
   assert.ok(await modal.isVisible());
   await modal.locator('[name=name]').fill('Browser orchestra');await modal.locator('[name=collectiveType]').selectOption('orchestra');
   assert.equal(await modal.locator('[name=name]').inputValue(),'Browser orchestra');
   assert.ok((await modal.innerText()).includes(copy('Название коллектива',language)));
   if(language==='ru')assert.match(await modal.innerText(),/Время репетиций/);
   await modal.locator('[name=collectiveType]').selectOption('choir');assert.ok((await modal.innerText()).includes(copy('Название хора',language)));
   await modal.locator('[name=collectiveType]').selectOption('orchestra');
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
   await page.screenshot({path:`outputs/collective-ui/${engine.name()}-${language}-${width}-create.png`});
   await modal.locator('.modal-actions .primary').click();await modal.waitFor({state:'hidden'});assert.equal(created,1);activeType='orchestra';
   assert.equal(await singingTab().count(),0);
   await select('legacy');await nav('Общее пение');await page.locator('.common-singing').waitFor();
   await select('orchestra');await page.locator('.month-calendar').waitFor();
   assert.equal(await singingTab().count(),0);assert.equal(await page.locator('.common-singing').count(),0);
   await nav('Состав');await page.getByRole('heading',{name:copy('Состав хора',language,'orchestra'),exact:true}).waitFor();
   assert.ok(await page.getByRole('button',{name:copy('Добавить хориста',language,'orchestra'),exact:true}).isVisible());
   assert.equal(await page.title(),copy('Созвучие — учёт хора',language,'orchestra'));
   assert.match(await page.locator('link[rel=manifest]').getAttribute('href'),/collectiveType=orchestra/);
   await page.reload();await page.locator('.choir-list').waitFor({state:'attached'});await nav('Состав');await page.getByRole('heading',{name:copy('Состав хора',language,'orchestra'),exact:true}).waitFor();
   await checkList('Browser orchestra');
   await page.screenshot({path:`outputs/collective-ui/${engine.name()}-${language}-${width}-orchestra.png`});
   for(const label of ['Посещаемость','Исполняемый репертуар','Статистика','Настройки','Импортировать таблицы','Инструкции']){
    await nav(label);
    if(label==='Инструкции'){
     await page.getByRole('button',{name:copy('Развернуть ответы',language),exact:true}).click();
     assert.equal(await page.locator('.help-answer img').count(),0);
     assert.equal(await page.locator('.help-category-select option[value^="singing"]').count(),0);
    }
    const visible=label==='Настройки'?'':await page.locator('.content').innerText();
    if(language==='ru')assert.doesNotMatch(visible,/хорист|\bспевк|(?:^|\s)хор(?:а|у|ом|е|ы|ов)?(?:\s|[.,«»])/iu,label);
    if(language==='en')assert.doesNotMatch(visible,/\bchoir\b|\bsingers?\b/i,label);
    if(language==='de')assert.doesNotMatch(visible,/\bCh(?:or|ör)/i,label);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,label+' overflow');
   }
   await select('legacy');await nav('Состав');await page.getByRole('heading',{name:copy('Состав хора',language),exact:true}).waitFor();
   assert.equal(await page.title(),copy('Созвучие — учёт хора',language));
   assert.equal(await page.locator('link[rel=manifest]').getAttribute('href'),'/manifest.webmanifest');
   assert.equal(JSON.stringify(docs.legacy),legacyBefore);
   await nav('Настройки');
   const settings=page.locator('.settings-grid form'),savedType=settings.locator('[name=collectiveType]');
   async function save(){
    const updated=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/choirs'&&r.request().method()==='GET');
    await settings.locator('.primary').click();await updated;
    await page.waitForFunction(()=>!document.querySelector('.settings-grid form .primary')?.disabled);
   }
   assert.equal(await savedType.inputValue(),'choir');
   await save();assert.ok(!Object.hasOwn(writes.at(-1).payload,'collectiveType'));assert.ok(!Object.hasOwn(docs.legacy,'collectiveType'));
   await savedType.selectOption('children');await save();activeType='children';
   assert.equal(writes.at(-1).payload.beforeCollectiveType,'choir');
   assert.equal(await singingTab().count(),0);
   assert.equal(docs.legacy.collectiveType,'children');assert.deepEqual(docs.legacy.members,JSON.parse(legacyBefore).members);
   assert.deepEqual(docs.legacy.marks,JSON.parse(legacyBefore).marks);
   await nav('Состав');await page.getByRole('heading',{name:copy('Состав хора',language,activeType),exact:true}).waitFor();
   const flowers=page.locator('.roster-filters .voice-buttons').getByRole('button',{name:'Sunflowers',exact:true});
   await flowers.click();assert.equal(await page.locator('.members-grid .member-row').count(),2);
   await nav('Настройки');await savedType.selectOption('choir');await save();activeType='choir';
   await nav('Состав');assert.equal(await page.locator('.members-grid .member-row').count(),4);
   assert.equal(writes.at(-1).payload.beforeCollectiveType,'children');
   await nav('Общее пение');await page.locator('.common-singing').waitFor();
   assert.deepEqual(docs.legacy.singing,JSON.parse(legacyBefore).singing);
   if(language==='ru'&&width===1440){
    await page.locator('.singing-day[data-date]').first().click();
    const song=page.locator('.singing-rows [role="combobox"]').first();
    await song.fill('99999');
    await nav('Настройки');await savedType.selectOption('children');
    const before=writes.length;
    await settings.locator('.primary').click();
    await page.getByText('Сначала сохраните изменения во вкладке «Общее пение».',{exact:true}).waitFor();
    assert.equal(writes.length,before);
    await nav('Общее пение');assert.equal(await song.inputValue(),'99999');
    page.once('dialog',dialog=>dialog.accept());await select('orchestra');
    await select('legacy');
   }
   for(const type of ['children','youth','other']){
    await sidebar();await page.locator('.sidebar').getByRole('button',{name:copy('Новый коллектив',language,activeType),exact:true}).click();
    assert.equal(await chooser.inputValue(),'');
    await chooser.selectOption(type);await modal.locator('[name=name]').fill('Test '+type);await modal.locator('.modal-actions .primary').click();
    await modal.waitFor({state:'hidden'});activeType=type;
    assert.equal(await savedType.inputValue(),type);assert.equal(docs[type].name,'Test '+type);
    assert.equal(await singingTab().count(),0);
    await nav('Состав');
    await page.getByRole('button',{name:copy('Добавить хориста',language,type),exact:true}).waitFor();
    assert.equal(await page.locator('.roster-filters .voice-buttons button').count(),0);
    await nav('Посещаемость');
    await page.getByRole('button',{name:copy('Добавить встречу',language,type),exact:true}).click();
    await page.getByRole('menuitem',{name:copy('Спевка',language,type),exact:true}).click();
    assert.equal(await modal.locator('[name=title]').inputValue(),copy('Спевка',language,type));
    const title=modal.locator('[name=title]'),kind=modal.locator('[name=kind]');
    if(type==='youth'){
     await modal.locator('summary').click();await kind.selectOption('service');
     assert.equal(await title.inputValue(),copy('Собрание',language,type));
     await kind.selectOption('concert');assert.equal(await title.inputValue(),copy('Выступление',language,type));
    }
    if(type==='other'){
     await title.fill('Custom');await title.fill(copy('Спевка',language,type));
     await modal.locator('summary').click();await kind.selectOption('service');
     assert.equal(await title.inputValue(),copy('Спевка',language,type));
    }
    await modal.locator('.modal-actions .primary').click();await modal.waitFor({state:'hidden'});
    const event=docs[type].events.at(-1),titleKey=type==='children'?'Спевка':type==='youth'?'Выступление':undefined;
    assert.equal(event.systemTitle,titleKey);assert.equal(event.title,copy(titleKey||'Спевка',language,type));
    await page.locator('.attendance .panel-heading').getByRole('heading',{name:event.title,exact:true}).waitFor();
    await nav('Исполняемый репертуар');assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
    await page.reload();await page.locator('.choir-list').waitFor({state:'attached'});await nav('Настройки');
    assert.equal(await savedType.inputValue(),type);
   }
   assert.equal(created,4);
   helper=true;await page.reload();await page.locator('.choir-list').waitFor({state:'attached'});await nav('Состав');
   assert.equal(await page.getByRole('button',{name:copy('Добавить хориста',language,activeType),exact:true}).isDisabled(),true);
   await page.evaluate(()=>window.dispatchEvent(new PopStateEvent('popstate',{state:{choirTab:'singing'}})));
   await page.locator('.month-calendar').waitFor();
   assert.equal(await singingTab().count(),0);assert.equal(await page.locator('.common-singing').count(),0);
   await nav('Настройки');assert.equal(await page.locator('select[name=collectiveType]').count(),0);
   assert.equal(await page.getByRole('button',{name:copy('Удалить коллектив',language,activeType),exact:true}).count(),0);
   for(publicType of ['children','youth','other','orchestra','choir']){
    await page.goto(base+'/?share=browser-only');await page.locator('.public-page').waitFor();
    assert.ok((await page.locator('.public-page').textContent()).includes(copy('Статистика хора',language,publicType)));
   }
   assert.deepEqual(errors,[]);
   results.push({language,width,create:created,switchReloadHelperPublic:true,legacyMemberAndMarkDataPreserved:true,serverWrites:0});
   await context.close();
  }
  fs.writeFileSync(`outputs/collective-ui/${engine.name()}-results.json`,JSON.stringify(results,null,2));
  console.log('PASS '+engine.name()+': '+results.length+' scenarios; RU/EN/DE, 390/1440, chooser, persistence, switching, helper/public, no server writes');
 }catch(e){if(currentPage){console.error('URL',currentPage.url());console.error((await currentPage.locator('body').innerText()).slice(0,2000));await currentPage.screenshot({path:`outputs/collective-ui/${engine.name()}-failure.png`});}throw e;}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
