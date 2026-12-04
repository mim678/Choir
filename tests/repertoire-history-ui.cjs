const {chromium,webkit}=require('playwright');
const fs=require('node:fs');const assert=require('node:assert/strict');
const browserType=process.env.BROWSER_NAME==='webkit'?webkit:chromium;
const base=process.env.BASE_URL||'http://127.0.0.1:18610';
(async()=>{
 const browser=await browserType.launch({headless:true,args:browserType===chromium?['--no-sandbox']:[]});
 const context=await browser.newContext({viewport:{width:1440,height:1100},hasTouch:true});const page=await context.newPage();page.setDefaultTimeout(15000);
 globalThis.debugPage=page;const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.log('PAGEERROR',e.message)});
 const signup=await context.request.post(base+'/auth/login',{headers:{Origin:base},form:{email:'rep-history-'+browserType.name()+'-'+Date.now()+'@example.test',password:'test-password-2026',action:'register'},maxRedirects:0});assert.equal(signup.status(),303);
 async function api(path,body){const r=await context.request.fetch(base+'/api/'+path,{method:body?'POST':'GET',headers:{Origin:base},data:body});assert.ok(r.ok(),await r.text());return r.json()}
 const {id}=await api('choirs',{collectiveType:'choir',name:'История репертуара'});
 async function cmd(type,payload){const d=await api('choirs/'+id);return api('choirs/'+id+'/command',{id:crypto.randomUUID(),revision:d.revision,type,payload})}
 const source=JSON.parse(fs.readFileSync('/work/outputs/repertoire-import.json','utf8'));
 await cmd('repertoireImport',{data:source});
 const original=await api('choirs/'+id);assert.equal(original.state.repertoire.meetings.length,423);
 await page.goto(base);
 async function nav(name){if(page.viewportSize().width<=760&&!await page.locator('.sidebar').evaluate(el=>el.classList.contains('open')))await page.getByRole('button',{name:'Открыть меню'}).click();await page.getByRole('button',{name,exact:true}).click();await page.waitForFunction(()=>!document.querySelector('.sidebar').classList.contains('open')&&(innerWidth>760||document.querySelector('.sidebar').getBoundingClientRect().right<=0))}
 await nav('Исполняемый репертуар');
 async function month(year,number){
  await page.getByRole('button',{name:'Выбрать месяц',exact:true}).click();
  const picker=page.getByRole('region',{name:'Выбор месяца',exact:true});
  let shown=Number(await picker.locator('strong').innerText());
  while(shown!==year){await picker.getByRole('button',{name:shown>year?'Предыдущий год':'Следующий год',exact:true}).click();shown+=shown>year?-1:1}
  assert.equal(await picker.locator('.repertoire-month-grid button').count(),12);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  if([390,1440].includes(page.viewportSize().width))await picker.screenshot({path:'/work/outputs/calendar-songs-picker-'+browserType.name()+'-'+page.viewportSize().width+'.png'});
  await picker.locator('.repertoire-month-grid button').nth(number-1).click();
  assert.equal(await picker.count(),0);
 }
 const editor=page.getByRole('region',{name:'Репертуар на дату'}),cal=page.getByRole('region',{name:'Календарь исполняемого репертуара'});
 for(const width of [320,390,768,1440]){
  await page.setViewportSize({width,height:1100});
  await month(2026,3);
  await cal.locator('[data-date="2026-03-05"]').click();
  assert.equal(await editor.getByLabel('Произведение 1',{exact:true}).inputValue(),'У креста мы учимся');
  assert.equal(await editor.getByLabel('Дирижер 1',{exact:true}).inputValue(),'Дирижёр Первый');
  assert.equal(await page.locator('.repertoire input[type=date],.repertoire select,.repertoire-source').count(),0);
  assert.doesNotMatch(await editor.innerText(),/Дирижировал|Выбрать дату|Уточнение встречи|Участие хора|Google|через запятую/);
  const day=cal.locator('[data-date="2026-03-05"]');
  assert.equal(await day.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 255, 255)');
  for(const sunday of await cal.locator('.is-sunday .calendar-number').all())assert.equal(await sunday.evaluate(el=>getComputedStyle(el).color),'rgb(193, 55, 55)');
  assert.equal(await day.locator('.repertoire-day-pieces').isVisible(),width>=1024);
  assert.equal(await cal.locator('.repertoire-mark').count(),0); // Archive alone does not establish an event status.
  if(width>=1024)assert.equal(await day.locator('.calendar-repertoire-piece').count(),7);
  assert.equal(await editor.locator('.piece-actions').count(),0);assert.equal(await editor.locator('thead th').count(),2);
  assert.ok(await editor.evaluate(el=>{const h=el.querySelector('h2').getBoundingClientRect(),p=el.querySelector('.event-add-menu>button').getBoundingClientRect();return Math.abs(h.y+h.height/2-p.y-p.height/2)<2}));
  assert.equal(await page.getByRole('button',{name:/Добавить (собрание|спевку)/}).count(),0);
  assert.ok(await editor.locator('tbody tr').count()>=7);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  const position=await page.evaluate(()=>{const cal=document.querySelector('.repertoire-quarter').getBoundingClientRect();const editor=document.querySelector('.repertoire-editor').getBoundingClientRect();return editor.top>=cal.bottom});assert.ok(position);
  if([390,1440].includes(width))await page.screenshot({path:'/work/outputs/calendar-songs-rep-calendar-'+browserType.name()+'-'+width+'.png',fullPage:true});

 }
 // Month picker closes on Escape/outside; actual dates are still preserved.
 await page.getByRole('button',{name:'Выбрать месяц',exact:true}).click();await page.keyboard.press('Escape');assert.equal(await page.locator('#repertoire-months').count(),0);
 await page.getByRole('button',{name:'Выбрать месяц',exact:true}).click();await page.getByRole('heading',{name:'Исполняемый репертуар',exact:true}).click();assert.equal(await page.locator('#repertoire-months').count(),0);
 await month(2026,4);await cal.locator('[data-date="2026-04-08"]').click();assert.ok(await editor.getByLabel('Произведение 1',{exact:true}).count());
 await page.setViewportSize({width:390,height:1100});
 assert.equal(await cal.locator('.repertoire-mark').count(),0); // Neither participation=no nor songs create attendance marks.
 await page.waitForFunction(()=>document.querySelector('.sidebar').getBoundingClientRect().right<=0);
 await cal.screenshot({path:'/work/outputs/calendar-songs-status-'+browserType.name()+'.png'});
 // New same-day meetings; the form always stays below the calendar.
 await month(2027,2);await cal.locator('[data-date="2027-02-07"]').click();
 await editor.getByRole('button',{name:'Добавить встречу',exact:true}).click();await editor.getByRole('menuitem',{name:'Собрание',exact:true}).click();
 await editor.getByRole('button',{name:'Добавить произведение',exact:true}).click();
 await editor.getByLabel('Произведение 1',{exact:true}).fill('Проверочная песня');await editor.getByLabel('Дирижер 1',{exact:true}).fill('Дирижёр Второй, Дирижёр Первый');
 await editor.getByRole('button',{name:'Добавить произведение',exact:true}).click();await editor.getByLabel('Произведение 2',{exact:true}).fill('Вторая песня');

 await page.getByRole('button',{name:'Следующий месяц',exact:true}).click();await page.getByRole('button',{name:'Остаться',exact:true}).click();assert.equal(await editor.getByLabel('Произведение 1',{exact:true}).inputValue(),'Проверочная песня');
 await month(2028,6);await page.getByRole('button',{name:'Остаться',exact:true}).click();assert.equal(await page.getByRole('button',{name:'Выбрать месяц',exact:true}).innerText(),'Февраль — Апрель 2027');
 // Switching application tabs retains the draft.
 await nav('Состав');await nav('Исполняемый репертуар');assert.equal(await editor.getByLabel('Произведение 1',{exact:true}).inputValue(),'Проверочная песня');
 await editor.getByRole('button',{name:'Сохранить репертуар',exact:true}).click();await editor.getByRole('status').filter({hasText:'Сохранено'}).waitFor();
 let state=(await api('choirs/'+id)).state;let m=state.repertoire.meetings.find(m=>m.date==='2027-02-07'&&m.kind==='service');assert.equal(m.items[0].conductedBy,'');assert.equal(m.items[0].rehearsedBy,'Дирижёр Второй, Дирижёр Первый');assert.equal(m.items[1].title,'Вторая песня');
 await editor.getByRole('button',{name:'Добавить встречу',exact:true}).click();await editor.getByRole('menuitem',{name:'Спевка',exact:true}).click();await editor.getByLabel('Примечание',{exact:true}).fill('Перенесли');await editor.getByRole('button',{name:'Сохранить репертуар',exact:true}).click();await editor.getByRole('status').filter({hasText:'Сохранено'}).waitFor();
 await page.reload();await nav('Исполняемый репертуар');await month(2027,2);await cal.locator('[data-date="2027-02-07"]').click();assert.equal(await page.getByRole('group',{name:'Встречи на дату'}).locator('button').count(),2);
 await page.getByRole('group',{name:'Встречи на дату'}).getByRole('button',{name:/Собрание/}).click();assert.equal(await editor.getByLabel('Произведение 1',{exact:true}).inputValue(),'Проверочная песня');
 // Real server dictionary, visible prefix suggestions on touch and keyboard.
 await page.setViewportSize({width:390,height:1100});
 await editor.getByRole('button',{name:'Добавить произведение',exact:true}).click();
 const titleInput=editor.getByLabel('Произведение 3',{exact:true});
 await titleInput.fill('пров');await page.getByRole('option',{name:'Проверочная песня',exact:true}).tap();assert.equal(await titleInput.inputValue(),'Проверочная песня');
 await titleInput.fill('втор');await titleInput.press('ArrowDown');await titleInput.press('Enter');assert.equal(await titleInput.inputValue(),'Вторая песня');
 await titleInput.fill('у кре');await page.getByRole('option',{name:'У креста мы учимся',exact:true}).waitFor();
 await titleInput.press('ArrowUp');assert.equal(await page.getByRole('option').last().getAttribute('aria-selected'),'true');await titleInput.press('Escape');await titleInput.fill('у кре');
 await page.screenshot({path:'/work/outputs/calendar-songs-suggestions-'+browserType.name()+'.png',fullPage:true});
 await titleInput.press('Escape');assert.equal(await page.getByRole('listbox',{name:'Сохранённые песни'}).count(),0);
 await titleInput.fill('');await editor.getByRole('button',{name:'Сохранить репертуар',exact:true}).click();await editor.getByRole('status').filter({hasText:'Сохранено'}).waitFor();assert.equal(await editor.locator('tbody tr').count(),2);
 await page.setViewportSize({width:1440,height:1100});
 // Hidden legacy values survive an ordinary edit through the reduced form.
 m=(await api('choirs/'+id)).state.repertoire.meetings.find(m=>m.date==='2027-02-07'&&m.kind==='service');
 await cmd('repertoireSave',{meeting:{...m,label:'Архивное уточнение',participation:'yes',items:m.items.map(i=>({...i,conductedBy:'Архивный дирижёр'}))},beforeVersion:m.version});
 await page.reload();await nav('Исполняемый репертуар');await month(2027,2);await cal.locator('[data-date="2027-02-07"]').click();await page.getByRole('group',{name:'Встречи на дату'}).getByRole('button',{name:/Собрание/}).click();
 await editor.getByLabel('Примечание',{exact:true}).fill('Правка через простую форму');await editor.getByRole('button',{name:'Сохранить репертуар',exact:true}).click();await editor.getByRole('status').filter({hasText:'Сохранено'}).waitFor();
 m=(await api('choirs/'+id)).state.repertoire.meetings.find(m=>m.date==='2027-02-07'&&m.kind==='service');assert.equal(m.label,'Архивное уточнение');assert.equal(m.participation,'yes');assert.ok(m.items.every(i=>i.conductedBy==='Архивный дирижёр'));
 assert.equal(await cal.locator('[data-date="2027-02-07"] .calendar-repertoire-meeting').count(),2);
 // Another editor wins; local retry must show a conflict without overwriting.
 m=(await api('choirs/'+id)).state.repertoire.meetings.find(m=>m.date==='2027-02-07'&&m.kind==='service');await cmd('repertoireSave',{meeting:{...m,notes:'Другой дирижёр изменил'},beforeVersion:m.version});await editor.getByLabel('Примечание',{exact:true}).fill('Устаревший текст');await editor.getByRole('button',{name:'Сохранить репертуар',exact:true}).click();await page.getByText(/Репертуар этой встречи изменён на другом устройстве/).waitFor();assert.equal((await api('choirs/'+id)).state.repertoire.meetings.find(x=>x.id===m.id).notes,'Другой дирижёр изменил');
 await page.getByRole('group',{name:'Встречи на дату'}).getByRole('button',{name:/Собрание/}).click();await page.getByRole('button',{name:'Перейти без сохранения'}).click();
 // A failed command refreshes on reopening via the local state only after reload.
 page.once('dialog',d=>d.accept());await page.reload();await nav('Исполняемый репертуар');await month(2027,2);await cal.locator('[data-date="2027-02-07"]').click();await page.getByRole('group',{name:'Встречи на дату'}).getByRole('button',{name:/Собрание/}).click();
 await editor.getByRole('button',{name:'Удалить встречу',exact:true}).click();await editor.getByRole('button',{name:'Оставить встречу',exact:true}).click();assert.equal((await api('choirs/'+id)).state.repertoire.meetings.length,425);
 await editor.getByRole('button',{name:'Удалить встречу',exact:true}).click();await editor.getByRole('button',{name:'Подтвердить удаление',exact:true}).click();await page.waitForFunction(()=>!document.querySelector('.repertoire-editor form'));
 state=(await api('choirs/'+id)).state;assert.equal(state.repertoire.meetings.length,424);assert.deepEqual(state.events,original.state.events);assert.deepEqual(state.members,original.state.members);assert.deepEqual(state.marks,original.state.marks);
 assert.ok(!state.repertoire.titles.includes('Проверочная песня'));
 await page.reload();await nav('Исполняемый репертуар');await month(2027,2);await cal.locator('[data-date="2027-02-14"]').click();
 await editor.getByRole('button',{name:'Добавить встречу'}).click();await editor.getByRole('menuitem',{name:'Спевка'}).click();await editor.getByRole('button',{name:'Добавить произведение'}).click();await editor.getByLabel('Произведение 1',{exact:true}).fill('пров');await page.getByRole('option',{name:'Проверочная песня',exact:true}).waitFor();
 // Original archive remains byte-for-byte equal after all user operations.
 assert.deepEqual(state.repertoire.meetings.filter(m=>m.source),original.state.repertoire.meetings);
 assert.deepEqual(errors,[]);fs.writeFileSync('/work/outputs/calendar-songs-history-'+browserType.name()+'.json',JSON.stringify({passed:true,viewports:[320,390,768,1440],meetings:423,sourceCells:source.coverage.bodyCells,writeReadReload:true,conflict:true,delete:true,attendanceUnchanged:true}));
 await browser.close();console.log('PASS: history, desktop/mobile and saved suggestions, edit/reload, multiple meetings, hidden legacy data, conflicts, deletion and preserved attendance');
})().catch(async e=>{console.error(e);if(globalThis.debugPage){console.log((await debugPage.locator('.repertoire-editor').innerText()).slice(0,1800));await debugPage.screenshot({path:'/work/outputs/calendar-songs-rep-failure-'+browserType.name()+'.png',fullPage:true})}process.exit(1)});
