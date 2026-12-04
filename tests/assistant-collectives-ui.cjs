const {chromium,webkit}=require('playwright');
const assert=require('node:assert/strict');
const base=process.env.BASE_URL||'http://127.0.0.1:18610';
assert.equal(new URL(base).hostname,'127.0.0.1','Disposable runtime only');

(async()=>{
 for(const [engine,width] of [[chromium,1440],[webkit,390]]){
  const browser=await engine.launch({args:engine===chromium?['--no-sandbox']:[]});
  try{
   async function account(role){
    const ctx=await browser.newContext({viewport:{width,height:900},locale:'ru-RU',serviceWorkers:'block'});
    await ctx.addInitScript(()=>Object.defineProperty(navigator,'onLine',{get:()=>true}));
    const res=await ctx.request.post(base+'/auth/login',{headers:{Origin:base},form:{email:role+Date.now()+'@example.test',password:'Test-ensemble-1862',action:'register'},maxRedirects:0});
    assert.equal(res.status(),303);
    const page=await ctx.newPage();page.on('pageerror',e=>console.error('browser',e.message));page.setDefaultTimeout(8000);
    await page.addLocatorHandler(page.getByRole('button',{name:'Закрыть уведомление об установке'}),button=>button.click());
    return page;
   }
   const owner=await account('owner'),helper=await account('helper'),second=await account('second');
   const add=async(page,name)=>{
    const r=await page.request.post(base+'/api/choirs',{headers:{Origin:base},data:{collectiveType:'choir',name}});
    assert.equal(r.status(),201);return (await r.json()).id;
   };
   const [closed,edit,view]=['Камерный хор','Взрослый хор','Детский хор'];
   const closedId=await add(owner,closed),editId=await add(owner,edit),viewId=await add(owner,view);
   await add(helper,'Свой коллектив');
   async function nav(page,name){
    await page.locator('.choir-list').waitFor({state:'attached'});
    if(await page.locator('.mobile-menu').isVisible())await page.getByRole('button',{name:'Открыть меню',exact:true}).click();
    await page.locator('.sidebar').getByRole('button',{name,exact:true}).click();
   }
   const openSettings=async()=>{
    await nav(owner,'Настройки');
    await owner.getByRole('button',{name:'Помощники',exact:true}).click();
    await owner.getByRole('heading',{level:1,name:'Помощники дирижёра'}).waitFor();
   };
   const card=name=>owner.locator('details').filter({has:owner.locator('summary').getByText(name,{exact:true})});
   const group=(form,name)=>form.getByRole('group',{name,exact:true});
   const select=(form,section,value)=>form.getByLabel('Доступ: '+section,{exact:true}).selectOption(value);
   const newInvite=async name=>{
    const form=card('Новое приглашение');await form.locator('summary').click();
    await form.getByLabel('Имя для списка помощников').fill(name);return form;
   };
   const pending=name=>owner.locator('.assistant-invite').filter({has:owner.locator('summary').getByText(name,{exact:true})});
   const access=async (page,id)=>(await (await page.request.get(base+'/api/choirs/'+id)).json()).access;
   const accept=async (page,link)=>{
    await page.goto(link);await page.getByRole('button',{name:'Принять приглашение',exact:true}).click();
    await page.getByRole('dialog').waitFor({state:'hidden'});
   };
   await owner.goto(base);await openSettings();
   await owner.goBack();await owner.getByRole('heading',{level:1,name:'Настройки',exact:true}).waitFor();
   await owner.goForward();await owner.getByRole('heading',{level:1,name:'Помощники дирижёра'}).waitFor();
   let form=await newInvite('Анна');
   await form.getByLabel(closed,{exact:true}).selectOption('none');
   assert.ok(await form.getByRole('button',{name:'Создать приглашение'}).isDisabled());
   const choir=group(form,edit);
   await select(choir,'Общее пение','edit');
   await select(choir,'Исполняемый репертуар','view');
   await select(choir,'Состав','edit');
   await form.getByLabel(view,{exact:true}).selectOption('view');
   await form.getByRole('button',{name:'Создать приглашение'}).click();
   const firstLink=await pending('Анна').getByLabel('Ссылка приглашения').inputValue();
   form=await newInvite('Борис');
   await form.getByLabel(closed,{exact:true}).selectOption('none');
   await select(group(form,edit),'Посещаемость','edit');
   await form.getByRole('button',{name:'Создать приглашение'}).click();
   const secondLink=await pending('Борис').getByLabel('Ссылка приглашения').inputValue();
   assert.notEqual(firstLink,secondLink);
   // Both invitations can be managed from a different source choir.
   await nav(owner,view);await owner.getByRole('heading',{level:1,name:'Помощники дирижёра'}).waitFor();
   await pending('Анна').locator('summary').click();
   await select(group(pending('Анна'),edit),'Посещаемость','view');
   await pending('Анна').getByRole('button',{name:'Сохранить права'}).click();
   await pending('Анна').locator('details:not([open])').waitFor({state:'attached'});
   await accept(second,secondLink);await accept(helper,firstLink);
   await helper.locator('.choir-list button').filter({hasText:edit}).waitFor({state:'attached'});
   assert.deepEqual((await helper.locator('.choir-list button').allTextContents()).sort(),['Свой коллектив',edit,view].sort());
   assert.equal((await helper.request.get(base+'/api/choirs/'+closedId+'/export')).status(),403);
   const firstRights={attendance:'view',members:'edit',repertoire:'view',singing:'edit',statistics:'none'};
   assert.deepEqual(await access(helper,editId),firstRights);
   const secondRights={attendance:'edit',members:'none',repertoire:'none',singing:'none',statistics:'none'};
   assert.deepEqual(await access(second,editId),secondRights);
   await nav(helper,edit);await nav(helper,'Состав');
   assert.ok(await helper.getByRole('button',{name:'Добавить хориста',exact:true}).isEnabled());
   await nav(helper,view);await nav(helper,'Состав');
   assert.ok(await helper.getByRole('button',{name:'Добавить хориста',exact:true}).isDisabled());
   await owner.reload();await card('Борис').locator('summary').waitFor();
   assert.equal(await owner.locator('.assistant-invite').count(),0);
   const person=card('Анна');await person.locator('summary').click();
   const firstChoir=group(person,edit);
   await firstChoir.getByLabel('Доступ к коллективу').uncheck();
   await person.getByRole('button',{name:'Сохранить права'}).click();
   await person.locator('summary').waitFor();await owner.getByText('Права помощника сохранены',{exact:true}).waitFor();
   assert.equal((await helper.request.get(base+'/api/choirs/'+editId)).status(),403);
   const anotherId=await add(owner,'Новый хор');
   await owner.reload();await person.locator('summary').click();
   assert.equal(await firstChoir.getByLabel('Доступ: Общее пение',{exact:true}).inputValue(),'edit');
   assert.ok(await firstChoir.getByLabel('Доступ: Общее пение',{exact:true}).isDisabled());
   await firstChoir.getByLabel('Доступ к коллективу').check();
   assert.equal(await firstChoir.getByLabel('Доступ: Исполняемый репертуар',{exact:true}).inputValue(),'view');
   assert.equal(await group(person,'Новый хор').getByLabel('Доступ к коллективу').isChecked(),false);
   await person.getByRole('button',{name:'Сохранить права'}).click();
   await owner.getByText('Права помощника сохранены',{exact:true}).waitFor();
   assert.deepEqual(await access(helper,editId),firstRights);
   assert.deepEqual(await access(second,editId),secondRights);
   assert.equal((await access(helper,viewId)).attendance,'view');
   assert.equal((await helper.request.get(base+'/api/choirs/'+anotherId)).status(),403);
   await person.locator('summary').click();
   assert.equal(await owner.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   console.log(engine.name(),width,'independent links and section roles, different source, pause/restore, reload and new choir OK');
  }finally{await browser.close()}
 }
})().catch(e=>{console.error(e);process.exitCode=1});
