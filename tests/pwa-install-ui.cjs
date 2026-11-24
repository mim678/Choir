const {chromium,webkit}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const base=process.env.BASE_URL||'http://localhost:18610';
const engine=process.env.BROWSER==='webkit'?webkit:chromium;
const title='Установите приложение';
(async()=>{
 const browser=await engine.launch({headless:true,args:engine===chromium?['--no-sandbox']:[]});
 const errors=[],checks=[];
 async function context(options={}){const c=await browser.newContext({serviceWorkers:'block',...options});c.on('page',p=>{p.setDefaultTimeout(10000);p.on('pageerror',e=>errors.push(e.message));});return c;}
 const visible=async p=>{await p.getByRole('dialog',{name:title}).waitFor();};
 const hidden=async p=>{await p.getByRole('dialog',{name:title}).waitFor({state:'hidden'});};
 const close=async p=>{await p.getByRole('button',{name:'Закрыть уведомление об установке'}).click();await hidden(p);};
 try{
  const c=await context({viewport:{width:1440,height:1000}}),p=await c.newPage();
  await p.goto(base);await visible(p);assert.match(await p.locator('.pwa-install-help').innerText(),/Chrome или Edge/);
  for(const width of [320,390,768,1440]){
   await p.setViewportSize({width,height:900});const box=await p.getByRole('dialog',{name:title}).boundingBox();assert.ok(box.x>=0&&box.x+box.width<=width);
   assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   if(width===390||width===1440)await p.screenshot({path:`/work/outputs/pwa-${engine.name()}-${width}.png`});
  }
  await close(p);await p.reload();await visible(p);await p.keyboard.press('Escape');await hidden(p);
  await p.evaluate(()=>{window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));});await visible(p);await close(p);
  const second=await c.newPage();await second.goto(base);await visible(second);await second.close();checks.push('browser: first visit, close, reload, escape, bfcache, new tab, 4 widths');
  // An install event arriving after dismissal must not reopen the notice.
  async function prompt(outcome){await p.evaluate(outcome=>{window.promptCalls=0;const e=new Event('beforeinstallprompt',{cancelable:true});e.prompt=async()=>{window.promptCalls++;if(outcome==='error')throw Error('not available');return {outcome};};window.dispatchEvent(e);},outcome);}
  await prompt('dismissed');await hidden(p);
  // Simulate a returning page, then trigger the native UI from a user gesture.
  await p.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));await visible(p);
  await p.getByRole('dialog').getByRole('button',{name:'Установить приложение',exact:true}).click();await visible(p);assert.equal(await p.evaluate(()=>window.promptCalls),1);assert.equal(await p.getByRole('dialog').getByRole('button',{name:'Установить приложение',exact:true}).count(),0);
  await prompt('error');await p.getByRole('dialog').getByRole('button',{name:'Установить приложение',exact:true}).click();await p.getByRole('alert').getByText(/Не удалось открыть установку/).waitFor();
  await prompt('accepted');await p.getByRole('dialog').getByRole('button',{name:'Установить приложение',exact:true}).click();await hidden(p);
  await p.reload();await visible(p);await p.evaluate(()=>window.dispatchEvent(new Event('appinstalled')));await hidden(p);checks.push('native: late event, dismissal, one-shot, error fallback, accepted, appinstalled');
  // Authenticated app and public view without any server writes or real data.
  await c.route('**/api/me',route=>route.fulfill({json:{id:'pwa-test-user'}}));
  await c.route('**/api/choirs',route=>route.fulfill({json:{choirs:[]}}));
  await p.reload();await visible(p);await close(p);await p.getByRole('button',{name:'Настройки',exact:true}).click();await hidden(p);
  await p.getByRole('button',{name:'Установить',exact:true}).click();await visible(p);await close(p);
  await p.getByRole('button',{name:'Состав',exact:true}).click();await hidden(p);checks.push('logged-in: tab changes stay dismissed, manual install reopens');
  await c.route('**/api/public/**',route=>route.fulfill({status:404,json:{error:'Нет отчёта'}}));
  await p.goto(base+'/?share=pwa-test');await visible(p);await close(p);checks.push('public page');await c.close();
  for(const mode of ['standalone','minimal-ui','window-controls-overlay','ios']){
   const c=await context();await c.addInitScript(mode=>{
    const original=window.matchMedia.bind(window);
    window.matchMedia=q=>{const media=original(q);if(q.includes('display-mode:'))Object.defineProperty(media,'matches',{value:q===`(display-mode: ${mode})`});return media;};
    if(mode==='ios')Object.defineProperty(navigator,'standalone',{value:true});
   },mode);
   const p=await c.newPage();await p.goto(base);await p.getByRole('link',{name:'Войти / зарегистрироваться'}).waitFor();await hidden(p);await p.reload();await p.getByRole('link',{name:'Войти / зарегистрироваться'}).waitFor();await hidden(p);await c.close();checks.push('no notice: '+mode);
  }
  const ios=await context({userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1',viewport:{width:390,height:844}});
  const ip=await ios.newPage();await ip.goto(base);await visible(ip);assert.match(await ip.locator('.pwa-install-help').innerText(),/Safari.*Поделиться.*На экран Домой/);await ios.close();checks.push('iPhone manual instructions');
  const android=await context({userAgent:'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/134.0.0.0 Mobile Safari/537.36'});
  const ap=await android.newPage();await ap.goto(base);await visible(ap);assert.match(await ap.locator('.pwa-install-help').innerText(),/Добавить на главный экран/);await android.close();checks.push('Android manual instructions');
  assert.deepEqual(errors,[]);fs.writeFileSync(`/work/outputs/pwa-${engine.name()}.json`,JSON.stringify({passed:true,checks},null,2));console.log('PASS',engine.name(),checks);
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
