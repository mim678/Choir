const {chromium,webkit}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const base=process.env.BASE_URL||'http://127.0.0.1:18610';
assert.ok(['127.0.0.1','localhost'].includes(new URL(base).hostname),'Disposable runtime only');
(async()=>{
 const type=process.env.BROWSER_NAME==='webkit'?webkit:chromium;
 const browser=await type.launch({headless:true,args:type===chromium?['--no-sandbox']:[]});
 try{
  const context=await browser.newContext({viewport:{width:type===webkit?320:1440,height:1000},timezoneId:'Asia/Novosibirsk',serviceWorkers:'block'});
  const page=await context.newPage();page.setDefaultTimeout(12000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
    const signup=await context.request.post(base+'/auth/login',{headers:{Origin:base},form:{email:`timezone-${type.name()}-${Date.now()}@example.test`,password:'Timezone-test-1766',action:'register'},maxRedirects:0});assert.equal(signup.status(),303);
  await context.addCookies((await context.cookies()).map(cookie=>({...cookie,expires:-1})));
  await page.clock.setFixedTime(new Date('2026-12-31T20:30:00Z'));
  async function api(path,data){const r=await context.request.fetch(base+'/api/'+path,{method:data?'POST':'GET',headers:{Origin:base},data});assert.ok(r.ok(),await r.text());return r.json()}
  async function nav(name){const button=page.locator('.sidebar').getByRole('button',{name,exact:true});if(!await button.isVisible()||await page.locator('.mobile-menu').isVisible())await page.getByRole('button',{name:'Открыть меню',exact:true}).click();await button.click()}
  async function open(){await page.goto(base);const dismiss=page.getByRole('button',{name:'Закрыть уведомление об установке'});await dismiss.click()}
  await open();await page.getByRole('button',{name:'Создать коллектив',exact:true}).click();
  const modal=page.getByRole('dialog');assert.equal(await modal.getByLabel('Часовой пояс',{exact:true}).inputValue(),'Asia/Novosibirsk');
  await modal.getByLabel('Название хора').fill('Хор с поясом устройства');await modal.getByRole('button',{name:'Сохранить',exact:true}).click();await modal.waitFor({state:'hidden'});
  const {id}= (await api('choirs')).choirs[0];let doc=await api('choirs/'+id);assert.equal(doc.state.timezone,'Asia/Novosibirsk');
  const zone=page.getByLabel('Часовой пояс',{exact:true});
  async function save(){await page.getByRole('button',{name:'Сохранить',exact:true}).click();await page.getByText('Настройки сохранены',{exact:true}).waitFor();await page.waitForFunction(()=>document.querySelector('.connection')?.textContent.trim()==='Сохранено')}
  await nav('Посещаемость');await page.locator('[data-date="2027-01-01"]').waitFor();
  await nav('Статистика');assert.equal(await page.getByLabel('С',{exact:true}).inputValue(),'2027-01-01');assert.equal(await page.getByLabel('По',{exact:true}).inputValue(),'2027-01-01');
  await nav('Настройки');await zone.selectOption('America/New_York');await save();
  doc=await api('choirs/'+id);assert.equal(doc.state.timezone,'America/New_York');
  await nav('Посещаемость');await page.locator('[data-date="2026-12-31"]').waitFor();
  await nav('Статистика');assert.equal(await page.getByLabel('С',{exact:true}).inputValue(),'2026-01-01');assert.equal(await page.getByLabel('По',{exact:true}).inputValue(),'2026-12-31');
  // A manual historical period/month survives changing timezone in settings.
  await page.getByLabel('С',{exact:true}).fill('2025-03-01');await page.getByLabel('По',{exact:true}).fill('2025-04-01');
  await nav('Посещаемость');await page.getByRole('button',{name:'Предыдущий месяц',exact:true}).click();await page.locator('[data-date="2026-11-01"]').waitFor();
  await nav('Настройки');await page.getByRole('button',{name:'Определить по устройству'}).click();assert.equal(await zone.inputValue(),'Asia/Novosibirsk');assert.equal((await api('choirs/'+id)).state.timezone,'America/New_York','Detection waits for save');await save();
  await nav('Посещаемость');await page.locator('[data-date="2026-11-01"]').waitFor();
  await nav('Статистика');assert.equal(await page.getByLabel('С',{exact:true}).inputValue(),'2025-03-01');assert.equal(await page.getByLabel('По',{exact:true}).inputValue(),'2025-04-01');
  await open();await nav('Настройки');assert.equal(await zone.inputValue(),'Asia/Novosibirsk');
  const fractional=await zone.locator('option').evaluateAll(options=>options.map(o=>o.value).find(v=>/^Asia\/Kat(h)?mandu$/.test(v)));assert.ok(fractional);await zone.selectOption(fractional);await save();await open();await nav('Настройки');assert.equal(await zone.inputValue(),fractional);
  // Second choir with a saved zone absent from the old eight-option list.
  const second=await api('choirs',{name:'Второй хор',timezone:'America/Los_Angeles'});await open();await nav('Настройки');
  if(await page.locator('.mobile-menu').isVisible())await page.getByRole('button',{name:'Открыть меню'}).click();
  await page.getByLabel('Коллектив',{exact:true}).selectOption(second.id);
  if(await page.locator('.mobile-menu').isVisible())await page.getByRole('button',{name:'Настройки',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('select[name=timezone]')?.value==='America/Los_Angeles');
  await save();assert.equal((await api('choirs/'+second.id)).state.timezone,'America/Los_Angeles');
  for(const width of [320,390,1440]){
   await page.setViewportSize({width,height:1000});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   if(width===(type===webkit?320:1440))await page.screenshot({path:`outputs/timezone-${type.name()}-${width}.png`,fullPage:true});
  }
  // On a different device, opening settings must not overwrite the shared setting.
  const other=await browser.newContext({storageState:await context.storageState(),timezoneId:'Europe/London',serviceWorkers:'block'});
  const otherPage=await other.newPage();await otherPage.goto(base);await otherPage.getByRole('button',{name:'Закрыть уведомление об установке'}).click();await otherPage.getByRole('button',{name:'Настройки',exact:true}).click();
  assert.equal(await otherPage.getByLabel('Часовой пояс',{exact:true}).inputValue(),'America/Los_Angeles');await other.close();
  // Public defaults come from the server's choir timezone, even when the viewer's clock differs.
  doc=await api('choirs/'+id);await api('choirs/'+id+'/command',{id:crypto.randomUUID(),revision:doc.revision,type:'share',payload:{enabled:true,names:false}});doc=await api('choirs/'+id);
  const token=doc.state.share.token,report=await api('public/'+token);
  await page.goto(base+'/?share='+token);await page.locator('.public-page').waitFor();
  assert.equal(await page.getByLabel('С',{exact:true}).inputValue(),report.stats.from);assert.equal(await page.getByLabel('По',{exact:true}).inputValue(),report.stats.to);
  await page.goto(base+'/?share='+token+'&from=2025-01-01&to=2025-02-01');
  await page.locator('.public-page').waitFor();assert.equal(await page.getByLabel('С',{exact:true}).inputValue(),'2025-01-01');assert.equal(await page.getByLabel('По',{exact:true}).inputValue(),'2025-02-01');
  assert.deepEqual(errors,[]);
  fs.writeFileSync(`outputs/timezone-${type.name()}.json`,JSON.stringify({passed:true,creation:true,save:true,detect:true,reload:true,choirSwitch:true,otherDevice:true,yearBoundary:true,historicalSelection:true,publicPeriod:true,widths:[320,390,1440]}));
  console.log('PASS '+type.name()+': device creation, manual/detected save, reload, choir/device isolation, date boundaries, public periods, responsive widths');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
