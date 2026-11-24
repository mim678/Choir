const {chromium,webkit}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const base=process.env.BASE_URL||'http://127.0.0.1:18610';
assert.equal(new URL(base).hostname,'127.0.0.1','Disposable runtime only');
(async()=>{
 const engine=process.env.BROWSER_NAME==='webkit'?webkit:chromium;
 const browser=await engine.launch({headless:true,args:engine===chromium?['--no-sandbox','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream']:[]});
 try{
  const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'}),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(15000);
  await context.addInitScript(()=>Object.defineProperty(navigator,'onLine',{get:()=>window.__testOnline!==false}));
  await page.addLocatorHandler(page.getByRole('button',{name:'Закрыть уведомление об установке'}),l=>l.click());
  const response=await context.request.post(base+'/auth/login',{headers:{Origin:base},form:{email:`support-${engine.name()}-${Date.now()}@example.test`,password:'Support-test-password',action:'register'},maxRedirects:0});assert.equal(response.status(),303);
  async function api(path,data){const r=await context.request.fetch(base+'/api/'+path,{method:data?'POST':'GET',headers:{Origin:base},data});assert.ok(r.ok(),await r.text());return r.json()}
  const user=(await api('me')).id;
  await page.goto(base);await page.getByRole('button',{name:'Открыть меню'}).click();await page.getByRole('button',{name:'Инструкции',exact:true}).click();await page.getByRole('button',{name:'Написать в поддержку'}).click();
  const dialog=page.getByRole('dialog',{name:'Поддержка'}),text=dialog.getByRole('textbox',{name:'Сообщение в поддержку'}),send=dialog.getByRole('button',{name:'Отправить',exact:true});await dialog.waitFor();await dialog.getByText('Чем можем помочь?').waitFor();
  for(const width of [320,390,1440]){await page.setViewportSize({width,height:900});await page.screenshot({path:`outputs/support-${engine.name()}-${width}.png`});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.equal(await dialog.evaluate(el=>el.scrollWidth>el.clientWidth+1),false);await page.screenshot({path:`outputs/support-${engine.name()}-${width}.png`});}
  await page.setViewportSize({width:390,height:844});
  await text.fill('Первый вопрос: голосовое и любой файл');await dialog.locator('input[type=file]').setInputFiles([{name:'документ.custom',mimeType:'application/octet-stream',buffer:Buffer.from('test arbitrary extension')}]);
  // Failed POST must keep both text and uploaded file, and allow a safe retry.
  let rejected=false;await page.route('**/api/support/messages',r=>{if(r.request().method()==='POST'&&!rejected){rejected=true;return r.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Проверка сети'})})}return r.continue()});
  await send.click();await dialog.getByRole('alert').waitFor();assert.equal(await text.inputValue(),'Первый вопрос: голосовое и любой файл');
  await send.click();await dialog.locator('.support-message.user').first().waitFor();await dialog.getByText('Доставлено',{exact:true}).first().waitFor();
  let messages=(await api('support/messages')).messages;assert.equal(messages.length,1);assert.equal(messages[0].files.length,1);
  const file=messages[0].files[0],download=await context.request.get(base+`/api/support/files/${file.id}?account=${user}`);assert.equal(await download.text(),'test arbitrary extension');
  assert.equal((await context.request.get(base+`/api/support/files/${file.id}?account=someone-else`)).status(),403);
  let update=Date.now();
  async function reply(fields){const r=await context.request.post(base+'/telegram/webhook',{headers:{'X-Telegram-Bot-Api-Secret-Token':'support-secret'},data:{update_id:++update,message:{message_id:update,chat:{id:555,type:'private'},from:{id:555},reply_to_message:{message_id:100000+messages[0].id},...fields}}});assert.equal(r.status(),200);}
  await dialog.getByRole('button',{name:'Закрыть чат поддержки'}).click();
  await reply({text:'Ответ администратора в PWA'});await page.getByText('Ответ поддержки',{exact:true}).waitFor();await page.locator('.support-toast').getByRole('button').first().click();await dialog.getByText('Ответ администратора в PWA',{exact:true}).waitFor();
  await reply({caption:'Голосовое пояснение',voice:{file_id:'test-voice',file_size:3000}});await dialog.getByText('Голосовое пояснение',{exact:true}).waitFor();await dialog.locator('.support-message.admin audio').waitFor();await page.waitForFunction(()=>document.querySelector('.support-message.admin audio')?.readyState>=1);
  assert.equal((await api('support/messages')).messages.at(-1).files[0].kind,'voice');
  if(engine===chromium){
   await dialog.getByRole('button',{name:'Записать голосовое',exact:true}).click();await dialog.getByRole('button',{name:'Закончить запись'}).waitFor();await page.waitForTimeout(1500);await dialog.getByRole('button',{name:'Закончить запись'}).click();await dialog.locator('.support-draft audio').waitFor();await send.click();await page.waitForFunction(()=>document.querySelectorAll('.support-message.user').length===2);await page.waitForFunction(()=>Array.from(document.querySelectorAll('.support-message.user')).at(-1)?.innerText.includes('Доставлено'),{timeout:30000});
  }
  await page.screenshot({path:`outputs/support-${engine.name()}-conversation.png`});
  await page.reload();await page.getByRole('button',{name:/^Чат поддержки/}).click();await dialog.getByText('Ответ администратора в PWA',{exact:true}).waitFor();
  const before=(await api('support/messages')).messages.length;await page.context().setOffline(true);await page.evaluate(()=>{window.__testOnline=false;window.dispatchEvent(new Event('offline'))});await text.fill('Офлайн черновик');await page.waitForTimeout(200);assert.ok(await send.isDisabled());await page.context().setOffline(false);await page.evaluate(()=>{window.__testOnline=true;window.dispatchEvent(new Event('online'))});await page.waitForTimeout(300);assert.equal(await text.inputValue(),'Офлайн черновик');assert.equal((await api('support/messages')).messages.length,before);
  // No cross-account access through cookie change or public files.
  const other=await browser.newContext(),r=await other.request.post(base+'/auth/login',{headers:{Origin:base},form:{email:`support-other-${engine.name()}-${Date.now()}@example.test`,password:'Support-test-password',action:'register'},maxRedirects:0});assert.equal(r.status(),303);
  assert.equal((await other.request.get(base+`/api/support/files/${file.id}?account=${user}`)).status(),403);assert.equal((await other.request.get(base+'/api/support/messages')).status(),200);assert.equal((await (await other.request.get(base+'/api/support/messages')).json()).messages.length,0);await other.close();
  assert.deepEqual(errors.filter(e=>!(engine===webkit&&e.includes('/api/support/messages due to access control checks.'))),[]);console.log('PASS '+engine.name()+': help entry, 320/390/1440, file download/isolation, failed-send retry, Telegram replies/audio, unread toast, reload, offline draft'+(engine===chromium?', microphone recording':''));
  fs.writeFileSync(`outputs/support-${engine.name()}.json`,JSON.stringify({passed:true,widths:[320,390,1440],file:true,reply:true,voice:engine===chromium,unread:true,reload:true,isolation:true,offline:true}));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
