const {chromium,webkit}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
const base=process.env.BASE_URL||'http://127.0.0.1:18610',stage=process.env.STAGE||'preview',live=stage==='live';
assert.ok(live||new URL(base).hostname==='127.0.0.1');
(async()=>{
 const {initial,applyCommand}=await import('../lib/domain.mjs');
 const {singingSong,singingTitles}=await import('../lib/common-singing.mjs');
 const {savedSingingTitles}=await import('../lib/singing-dictionary.mjs');
 const results=[];
 for(const engine of [chromium,webkit]){
  const browser=await engine.launch({headless:true,args:engine===chromium?['--no-sandbox']:[]});
  try{
   const context=await browser.newContext({viewport:{width:390,height:850},hasTouch:true,serviceWorkers:'block',reducedMotion:'reduce'}),page=await context.newPage(),errors=[];
   page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
   let id='qa',dictionary=[],productionWrites=0;
   const state=initial('Подсказки'),docs={};
   state.repertoire={meetings:[],imports:[],titles:['Ёлочка хоровая']};
   state.singing={regents:[],pianists:[],days:[{id:'historical',date:'2026-11-01',version:1,regent:'',pianist:'',items:[{id:'a',value:'Ёлочка историческая',regent:'',pianist:''}]}]};
   const api=async(path,body)=>{const r=await context.request.fetch(base+'/api/'+path,{method:body?'POST':'GET',headers:{Origin:base},...(body?{data:body}:{})});assert.ok(r.ok(),await r.text());return r.json()};
   if(live){
    docs.qa={id:'qa',owner:true,revision:0,state:structuredClone(state)};docs.other={id:'other',owner:true,revision:0,state:initial('Второй хор')};
    await page.route('**/api/**',async route=>{
     const req=route.request(),p=new URL(req.url()).pathname.split('/').filter(Boolean),d=docs[p[2]];
     if(req.method()==='POST'){
      assert.equal(p[3],'command');const cmd=req.postDataJSON();d.state=applyCommand(d.state,cmd,'qa',true);d.revision++;
      dictionary=[...new Set([...dictionary,...savedSingingTitles(cmd,d.state)])];return route.fulfill({json:{ok:true}});
     }
     assert.equal(req.method(),'GET');
     return route.fulfill({json:p[1]==='me'?{id:'qa'}:p.length===2?{choirs:Object.values(docs).map(x=>({id:x.id,name:x.state.name}))}:{...d,songTitles:['Ёлочка хоровая'],singingTitles:[...new Set([...dictionary,...Object.values(docs).flatMap(x=>singingTitles(x.state.singing))])]}});
    });
    page.on('request',r=>{if(r.method()!=='GET'&&!r.url().includes('/api/'))productionWrites++});
   }else{
    const r=await context.request.post(base+'/auth/login',{headers:{Origin:base},form:{email:`suggestions-${engine.name()}-${Date.now()}@example.test`,password:'test-password-2026',action:'register'},maxRedirects:0});assert.equal(r.status(),303);
    ({id}=await api('choirs',{collectiveType:'choir',name:state.name}));await api('choirs',{collectiveType:'choir',name:'Второй хор'});
    await api('choirs/'+id+'/command',{id:crypto.randomUUID(),revision:0,type:'import',payload:{data:{format:'choir-import-v1',...state}}});
   }
   const editor=page.getByRole('region',{name:'Песни выбранного служения'}),input=n=>editor.getByRole('combobox',{name:'Песня '+n,exact:true});
   async function nav(){if(page.viewportSize().width<=760&&!await page.locator('.sidebar').evaluate(e=>e.classList.contains('open')))await page.getByRole('button',{name:'Открыть меню',exact:true}).click();await page.locator('.sidebar').getByRole('button',{name:'Общее пение',exact:true}).click();await page.waitForFunction(()=>innerWidth>760||document.querySelector('.sidebar').getBoundingClientRect().right<=0)}
   async function open(){
    await page.goto(base);
    await page.getByRole('button',{name:'Закрыть уведомление об установке'}).click();
    const mobile=await page.locator('.mobile-menu').isVisible();
    if(mobile)await page.getByRole('button',{name:'Открыть меню'}).click();
    await page.locator('.choir-list').getByRole('button',{name:state.name,exact:true}).click();
    if(mobile)await page.waitForFunction(()=>!document.querySelector('.sidebar').classList.contains('open'));
    await nav();
    await page.getByLabel('Месяц общего пения').fill('2026-11');
   }
 const day=async date=>{await page.locator(`.singing-day[data-date="${date}"]`).click();await page.locator(`.singing-day[data-date="${date}"][aria-pressed="true"]`).waitFor();await editor.locator('.singing-fields:not([disabled])').waitFor()};
 const saved=async()=>{try{await page.waitForFunction(()=>document.querySelector('.singing-save')?.textContent==='Сохранено автоматически')}catch(e){console.error('SAVE DEBUG',engine.name(),page.viewportSize(),await editor.innerText(),errors);await page.screenshot({path:`outputs/dictionaries-1726-${stage}-${engine.name()}-failure.png`,fullPage:true});throw e}};
   await open();
   for(const [i,width]of [320,390,1440].entries()){
    await page.setViewportSize({width,height:900});await day('2026-11-'+(10+i));
    assert.equal(await input(1).getAttribute('inputmode'),'numeric');assert.equal(await editor.locator('.singing-song-hint,.singing-row-number,[placeholder]').count(),0);
    await input(1).fill('001');await saved();assert.equal(await editor.locator('.singing-song-hint').innerText(),singingSong('1').title);assert.equal(await input(1).inputValue(),'001');
    assert.equal(await editor.getByRole('listbox').count(),0);
    await editor.getByRole('button',{name:'Названия',exact:true}).tap();assert.equal(await input(2).getAttribute('inputmode'),'text');
    await input(2).fill('ело');const historical=editor.getByRole('option',{name:'Ёлочка историческая',exact:true});await historical.waitFor();assert.equal(await editor.getByRole('option',{name:'Ёлочка хоровая',exact:true}).count(),0);
    await historical.tap();assert.equal(await input(2).inputValue(),'Ёлочка историческая');await saved();
    const title=`Особенная мелодия ${width}`;await input(3).fill(title);await saved();
    await input(4).fill('особенная');await editor.getByRole('option',{name:title,exact:true}).tap();await saved();assert.equal(await input(4).inputValue(),title);
    assert.equal(await editor.locator('.singing-song-hint').count(),1);
    await input(5).fill('лишь один');assert.equal(await editor.getByRole('option',{name:'Лишь Один приходил (т.2 №107)',exact:true}).count(),0);await input(5).fill('');await saved();
    const note=page.locator('.singing-instructions');assert.match(await note.innerText(),/переключитесь на «Названия»/);
    assert.ok((await note.boundingBox()).y>=(await editor.boundingBox()).y+(await editor.boundingBox()).height);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await input(5).fill('особенная');await editor.getByRole('option',{name:title,exact:true}).waitFor();
    await page.screenshot({path:`outputs/dictionaries-1726-${stage}-${engine.name()}-${width}.png`,fullPage:true});
    await input(5).press('Escape');assert.equal(await editor.getByRole('listbox').count(),0);
    await input(5).fill('ело');await input(5).press('ArrowDown');await input(5).press('Enter');assert.equal(await input(5).inputValue(),'Ёлочка историческая');await saved();
    await open();await day('2026-11-'+(10+i));assert.equal(await input(3).inputValue(),title);
    await day('2026-11-'+(20+i));await editor.getByRole('button',{name:'Названия',exact:true}).tap();await input(1).fill('особенная');
    await editor.getByRole('option',{name:title,exact:true}).waitFor();await editor.getByRole('option',{name:title,exact:true}).tap();await saved();
    await editor.getByRole('button',{name:'Номера',exact:true}).tap();
    results.push({engine:engine.name(),width,numericHint:true,personalSuggestion:true,touch:true,keyboard:true,reload:true,nextDate:true});
   }
   // A new choir of the same account has the learned names, without copying calendar services.
   await page.setViewportSize({width:1440,height:900});await page.locator('.choir-list').getByRole('button',{name:'Второй хор',exact:true}).click();await page.getByLabel('Месяц общего пения').fill('2026-11');await day('2026-11-25');
   assert.equal(await input(1).inputValue(),'');await editor.getByRole('button',{name:'Названия',exact:true}).click();await input(1).fill('особенная');
   await editor.getByRole('option',{name:'Особенная мелодия 320',exact:true}).waitFor();await editor.getByRole('option',{name:'Особенная мелодия 320',exact:true}).click();await saved();
   // Choir titles remain available only in the repertoire; singing names never appear there.
   await page.locator('.sidebar').getByRole('button',{name:'Исполняемый репертуар',exact:true}).click();
   await page.locator('.repertoire-day').first().click();await page.getByRole('button',{name:'Добавить встречу',exact:true}).click();await page.getByRole('menuitem',{name:'Спевка',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Добавить',exact:true}).click();await page.getByRole('dialog').waitFor({state:'hidden'});await page.getByRole('button',{name:'Добавить произведение',exact:true}).click();
   const repertoireInput=page.getByRole('combobox',{name:'Произведение 1',exact:true});
   await repertoireInput.fill('особенная');assert.equal(await page.getByRole('option',{name:'Особенная мелодия 320',exact:true}).count(),0);
   await repertoireInput.fill('елочка');await page.getByRole('option',{name:'Ёлочка хоровая',exact:true}).waitFor();assert.equal(await page.getByRole('option',{name:'Ёлочка историческая',exact:true}).count(),0);
   await repertoireInput.fill('Слушайте повесть');await page.getByRole('option',{name:'Слушайте повесть любви в простоте (т.1 №1)',exact:true}).waitFor();
   await repertoireInput.fill('Лишь один');await page.getByRole('option',{name:'Лишь Один приходил (т.2 №107)',exact:true}).waitFor();
   assert.deepEqual(errors,[]);assert.equal(productionWrites,0);await context.close();
  }finally{await browser.close()}
 }
 fs.writeFileSync(`outputs/dictionaries-1726-${stage}-ui.json`,JSON.stringify(results,null,2));console.log(JSON.stringify({stage,checks:results,passed:true}));
})().catch(e=>{console.error(e);process.exit(1)});
