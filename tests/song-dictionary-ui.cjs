const {strict:assert}=require('node:assert');
const fs=require('node:fs');
const browserType=require('playwright')[process.env.BROWSER_NAME||'chromium'];
const base=process.env.BASE_URL||'http://choir-dictionary-test:18610';
// Creates disposable accounts and choirs. Never run against production.
(async()=>{
 const browser=await browserType.launch({headless:true,args:browserType.name()==='chromium'?['--no-sandbox']:[]});
 const errors=[],results=[];
 try{
  const alice=await browser.newContext({viewport:{width:1440,height:1000},hasTouch:true});
  const bob=await browser.newContext({viewport:{width:390,height:1000},hasTouch:true,isMobile:true});
  async function api(context,path,body){const r=await context.request.fetch(base+'/api/'+path,{method:body?'POST':'GET',headers:{Origin:base},...(body?{data:body}:{})});assert.equal(r.ok(),true,await r.text());return r.json()}
  for(const [context,name]of [[alice,'alice'],[bob,'bob']]){
   const r=await context.request.post(base+'/auth/login',{headers:{Origin:base},form:{email:`dictionary-${browserType.name()}-${name}-${Date.now()}@example.test`,password:'test-password-2026',action:'register'},maxRedirects:0});assert.equal(r.status(),303);
  }
  const first=(await api(alice,'choirs',{collectiveType:'choir',name:'Первый хор'})).id,second=(await api(alice,'choirs',{collectiveType:'choir',name:'Другой хор'})).id;
  const other=(await api(bob,'choirs',{collectiveType:'choir',name:'Чужой хор'})).id;
  const pa=await alice.newPage(),pb=await bob.newPage();
  for(const page of [pa,pb]){page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));}
  async function nav(page){if(page.viewportSize().width<=760&&!await page.locator('.sidebar').evaluate(e=>e.classList.contains('open')))await page.getByRole('button',{name:'Открыть меню'}).click();await page.getByRole('button',{name:'Исполняемый репертуар',exact:true}).click();await page.getByRole('region',{name:'Календарь исполняемого репертуара'}).waitFor();}
  async function openBlank(page){await page.locator('.repertoire-day').first().click();await page.getByRole('button',{name:'Добавить встречу',exact:true}).click();await page.getByRole('menuitem',{name:'Спевка',exact:true}).click();await page.getByRole('button',{name:'Добавить произведение',exact:true}).click();return page.getByRole('combobox',{name:'Произведение 1',exact:true});}
  async function save(page){await page.getByRole('button',{name:'Сохранить репертуар',exact:true}).click();await page.getByRole('status').filter({hasText:/^Сохранено$/}).waitFor();}
  await pa.goto(base);await pa.locator('.calendar-toolbar').waitFor();await nav(pa);let input=await openBlank(pa);
  // No meeting has ever been saved. The shared reference must already work.
  assert.deepEqual((await api(alice,'choirs/'+first)).songTitles,[]);
  for(const width of [320,390,768,1440]){
   await pa.setViewportSize({width,height:1000});if(width<=760)await pa.waitForFunction(()=>document.querySelector('.sidebar').getBoundingClientRect().right<=0);await input.fill('лишь один');
   const option=pa.getByRole('option',{name:'Лишь Один приходил (т.2 №107)',exact:true});await option.waitFor();
   assert.equal(await pa.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   if(width===390)await pa.screenshot({path:`/work/outputs/dictionary-${browserType.name()}-390.png`,fullPage:true});
   results.push({width,emptyAccountSuggestions:true});
  }
  await input.press('ArrowDown');await input.press('Enter');assert.equal(await input.inputValue(),'Лишь Один приходил (т.2 №107)');
  await save(pa);await pa.reload();await nav(pa);await pa.locator('.repertoire-day').first().click();input=pa.getByRole('combobox',{name:'Произведение 1',exact:true});assert.equal(await input.inputValue(),'Лишь Один приходил (т.2 №107)');
  // A manually entered name is learned after a successful save.
  await input.fill('Личная песня Алисы');await save(pa);
  await input.fill('Другое название Алисы');await save(pa);
  await pa.getByRole('button',{name:'Удалить встречу',exact:true}).click();await pa.getByRole('button',{name:'Подтвердить удаление',exact:true}).click();await pa.getByRole('combobox',{name:'Произведение 1',exact:true}).waitFor({state:'detached'});assert.equal((await api(alice,'choirs/'+first)).state.repertoire.meetings.length,0);
  await pa.reload();await pa.locator('.calendar-toolbar').waitFor();await pa.locator('.choir-list').getByRole('button',{name:'Другой хор',exact:true}).click();await nav(pa);input=await openBlank(pa);await input.fill('Личная');await pa.getByRole('option',{name:'Личная песня Алисы',exact:true}).waitFor();
  // Pointer selection must work on a phone as well as keyboard selection.
  await input.fill('Отче наш');assert.equal(await pa.locator('.song-title-options [role=option]').count(),6);await pa.getByRole('option',{name:'Отче наш (Г. Давидовский) (т.2 №40)',exact:true}).tap();assert.equal(await input.inputValue(),'Отче наш (Г. Давидовский) (т.2 №40)');
  await input.fill('О, дивный день');assert.equal(await pa.locator('.song-title-options [role=option]').count(),3);await input.press('Escape');
  await pb.goto(base);await pb.locator('.calendar-toolbar').waitFor();await nav(pb);const bi=await openBlank(pb);
  await bi.fill('Личная');assert.equal(await pb.locator('.song-title-options [role=option]').count(),0);assert.deepEqual((await api(bob,'choirs/'+other)).songTitles,[]);
  await bi.fill('Слушайте повесть');await bi.press('ArrowDown');await bi.press('Enter');assert.equal(await bi.inputValue(),'Слушайте повесть любви в простоте (т.1 №1)');
  await bi.fill('Кто посеял');assert.equal(await pb.locator('.song-title-options [role=option]').count(),2);await pb.getByRole('option',{name:'Кто посеял Божье семя (Народный вариант) (т.3 №226б)',exact:true}).tap();await save(pb);
  await pb.reload();await nav(pb);await pb.locator('.repertoire-day').first().click();assert.equal(await bi.inputValue(),'Кто посеял Божье семя (Народный вариант) (т.3 №226б)');
  await bi.fill('Боже, услышь');assert.equal(await pb.locator('.song-title-options [role=option]').count(),2);
  await bi.fill('Боже, услышь');await pb.getByRole('option',{name:'Боже, услышь нас (т.2 №71)',exact:true}).tap();assert.equal(await bi.inputValue(),'Боже, услышь нас (т.2 №71)');
  await bi.fill('Личная песня Боба');await save(pb);await pb.reload();await nav(pb);await pb.locator('.repertoire-day').first().click();assert.equal(await pb.getByRole('combobox',{name:'Произведение 1',exact:true}).inputValue(),'Личная песня Боба');
  assert.equal((await api(alice,'choirs/'+second)).songTitles.includes('Личная песня Боба'),false);
  assert.deepEqual(errors,[]);
  fs.writeFileSync(`/work/outputs/dictionary-${browserType.name()}.json`,JSON.stringify({passed:true,results,keyboard:true,touch:true,saveReloadDelete:true,crossChoir:true,accountIsolation:true,duplicateWorks:true,allThreeVolumes:true,letterNumberSaveReload:true}));
  console.log('PASS: empty-account shared catalogue, 4 widths, keyboard/touch, personal persistence/deletion/cross-choir, account isolation');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
