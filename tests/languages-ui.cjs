const {chromium,webkit}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const base=process.env.BASE_URL||'http://127.0.0.1:18610';
assert.equal(new URL(base).hostname,'127.0.0.1','Disposable runtime only');
const catalogs=['ui1','ui2','help','other','extra'].reduce((a,f)=>Object.assign(a,JSON.parse(fs.readFileSync('lib/locales/'+f+'.json'))),{});
const text=(key,lang)=>lang==='ru'?key:catalogs[key]?.[lang]||key;
(async()=>{
 const engine=process.env.BROWSER_NAME==='webkit'?webkit:chromium;
 const browser=await engine.launch({headless:true,args:engine===chromium?['--no-sandbox']:[]});
 const findings=[];
 try{
  // Guest landing and server-rendered login respect primary English, German remains opt-in.
  for(const [locale,expected]of [['en-US','en'],['en-GB','en'],['ru-RU','ru'],['de-DE','ru']]){
   const context=await browser.newContext({locale,viewport:{width:390,height:844},serviceWorkers:'block'}),page=await context.newPage();await context.addInitScript(()=>Object.defineProperty(navigator,'onLine',{get:()=>true}));
   await page.goto(base);await page.locator('.welcome .language-settings').waitFor();assert.equal(await page.locator('html').getAttribute('lang'),expected);
   await page.goto(base+'/auth/login');assert.equal(await page.locator('html').getAttribute('lang'),expected);assert.equal(await page.locator('button[value=register]').innerText(),text('Создать аккаунт',expected));
   await context.close();
  }
  for(const language of ['en','de']){
   const context=await browser.newContext({locale:'en-US',viewport:{width:1440,height:1000},serviceWorkers:'block',acceptDownloads:true}),page=await context.newPage(),errors=[];await context.addInitScript(()=>Object.defineProperty(navigator,'onLine',{get:()=>true}));
   page.setDefaultTimeout(12000);page.on('pageerror',e=>errors.push(e.message));
   await page.addLocatorHandler(page.locator('.pwa-install-close'),l=>l.click());
   // Actual registration form passes its displayed language to the account.
   await page.goto(base+'/auth/login'+(language==='de'?'?lang=de':''));
   const email=`languages-${language}-${engine.name()}-${Date.now()}@example.test`,password='Language-test-password';
   await page.locator('[name=email]').fill(email);await page.locator('[name=password]').fill(password);await page.locator('button[value=register]').click();await page.locator('.sidebar').waitFor();
   async function api(path,data){const response=await context.request.fetch(base+'/api/'+path,{method:data?'POST':'GET',headers:{Origin:base},data});assert.ok(response.ok(),await response.text());return response.json();}
   const user=await api('me');assert.equal(user.language,language);
   const choir=await api('choirs',{collectiveType:'choir',name:'Sample choir',timezone:'Europe/Berlin'});
   const {initial}=await import('../lib/domain.mjs'),state=initial('Sample choir','Europe/Berlin');
   state.lateEnabled=true;state.schedules=[{from:'2026-11-01',weekdays:[2,4],time:'19:00'}];
   state.members=['Anna Example','Thomas Example','Maria Example'].map((name,i)=>({id:'member-'+i,name,voice:['Сопрано','Тенор','Альт'][i],history:[{from:'2026-01-01',status:'active',level:'main',reason:''}]}));
   state.events=[{id:'event-1',date:'2026-11-24',time:'19:00',kind:'rehearsal',title:'Rehearsal',status:'held',source:'manual',reason:''}];
   state.marks={'event-1':{'member-0':['present',false,null],'member-1':['absent',false,null],'member-2':['present',true,10]}};
   state.conductors=['Anna Example'];state.repertoire={meetings:[{id:'meeting-1',eventId:'event-1',date:'2026-11-24',kind:'rehearsal',label:'',participation:'sang',version:1,notes:'Sample note',items:[{id:'piece-1',title:'Sample choir song',rehearsedBy:'Anna Example',conductedBy:''}]}],titles:['Sample choir song'],imports:[]};
   state.singing={regents:['Anna Example'],pianists:['Maria Example'],settingsVersion:1,days:[{id:'service-1',date:'2026-11-24',version:1,regent:'Anna Example',pianist:'Maria Example',items:[{id:'song-1',value:'Sample hymn',regent:'',pianist:''}]}]};
   const {permissionsAt}=await import('../lib/permissions.mjs');
   await context.route('**/api/choirs/'+choir.id,route=>route.fulfill({json:{id:choir.id,owner:true,access:permissionsAt('edit'),revision:1,state,songTitles:['Sample choir song'],singingTitles:['Sample hymn']}}));
   await page.clock.setFixedTime(new Date('2026-11-24T12:00:00Z'));
   await page.reload();await page.locator('.sidebar').waitFor();
   await page.addLocatorHandler(page.getByRole('button',{name:text('Закрыть уведомление об установке',language)}),l=>l.click());
   async function nav(key){if(await page.locator('.mobile-menu').isVisible())await page.locator('.mobile-menu').click();await page.locator('.sidebar').getByRole('button',{name:text(key,language),exact:true}).click();}
   async function inspect(label){await page.waitForTimeout(120);const russian=await page.locator('body').evaluate(body=>{const found=[],w=document.createTreeWalker(body,NodeFilter.SHOW_TEXT);while(w.nextNode()){const n=w.currentNode,p=n.parentElement;if(!p||p.closest('script,style,option')||!p.getClientRects().length||!/[А-Яа-яЁё]/.test(n.textContent))continue;const copy=n.textContent.trim();if(copy.includes('distinction between ё and е')||copy.includes('Unterschieds zwischen ё und е')||copy.includes('number 1 suggests')||copy.includes('Zum Beispiel schlägt Nummer 1'))continue;found.push(copy);}return [...new Set(found)];});if(russian.length)findings.push({language,screen:label,russian});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,language+' '+label+' document overflow');}
   for(const key of ['Посещаемость','Состав','Исполняемый репертуар','Общее пение','Статистика','Настройки','Импортировать таблицы','Инструкции']){
    await nav(key);await inspect(key);
    if(key==='Исполняемый репертуар'){await page.locator('.repertoire-day[data-date="2026-11-24"]').click();await inspect('repertoire editor');}
    if(key==='Общее пение'){await page.locator('.singing-day[data-date="2026-11-24"]').click();await inspect('singing editor');}
    if(key==='Инструкции'){await page.getByRole('button',{name:text('Развернуть ответы',language)}).click();await inspect('all instructions');await page.locator('.help-answer img').evaluateAll(images=>images.forEach(img=>img.loading='eager'));await page.waitForFunction(()=>[...document.querySelectorAll('.help-answer img')].every(img=>img.complete&&img.naturalWidth>0));assert.ok((await page.locator('.help-answer img').evaluateAll(images=>images.map(img=>img.src))).every(src=>src.includes('/help/'+language+'/')));}
    if(process.env.CAPTURE_HELP==='1'){const dest=`public/help/${language}`;fs.mkdirSync(dest,{recursive:true});const capture=async(selector,file)=>page.locator(selector).screenshot({path:dest+'/'+file});if(key==='Посещаемость'){await capture('.month-calendar','calendar-v1.png');await capture('.attendance','attendance-v2.png');}if(key==='Состав')await capture('.content','members-v2.png');if(key==='Исполняемый репертуар')await capture('.repertoire-editor','repertoire-v2.png');if(key==='Общее пение')await capture('.singing-editor','singing-v2.png');if(key==='Статистика')await capture('.statistics-report','statistics-v2.png');if(key==='Настройки'){await page.getByRole('button',{name:text('Выгрузка и печать',language),exact:true}).click();await inspect('exports');await capture('.content','archive-v1.png');}}
    await page.screenshot({path:`outputs/languages-${engine.name()}-${language}-${key==='Настройки'?'settings':key==='Инструкции'?'help':'screen'}.png`});
    if(key==='Посещаемость'){await page.locator('.attendance').getByRole('button',{name:text('Удалить',language),exact:true}).click();await inspect('delete event dialog');await page.locator('.modal-close').click();}
    if(key==='Состав'){await page.getByRole('button',{name:text('Добавить хориста',language),exact:true}).click();await inspect('member dialog');await page.locator('.modal-close').click();}
    if(key==='Исполняемый репертуар'){for(const tab of ['Статистика','Общий репертуар']){await page.locator('.repertoire-tabs').getByRole('button',{name:text(tab,language),exact:true}).click();await inspect('repertoire '+tab);}}
    if(key==='Общее пение'){for(const tab of ['Что пели','Настройки']){await page.locator('.singing-tabs').getByRole('button',{name:text(tab,language),exact:true}).click();await inspect('singing '+tab);}}
    if(key==='Статистика'){for(const tab of ['По участникам','По датам','Опоздания','Графики']){await page.getByRole('tab',{name:text(tab,language),exact:true}).click();if(tab==='Графики')await page.locator('.charts-report').waitFor();await inspect('statistics '+tab);}}
    if(key==='Инструкции'){await page.getByRole('button',{name:text('Написать в поддержку',language),exact:true}).click();await page.locator('.support-dialog').waitFor();await inspect('support chat');await page.getByRole('button',{name:text('Закрыть чат поддержки',language)}).click();}
   }
   await nav('Настройки');
   for(const width of [320,390,1440]){await page.setViewportSize({width,height:900});await inspect('settings '+width);await page.screenshot({path:`outputs/languages-${engine.name()}-${language}-${width}.png`});}
   // Preference survives new browser/device, ignores subsequent system-language changes.
   const other=await browser.newContext({locale:'ru-RU',serviceWorkers:'block'});await other.request.post(base+'/auth/login',{headers:{Origin:base,'Accept-Language':'ru-RU'},form:{email,password,action:'login'},maxRedirects:0});assert.equal((await (await other.request.get(base+'/api/me')).json()).language,language);await other.close();
   // Switching is immediate and persisted; unrelated choir values remain untouched.
   await page.getByRole('combobox',{name:text('Язык приложения',language)}).selectOption('ru');await page.getByRole('combobox',{name:'Язык приложения'}).waitFor();assert.equal((await api('me')).language,'ru');await page.reload();assert.equal(await page.locator('html').getAttribute('lang'),'ru');assert.equal((await api('choirs/'+choir.id)).state.name,'Sample choir');
   assert.deepEqual(errors,[]);await context.close();
  }
  fs.writeFileSync(`outputs/languages-${engine.name()}-scan.json`,JSON.stringify(findings,null,2));assert.deepEqual(findings,[],'Untranslated UI text');
  console.log('PASS '+engine.name()+': guest primary language, actual EN/DE registration, every screen, help search/copy, mobile widths, preference switch/reload/other device');
 }finally{fs.writeFileSync(`outputs/languages-${engine.name()}-scan.json`,JSON.stringify(findings,null,2));await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
