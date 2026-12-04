const assert = require('node:assert/strict');
const {chromium, webkit} = require('playwright');

const base = process.env.BASE_URL || 'http://127.0.0.1:18610';
assert.ok(['localhost','127.0.0.1'].includes(new URL(base).hostname));

async function check(engine, width) {
  const browser = await engine.launch();
  try {
    const context = await browser.newContext({locale:'ru-RU', isMobile:true, hasTouch:true, viewport:{width,height:700}});
    const page = await context.newPage();
    page.setDefaultTimeout(7500);
    await page.addInitScript(() => Object.defineProperty(navigator,'onLine',{get:()=>true}));
    const auth = await context.request.post(base+'/auth/login', {
      headers:{Origin:base}, maxRedirects:0,
      form:{action:'register',email:crypto.randomUUID()+'@example.test',password:'test-password-1995'},
    });
    assert.equal(auth.status(),303);
    const created = await context.request.post(base+'/api/choirs',{headers:{Origin:base},data:{collectiveType:'choir',name:'Проверка карточки'}});
    assert.equal(created.status(),201);
    const {id} = await created.json();
    const read = async () => (await context.request.get(base+'/api/choirs/'+id)).json();
    async function roster() {
      await page.goto(base);
      await page.getByRole('button',{name:'Закрыть уведомление об установке'}).tap();
      await page.getByRole('button',{name:'Открыть меню'}).tap();
      await page.locator('.sidebar').getByRole('button',{name:'Состав',exact:true}).tap();
    }
    await roster();
    const modal = page.getByRole('dialog');
    const phone = modal.getByLabel('Телефон',{exact:true});
    const birthday = modal.getByLabel('День рождения');
    const call = modal.getByRole('link',{name:'Позвонить'});
    async function save() {
      await modal.getByRole('button',{name:'Сохранить',exact:true}).tap();
      await modal.waitFor({state:'hidden'});
    }
    await page.getByRole('button',{name:'Добавить хориста'}).tap();
    await modal.getByLabel('Имя и фамилия').fill('Саша');
    assert.ok(await modal.getByRole('button',{name:'Позвонить'}).isDisabled());
    await phone.pressSequentially('441632960100');
    assert.equal(await phone.inputValue(),'+441632960100');
    await phone.fill('+1 (202) 555-0142');
    assert.equal(await phone.inputValue(),'+12025550142');
    await birthday.fill('2000-02-29');
    await save();
    await roster();
    await page.getByRole('button',{name:'Редактировать Саша'}).tap();
    assert.equal(await birthday.inputValue(),'2000-02-29');
    assert.equal(await phone.inputValue(),'+12025550142');
    assert.equal(await call.getAttribute('href'),'tel:+12025550142');
    await call.scrollIntoViewIfNeeded();
    const box = await call.boundingBox(), field = await phone.boundingBox();
    assert.ok(box.width>=44 && box.height>=44 && box.x>=field.x+field.width && box.x+box.width<=width);
    assert.ok(Math.abs((field.y+field.height/2)-(box.y+box.height/2))<4);
    await page.evaluate(()=>document.addEventListener('click',event=>{
      window.testDialTarget=event.target.closest('a')?.href;
    },{once:true}));
    const before = (await read()).revision;
    await call.tap();
    assert.equal(await page.evaluate(()=>window.testDialTarget),'tel:+12025550142');
    assert.equal((await read()).revision,before);
    await phone.fill('');
    await birthday.fill('');
    assert.ok(await modal.getByRole('button',{name:'Позвонить'}).isDisabled());
    await save();
    const member = (await read()).state.members[0];
    assert.equal(member.phone,undefined);
    assert.equal(member.birthday,undefined);
    console.log(engine.name(),width,'passed');
  } finally {await browser.close();}
}
(async()=>{for(const engine of [chromium,webkit]) await check(engine,320);})().catch(err=>{console.error(err);process.exitCode=1;});
