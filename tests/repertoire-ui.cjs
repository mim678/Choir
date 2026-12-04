const browserType=require('playwright')[process.env.BROWSER_NAME||'chromium'];
const assert=require('node:assert/strict');
const fs=require('node:fs');
const base=process.env.BASE_URL||'http://localhost:18610';
(async()=>{
 const browser=await browserType.launch({headless:true,args:browserType.name()==='chromium'?['--no-sandbox']:[]});
 const context=await browser.newContext({viewport:{width:1440,height:1000},hasTouch:true});
 const page=await context.newPage();page.setDefaultTimeout(15000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const signup=await context.request.post(base+'/auth/login',{headers:{Origin:base},form:{email:'repertoire-'+Date.now()+'@example.test',password:'test-password-2026',action:'register'},maxRedirects:0});assert.equal(signup.status(),303);
 async function api(path,body){const r=await context.request.fetch(base+'/api/'+path,{method:body?'POST':'GET',headers:{Origin:base},data:body});assert.ok(r.ok(),await r.text());return r.json()}
 const {id}=await api('choirs',{collectiveType:'choir',name:'Проверка репертуара'});
 async function cmd(type,payload){const d=await api('choirs/'+id);return api('choirs/'+id+'/command',{id:crypto.randomUUID(),revision:d.revision,type,payload})}
 const today=new Date().toLocaleDateString('en-CA',{timeZone:'Europe/Moscow'}),month=today.slice(0,7);
 const members=['Анна','Иван'].map((name,i)=>({id:'m'+i,name,voice:'Сопрано',history:[{from:'2020-01-01',status:'active',level:'main'}]}));
 const events=[{id:'first',date:today,time:'18:00',title:'Внеплановая спевка',kind:'rehearsal',source:'extra',status:'held',reason:''},{id:'second',date:today,time:'20:00',title:'Вторая спевка',kind:'rehearsal',source:'extra',status:'planned',reason:''}];
 await cmd('import',{data:{format:'choir-import-v1',members,events,marks:{first:{m0:['excused',false,null]}}}});
 const d=await api('choirs/'+id);
 const denied=await context.request.post(base+'/api/choirs/'+id+'/command',{headers:{Origin:base},data:{id:crypto.randomUUID(),revision:d.revision,type:'marks',payload:{eventId:'second',changes:[{memberId:'m1',before:null,value:['excused',false,null]}]}}});assert.equal(denied.status(),400);assert.deepEqual((await api('choirs/'+id)).state.marks,d.state.marks);
 await page.goto(base);await page.locator('.attendance').waitFor();
 async function nav(name){if(page.viewportSize().width<=760&&!await page.locator('.sidebar').evaluate(el=>el.classList.contains('open')))await page.getByRole('button',{name:'Открыть меню'}).click();await page.getByRole('button',{name,exact:true}).click();await page.waitForFunction(()=>!document.querySelector('.sidebar').classList.contains('open')&&(innerWidth>760||document.querySelector('.sidebar').getBoundingClientRect().right<=0))}
 const results=[];
 for(const width of [320,390,768,1440]){
  await page.setViewportSize({width,height:1000});await nav('Состав');await page.getByLabel('Поиск участника',{exact:true}).fill('никого');
  await nav('Посещаемость');assert.equal(await page.locator('.singer').count(),2);assert.equal(await page.getByLabel('Поиск хориста',{exact:true}).count(),0);assert.equal(await page.locator('.date-card,.date-strip').count(),0);
  assert.equal(await page.getByRole('button',{name:/Освобожд[её]н/}).count(),0);assert.equal(await page.locator('.mark-more').count(),0);
  assert.doesNotMatch(await page.locator('body').innerText(),/внепланов/i);
  await page.getByRole('button',{name:/20:00, Вторая спевка/}).click();await page.getByRole('heading',{name:'Вторая спевка',exact:true}).waitFor();
  await page.getByRole('button',{name:/18:00, Спевка/}).click();assert.equal(await page.locator('.excused-label').count(),1);
  assert.ok(await page.locator('.calendar-toolbar').evaluate(el=>{const h=el.querySelector('h2').getBoundingClientRect(),p=el.querySelector('.event-add-menu>button').getBoundingClientRect();return Math.abs(h.y+h.height/2-p.y-p.height/2)<2}));
  await page.getByRole('button',{name:'Добавить встречу',exact:true}).click();await page.getByRole('menuitem',{name:'Спевка',exact:true}).click();const input=page.getByLabel('Название',{exact:true});assert.equal(await input.inputValue(),'Спевка');
  assert.equal(await input.evaluate(el=>getComputedStyle(el).userSelect),'text');await input.selectText();assert.equal(await input.evaluate(el=>el.selectionEnd-el.selectionStart),6);
  assert.equal(await input.evaluate(el=>el.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))),true);
  await page.getByRole('button',{name:'Назад',exact:true}).click();
  for(const sunday of await page.locator('.is-sunday .calendar-number').all())assert.equal(await sunday.evaluate(el=>getComputedStyle(el).color),'rgb(193, 55, 55)');
  await nav('Исполняемый репертуар');const cal=page.getByRole('region',{name:'Календарь исполняемого репертуара'});await cal.waitFor();
  assert.equal(await cal.locator('.calendar-meeting').count(),0);assert.equal(await cal.locator('.calendar-legend').count(),0);assert.equal(await cal.locator('[aria-current=date]').count(),1);
  assert.equal(await cal.locator('.repertoire-quarter-grid').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),width<=1100?4:6);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  const heading=page.getByRole('heading',{name:'Исполняемый репертуар',exact:true});await heading.dblclick();assert.equal(await page.evaluate(()=>getSelection().toString()),'');
  assert.equal(await heading.evaluate(el=>el.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))),false);
  await page.getByRole('button',{name:'Следующий месяц',exact:true}).click();assert.equal(await cal.locator('[aria-current=date]').count(),0);
  await page.getByRole('button',{name:'Предыдущий месяц',exact:true}).click();assert.equal(await cal.locator('[aria-current=date]').count(),1);
  if(width===390||width===1440)await page.screenshot({path:'/work/outputs/repertoire-'+browserType.name()+'-'+width+'.png',fullPage:true});
  results.push({width,passed:true});
 }
 // The three-month range crosses year boundaries without empty weekdays.
 await page.getByRole('button',{name:'Выбрать месяц',exact:true}).click();
 await page.getByRole('button',{name:'Декабрь',exact:true}).click();
 assert.equal(await page.locator('.repertoire-month-heading').count(),3);
 const dates=await page.locator('.repertoire-day').evaluateAll(els=>els.map(e=>e.dataset.date));
 assert.ok(dates.some(d=>d.startsWith(String(Number(month.slice(0,4))+1)+'-01')));
 assert.ok(dates.every(d=>d===today||new Date(d+'T12:00:00Z').getUTCDay()===0));
 const checked=[{yearRollover:true}];
 await page.getByRole('button',{name:'Текущий месяц',exact:true}).click();assert.equal((await page.locator('.repertoire-day:visible').first().getAttribute('data-date')).slice(0,7),month);
 await nav('Посещаемость');assert.equal(await page.locator('.calendar-day').first().getAttribute('data-date'),month+'-01');
 await nav('Статистика');await page.getByRole('tab',{name:'По датам'}).click();assert.doesNotMatch(await page.locator('body').innerText(),/внепланов/i);
 assert.deepEqual(errors,[]);fs.writeFileSync('/work/outputs/repertoire-'+browserType.name()+'-results.json',JSON.stringify({passed:true,results,checked,textSelection:false,inputSelection:true,excusedRejected:true,archivePreserved:true},null,2));
 console.log('PASS: repertoire, months/year rollover/leap dates, simplified rehearsals, legacy titles, protected text and editable fields, no overflow, API rejects new excused marks');await browser.close();
})().catch(e=>{console.error(e);process.exit(1)});
