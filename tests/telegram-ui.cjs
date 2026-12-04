const {strict:assert}=require('node:assert');
const fs=require('node:fs');
const type=require('playwright')[process.env.BROWSER_NAME||'chromium'];
const base='http://choir-telegram-test:18610',mock='http://choir-telegram-test:18611';
(async()=>{
 const browser=await type.launch({headless:true,args:type.name()==='chromium'?['--no-sandbox']:[]}),results=[],errors=[];
 let update=Date.now()+(type.name()==='chromium'?100000:200000);
 async function bot(context,data){const r=await context.request.post(base+'/telegram/webhook',{headers:{'X-Telegram-Bot-Api-Secret-Token':'test-only-webhook'},data:{update_id:++update,...data}});assert.equal(r.status(),200);}
 async function messages(context){return (await context.request.get(mock)).json()}
 try{
  for(const [i,purpose]of ['login','reset'].entries()){
   const context=await browser.newContext({viewport:{width:i?1440:320,height:1000},serviceWorkers:'block'}),page=await context.newPage();
   page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
   const email=`telegram-${type.name()}-${purpose}-${Date.now()}@example.test`,password='test-password-2026',id=update+10000;
   const register=await context.request.post(base+'/auth/login',{headers:{Origin:base},form:{email,password,action:'register'},maxRedirects:0});assert.equal(register.status(),303);
   const create=await context.request.post(base+'/api/choirs',{headers:{Origin:base},data:{collectiveType:'choir',name:'Проверка Telegram'}});assert.equal(create.ok(),true);
   await page.goto(base);const close=page.getByRole('button',{name:'Закрыть уведомление об установке'});await close.waitFor();await close.click();
   if(i===0)await page.getByRole('button',{name:'Открыть меню'}).click();
   await page.getByRole('button',{name:'Настройки',exact:true}).click();await page.getByRole('link',{name:'Настроить Telegram'}).click();
   await page.getByLabel('Текущий пароль').fill(password);await page.getByRole('button',{name:'Привязать Telegram',exact:true}).click();await page.waitForLoadState('load');
   const href=await page.getByRole('link',{name:'Открыть бота в Telegram'}).getAttribute('href'),token=new URL(href).searchParams.get('start');
   assert.match(token,/^link_/);
   await page.screenshot({path:`/work/outputs/telegram-${type.name()}-${purpose}-link.png`,fullPage:true});
   const msg={from:{id,username:'test_director'},chat:{id,type:'private'}};
   await bot(context,{message:{...msg,text:'/start '+token}});
   const confirmation=(await messages(context)).findLast(m=>m.chat_id===String(id));assert.ok(confirmation.text.includes(email));
   await bot(context,{callback_query:{id:String(id),from:msg.from,message:msg,data:confirmation.reply_markup.inline_keyboard[0][0].callback_data}});
   await page.getByRole('link',{name:'Проверить привязку'}).click();await page.getByRole('status').filter({hasText:'Telegram привязан'}).waitFor();
   await context.request.post(base+'/auth/logout',{headers:{Origin:base}});
   await page.goto(base+'/auth/login');await page.getByRole('link',{name:purpose==='reset'?'Забыли пароль?':'Войти по коду из Telegram'}).click();
   await page.getByLabel('Электронная почта').fill(email);await page.getByRole('button',{name:'Получить код в Telegram'}).click();
   await page.getByLabel('Код из Telegram').waitFor();const notice=(await messages(context)).findLast(m=>m.chat_id===String(id)&&m.text?.includes('код '));const code=notice.text.match(/— (\d{6})/)[1];
   const codeForm=await page.locator('input[name=challenge]').getAttribute('value');
   await page.getByLabel('Код из Telegram').fill(code);
   if(purpose==='reset')await page.getByLabel('Новый пароль').fill('new-password-2026');
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   await page.screenshot({path:`/work/outputs/telegram-${type.name()}-${purpose}-code.png`,fullPage:true});
   await page.getByRole('button',{name:purpose==='reset'?'Сохранить пароль и войти':'Войти',exact:true}).click();
   await page.locator('.calendar-toolbar').waitFor();
   assert.equal((await (await context.request.get(base+'/api/choirs')).json()).choirs.length,1);
   const replay=await context.request.post(base+'/auth/telegram/verify',{headers:{Origin:base},form:{purpose,challenge:codeForm,code,password:'new-password-2026'},maxRedirects:0});assert.equal(replay.status(),400);
   if(purpose==='reset'){
    const old=await context.request.post(base+'/auth/login',{headers:{Origin:base},form:{email,password},maxRedirects:0});assert.equal(old.status(),401);
    const fresh=await context.request.post(base+'/auth/login',{headers:{Origin:base},form:{email,password:'new-password-2026'},maxRedirects:0});assert.equal(fresh.status(),303);
   }
   await page.goto(base+'/auth/telegram');await page.getByLabel('Текущий пароль').fill(purpose==='reset'?'new-password-2026':password);await page.getByRole('button',{name:'Отвязать Telegram'}).click();await page.getByRole('button',{name:'Привязать Telegram',exact:true}).waitFor();
   results.push({purpose,width:i?1440:320,link:true,code:true,replayBlocked:true,choirPreserved:true,unlink:true});await context.close();
  }
  const check=await browser.newContext();
  assert.equal((await check.request.post(base+'/telegram/webhook',{data:{update_id:999999}})).status(),403);
  assert.equal((await check.request.post(base+'/auth/telegram/code',{headers:{Origin:'https://evil.test'},form:{email:'anything@example.test'}})).status(),403);
  await check.close();assert.deepEqual(errors,[]);
  fs.writeFileSync(`/work/outputs/telegram-${type.name()}-ui.json`,JSON.stringify({results,errors},null,2));console.log(JSON.stringify({results,errors}));
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
