const {chromium,webkit}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
const base=process.env.BASE_URL||'http://127.0.0.1:18610',stage=process.env.STAGE||'preview',live=stage==='live';
assert.ok(live||['localhost','127.0.0.1'].includes(new URL(base).hostname));
const state=JSON.parse(fs.readFileSync('/work/outputs/roster-1697-state.json'));
(async()=>{const results=[];
 for(const engine of [chromium,webkit]){
  const browser=await engine.launch({headless:true,args:engine===chromium?['--no-sandbox']:[]});
  try{
   const context=await browser.newContext({viewport:{width:1440,height:1000},serviceWorkers:'block'}),page=await context.newPage(),errors=[],writes=[];
   page.setDefaultTimeout(12000);page.on('pageerror',e=>errors.push(e.message));
   let id;
   const api=async(path,data)=>{const r=await context.request.fetch(base+'/api/'+path,{method:data?'POST':'GET',headers:{Origin:base},data});assert.ok(r.ok(),await r.text());return r.json()},doc=()=>api('choirs/'+id);
   if(live){
    await page.route('**/api/**',async route=>{if(route.request().method()!=='GET'){writes.push(route.request().url());return route.abort()}
     const p=new URL(route.request().url()).pathname;await route.fulfill({contentType:'application/json',body:JSON.stringify(p==='/api/me'?{id:'qa'}:p==='/api/choirs'?{choirs:[{id:'qa',name:state.name}]}:{id:'qa',revision:0,owner:true,state})});
    });
   }else{
    const auth=await context.request.post(base+'/auth/login',{headers:{Origin:base},form:{email:`roster-${engine.name()}-${Date.now()}@example.test`,password:'test-password-2026',action:'register'},maxRedirects:0});assert.equal(auth.status(),303);
    ({id}=await api('choirs',{collectiveType:'choir',name:state.name}));await api('choirs/'+id+'/command',{id:crypto.randomUUID(),revision:0,type:'import',payload:{data:{format:'choir-import-v1',...state}}});
   }
   async function open(){await page.goto(base);await page.getByRole('button',{name:'Закрыть уведомление об установке'}).click();await page.locator('.month-calendar').waitFor()}
   async function nav(name){if(page.viewportSize().width<=760&&!await page.locator('.sidebar').evaluate(e=>e.classList.contains('open')))await page.getByRole('button',{name:'Открыть меню',exact:true}).click();await page.locator('.sidebar').getByRole('button',{name,exact:true}).click();await page.waitForFunction(()=>innerWidth>760||document.querySelector('.sidebar').getBoundingClientRect().right<=0)}
   await open();
   for(const width of [320,390,768,1024,1440,1920]){
    await page.setViewportSize({width,height:1000});await nav('Статистика');await page.getByRole('button',{name:'Вся история',exact:true}).click();await page.getByRole('tab',{name:'По участникам',exact:true}).click();
    const cards=await page.locator('.stats-members').evaluate(el=>({gap:parseFloat(getComputedStyle(el).gap),border:getComputedStyle(el).borderWidth,cards:[...el.children].map(c=>({border:parseFloat(getComputedStyle(c).borderWidth),radius:parseFloat(getComputedStyle(c).borderRadius),w:c.getBoundingClientRect().width}))}));
    assert.ok(cards.gap>=10);assert.equal(cards.border,'0px');assert.ok(cards.cards.length>50);assert.ok(cards.cards.every(c=>c.border>=2&&c.radius>=15&&c.w>=120));
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    if(width===390||width===1440)await page.screenshot({path:`/work/outputs/roster-1697-${stage}-${engine.name()}-cards-${width}.png`,fullPage:true});
    await page.getByLabel('Найти участника в статистике').fill('Вероника');assert.equal(await page.locator('.stats-member').count(),2);
    await page.getByRole('button',{name:'Даты посещений: Хорист Примеров',exact:true}).click();await page.locator('.person-history').waitFor();assert.ok(await page.locator('.person-history').getByText('2022',{exact:false}).count()>0);
    await nav('Исполняемый репертуар');const tabs=page.getByRole('navigation',{name:'Разделы репертуара'});
    for(const name of ['Статистика','Общий репертуар','Исполняемый репертуар']){
     await tabs.getByRole('button',{name,exact:true}).click();assert.equal(await tabs.getByRole('button',{name,exact:true}).getAttribute('aria-pressed'),'true');
     const g=await page.locator('.repertoire').evaluate(el=>{const title=el.querySelector('.page-title').getBoundingClientRect(),tabs=el.querySelector('.repertoire-tabs').getBoundingClientRect(),next=el.querySelector('.repertoire-tabs').nextElementSibling.getBoundingClientRect();return {titleBottom:title.bottom,navTop:tabs.top,navBottom:tabs.bottom,nextTop:next.top}});
     assert.ok(g.navTop>=g.titleBottom-1);assert.ok(g.nextTop>=g.navBottom-1,JSON.stringify(g));
    }
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    if(width===390||width===1440)await page.screenshot({path:`/work/outputs/roster-1697-${stage}-${engine.name()}-tabs-${width}.png`,fullPage:true});
    await nav('Состав');const roster=page.getByRole('region',{name:'Дирижёры',exact:true});await roster.scrollIntoViewIfNeeded();
    await roster.getByRole('button',{name:'Редактировать дирижёра Дирижёр Первый',exact:true}).click();await roster.getByLabel('Новое имя дирижёра').fill('Дирижёр Полный Иванов');await roster.getByRole('button',{name:'Отмена',exact:true}).click();
    await roster.getByRole('button',{name:'Удалить дирижёра Дирижёр Первый',exact:true}).click();await roster.getByRole('button',{name:'Оставить',exact:true}).click();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    if(width===390||width===1440)await roster.screenshot({path:`/work/outputs/roster-1697-${stage}-${engine.name()}-conductors-${width}.png`});
    results.push({engine:engine.name(),width,cards:cards.cards.length,gap:cards.gap});
   }
   if(!live){
    await page.setViewportSize({width:390,height:1000});const roster=page.getByRole('region',{name:'Дирижёры',exact:true});
    const before=await doc();await roster.getByRole('button',{name:'Редактировать дирижёра Дирижёр Первый',exact:true}).click();await roster.getByLabel('Новое имя дирижёра').fill('Дирижёр Пятый');await roster.getByRole('button',{name:'Сохранить имя',exact:true}).click();await page.getByRole('alert').filter({hasText:'Этот дирижёр уже есть'}).waitFor();assert.equal((await doc()).revision,before.revision);
    await roster.getByLabel('Новое имя дирижёра').fill('Дирижёр Полный Иванов');await roster.getByRole('button',{name:'Сохранить имя',exact:true}).click();await roster.getByRole('status').filter({hasText:'Имя дирижёра изменено'}).waitFor();
    const renamed=await doc();assert.ok(renamed.state.conductors.includes('Дирижёр Полный Иванов'));assert.ok(renamed.state.removedConductors.includes('Дирижёр Первый'));assert.deepEqual(renamed.state.marks,before.state.marks);assert.deepEqual(renamed.state.members,before.state.members);
    await roster.getByRole('button',{name:'Удалить дирижёра Дирижёр Полный Иванов',exact:true}).click();await roster.getByRole('button',{name:'Удалить из списка',exact:true}).click();await roster.getByRole('status').filter({hasText:'Дирижёр удалён'}).waitFor();
    const deleted=await doc();assert.deepEqual(deleted.state.repertoire,renamed.state.repertoire);
    await open();await nav('Состав');assert.equal(await roster.getByRole('button',{name:'Редактировать дирижёра Дирижёр Полный Иванов',exact:true}).count(),0);assert.equal(await roster.getByRole('button',{name:'Редактировать дирижёра Дирижёр Первый',exact:true}).count(),0);
    await nav('Настройки');const downloadEvent=page.waitForEvent('download');await page.getByRole('button',{name:'Скачать архив',exact:true}).click();const download=await downloadEvent;const exported=JSON.parse(fs.readFileSync(await download.path(),'utf8'));assert.ok(exported.removedConductors.includes('Дирижёр Полный Иванов'));
    await nav('Исполняемый репертуар');await page.locator('.repertoire-day').first().click();assert.equal(await page.locator('#repertoire-conductors option[value="Дирижёр Полный Иванов"]').count(),0);
    await nav('Состав');await roster.getByLabel('Имя дирижёра',{exact:true}).fill('Дирижёр Полный Иванов');await roster.getByRole('button',{name:'Добавить дирижёра',exact:true}).click();await roster.getByRole('status').filter({hasText:'Дирижёр добавлен'}).waitFor();assert.equal(await roster.getByRole('button',{name:'Редактировать дирижёра Дирижёр Полный Иванов',exact:true}).count(),1);
   }
   assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
  }finally{await browser.close()}
 }
 fs.writeFileSync(`/work/outputs/roster-1697-${stage}-ui.json`,JSON.stringify({stage,results,pageErrors:0,liveWrites:0,realApi:!live},null,2));console.log(JSON.stringify({stage,passed:results.length,realApi:!live}));
})().catch(e=>{console.error(e);process.exit(1)});
