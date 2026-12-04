const {chromium,webkit}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const base=process.env.BASE_URL||'http://127.0.0.1:18610';
assert.ok(['127.0.0.1','localhost'].includes(new URL(base).hostname),'Disposable runtime only');
(async()=>{
 const browserType=process.env.BROWSER_NAME==='webkit'?webkit:chromium;
 const browser=await browserType.launch({headless:true,args:browserType===chromium?['--no-sandbox']:[]});
 try{
 const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage();page.setDefaultTimeout(10000);
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const signup=await context.request.post(base+'/auth/login',{headers:{Origin:base},form:{email:'quarter-'+browserType.name()+Date.now()+'@example.test',password:'password-test-2026',action:'register'},maxRedirects:0});assert.equal(signup.status(),303);
 async function api(path,data){const r=await context.request.fetch(base+'/api/'+path,{method:data?'POST':'GET',headers:{Origin:base},data});assert.ok(r.ok(),await r.text());return r.json()}
 const {id}=await api('choirs',{collectiveType:'choir',name:'Проверка квартального репертуара'});
 async function cmd(type,payload){const doc=await api('choirs/'+id);return api('choirs/'+id+'/command',{id:crypto.randomUUID(),revision:doc.revision,type,payload})}
 const today=new Date().toLocaleDateString('en-CA',{timeZone:'Europe/Moscow'}),month=today.slice(0,7);
 const members=['Анна','Мария','Иван','Павел','Ольга','Петр'].map((name,i)=>({id:'m'+i,name,voice:['Сопрано','Альт','Тенор','Бас','Сопрано','Бас'][i],history:[{from:'2020-01-01',status:i===4?'paused':i===5?'left':'active',level:i===1?'trial':'main'}]}));
 await cmd('import',{data:{format:'choir-import-v1',members,events:[{id:'event',date:today,time:'19:00',title:'Спевка',kind:'rehearsal',status:'held',source:'extra',reason:''}],marks:{event:{m0:['present',false,null],m1:['absent',false,null],m2:['present',false,null],m3:['absent',false,null]}}}});
 await cmd('schedule',{from:today,weekday:4,time:'19:00'});
 await cmd('repertoireSave',{meeting:{id:'meeting',date:today,kind:'rehearsal',label:'',participation:'unknown',notes:'',items:[{id:'p1',title:'Лишь один приходил 2 том 107',rehearsedBy:'Дирижёр Первый',conductedBy:'Архивный дирижер'},{id:'p2',title:'Научи меня Боже молиться 1 том 41',rehearsedBy:'Иван',conductedBy:''},{id:'p3',title:'Боже, услышь нас 3 том 55',rehearsedBy:'',conductedBy:''}]},beforeVersion:null});
 await page.goto(base);
 async function nav(name){if(page.viewportSize().width<=760&&!await page.locator('.sidebar').evaluate(el=>el.classList.contains('open')))await page.getByRole('button',{name:'Открыть меню',exact:true}).click();await page.getByRole('button',{name,exact:true}).click();await page.waitForFunction(()=>!document.querySelector('.sidebar').classList.contains('open')&&(innerWidth>760||document.querySelector('.sidebar').getBoundingClientRect().right<=0))}
 await nav('Настройки');await page.getByRole('button',{name:'Изменить расписание',exact:true}).click();await page.getByLabel('Первый день спевки',{exact:true}).selectOption('2');await page.getByLabel('Второй день спевки',{exact:true}).selectOption('6');await page.locator('.modal').getByRole('button',{name:'Сохранить',exact:true}).click();await page.getByText('Вторник, Суббота · 19:00',{exact:true}).waitFor();
 assert.deepEqual((await api('choirs/'+id)).state.schedules.at(-1).weekdays,[2,6]);
 await page.reload();await nav('Настройки');await page.getByText('Вторник, Суббота · 19:00',{exact:true}).waitFor();
 const widths=[320,390,768,1024,1440,1920];
 for(const width of widths){
  await page.setViewportSize({width,height:1000});await nav('Исполняемый репертуар');
  assert.equal(await page.locator('.repertoire-month-heading').count(),3);
  const dates=await page.locator('.repertoire-day').evaluateAll(els=>els.map(e=>e.dataset.date));
  const end=new Date(month+'-01T12:00:00Z');end.setUTCMonth(end.getUTCMonth()+3);end.setUTCDate(0);
  const expected=[];for(let d=new Date(month+'-01T12:00:00Z');d<=end;d.setUTCDate(d.getUTCDate()+1)){const date=d.toISOString().slice(0,10);if(d.getUTCDay()===0||(date>=today&&[2,6].includes(d.getUTCDay()))||date===today)expected.push(date)}
  assert.deepEqual(dates,expected);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  const current=page.locator('.repertoire-day[data-date="'+today+'"]');assert.match(await current.textContent(),/Лишь Один приходил \(т\.2 №107\)/);
  assert.ok(await page.locator('.repertoire-day').last().evaluate(el=>el.getBoundingClientRect().height)<200);
  await current.click();const editor=page.locator('.repertoire-editor');
  assert.equal(await editor.getByRole('columnheader',{name:'Дирижер',exact:true}).count(),1);
  assert.equal(await editor.getByRole('combobox',{name:'Произведение 1',exact:true}).inputValue(),'Лишь Один приходил (т.2 №107)');
  const titleBox=await editor.getByRole('combobox',{name:'Произведение 1',exact:true}).boundingBox(),conductor=await editor.getByLabel('Дирижер 1',{exact:true}).boundingBox();
  if(width<=760)assert.ok(titleBox.width>conductor.width*2.8,JSON.stringify({titleBox,conductor}));
  if(width===390||width===1440){await page.screenshot({path:`/work/outputs/quarter-${browserType.name()}-${width}.png`,fullPage:true});}
  await nav('Состав');assert.doesNotMatch(await page.locator('.members-grid').innerText(),/Испытательный срок/);assert.equal(await page.locator('.status-trial').count(),1);assert.equal(await page.locator('.status-trial').innerText(),'Активный');
  const counts=await page.locator('.roster-summary').innerText();for(const label of ['Сопрано: 1','Альт: 1','Тенор: 1','Бас: 1','Всего в составе: 4','На паузе: 1'])assert.ok(counts.includes(label),counts);
  await nav('Посещаемость');const voices=page.getByRole('group',{name:'Партии хора',exact:true});assert.equal(await voices.getByRole('button').count(),4);
  const boxes=await voices.getByRole('button').evaluateAll(els=>els.map(e=>e.getBoundingClientRect().top));assert.ok(boxes.every(y=>y===boxes[0]));
  await voices.getByRole('button',{name:'Альт',exact:true}).click();assert.equal(await page.locator('.singer').count(),1);const mark=page.getByRole('button',{name:'Присутствует: Мария',exact:true});if(await mark.getAttribute('aria-pressed')!=='true')await mark.click();await page.waitForFunction(()=>{const button=document.querySelector('button[aria-label="Присутствует: Мария"]');return button?.getAttribute('aria-pressed')==='true'&&!button.disabled});
  await voices.getByRole('button',{name:'Альт',exact:true}).click();assert.equal(await page.locator('.singer').count(),4);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 }
 await nav('Исполняемый репертуар');const editor=page.locator('.repertoire-editor');await page.locator('.repertoire-day[data-date="'+today+'"]').click();await editor.getByLabel('Дирижер 1',{exact:true}).fill('Дирижёр Первый, Иван');await editor.getByRole('button',{name:'Сохранить репертуар',exact:true}).click();await editor.getByText('Сохранено',{exact:true}).waitFor();
 await page.reload();await nav('Исполняемый репертуар');await page.locator('.repertoire-day[data-date="'+today+'"]').click();assert.equal(await page.getByLabel('Дирижер 1',{exact:true}).inputValue(),'Дирижёр Первый, Иван');
 const saved=(await api('choirs/'+id)).state;assert.equal(saved.repertoire.meetings[0].items[0].conductedBy,'Архивный дирижер');assert.equal(saved.repertoire.meetings[0].items[0].title,'Лишь Один приходил (т.2 №107)');assert.deepEqual(saved.marks.event.m1,['present',false,null]);
 // Editing a date in month three must keep the same three-month view.
 const last=page.locator('.repertoire-day').last();await last.click();await page.getByRole('button',{name:'Добавить встречу',exact:true}).click();await page.getByRole('menuitem',{name:'Собрание',exact:true}).click();await page.getByRole('button',{name:'Добавить произведение',exact:true}).click();await page.getByRole('combobox',{name:'Произведение 1',exact:true}).fill('Новая песня');await page.getByRole('button',{name:'Сохранить репертуар',exact:true}).click();await page.locator('.repertoire-editor').getByText('Сохранено',{exact:true}).waitFor();assert.equal((await page.locator('.repertoire-day').first().getAttribute('data-date')).slice(0,7),month);
 await nav('Настройки');await page.getByRole('button',{name:'Изменить расписание',exact:true}).click();await page.getByLabel('Первый день спевки',{exact:true}).selectOption('4');await page.getByLabel('Второй день спевки',{exact:true}).selectOption('');await page.locator('.modal').getByRole('button',{name:'Сохранить',exact:true}).click();await page.getByText('Четверг · 19:00',{exact:true}).waitFor();assert.deepEqual((await api('choirs/'+id)).state.schedules.at(-1).weekdays,[4]);
 assert.deepEqual(errors,[]);fs.writeFileSync(`/work/outputs/quarter-${browserType.name()}.json`,JSON.stringify({passed:true,widths,scheduleReload:true,marksSaved:true,editorSaved:true,archiveFieldPreserved:true}));console.log('PASS quarter, schedule, voices, roster, editor, save/reload:',browserType.name());
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
