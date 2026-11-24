const {chromium,webkit}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs');
const base=process.env.BASE_URL||'http://127.0.0.1:18610';assert.ok(['127.0.0.1','localhost'].includes(new URL(base).hostname));
(async()=>{
 const type=process.env.BROWSER_NAME==='webkit'?webkit:chromium,browser=await type.launch({headless:true,args:type===chromium?['--no-sandbox']:[]});
 try{
 const context=await browser.newContext({viewport:{width:390,height:1000},serviceWorkers:'block'}),page=await context.newPage();page.setDefaultTimeout(12000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const auth=await context.request.post(base+'/auth/login',{headers:{Origin:base},form:{email:'linked-'+type.name()+Date.now()+'@example.test',password:'test-password-2026',action:'register'},maxRedirects:0});assert.equal(auth.status(),303);
 const api=async(path,data)=>{const r=await context.request.fetch(base+'/api/'+path,{method:data?'POST':'GET',headers:{Origin:base},data});assert.ok(r.ok(),await r.text());return r.json()};
 const {id}=await api('choirs',{name:'Связанные календари'}),doc=()=>api('choirs/'+id),cmd=async(type,payload)=>api('choirs/'+id+'/command',{id:crypto.randomUUID(),revision:(await doc()).revision,type,payload});
 const today=new Date().toLocaleDateString('en-CA',{timeZone:'Europe/Moscow'}),month=today.slice(0,7),extra=month+'-02';
 await cmd('member',{name:'Анна',from:'2020-01-01'});
 const m=(id,date,kind,title,name)=>({id,date,kind,label:'',participation:'yes',notes:'',items:[{id:'song',title,rehearsedBy:name,conductedBy:''}]});
 await cmd('repertoireSave',{meeting:m('old','2025-01-04','service','Старинная песня','Дирижёр Полный')});
 await cmd('repertoireSave',{meeting:m('year',month+'-01','service','Песня года','Дирижёр Пятый')});
 async function open(){await page.goto(base);await page.getByRole('button',{name:'Закрыть уведомление об установке'}).click();await page.locator('.month-calendar').waitFor()}
 async function nav(name){if(await page.getByRole('button',{name:'Открыть меню'}).isVisible())await page.getByRole('button',{name:'Открыть меню'}).click();await page.locator('.sidebar nav').getByRole('button',{name,exact:true}).click()}
 const rep=page.locator('.repertoire'),editor=page.getByRole('region',{name:'Репертуар на дату'}),modal=page.locator('.modal[role=dialog]'),bottom=page.getByRole('navigation',{name:'Разделы репертуара'});
 const day=date=>rep.locator('.repertoire-day[data-date="'+date+'"]');
 async function add(kind,date){await rep.getByRole('button',{name:kind==='service'?'Добавить собрание':'Добавить спевку',exact:true}).click();await modal.getByLabel('Дата',{exact:true}).fill(date);await modal.getByRole('button',{name:'Добавить',exact:true}).click();await modal.waitFor({state:'hidden'});await editor.waitFor()}
 async function song(title,name){await editor.getByRole('button',{name:'Добавить произведение',exact:true}).click();const n=await editor.locator('tbody tr').count();await editor.getByLabel('Произведение '+n,{exact:true}).fill(title);await editor.getByLabel('Дирижер '+n,{exact:true}).fill(name);await editor.getByText('Сохранено автоматически',{exact:true}).waitFor()}
 async function remove(){await editor.getByRole('button',{name:'Удалить встречу',exact:true}).click();await editor.getByRole('button',{name:'Подтвердить удаление',exact:true}).click();await editor.waitFor({state:'hidden'})}
 await open();await nav('Исполняемый репертуар');
 // Add rehearsals/services from toolbar, save songs, and show a single shared date.
 await add('rehearsal',extra);await song('Новая спевка','Дирижёр Второй');await add('service',extra);await song('Новое собрание','Дирижёр Третий');
 let state=(await doc()).state;assert.equal(state.events.filter(e=>e.date===extra).length,2);assert.equal(await day(extra).count(),1);
 const service=state.events.find(e=>e.date===extra&&e.kind==='service');assert.equal(state.repertoire.meetings.find(m=>m.eventId===service.id).items[0].conductedBy,'Дирижёр Третий');
 await nav('Посещаемость');assert.equal(await page.locator('.calendar-day[data-date="'+extra+'"] .calendar-meeting').count(),2);
 await page.locator('.calendar-day[data-date="'+extra+'"] .calendar-meeting').filter({hasText:'10:00'}).click();await page.getByRole('button',{name:'Присутствует: Анна',exact:true}).click();await page.waitForFunction(()=>document.querySelector('[aria-label="Присутствует: Анна"]').getAttribute('aria-pressed')==='true');
 await page.getByLabel('Действия со спевкой').click();await page.getByRole('button',{name:'Отменить с причиной',exact:true}).click();await modal.getByLabel('Причина отмены').fill('Проверка отмены');await modal.getByRole('button',{name:'Отменить спевку',exact:true}).click();await modal.waitFor({state:'hidden'});
 await nav('Исполняемый репертуар');await day(extra).click();await editor.getByRole('button',{name:/^Собрание/}).click();await editor.getByText(/Отменена: Проверка отмены/).waitFor();assert.equal(await day(extra).getByText('Собрание · Отменена',{exact:true}).count(),1);
 // Delete cancelled service: remaining rehearsal and its date survive; archived attendance stays intact.
 await remove();assert.equal(await day(extra).count(),1);await day(extra).click();await remove();assert.equal(await day(extra).count(),0);
 state=(await doc()).state;assert.ok(state.marks[service.id][state.members[0].id]);assert.equal(state.events.filter(e=>e.date===extra&&e.deleted).length,2);
 await nav('Посещаемость');assert.equal(await page.locator('.calendar-day[data-date="'+extra+'"] .calendar-meeting').count(),0);
 // Opposite direction: attendance creates an editable repertoire meeting without duplicates.
 await page.locator('.calendar-day[data-date="'+extra+'"] .calendar-add-date').click({position:{x:10,y:10}});await modal.getByRole('button',{name:'Добавить',exact:true}).click();await modal.waitFor({state:'hidden'});await nav('Исполняемый репертуар');await day(extra).click();await song('Из посещаемости','Дирижёр Четвёртый');
 assert.equal((await doc()).state.events.filter(e=>e.date===extra&&!e.deleted).length,1);
 // Reports include retained names after deletion and distinguish service counts/conductors.
 await bottom.getByRole('button',{name:'Статистика',exact:true}).click();await page.getByRole('heading',{name:'Статистика репертуара',exact:true}).waitFor();
 await page.getByRole('tab',{name:'Давно не пели',exact:true}).click();
 assert.ok(await page.getByRole('region',{name:'Давно не исполнялись'}).getByText('Старинная песня',{exact:true}).count());
 await page.getByRole('tab',{name:'Произведения',exact:true}).click();
 assert.ok(await page.getByRole('region',{name:'Популярные произведения'}).getByText('Песня года',{exact:true}).count());
 await page.getByRole('tab',{name:'Дирижёры',exact:true}).click();
 assert.equal(await page.getByRole('region',{name:'Статистика дирижёров'}).getByText('Дирижёр Полный',{exact:true}).count(),1);
 for(const width of [320,390,1440]){await page.setViewportSize({width,height:1000});await page.waitForTimeout(300);if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)){await page.screenshot({path:'/work/outputs/linked-overflow-'+type.name()+'-'+width+'.png',fullPage:true});console.log('overflow',width,await page.evaluate(()=>[...document.querySelectorAll('*')].filter(e=>e.getBoundingClientRect().right>innerWidth+1).slice(0,25).map(e=>[e.tagName,e.className,e.getBoundingClientRect().width,e.getBoundingClientRect().right])))}assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);if(width!==320)await page.screenshot({path:'/work/outputs/linked-statistics-'+type.name()+'-'+width+'.png',fullPage:true})}
 await bottom.getByRole('button',{name:'Общий репертуар',exact:true}).click();await page.getByLabel('Найти произведение').fill('Новое собрание');assert.equal(await rep.locator('tbody tr').count(),1);assert.ok(await rep.getByText('Новое собрание',{exact:true}).count());
 // Roster names persist through reload and enter repertoire datalist.
 await nav('Состав');await page.getByLabel('Имя дирижёра').fill('Павел');await page.getByRole('button',{name:'Добавить дирижёра',exact:true}).click();await page.getByText('Дирижёр добавлен',{exact:true}).waitFor();assert.equal((await doc()).state.conductors.includes('Павел'),true);
 await open();await nav('Состав');assert.equal(await page.locator('.conductor-list').getByText('Павел',{exact:true}).count(),1);
 await nav('Исполняемый репертуар');await day(extra).click();assert.equal(await page.locator('#repertoire-conductors option[value="Павел"]').count(),1);
 // Failed toolbar add is retryable and cancellation does not write.
 const before=(await doc()).state.events.length;await rep.getByRole('button',{name:'Добавить собрание',exact:true}).click();await modal.getByRole('button',{name:'Назад',exact:true}).click();assert.equal((await doc()).state.events.length,before);
 await rep.getByRole('button',{name:'Добавить собрание',exact:true}).click();await modal.getByLabel('Дата',{exact:true}).fill(extra);await page.route('**/api/choirs/'+id+'/command',route=>route.fulfill({status:500,contentType:'application/json',body:JSON.stringify({error:'Ошибка для проверки'})}),{times:1});await modal.getByRole('button',{name:'Добавить',exact:true}).click();await modal.getByRole('alert').waitFor();assert.equal((await doc()).state.events.length,before);await modal.getByRole('button',{name:'Добавить',exact:true}).click();await modal.waitFor({state:'hidden'});assert.equal((await doc()).state.events.length,before+1);
 await song('Песня для календаря','Павел');
 for(const width of [320,390,1440]){await page.setViewportSize({width,height:1000});await page.waitForTimeout(300);if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)){await page.screenshot({path:'/work/outputs/linked-overflow-'+type.name()+'-'+width+'.png',fullPage:true});console.log('overflow',width,await page.evaluate(()=>[...document.querySelectorAll('*')].filter(e=>e.getBoundingClientRect().right>innerWidth+1).slice(0,25).map(e=>[e.tagName,e.className,e.getBoundingClientRect().width,e.getBoundingClientRect().right])))}assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.equal(await rep.locator('.calendar-repertoire-piece').first().evaluate(e=>getComputedStyle(e).borderTopWidth),'0px');if(width!==320)await rep.screenshot({path:'/work/outputs/linked-calendar-'+type.name()+'-'+width+'.png'})}
 await open();await nav('Исполняемый репертуар');assert.equal(await day(extra).count(),1);assert.ok(await day(extra).getByText('Песня для календаря',{exact:false}).count());assert.deepEqual(errors,[]);
 fs.writeFileSync('/work/outputs/linked-'+type.name()+'.json',JSON.stringify({passed:true,bothDirections:true,sameDayDistinct:true,cancelVisible:true,deleteHidden:true,marksPreserved:true,reload:true,statistics:true,retainedCatalog:true,conductors:true,failureRetry:true,viewports:[320,390,1440]}));console.log('PASS '+type.name());
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
