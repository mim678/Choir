const browserType=require('playwright')[process.env.BROWSER_NAME||'chromium'];
const assert=require('node:assert/strict');
const fs=require('node:fs');
const base=process.env.BASE_URL||'http://localhost:18610';
(async()=>{
 const browser=await browserType.launch({headless:true,args:browserType.name()==='chromium'?['--no-sandbox']:[]});
 const context=await browser.newContext({viewport:{width:390,height:844}});
 const page=await context.newPage();global.debugPage=page;page.setDefaultTimeout(15000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const signup=await context.request.post(base+'/auth/login',{headers:{Origin:base},form:{email:'compact-'+Date.now()+'@example.test',password:'test-password-2026',action:'register'},maxRedirects:0});assert.equal(signup.status(),303);
 async function api(path,body){const r=await context.request.fetch(base+'/api/'+path,{method:body?'POST':'GET',headers:{Origin:base},data:body});const out=await r.json();assert.ok(r.ok(),JSON.stringify(out));return out;}
 const {id}=await api('choirs',{collectiveType:'choir',name:'Компактный хор'});
 async function cmd(type,payload){const fresh=await api('choirs/'+id);return api('choirs/'+id+'/command',{id:crypto.randomUUID(),revision:fresh.revision,type,payload});}
 const names=['Александра Константинопольская','Мария Примерова','Алексей Тестовый','Иван Примеров','Екатерина Александрова','Сергей Тестовый'];
 for(let i=0;i<names.length;i++)await cmd('member',{name:names[i],from:'2025-01-01',voice:i%2?'Тенор':'Сопрано',level:i===0?'trial':'main',scope:i===0?'all':'rehearsals'});
 await cmd('settings',{name:'Компактный хор',lateEnabled:true,timezone:'Europe/Moscow'});
 const date=new Date().toLocaleDateString('en-CA',{timeZone:'Europe/Moscow'});
 await cmd('event',{date,time:'19:00',title:'Спевка сегодня',kind:'rehearsal'});
 let state=(await api('choirs/'+id)).state;const rehearsal=state.events[0];
 await cmd('marks',{eventId:rehearsal.id,changes:state.members.map((m,i)=>({memberId:m.id,before:null,value:[i===2?'absent':'present',false,null]}))});
 await cmd('eventStatus',{eventId:rehearsal.id,status:'held'});
 await cmd('event',{date,time:'20:00',title:'Концерт сегодня',kind:'concert'});
 await cmd('share',{enabled:true,names:true});state=(await api('choirs/'+id)).state;
 await page.goto(base);await page.getByRole('heading',{name:'Спевка сегодня'}).waitFor();
 async function nav(name){if(page.viewportSize().width<=760&&!await page.locator('.sidebar').evaluate(el=>el.classList.contains('open')))await page.getByRole('button',{name:'Открыть меню'}).click();await page.getByRole('button',{name,exact:true}).click();await page.waitForFunction(()=>!document.querySelector('.sidebar').classList.contains('open')&&(innerWidth>760||document.querySelector('.sidebar').getBoundingClientRect().right<=0));}
 async function geometry(selector,width){const r=await page.locator(selector).evaluate(el=>{const b=[...el.children].filter(x=>x.getBoundingClientRect().width>0).map(x=>{const r=x.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height}});return {columns:getComputedStyle(el).gridTemplateColumns.split(' ').length,cards:b,overflow:document.documentElement.scrollWidth>innerWidth}});assert.equal(r.overflow,false,selector+' overflow '+width);assert.equal(r.columns,width>=1024&&selector==='.singer-list'?5:width>=1024&&selector==='.stats-members'?4:width>=360?2:1,selector+' columns '+width);assert.ok(r.cards[0].width>120);return {columns:r.columns,firstCardHeight:r.cards[0].height};}
 const measurements=[];
 for(const width of [320,360,390,768,1024,1100,1101,1440,1920,2560]){
  await page.setViewportSize({width,height:900});await nav('Посещаемость');
  await page.getByRole('heading',{name:'Посещаемость',exact:true}).waitFor();
  const a=await geometry('.singer-list',width);
  assert.equal(await page.locator('.singer').evaluateAll(cards=>cards.every(card=>{const bounds=card.getBoundingClientRect();return [...card.querySelectorAll('.mark-buttons>button,.mark-more>summary')].every(button=>{const b=button.getBoundingClientRect();return b.width>=43.9&&b.x>=bounds.x&&b.right<=bounds.right+.5})})),true,'mark buttons fit cards '+width);
  assert.equal(await page.getByText(/только спевки/i).count(),0);
  // Secondary actions must be usable and remain within the viewport across every column.
  for(const name of names.slice(0,width>=1024?5:width>=360?2:1)){const summary=page.getByLabel('Другие отметки: '+name,{exact:true});await summary.click();const popover=summary.locator('..').locator('.mark-popover');const box=await popover.boundingBox();assert.ok(box.x>=0&&box.x+box.width<=width,'popover overflow '+width);await summary.click();}
  if(width===1024){
   const fifth=state.members.find(m=>m.name===names[4]);
   for(const [label,status] of [['Отсутствует: ','absent'],['Присутствует: ','present']]){
    const [response]=await Promise.all([page.waitForResponse(r=>r.url().endsWith('/command')&&r.request().postDataJSON()?.type==='marks'),page.getByRole('button',{name:label+names[4],exact:true}).click()]);
    assert.equal(response.ok(),true,'fifth-column mark saved');
    assert.equal((await api('choirs/'+id)).state.marks[rehearsal.id][fifth.id][0],status);
   }
  }
  if(width===390)await page.screenshot({path:'/work/outputs/compact-attendance-mobile.png',fullPage:true,animations:'disabled'});
  if(width===1440)await page.screenshot({path:'/work/outputs/compact-attendance-desktop.png',fullPage:true,animations:'disabled'});
  await nav('Состав');const m=await geometry('.members-grid',width);
  if(width===390)await page.screenshot({path:'/work/outputs/compact-members-mobile.png',fullPage:true,animations:'disabled'});
  await nav('Статистика');await page.getByRole('tab',{name:'По участникам'}).click();const s=await geometry('.stats-members',width);
  if(width===390)await page.screenshot({path:'/work/outputs/compact-stats-mobile.png',fullPage:true,animations:'disabled'});
  const pages=[];
  for(const [label,selector] of [['Посещаемость','.month-calendar'],['Исполняемый репертуар','.repertoire-quarter'],['Состав','.members-grid'],['Статистика','.statistics-report'],['Настройки','.settings-grid']]){
   await nav(label);
   const bounds=await page.locator('.content').evaluate(el=>{const r=el.getBoundingClientRect(),style=getComputedStyle(el),workspace=el.closest('.workspace').getBoundingClientRect(),sidebar=document.querySelector('.sidebar').getBoundingClientRect();return {x:r.x,width:r.width,left:Number.parseFloat(style.paddingLeft),right:Number.parseFloat(style.paddingRight),workspaceX:workspace.x,workspaceWidth:workspace.width,sidebarX:sidebar.x,sidebarWidth:sidebar.width,sidebarPosition:getComputedStyle(document.querySelector('.sidebar')).position,overflow:document.documentElement.scrollWidth>innerWidth}});
   assert.equal(bounds.overflow,false,label+' page overflow '+width);
   if(width>760){assert.equal(bounds.width,bounds.workspaceWidth,label+' full workspace width');assert.equal(bounds.x,bounds.workspaceX,label+' content aligned');assert.equal(bounds.left,24);assert.equal(bounds.right,24);assert.equal(bounds.sidebarX,0);assert.equal(bounds.sidebarWidth,width<=1100?210:244);assert.equal(bounds.sidebarPosition,'fixed')}
   const surface=await page.locator(selector).boundingBox();
   assert.ok(surface&&Math.abs(surface.width-(bounds.width-bounds.left-bounds.right))<2,label+' fills content '+width);
   if(label==='Статистика'){await page.getByRole('tab',{name:'Таблица',exact:true}).click();const table=await page.locator('.attendance-matrix').boundingBox(),region=await page.locator('.matrix-scroll').boundingBox();if(width>760)assert.ok(table.width>=region.width-2,'short table fills region '+width)}
   if(width===1920||width===390)await page.screenshot({path:'/work/outputs/desktop-wide-'+(browserType.name())+'-'+width+'-'+pages.length+'.png',fullPage:true,animations:'disabled'});
   pages.push({label,width:surface.width});
  }
  measurements.push({width,attendance:a,members:m,stats:s,pages});
 }
 await page.setViewportSize({width:390,height:844});await nav('Состав');await page.getByRole('button',{name:'Добавить хориста',exact:true}).click();assert.equal(await page.locator('select[name="scope"]').count(),0);await page.getByLabel('Имя и фамилия').fill('Новый испытательный');await page.locator('select[name="level"]').selectOption('trial');await page.getByRole('button',{name:'Сохранить',exact:true}).click();await page.getByRole('dialog').waitFor({state:'hidden'});
 await page.getByRole('button',{name:'Статус: Новый испытательный',exact:true}).click();assert.equal(await page.locator('select[name="scope"]').count(),0);await page.locator('select[name="level"]').selectOption('main');await page.getByRole('button',{name:'Сохранить',exact:true}).click();await page.getByRole('dialog').waitFor({state:'hidden'});
 await nav('Посещаемость');await page.getByRole('button',{name:/Концерт сегодня —/}).click();await page.getByRole('heading',{name:'Концерт сегодня'}).waitFor();assert.equal(await page.getByRole('button',{name:'Присутствует: '+names[0],exact:true}).count(),0);assert.equal(await page.getByRole('button',{name:'Присутствует: Новый испытательный',exact:true}).count(),1);assert.equal(await page.locator('.singer').count(),6);
 // Anonymous public report shares the same compact layout.
 const pub=await browser.newContext({viewport:{width:390,height:844}}),publicPage=await pub.newPage();await publicPage.goto(base+'/?share='+state.share.token);await publicPage.getByRole('tab',{name:'По участникам'}).click();await publicPage.locator('.stats-member').first().waitFor();assert.equal(await publicPage.locator('.stats-members').evaluate(x=>getComputedStyle(x).gridTemplateColumns.split(' ').length),2);assert.equal(await publicPage.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 assert.deepEqual(errors,[]);fs.writeFileSync('/work/outputs/compact-ui-results.json',JSON.stringify({passed:true,measurements,formScopeRemoved:true,trialExcludedFromConcert:true,promotionByDate:true,publicColumns:2},null,2));console.log(JSON.stringify({passed:true,measurements}));await browser.close();
})().catch(async e=>{if(global.debugPage){await debugPage.screenshot({path:'/work/outputs/compact-failure.png',fullPage:true,animations:'disabled'});console.log((await debugPage.locator('body').innerText()).slice(-1800));}console.error(e);process.exit(1)});
