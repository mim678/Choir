const {chromium,webkit}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
const base=process.env.BASE_URL||'http://127.0.0.1:18610',stage=process.env.STAGE||'preview',live=stage==='live';
assert.ok(live||new URL(base).hostname==='127.0.0.1');
const old='Когда смотрю на голубое сестры',target='Когда смотрю на голубое небо',newTitle='Единое название произведения';
const piece=(title,id)=>({id,title,rehearsedBy:'Дирижёр Пятый',conductedBy:'Дирижёр Первый'});
const state={name:'Проверка названий',timezone:'Europe/Moscow',lateEnabled:false,members:[],events:[],marks:{},schedules:[],share:{enabled:false,names:false},editors:[],applied:[],audit:[],repertoire:{titles:[old,target,'Личная песня'],imports:[],meetings:[
 {id:'one',date:'2026-11-01',kind:'service',participation:'yes',label:'',notes:'Заметка',version:1,items:[piece(old,'a'),piece(target,'b')]},
 {id:'two',date:'2025-11-02',kind:'service',participation:'yes',label:'',notes:'',version:1,items:[piece(old,'c')]}
]}};
(async()=>{const results=[];
for(const engine of [chromium,webkit]){
 const browser=await engine.launch({headless:true,args:engine===chromium?['--no-sandbox']:[]});
 try{
  const context=await browser.newContext({viewport:{width:390,height:850},hasTouch:true,serviceWorkers:'block'}),page=await context.newPage(),errors=[],writes=[];
  page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));let id;
  const request=async(path,data)=>context.request.fetch(base+'/api/'+path,{method:data?'POST':'GET',headers:{Origin:base},data});
  const api=async(path,data)=>{const r=await request(path,data);assert.ok(r.ok(),await r.text());return r.json()},doc=()=>api('choirs/'+id);
  if(live){await page.route('**/api/**',route=>{if(route.request().method()!=='GET'){writes.push(route.request().url());return route.abort()}const p=new URL(route.request().url()).pathname;return route.fulfill({contentType:'application/json',body:JSON.stringify(p==='/api/me'?{id:'qa'}:p==='/api/choirs'?{choirs:[{id:'qa',name:state.name}]}:{id:'qa',owner:true,revision:0,state,songTitles:['Личная песня']})})})}
  else{const auth=await context.request.post(base+'/auth/login',{headers:{Origin:base},form:{email:`titles-${engine.name()}-${Date.now()}@example.test`,password:'test-password-2026',action:'register'},maxRedirects:0});assert.equal(auth.status(),303);({id}=await api('choirs',{collectiveType:'choir',name:state.name}));await api('choirs/'+id+'/command',{id:crypto.randomUUID(),revision:0,type:'import',payload:{data:{format:'choir-import-v1',...state}}})}
  async function nav(name){if(page.viewportSize().width<=760&&!await page.locator('.sidebar').evaluate(e=>e.classList.contains('open')))await page.getByRole('button',{name:'Открыть меню',exact:true}).click();await page.locator('.sidebar').getByRole('button',{name,exact:true}).click();await page.waitForFunction(()=>innerWidth>760||document.querySelector('.sidebar').getBoundingClientRect().right<=0)}
  async function open(){await page.goto(base);await page.getByRole('button',{name:'Закрыть уведомление об установке'}).click();await page.locator('.month-calendar').waitFor();await nav('Исполняемый репертуар');await page.getByRole('navigation',{name:'Разделы репертуара'}).getByRole('button',{name:'Общий репертуар',exact:true}).click()}
  const dialog=page.getByRole('dialog',{name:'Изменить название'}),input=dialog.getByRole('combobox',{name:'Новое название произведения'});
  await open();
  for(const width of [320,390,768,1440]){
   await page.setViewportSize({width,height:850});await page.getByRole('button',{name:'Изменить название: '+old,exact:true}).click();await dialog.waitFor();assert.equal(await input.inputValue(),old);assert.equal(await input.evaluate(e=>document.activeElement===e),true);
   await input.fill('Когда смотрю на голубое');const option=dialog.getByRole('option',{name:target,exact:true});await option.waitFor();if(width<=390)await option.tap();else{await input.press('ArrowDown');await input.press('Enter')}
   assert.equal(await input.inputValue(),target);await dialog.getByText('Записи объединятся под одним названием.',{exact:false}).waitFor();assert.equal(await dialog.getByRole('button',{name:'Объединить и сохранить'}).isEnabled(),true);
   await input.fill('Личная');await dialog.getByRole('option',{name:'Личная песня',exact:true}).waitFor();await input.fill('Бог');assert.ok(await dialog.getByRole('option').count()>0);await input.press('Escape');
   await input.fill('');assert.equal(await dialog.getByRole('button',{name:'Сохранить во всём календаре'}).isEnabled(),false);
   await input.fill('Очень длинное новое название произведения с переносами слов на небольшом экране телефона');await input.press('Tab');
   const geometry=await dialog.evaluate(e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:innerWidth,height:innerHeight,overflow:e.scrollWidth>e.clientWidth+1}});assert.ok(geometry.left>=0&&geometry.right<=width&&geometry.top>=0&&geometry.bottom<=850,JSON.stringify(geometry));assert.equal(geometry.overflow,false);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   await page.screenshot({path:`outputs/title-1702-${stage}-${engine.name()}-${width}.png`,fullPage:true});
   await dialog.getByRole('button',{name:'Отмена',exact:true}).click();assert.equal(await dialog.count(),0);results.push({engine:engine.name(),width,autocomplete:true,cancel:true,overflow:false});
  }
  if(!live){
   await page.setViewportSize({width:390,height:850});const before=await doc();
   await page.getByRole('button',{name:'Изменить название: '+old,exact:true}).click();await input.fill('Когда смотрю на голубое');await dialog.getByRole('option',{name:target,exact:true}).tap();await dialog.getByRole('button',{name:'Объединить и сохранить'}).click();await page.getByRole('status').filter({hasText:'Название обновлено во всём календаре'}).waitFor();
   const merged=await doc();assert.equal(merged.state.repertoire.meetings.flatMap(m=>m.items).every(i=>i.title===target),true);assert.equal(merged.state.repertoire.meetings.flatMap(m=>m.items).length,3);assert.equal(merged.state.repertoire.meetings[0].notes,'Заметка');assert.deepEqual(merged.state.marks,before.state.marks);assert.equal(merged.songTitles.includes(old),false);
   assert.equal(await page.getByRole('searchbox',{name:'Найти произведение'}).inputValue(),'');const row=page.locator('.repertoire-report tbody tr').filter({has:page.getByRole('button',{name:'Изменить название: '+target,exact:true})});assert.equal(await row.count(),1);assert.equal(await row.locator('td').nth(2).innerText(),'2');
   await page.getByRole('navigation',{name:'Разделы репертуара'}).getByRole('button',{name:'Статистика',exact:true}).click();assert.equal(await page.locator('.repertoire-stat-songs tbody tr').count(),1);assert.equal(await page.locator('.repertoire-stat-songs tbody tr td').nth(1).innerText(),'1');
   await page.getByRole('button',{name:'К календарю',exact:true}).click();await page.locator('.repertoire-day[data-date="2026-11-01"]').click();assert.equal(await page.getByRole('combobox',{name:'Произведение 1',exact:true}).inputValue(),target);assert.equal(await page.getByRole('combobox',{name:'Произведение 2',exact:true}).inputValue(),target);
   await open();await page.getByRole('button',{name:'Изменить название: '+target,exact:true}).click();await input.fill(newTitle);await dialog.getByRole('button',{name:'Сохранить во всём календаре'}).click();await page.getByRole('status').filter({hasText:'Название обновлено'}).waitFor();await open();assert.equal(await page.getByRole('button',{name:'Изменить название: '+newTitle,exact:true}).count(),1);assert.equal(await page.getByRole('button',{name:'Изменить название: '+target,exact:true}).count(),0);
   // A second device wins while this dialog is open. Its stale save must stay open with an error.
   await page.getByRole('button',{name:'Изменить название: '+newTitle,exact:true}).click();await input.fill('Устаревшая правка');const current=await doc();await api('choirs/'+id+'/command',{id:crypto.randomUUID(),revision:current.revision,type:'repertoireTitleRename',payload:{before:newTitle,title:'Правка другого устройства',beforeTitleVersion:current.state.repertoire.titleVersion}});
   await dialog.getByRole('button',{name:'Сохранить во всём календаре'}).click();await dialog.getByRole('alert').filter({hasText:'Названия уже изменены'}).waitFor();assert.ok((await doc()).state.repertoire.titles.includes('Правка другого устройства'));assert.equal((await doc()).state.repertoire.titles.includes('Устаревшая правка'),false);await dialog.getByRole('button',{name:'Отмена'}).click();
  }
  if(!live){
   // Regression: saving in a long catalogue must preserve the user's filter and reading position.
   const longTitles=Array.from({length:100},(_,i)=>'Произведение '+String(i+1).padStart(3,'0'));
   const longState={...state,repertoire:{titles:longTitles,meetings:[{...state.repertoire.meetings[0],items:longTitles.map((title,i)=>piece(title,String(i)))}],imports:[]}};
   for(const width of [320,1440]){
    await page.setViewportSize({width,height:850});
    for(const scenario of ['rename','filtered','merge','cancel']){
     ({id}=await api('choirs',{collectiveType:'choir',name:state.name+' '+width+' '+scenario}));await api('choirs/'+id+'/command',{id:crypto.randomUUID(),revision:0,type:'import',payload:{data:{format:'choir-import-v1',...longState}}});await page.evaluate(id=>{for(const key of Object.keys(localStorage))if(key.startsWith('choir:selected:'))localStorage.setItem(key,id)},id);
     await open();const query=page.getByRole('searchbox',{name:'Найти произведение'}),filter=scenario==='filtered'?'Произведение':'';
     await query.fill(filter);
     const button=page.getByRole('button',{name:'Изменить название: Произведение 060',exact:true});
     await button.evaluate(e=>e.scrollIntoView({block:'center'}));
     const beforeScroll=await page.evaluate(()=>scrollY);assert.ok(beforeScroll>1500);
     await button.click();await input.fill(scenario==='merge'?'Произведение 001':'Яркое новое название');
     const tableX=await page.locator('.repertoire-report .table-wrap').evaluate(e=>e.scrollLeft);
     await dialog.getByRole('button',{name:scenario==='cancel'?'Отмена':scenario==='merge'?'Объединить и сохранить':'Сохранить во всём календаре',exact:true}).click();
     await dialog.waitFor({state:'detached'});
     if(scenario!=='cancel')await page.getByRole('status').filter({hasText:'Название обновлено'}).waitFor();
     // Allow scroll anchoring/focus restoration to settle, including WebKit's dialog close.
     await page.waitForTimeout(350);
     const afterScroll=await page.evaluate(()=>scrollY);
     assert.ok(Math.abs(afterScroll-beforeScroll)<=1,JSON.stringify({width,scenario,beforeScroll,afterScroll}));
     assert.equal(await query.inputValue(),filter);
     assert.equal(await page.locator('.repertoire-report .table-wrap').evaluate(e=>e.scrollLeft),tableX);
     assert.equal(await page.locator('.repertoire-report tbody tr').count(),scenario==='filtered'||scenario==='merge'?99:100);
     const savedDoc=await doc();assert.equal(savedDoc.state.repertoire.titles.includes('Яркое новое название'),scenario==='rename'||scenario==='filtered');
     results.push({engine:engine.name(),width,scenario,beforeScroll,afterScroll,queryPreserved:true});
    }
   }
  }
  assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
 }finally{await browser.close()}
}
fs.writeFileSync(`outputs/title-1702-${stage}-ui.json`,JSON.stringify({stage,results,realApi:!live,pageErrors:0,liveWrites:0},null,2));console.log(JSON.stringify({stage,passed:results.length,realApi:!live}));
})().catch(e=>{console.error(e);process.exit(1)});
