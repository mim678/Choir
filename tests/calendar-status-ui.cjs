const browserType=require('playwright')[process.env.BROWSER_NAME||'chromium'];
const assert=require('node:assert/strict');
const fs=require('node:fs');
const base=process.env.BASE_URL||'http://127.0.0.1:18610';
assert.ok(['127.0.0.1','localhost'].includes(new URL(base).hostname),'Disposable local runtime only');
(async()=>{
 const browser=await browserType.launch({headless:true,args:browserType.name()==='chromium'?['--no-sandbox']:[]});
 try {
 const context=await browser.newContext({viewport:{width:390,height:1000}}),page=await context.newPage();
 page.setDefaultTimeout(15000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const signup=await context.request.post(base+'/auth/login',{headers:{Origin:base},form:{email:'calendar-status-'+browserType.name()+'-'+Date.now()+'@example.test',password:'test-password-2026',action:'register'},maxRedirects:0});assert.equal(signup.status(),303);
 async function api(path,body){const r=await context.request.fetch(base+'/api/'+path,{method:body?'POST':'GET',headers:{Origin:base},data:body});assert.ok(r.ok(),await r.text());return r.json()}
 const {id}=await api('choirs',{collectiveType:'choir',name:'Сверка двух календарей'});
 async function cmd(type,payload){const d=await api('choirs/'+id);return api('choirs/'+id+'/command',{id:crypto.randomUUID(),revision:d.revision,type,payload})}
 const today=new Date().toLocaleDateString('en-CA',{timeZone:'Europe/Moscow'}),month=today.slice(0,7);
 const events=[['held-empty','01','held','18:00'],['cancelled-song','02','cancelled','18:00'],['held-no','02','held','20:00'],['planned-song','03','planned','18:00']].map(([id,day,status,time])=>({id,date:month+'-'+day,time,status,title:id,kind:'rehearsal',source:'extra',reason:status==='cancelled'?'Отмена':''}));
 await cmd('import',{data:{format:'choir-import-v1',members:[],events,marks:{}}});
 for(const [day,participation] of [['02','no'],['03','yes'],['04','yes']])await cmd('repertoireSave',{meeting:{id:'rep-'+day,eventId:events.find(e=>e.date===month+'-'+day)?.id,date:month+'-'+day,kind:'rehearsal',label:'',participation,notes:'',items:[{id:'song-'+day,title:'Песня '+day,rehearsedBy:'',conductedBy:''}]},beforeVersion:null});
 await cmd('schedule',{from:today,weekday:new Date(today+'T12:00:00Z').getUTCDay(),time:'19:00'});
 const original=(await api('choirs/'+id)).state.repertoire;
 await page.goto(base);await page.getByRole('button',{name:'Закрыть уведомление об установке'}).click();
 async function nav(name){if(page.viewportSize().width<=760&&!await page.locator('.sidebar').evaluate(el=>el.classList.contains('open')))await page.getByRole('button',{name:'Открыть меню'}).click();await page.getByRole('button',{name,exact:true}).click();await page.waitForFunction(()=>!document.querySelector('.sidebar').classList.contains('open')&&(innerWidth>760||document.querySelector('.sidebar').getBoundingClientRect().right<=0))}
 async function attendanceMarks(){return page.locator('.calendar-day').evaluateAll(days=>days.map(d=>({date:d.dataset.date,marks:[...d.querySelectorAll('.calendar-meeting')].map(m=>({symbol:m.querySelector('[aria-hidden=true]')?.textContent||null,label:m.getAttribute('aria-label').split(', ').slice(1).join(', ')}))})))}
 function compareMarks(repertoire,attendance){for(const day of attendance){const actual=repertoire.find(d=>d.date===day.date);if(day.marks.length)assert.ok(actual,'Missing recorded day '+day.date);if(actual)assert.deepEqual(actual.marks.map(m=>new Date(day.date+'T12:00:00Z').getUTCDay()===0&&m.symbol==='·'?{symbol:null,label:m.label.replace(' — Запланирована','')}:m),day.marks)}}
 async function repertoireMarks(){return page.locator('.repertoire-day').evaluateAll(days=>days.map(d=>({date:d.dataset.date,marks:[...d.querySelectorAll('.repertoire-mark')].map(m=>({symbol:m.textContent,label:m.getAttribute('aria-label')}))})))}
 for(const width of [320,390,1440]){
  await page.setViewportSize({width,height:1000});await nav('Посещаемость');
  await page.getByRole('button',{name:'Текущий месяц',exact:true}).click();const expected=await attendanceMarks();
  await nav('Исполняемый репертуар');await page.getByRole('button',{name:'Текущий месяц',exact:true}).click();compareMarks(await repertoireMarks(),expected);
  assert.deepEqual(expected.find(d=>d.date===month+'-01').marks.map(m=>m.symbol),['✓']);
  assert.deepEqual(expected.find(d=>d.date===month+'-02').marks.map(m=>m.symbol),['×','✓']);
  assert.equal(expected.find(d=>d.date===month+'-03').marks[0].symbol,'·');
  // A repertoire-only day does not invent a checkmark; a schedule may still supply a dot.
  assert.ok(expected.find(d=>d.date===month+'-04').marks.every(m=>m.symbol==='·'));
  assert.equal(await page.locator('.repertoire-day[data-date="'+month+'-01"] .repertoire-mark').isVisible(),true);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  if(width===390)await page.locator('.repertoire .repertoire-quarter').screenshot({path:'/work/outputs/calendar-status-'+browserType.name()+'.png'});
  // The repertoire month is independent of the attendance tab's current month.
  await page.getByRole('button',{name:'Следующий месяц',exact:true}).click();const future=await repertoireMarks();assert.ok(future.some(d=>d.marks.length));assert.ok(future.every(d=>d.marks.every(m=>m.symbol==='·')));
  await nav('Посещаемость');assert.equal((await attendanceMarks())[0].date,month+'-01');
  await page.getByRole('button',{name:'Следующий месяц',exact:true}).click();compareMarks(future,await attendanceMarks());
 }
 // A real cancellation and restoration on the attendance screen update the repertoire immediately.
 await nav('Посещаемость');await page.getByRole('button',{name:'Текущий месяц',exact:true}).click();
 await page.getByRole('button',{name:/18:00, held-empty/i}).click();await page.getByLabel('Действия со спевкой').click();await page.getByRole('button',{name:'Отменить с причиной',exact:true}).click();
 await page.getByLabel('Причина отмены').fill('Проверка общей отмены');await page.getByRole('button',{name:'Отменить спевку',exact:true}).click();await page.getByText('Спевка отменена',{exact:true}).waitFor();
 const cancelled=await attendanceMarks();await nav('Исполняемый репертуар');await page.getByRole('button',{name:'Текущий месяц',exact:true}).click();compareMarks(await repertoireMarks(),cancelled);assert.equal((await repertoireMarks())[0].marks[0].symbol,'×');
 await nav('Посещаемость');await page.getByLabel('Действия со спевкой').click();await page.getByRole('button',{name:'Восстановить спевку',exact:true}).click();await page.getByRole('button',{name:'Завершить спевку',exact:true}).waitFor();
 const restored=await attendanceMarks();await nav('Исполняемый репертуар');compareMarks(await repertoireMarks(),restored);assert.equal((await repertoireMarks())[0].marks[0].symbol,'·');
 await page.reload();await page.getByRole('button',{name:'Закрыть уведомление об установке'}).click();await nav('Исполняемый репертуар');compareMarks(await repertoireMarks(),restored);
 assert.deepEqual((await api('choirs/'+id)).state.repertoire,original);assert.deepEqual(errors,[]);
 fs.writeFileSync('/work/outputs/calendar-status-'+browserType.name()+'.json',JSON.stringify({passed:true,viewports:[320,390,1440],sameDayEvents:true,independentMonth:true,regularSchedule:true,cancelRestoreReload:true,repertoireUnchanged:true}));
 console.log('PASS: equal date/status marks, conflicting repertoire, schedules, independent months, cancel/restore/reload, unchanged repertoire');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
