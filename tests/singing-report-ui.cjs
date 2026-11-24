// Browser-only fixtures; requests that could change production are blocked.
const {chromium,webkit}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs');
const base=process.env.BASE_URL||'http://127.0.0.1:18610',stage=process.env.STAGE||'preview';
fs.mkdirSync('outputs',{recursive:true});
(async()=>{
 const {initial}=await import('../lib/domain.mjs');
 const result=[];
 for(const engine of [chromium,webkit]){
  const browser=await engine.launch({args:engine===chromium?['--no-sandbox']:[]});
  try{for(const width of [320,390,768,1440]){
   const context=await browser.newContext({viewport:{width,height:900},hasTouch:width<761,serviceWorkers:'block',reducedMotion:'reduce'});
   const page=await context.newPage(),errors=[],writes=[];
   page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(12000);
   await page.clock.setFixedTime(new Date('2026-11-22T12:00:00Z'));
   const state=initial('Проверка отчёта');
   const names=['Альфа — самая частая песня','Бета — песня средней частоты','Гамма — редкая песня с длинным названием, которое переносится целиком'];
   state.singing={regents:[],pianists:[],days:[
    ['2025-12-01',[names[0]]],['2025-12-02',[names[0]]],['2026-01-01',[names[0],names[1]]],['2026-11-22',[names[0],names[1],names[1]]],['2026-01-15',[names[2]]],
   ].map(([date,values],i)=>({id:'service-'+i,date,version:1,regent:'',pianist:'',items:values.map((value,j)=>({id:'song-'+j,value,regent:'',pianist:''}))}))};
   await context.route('**/api/**',route=>{
    const req=route.request(),path=new URL(req.url()).pathname;
    if(req.method()!=='GET'){writes.push(path);return route.fulfill({status:500,json:{error:'No writes permitted'}})}
    if(path==='/api/me')return route.fulfill({json:{id:'report-demo'}});
    if(path==='/api/choirs')return route.fulfill({json:{choirs:[{id:'demo',name:state.name}]}});
    assert.equal(path,'/api/choirs/demo');return route.fulfill({json:{id:'demo',owner:true,revision:1,state,songTitles:[],singingTitles:[]}});
   });
   await page.goto(base);await page.getByRole('button',{name:'Закрыть уведомление об установке'}).click();
   if(width<=760)await page.getByRole('button',{name:'Открыть меню',exact:true}).click();
   await page.locator('.sidebar').getByRole('button',{name:'Общее пение',exact:true}).click();
   if(width<=760)await page.waitForFunction(()=>document.querySelector('.sidebar').getBoundingClientRect().right<=0);
   const reportTab=page.getByRole('button',{name:'Что пели',exact:true});await reportTab.click();
   const sort=page.getByRole('group',{name:'Порядок песен'}),cards=page.locator('.singing-result');
   assert.equal(await sort.getByRole('button').count(),4);assert.equal(await sort.locator('select').count(),0);
   const order=()=>cards.locator('h3').allTextContents();
   const click=async name=>{const button=sort.getByRole('button',{name,exact:true});await button.click();assert.equal(await button.getAttribute('aria-pressed'),'true');assert.equal(await sort.locator('[aria-pressed=true]').count(),1)};
   assert.deepEqual(await order(),names);
   const maximum=cards.first().getByRole('meter');assert.equal(await maximum.getAttribute('aria-valuemax'),'4');assert.equal(await maximum.getAttribute('aria-valuenow'),'4');
   const percents=()=>page.locator('.singing-frequency').evaluateAll(nodes=>nodes.map(n=>parseFloat(n.style.getPropertyValue('--frequency-percent'))));
   assert.deepEqual(await percents(),[100,50,25]);
   const colors=await page.locator('.singing-frequency').evaluateAll(nodes=>nodes.map(n=>getComputedStyle(n).backgroundImage));assert.equal(new Set(colors).size,3);
   await click('Редко исполняемые');assert.deepEqual(await order(),[names[2],names[1],names[0]]);
   await click('Недавние');assert.deepEqual(await order(),names);
   await click('Давно не исполняли');assert.deepEqual(await order(),[names[2],names[0],names[1]]);
   await sort.getByRole('button',{name:'Самые исполняемые',exact:true}).focus();await page.keyboard.press('Enter');assert.deepEqual(await order(),names);
   const buttonRows=await sort.getByRole('button').evaluateAll(nodes=>nodes.map(n=>Math.round(n.getBoundingClientRect().y)));assert.equal(new Set(buttonRows).size,1);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   const heights=await cards.evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().height));assert.ok(Math.max(...heights)<180,JSON.stringify({width,heights}));
   await page.screenshot({path:`outputs/report-1729-${stage}-${engine.name()}-${width}.png`,fullPage:true});
   const search=page.getByRole('textbox',{name:'Поиск песен общего пения'});
   await search.fill('Гамма');assert.equal(await cards.count(),1);assert.deepEqual(await percents(),[25]);assert.equal(await cards.getByRole('meter').getAttribute('aria-valuemax'),'4');
   await search.fill('');await page.getByLabel('Период статистики пения').selectOption('2026');assert.deepEqual(await percents(),[100,100,50]);
   await page.getByLabel('Период статистики пения').selectOption('2025');assert.equal(await cards.count(),1);assert.deepEqual(await percents(),[100]);assert.equal(await cards.getByRole('meter').getAttribute('aria-valuemax'),'2');
   await search.fill('не найдено');assert.equal(await cards.count(),0);await page.getByRole('heading',{name:'Песни не найдены',exact:true}).waitFor();
   await search.fill('');await page.getByLabel('Период статистики пения').selectOption('all');
   await cards.first().locator('summary').click();assert.equal(await cards.first().locator('.singing-date-links button').count(),4);
   await cards.first().getByRole('button',{name:'22.11.2026 · 1-е',exact:true}).click();try{await page.getByRole('region',{name:'Песни выбранного служения'}).waitFor()}catch(e){console.error('REPORT DEBUG',errors,writes,await page.locator('body').innerText());await page.screenshot({path:`outputs/report-1729-${stage}-${engine.name()}-${width}-failure.png`,fullPage:true});throw e}
   assert.equal(await page.getByRole('combobox',{name:'Песня 1',exact:true}).inputValue(),names[0]);
   // Empty period has no invalid meters or division by zero.
   state.singing.days=[];await page.reload();await page.getByRole('button',{name:'Закрыть уведомление об установке'}).click();
   if(width<=760)await page.getByRole('button',{name:'Открыть меню',exact:true}).click();
   await page.locator('.sidebar').getByRole('button',{name:'Общее пение',exact:true}).click();
   if(width<=760)await page.waitForFunction(()=>document.querySelector('.sidebar').getBoundingClientRect().right<=0);
   await reportTab.click();assert.equal(await page.getByRole('meter').count(),0);await page.getByRole('heading',{name:'За этот период песен нет'}).waitFor();
   assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);result.push({engine:engine.name(),width,sort:true,scale:true,search:true,period:true,empty:true,links:true,heights});
   await context.close();
  }}finally{await browser.close()}
 }
 fs.writeFileSync(`outputs/report-1729-${stage}-results.json`,JSON.stringify(result,null,2));console.log(JSON.stringify(result));
})().catch(e=>{console.error(e);process.exit(1)});
