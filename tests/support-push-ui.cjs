const {chromium}=require('playwright');
const {createECDH,randomBytes}=require('node:crypto');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
 try{
  const context=await browser.newContext({permissions:['notifications']}),page=await context.newPage();page.setDefaultTimeout(15000);
  const key=createECDH('prime256v1');key.generateKeys();const subscription={endpoint:'https://fcm.googleapis.com/fcm/send/disposable-ui-'+Date.now(),keys:{p256dh:key.getPublicKey().toString('base64url'),auth:randomBytes(16).toString('base64url')}};
  await context.addInitScript(value=>{Object.defineProperty(navigator,'onLine',{get:()=>true});window.__subscribeCount=0;Object.defineProperty(Notification,'permission',{get:()=>window.__allowed?'granted':'default'});Notification.requestPermission=async()=>{window.__allowed=true;return 'granted'};PushManager.prototype.getSubscription=async()=>null;PushManager.prototype.subscribe=async function(options){if(!options.userVisibleOnly||options.applicationServerKey.byteLength!==65)throw Error('invalid subscription');window.__subscribeCount++;return {toJSON:()=>value}};},subscription);
  await page.addLocatorHandler(page.getByRole('button',{name:'Закрыть уведомление об установке'}),l=>l.click());
  const base='http://127.0.0.1:18610';await context.request.post(base+'/auth/login',{headers:{Origin:base},form:{email:'push-ui-'+Date.now()+'@example.test',password:'Support-push-test-password',action:'register'},maxRedirects:0});
  await page.goto(base+'/?support=1');const dialog=page.getByRole('dialog',{name:'Поддержка'});await dialog.waitFor();assert.equal(await page.evaluate(()=>window.__subscribeCount),0);
  await dialog.getByRole('button',{name:'Включить',exact:true}).click();await dialog.getByText('Уведомления об ответах включены').waitFor();assert.equal(await page.evaluate(()=>window.__subscribeCount),1);
  await dialog.getByRole('button',{name:'Закрыть чат поддержки'}).click();await page.evaluate(()=>navigator.serviceWorker.dispatchEvent(new MessageEvent('message',{data:{type:'CHOIR_SUPPORT_OPEN'}})));await dialog.waitFor();
  const result=await context.request.post(base+'/auth/logout',{headers:{Origin:base}});assert.equal(result.status(),204);
  console.log('PASS push UI: consent, VAPID key, server subscription, notification deep link and open message, logout');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
