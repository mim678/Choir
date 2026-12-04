const {chromium,webkit}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs');
const base=process.env.BASE_URL||'http://localhost:18610';
assert.ok(['localhost','127.0.0.1'].includes(new URL(base).hostname),'Disposable runtime only');
(async()=>{
 const engine=process.env.BROWSER_NAME==='webkit'?webkit:chromium,browser=await engine.launch({headless:true,args:engine===chromium?['--no-sandbox']:[]});
 try{
 const context=await browser.newContext({viewport:{width:390,height:1000},serviceWorkers:'block'}),page=await context.newPage();page.setDefaultTimeout(12000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const signup=await context.request.post(base+'/auth/login',{headers:{Origin:base},form:{email:'membership-'+engine.name()+Date.now()+'@example.test',password:'test-password-2026',action:'register'},maxRedirects:0});assert.equal(signup.status(),303);
 async function api(path,data){const r=await context.request.fetch(base+'/api/'+path,{method:data?'POST':'GET',headers:{Origin:base},data});assert.ok(r.ok(),await r.text());return r.json()}
 const {id}=await api('choirs',{collectiveType:'choir',name:'История состава'}),doc=()=>api('choirs/'+id);
 async function cmd(type,payload){const d=await doc();return api('choirs/'+id+'/command',{id:crypto.randomUUID(),revision:d.revision,type,payload})}
 const today=new Date().toLocaleDateString('en-CA',{timeZone:'Europe/Moscow'}),prev=new Date(today.slice(0,7)+'-15T12:00:00Z');prev.setUTCMonth(prev.getUTCMonth()-1);const month=prev.toISOString().slice(0,7),d=n=>month+'-'+String(n).padStart(2,'0');
 const phase=(from,status)=>({from,status,level:'main',scope:'all',reason:'ЛИЧНАЯ ПРИЧИНА'});
 const members=[{id:'a',name:'Анна Активная',voice:'Сопрано',history:[phase(d(1),'active')]},{id:'p',name:'Полина Пауза',voice:'Альт',history:[phase(d(1),'active'),phase(d(3),'paused')]},{id:'l',name:'Виктор Выбыл',voice:'Бас',history:[phase(d(1),'active'),phase(d(4),'left')]},{id:'r',name:'Роман Вернулся',voice:'Тенор',history:[phase(d(1),'active'),phase(d(3),'paused'),phase(d(5),'active')]}];
 const events=[['before',d(2)],['pause',d(4)],['return',d(6)],['current',today]].map(([id,date])=>({id,date,kind:'rehearsal',title:'Спевка',time:'19:00',source:'extra',status:'held',reason:''}));
 await cmd('import',{data:{format:'choir-import-v1',members,events,marks:{before:Object.fromEntries(members.map(m=>[m.id,['present',false,null]]))}}});
 const journalCount=n=>page.waitForFunction(count=>Object.keys(localStorage).filter(key=>key.startsWith('choir:outbox:')).length===count,n);
 const modal=page.locator('.modal[role=dialog]'),attendance=page.locator('.attendance');
 async function open(){await page.goto(base);await page.getByRole('button',{name:'Закрыть уведомление об установке'}).click();await attendance.waitFor()}
 async function nav(name){if(await page.getByRole('button',{name:'Открыть меню',exact:true}).isVisible())await page.getByRole('button',{name:'Открыть меню',exact:true}).click();await page.locator('.sidebar nav').getByRole('button',{name,exact:true}).click()}
 async function status(name,value,from=today){await page.getByRole('button',{name:'Статус: '+name,exact:true}).click();await modal.locator('select[name=status]').selectOption(value);await modal.getByLabel('Статус действует с',{exact:true}).fill(from);await modal.getByRole('button',{name:'Сохранить',exact:true}).click();await modal.waitFor({state:'hidden'});await journalCount(0)}
 await open();
 for(const width of [320,390,1440]){await page.setViewportSize({width,height:1000});assert.equal(await attendance.locator('.singer').count(),2);for(const name of ['Полина Пауза','Виктор Выбыл'])assert.equal(await attendance.getByText(name,{exact:true}).count(),0);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)}
 await page.setViewportSize({width:390,height:1000});await page.getByRole('button',{name:'Отметить остальных',exact:true}).click();await modal.getByRole('button',{name:'Сохранить',exact:true}).click();await modal.waitFor({state:'hidden'});await journalCount(0);assert.deepEqual(Object.keys((await doc()).state.marks.current).sort(),['a','r']);
 // Old dates also show only the current active roster; original marks stay stored.
 await page.getByRole('button',{name:'Предыдущий месяц',exact:true}).click();await page.locator('.calendar-day[data-date="'+d(2)+'"] .calendar-meeting').click();assert.equal(await attendance.locator('.singer').count(),2);assert.equal(Object.keys((await doc()).state.marks.before).length,4);
 // Footer opens all roster entries, including former members. Return is explicitly dated.
 await attendance.getByRole('button',{name:'Состав',exact:true}).click();assert.equal(await page.getByLabel('Показать выбывших').isChecked(),true);await page.getByRole('button',{name:'Статус: Виктор Выбыл',exact:true}).waitFor();await status('Полина Пауза','active');
 await nav('Посещаемость');await page.getByRole('button',{name:'Текущий месяц',exact:true}).click();await attendance.getByRole('button',{name:'Присутствует: Полина Пауза',exact:true}).click();await page.waitForFunction(()=>document.querySelector('[aria-label="Присутствует: Полина Пауза"]')?.getAttribute('aria-pressed')==='true');
 await nav('Состав');for(const value of ['paused','left','active'])await status('Анна Активная',value);
 let state=(await doc()).state;assert.deepEqual(state.members.find(m=>m.id==='a').history.slice(-3).map(h=>h.status),['paused','left','active']);
 await page.getByRole('button',{name:'Статус: Анна Активная',exact:true}).click();await modal.getByText('История изменений',{exact:true}).click();await modal.getByText(/Вернулся в состав/).waitFor();await modal.getByRole('button',{name:'Назад',exact:true}).click();
 await open();assert.equal(await attendance.locator('.singer').count(),3);
 // The table stays compact; clicking the person reveals their exact history directly.
 await nav('Статистика');await page.getByRole('button',{name:'Вся история',exact:true}).click();await page.locator('.attendance-matrix').waitFor();
 const row=page.locator('.attendance-matrix tbody tr').filter({hasText:'Полина Пауза'});assert.equal(await row.locator('.mark-paused').count(),2);assert.equal(await row.locator('.mark-present').count(),2);
 assert.equal(await page.locator('.attendance-matrix .membership-timeline').count(),0);
 assert.equal(await page.locator('.attendance-matrix tbody .mark-left').count(),0);
 for(const width of [390,1440]){await page.setViewportSize({width,height:1000});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.screenshot({path:'/work/outputs/membership-attendance-'+engine.name()+'-'+width+'.png',fullPage:true})}
 await page.getByRole('tab',{name:'По участникам',exact:true}).click();await page.getByRole('button',{name:'Даты посещений: Полина Пауза',exact:true}).click();assert.equal(await page.locator('.person-history .membership-timeline').getAttribute('open'),'');assert.deepEqual(await page.locator('.person-history .membership-timeline time').evaluateAll(nodes=>nodes.map(n=>n.dateTime)),[d(1),d(3),today]);await page.locator('.person-history').getByText('Вернулся с паузы',{exact:true}).waitFor();assert.equal(await page.locator('.person-history .person-date.mark-paused').count(),2);
 for(const width of [320,390,1440]){await page.setViewportSize({width,height:1000});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.screenshot({path:'/work/outputs/departure-card-'+engine.name()+'-'+width+'.png',fullPage:true})}
 await page.setViewportSize({width:390,height:1000});
 // Offline mark is rejected on reconnect if another device paused the member in the meantime.
 await nav('Посещаемость');await context.setOffline(true);await attendance.getByRole('button',{name:'Отсутствует: Полина Пауза',exact:true}).click();await journalCount(1);
 await cmd('phase',{memberId:'p',from:today,status:'paused',level:'main'});
 await context.setOffline(false);
 await page.getByRole('alert').filter({hasText:'Верните его через «Состав»'}).waitFor();
 await journalCount(0);
 assert.equal((await doc()).state.marks.current.p[0],'present');
 assert.equal(await attendance.getByText('Полина Пауза',{exact:true}).count(),0);
 assert.equal(await page.getByRole('dialog',{name:'Какую версию сохранить?'}).count(),0);
 assert.equal(await page.evaluate(()=>Object.keys(localStorage).filter(key=>key.startsWith('choir:undelivered:')).length),1);
 assert.deepEqual(errors,[]);fs.writeFileSync('/work/outputs/membership-attendance-'+engine.name()+'.json',JSON.stringify({passed:true,widths:[320,390,1440],currentRoster:true,oldDatesHidden:true,bulk:true,datedReturn:true,sameDayHistory:true,reload:true,statsPauseExit:true,exactHistoryDates:true,offlineStaleRejected:true,productionWrites:0}));
 console.log('PASS '+engine.name()+': current roster, old dates, bulk, dated return, complete history, report cells/timeline, offline rejection');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
