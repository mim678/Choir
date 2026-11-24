const {chromium,webkit}=require('playwright');
const assert=require('node:assert/strict');const fs=require('node:fs');
const base=process.env.BASE_URL||'http://choir-import-preview-1762:18610';
(async()=>{const {initial}=await import('../lib/domain.mjs');const results=[];fs.mkdirSync('outputs/ai-import-1762',{recursive:true});
for(const [engine,width]of [[chromium,1440],[chromium,390],[webkit,320]]){
 const browser=await engine.launch({args:engine===chromium?['--no-sandbox']:[]}),context=await browser.newContext({viewport:{width,height:900},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce'}),page=await context.newPage();
 let jobs=[],uploads=[],notices=[],writes=[],errors=[];const state=initial('Учебный хор');page.on('pageerror',e=>{errors.push(e.message);console.error('Page error:',e.message)});page.setDefaultTimeout(12000);
 await context.route('**/api/**',async route=>{const req=route.request(),url=new URL(req.url()),p=url.pathname;let body;try{body=req.postDataJSON()}catch{}
  if(p==='/api/me')return route.fulfill({json:{id:'ui-test-user'}});
  if(p==='/api/choirs')return route.fulfill({json:{choirs:[{id:'ui-test-choir',name:state.name}]}});
  if(p==='/api/choirs/ui-test-choir')return route.fulfill({json:{id:'ui-test-choir',owner:true,revision:1,state,songTitles:[],singingTitles:[]}});
  if(p==='/api/table-import/notifications')return route.fulfill({json:{notifications:notices}});
  if(p==='/api/table-import/notifications/read'){notices=notices.map(n=>({...n,readAt:Date.now()}));return route.fulfill({json:{ok:true}})}
  if(p==='/api/table-import')return route.fulfill({json:{jobs,uploads,telegramLinked:false,workerOnline:true}});
  writes.push({p,body});
  if(p==='/api/table-import/uploads'){const file={id:'ui-test-file',name:url.searchParams.get('name'),size:(req.postDataBuffer()?.length||123),cellCount:7,available:true};uploads=[file];return route.fulfill({status:201,json:{file}})}
  if(p==='/api/table-import/jobs'){assert.deepEqual(body.categories,['attendance','repertoire','singing','members']);assert.equal(body.notes,'Все даты — 2025 год. + — присутствовал.');jobs=[{id:body.id,choirId:body.choirId,status:'queued',messages:[{id:'msg-1',role:'user',text:body.notes,at:Date.now()}],files:uploads,categories:body.categories,counts:{},round:1,createdAt:Date.now(),updatedAt:Date.now()}];uploads=[];return route.fulfill({status:201,json:{job:jobs[0]}})}
  if(p==='/api/table-import/reply'){assert.equal(body.text,'1. Дата — 15.03.2025. 2. Неясные строки пропустить.');jobs[0]={...jobs[0],status:'queued',round:2,updatedAt:Date.now(),messages:[...jobs[0].messages,{id:body.id,role:'user',text:body.text,at:Date.now()}]};return route.fulfill({json:{job:jobs[0]}})}
  throw Error('Unexpected '+p);
 });
 async function nav(name){if(width<=760&&!await page.locator('.sidebar').evaluate(n=>n.classList.contains('open')))await page.getByRole('button',{name:'Открыть меню',exact:true}).click();await page.locator('.sidebar').getByRole('button',{name,exact:true}).click();}
 await page.goto(base);await page.getByRole('button',{name:'Закрыть уведомление об установке'}).click();await nav('Импортировать таблицы');await page.getByRole('heading',{name:'Импортировать таблицы',exact:true}).waitFor();
 await page.locator('.import-guide summary').click();await page.getByRole('heading',{name:'Google Таблицы',exact:true}).waitFor();assert.match(await page.locator('.import-guide').innerText(),/CSV или TSV/);await page.locator('.import-guide summary').click();
 await page.getByLabel('Выбрать файлы таблиц').setInputFiles({name:'история.csv',mimeType:'text/csv',buffer:Buffer.from('Дата;Произведение\n2025-01-01;Учебная песня')});await page.getByText(/заполненных ячеек · загружен/).waitFor();assert.equal(writes.length,1,'File uploads immediately before submit');
 for(const name of ['Посещаемость','Исполненный репертуар','Общее пение','Состав хористов'])await page.getByRole('checkbox',{name,exact:true}).check();
 await page.getByLabel('Пожелания и уточнения',{exact:true}).fill('Все даты — 2025 год. + — присутствовал.');await page.getByRole('button',{name:'Отправить',exact:true}).click();await page.getByRole('heading',{name:'Ваш запрос обрабатывается'}).waitFor();
 await page.screenshot({path:`outputs/ai-import-1762/ui-${engine.name()}-${width}-processing.png`,fullPage:true});
 jobs[0]={...jobs[0],status:'awaiting_reply',counts:{repertoire:2},updatedAt:Date.now()+1,messages:[...jobs[0].messages,{id:'msg-2',role:'assistant',text:'Добавлено: исполненный репертуар — 2.\n\n1. Уточните фактическую дату вместо TODAY().\n2. Что делать с неясными строками?',at:Date.now()}]};notices=[{id:'notice-1',jobId:jobs[0].id,choirId:'ui-test-choir',title:'Импорт: нужны уточнения',body:jobs[0].messages[1].text,createdAt:Date.now(),readAt:null}];
 await page.getByRole('heading',{name:'Ответьте на вопросы агента'}).waitFor();await page.getByLabel('Ваш ответ по всем пунктам').fill('Черновик ответа сохранится при обновлении статуса');await page.waitForTimeout(5300);assert.equal(await page.getByLabel('Ваш ответ по всем пунктам').inputValue(),'Черновик ответа сохранится при обновлении статуса');
 await page.getByLabel('Ваш ответ по всем пунктам').fill('1. Дата — 15.03.2025. 2. Неясные строки пропустить.');await page.getByRole('button',{name:'Отправить ответ',exact:true}).click();await page.getByRole('heading',{name:'Ваш запрос обрабатывается'}).waitFor();
 jobs[0]={...jobs[0],status:'completed',updatedAt:Date.now()+2,counts:{repertoire:3},messages:[...jobs[0].messages,{id:'msg-4',role:'assistant',text:'Добавлено: исполненный репертуар — 1. Спорные строки пропущены по вашему ответу.',at:Date.now()}]};await page.getByText('Импорт завершён. Данные доступны в выбранных разделах кабинета.').waitFor();
 await page.screenshot({path:`outputs/ai-import-1762/ui-${engine.name()}-${width}-completed.png`,fullPage:true});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'No horizontal overflow');
 await nav('Посещаемость');await page.getByRole('button',{name:/^Уведомления/}).click();await page.getByRole('button',{name:/Импорт: нужны уточнения/}).click();await page.getByRole('heading',{name:'Разбор таблиц',exact:true}).waitFor();assert.deepEqual(errors,[]);assert.equal(writes.filter(w=>w.p==='/api/table-import/reply').length,1);results.push({engine:engine.name(),width,passed:true});await browser.close();
}
fs.writeFileSync('outputs/ai-import-1762/ui-results.json',JSON.stringify(results,null,2));console.log(JSON.stringify(results));})().catch(e=>{console.error(e);process.exit(1)});
