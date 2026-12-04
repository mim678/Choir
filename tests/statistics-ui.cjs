const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const base=process.env.BASE_URL||'http://localhost:18610';
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
 const context=await browser.newContext({viewport:{width:1440,height:1050},permissions:['clipboard-read','clipboard-write']});
 const page=await context.newPage();global.debugPage=page;page.setDefaultTimeout(15000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const signup=await context.request.post(base+'/auth/login',{headers:{Origin:base},form:{email:'stats-'+Date.now()+'@example.test',password:'test-password-2026',action:'register'},maxRedirects:0});assert.equal(signup.status(),303);
 async function api(path,body,request=context.request){const r=await request.fetch(base+'/api/'+path,{method:body?'POST':'GET',headers:{Origin:base},data:body});assert.ok(r.ok(),await r.text());return r.json();}
 const {id}=await api('choirs',{collectiveType:'choir',name:'Проверочный хор'});
 async function cmd(type,payload){const d=await api('choirs/'+id);return api('choirs/'+id+'/command',{id:crypto.randomUUID(),revision:d.revision,type,payload});}
 const names=['Александра Константинопольская','Мария Примерова','Алексей Тестовый','Иван Примеров','Екатерина Александрова','Сергей Тестовый'];
 const members=names.map((name,i)=>({id:'m'+i,name,voice:i%2?'Тенор':'Сопрано',history:[{from:i===5?'2025-01-15':'2025-01-01',status:'active',level:'main',reason:'PRIVATE NOTE'}]}));
 const events=Array.from({length:16},(_,i)=>({id:'e'+i,date:'2025-01-'+String(i+1).padStart(2,'0'),time:'19:00',title:'Спевка '+(i+1),kind:'rehearsal',source:i===15?'extra':'import',status:i===14?'cancelled':'held',reason:i===14?'PRIVATE CANCELLATION':''}));
 const marks=Object.fromEntries(events.map(e=>[e.id,{m0:['present',true,7],m1:['absent',false,null],m2:['present',false,null],m3:['excused',false,null]}]));
 events.push({id:'same-day',date:'2025-01-16',time:'20:00',title:'Вторая встреча',kind:'rehearsal',source:'extra',status:'held',reason:''});
 marks['same-day']={m0:['absent',false,null],m1:['present',false,null]};
 await cmd('import',{data:{format:'choir-import-v1',members,events,marks}});await cmd('settings',{name:'Проверочный хор',lateEnabled:true,timezone:'Europe/Moscow'});
 await page.goto(base);
 async function nav(name){if(page.viewportSize().width<=760&&!await page.locator('.sidebar').evaluate(el=>el.classList.contains('open')))await page.getByRole('button',{name:'Открыть меню'}).click();await page.getByRole('button',{name,exact:true}).click();await page.waitForFunction(()=>!document.querySelector('.sidebar').classList.contains('open')&&(innerWidth>760||document.querySelector('.sidebar').getBoundingClientRect().right<=0));}
 await nav('Статистика');await page.getByRole('button',{name:'2025',exact:true}).click();
 let stats=await api('choirs/'+id+'/stats?from=2025-01-01&to=2025-12-31');assert.equal(stats.held,16);assert.equal(stats.cancelled,1);assert.equal(stats.events.length,17);
 assert.equal(await page.getByRole('tab',{name:'Таблица',exact:true}).getAttribute('aria-selected'),'true');
 assert.equal(await page.getByText('Нет отметки',{exact:false}).count(),0);
 assert.equal(await page.locator('.statistics-filters').evaluate(e=>!!(document.querySelector('.statistics-report').compareDocumentPosition(e)&Node.DOCUMENT_POSITION_FOLLOWING)),true);
 await page.getByRole('tab',{name:'По датам'}).click();let cards=page.locator('.event-report');assert.equal(await cards.count(),12);
 assert.match(await cards.nth(1).innerText(),/Пришли\s+2\s+Отсутствовали\s+1\s+Всего хористов\s+6/);
 await cards.nth(1).locator('summary').click();await cards.nth(1).locator('li').filter({hasText:names[0]}).waitFor();await cards.nth(1).locator('li').filter({hasText:names[1]}).waitFor();
 await page.getByRole('button',{name:'Раньше',exact:true}).first().click();assert.equal(await cards.count(),5);assert.match(await cards.first().innerText(),/Всего хористов\s+4/);await page.getByRole('button',{name:'Новее',exact:true}).first().click();
 const geometry=[];
 for(const width of [360,390,768,1440]){
  await page.setViewportSize({width,height:1000});await page.getByRole('tab',{name:'По датам'}).click();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'dates overflow '+width);
  if(width===390||width===1440)await page.screenshot({path:'/work/outputs/statistics-dates-'+width+'.png',fullPage:true,animations:'disabled'});
  await page.getByRole('tab',{name:'По участникам'}).click();assert.equal(await page.locator('.stats-members').evaluate(x=>getComputedStyle(x).gridTemplateColumns.split(' ').length),width>=1024?4:2);
  await page.getByRole('button',{name:'Даты посещений: '+names[0],exact:true}).click();assert.match(await page.locator('.person-history').innerText(),/Не был/);assert.equal(await page.locator('.person-date .report-mark[aria-label="Был · опоздал на 7 мин."]').count(),15);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'person overflow '+width);
  const dates=page.locator('.person-date');assert.equal(await dates.count(),17);
  assert.equal(await dates.first().locator('time').innerText(),'01.01');assert.equal(await dates.last().locator('time').innerText(),'16.01');
  assert.deepEqual(await page.locator('.person-year h4').allTextContents(),['2025']);
  assert.equal(await dates.last().locator('.report-mark').getAttribute('aria-label'),'Не был');
  assert.deepEqual(await page.locator('.person-date small').allTextContents(),['19:00','20:00']);
  const dateGeometry=await page.locator('.person-dates').evaluate(e=>({client:e.clientHeight,scroll:e.scrollHeight,columns:getComputedStyle(e.querySelector('.person-date-grid')).gridTemplateColumns.split(' ').length}));
  assert.ok(dateGeometry.scroll<=dateGeometry.client+1,'no nested personal scroll');assert.ok(dateGeometry.columns>=(width>=1440?16:width<=390?5:6),'dense personal dates');
  if(width===390)await page.screenshot({path:'/work/outputs/statistics-person-mobile.png',fullPage:true,animations:'disabled'});
  await page.getByRole('tab',{name:'Таблица'}).click();const table=page.locator('.attendance-matrix');
  assert.deepEqual(await table.locator('.matrix-years th').allTextContents(),['Год','2025']);
  const cellWidths=await table.locator('.matrix-dates th').evaluateAll(els=>els.slice(2).map(e=>e.getBoundingClientRect().width));assert.ok(cellWidths.every(w=>w>=44&&w<=50),'half-width date columns: '+cellWidths);
  const headers=await table.locator('.matrix-dates th').allTextContents();assert.equal(headers[2],'01.01');assert.equal(headers.at(-1),'16.0120:00');assert.ok(headers.every(h=>!h.includes('2025')&&!h.includes('Спевка')));
  assert.equal(await table.locator('.total-unknown').count(),0);assert.equal(await table.locator('tbody tr').first().locator('td').nth(1).getByLabel('Был · опоздал на 7 мин.',{exact:true}).count(),1);
  assert.equal(await table.locator('tbody tr').count(),6);
  assert.equal(await table.locator('.total-total td:not(.matrix-percent)').last().innerText(),'6');assert.equal(await table.locator('tbody tr').first().getByLabel('Не был',{exact:true}).count(),1);
  await page.getByLabel('Найти участника в статистике').fill(names[0]);assert.equal(await table.locator('tbody tr').count(),1);assert.equal(await table.locator('.total-total td:not(.matrix-percent)').last().innerText(),'6');await page.getByLabel('Найти участника в статистике').fill('');
  const before=await table.locator('tbody th').first().boundingBox();await page.locator('.matrix-scroll').evaluate(x=>x.scrollLeft=500);const after=await table.locator('tbody th').first().boundingBox();assert.ok(Math.abs(before.x-after.x)<1,'sticky names');assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'table overflow '+width);
  await page.locator('.matrix-scroll').evaluate(x=>x.scrollLeft=0);if(width===390||width===1440)await page.screenshot({path:'/work/outputs/statistics-table-'+width+'.png',fullPage:true,animations:'disabled'});geometry.push({width,noOverflow:true,memberColumns:width>=1024?4:2,stickyNames:true,dateColumnWidths:cellWidths,personalDateColumns:dateGeometry.columns});
 }
 // Sharing from statistics: no navigation to settings; preserve selected dates.
 await page.getByRole('button',{name:'Поделиться',exact:true}).click();const dialog=page.getByRole('dialog');
 await dialog.getByLabel('Включить ссылку для просмотра').click();await dialog.getByLabel('Публичная ссылка').waitFor();
 await dialog.getByRole('button',{name:'Скопировать ссылку',exact:true}).click();const link=await page.evaluate(()=>navigator.clipboard.readText());const shared=new URL(link);assert.equal(shared.searchParams.get('from'),'2025-01-01');assert.equal(shared.searchParams.get('to'),'2025-12-31');
 const anon=await browser.newContext({viewport:{width:390,height:844}}),pub=await anon.newPage();pub.on('pageerror',e=>errors.push(e.message));await pub.goto(link);await pub.getByText('Только просмотр',{exact:true}).waitFor();assert.equal(await pub.locator('.event-report').count(),12);assert.equal(await pub.getByRole('tab',{name:'По участникам'}).count(),0);assert.equal(await pub.getByText(names[0],{exact:true}).count(),0);
 let body=await api('public/'+shared.searchParams.get('share')+'?from=2025-01-01&to=2025-12-31',undefined,anon.request);assert.deepEqual(body.stats.rows,[]);assert.equal(JSON.stringify(body).includes('PRIVATE'),false);
 await dialog.getByLabel('Показывать имена и даты посещений').click();await dialog.getByLabel('Показывать имена и даты посещений').isChecked();await page.waitForFunction(()=>!document.querySelector('.share-statistics input[type=checkbox]').disabled);
 await pub.reload();await pub.getByRole('tab',{name:'По участникам'}).click();await pub.getByRole('button',{name:'Даты посещений: '+names[0],exact:true}).click();await pub.locator('.person-date .report-mark[aria-label="Был · опоздал на 7 мин."]').first().waitFor();assert.equal(await pub.locator('.person-date').count(),17);assert.equal(await pub.getByRole('button',{name:'Сохранить',exact:true}).count(),0);
 await pub.getByRole('tab',{name:'Таблица'}).click();assert.equal(await pub.locator('.attendance-matrix tbody tr').count(),6);assert.equal(await pub.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 await pub.setViewportSize({width:390,height:300});
 await pub.locator('.attendance-matrix').evaluate(t=>window.scrollTo(0,window.scrollY+t.querySelector('.matrix-dates').getBoundingClientRect().top+350));
 await pub.waitForFunction(()=>Math.abs(document.querySelector('.matrix-dates').getBoundingClientRect().top)<1);
 assert.ok((await pub.locator('.matrix-total').last().boundingBox()).y<0,'public totals scroll away');
 await pub.evaluate(()=>window.scrollTo(0,0));await pub.setViewportSize({width:390,height:844});
 await pub.getByLabel('С',{exact:true}).fill('2025-01-16');await pub.getByLabel('По',{exact:true}).fill('2025-01-16');await pub.getByRole('button',{name:'Показать',exact:true}).click();await pub.locator('.attendance-matrix').waitFor();assert.equal(await pub.locator('.matrix-dates th').count(),4);
 await pub.getByLabel('С',{exact:true}).fill('2027-01-01');assert.equal(await pub.getByRole('button',{name:'Показать',exact:true}).isDisabled(),true);await pub.getByRole('button',{name:'2025',exact:true}).click();await pub.locator('.attendance-matrix').waitFor();
 await dialog.getByRole('button',{name:'Заменить ссылку',exact:true}).click();await page.waitForFunction(old=>document.querySelector('input[aria-label="Публичная ссылка"]').value!==old,link);assert.equal((await anon.request.get(base+'/api/public/'+shared.searchParams.get('share'))).status(),404);await pub.goto(link);await pub.getByRole('alert').getByText('Ссылка отключена или заменена',{exact:false}).waitFor();assert.equal(await pub.locator('.event-report').count(),0);
 const newLink=await dialog.getByLabel('Публичная ссылка').inputValue();await dialog.getByLabel('Включить ссылку для просмотра').click();await dialog.getByLabel('Публичная ссылка').waitFor({state:'hidden'});assert.equal((await anon.request.get(base+'/api/public/'+new URL(newLink).searchParams.get('share'))).status(),404);
 assert.equal((await anon.request.post(base+'/api/choirs/'+id+'/command',{headers:{Origin:base},data:{}})).status(),401);
 assert.deepEqual(errors,[]);fs.writeFileSync('/work/outputs/statistics-ui-results.json',JSON.stringify({passed:true,geometry,dates:true,personalHistory:true,matrix:true,sourceTotals:true,shareClipboard:true,anonymous:true,periodPreserved:true,privacy:true,rotationAndDisable:true},null,2));console.log('PASS: detailed statistics, per-date counts and people, participant dates, matrix, paging, search, mobile, clipboard, anonymous privacy, period, revoke');await browser.close();
})().catch(async e=>{if(global.debugPage){await debugPage.screenshot({path:'/work/outputs/statistics-failure.png',fullPage:true,animations:'disabled'});console.log((await debugPage.locator('body').innerText()).slice(-1600));}console.error(e);process.exit(1)});
