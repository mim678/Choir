const assert = require('node:assert/strict');
const {chromium, webkit} = require('playwright');

const base = process.env.BASE_URL || 'http://127.0.0.1:18610';
assert.ok(['localhost','127.0.0.1'].includes(new URL(base).hostname), 'Use a disposable local server');
const engine = process.env.BROWSER === 'webkit' ? webkit : chromium;
const credentials = () => ({action:'register', language:'ru', email:crypto.randomUUID()+'@example.test', password:'disposable-password'});

(async () => {
  const browser = await engine.launch(engine === chromium ? {args:['--no-sandbox']} : {});
  try {
    const context = await browser.newContext({serviceWorkers:'block', reducedMotion:'reduce'});
    await context.addInitScript(() => Object.defineProperty(navigator, 'onLine', {get:() => window.testOnline !== false}));
    const register = async account => {
      const response = await context.request.post(base+'/auth/login', {form:account, maxRedirects:0, headers:{Origin:base}});
      assert.equal(response.status(),303);
    };
    const account = credentials();
    await register(account);

    // The support service is emulated to control the acknowledgement and to keep
    // this test independent of any external Telegram account.
    const sent=[];
    let release;
    const acknowledge = new Promise(resolve => {release=resolve});
    await context.route('**/api/support/status', route => route.fulfill({json:{enabled:true,unread:0,latest:0}}));
    await context.route('**/api/support/messages', async route => {
      if(route.request().method()==='GET')return route.fulfill({json:{messages:[],hasMore:false}});
      const {text,id}=route.request().postDataJSON();
      sent.push({text,id});
      if(sent.length===1)await acknowledge;
      if(sent.length===2)return route.abort('failed');
      await route.fulfill({json:{message:{id:sent.length,text,role:'user',files:[],createdAt:Date.now(),delivery:'pending'}}});
    });

    async function open(page) {
      await page.addLocatorHandler(page.locator('.pwa-install-close'), el => el.click());
      await page.goto(base+'/?support=1');
      const input=page.locator('dialog[open] textarea');
      await input.waitFor();
      return input;
    }
    const first=await context.newPage(), firstText=await open(first);
    await first.evaluate(() => {window.testOnline=false; window.dispatchEvent(new Event('offline'));});
    await firstText.fill('Черновик');
    assert.ok(await first.locator('.support-send').isDisabled());
    await first.reload();
    await firstText.waitFor();
    assert.equal(await firstText.inputValue(),'Черновик');

    const second=await context.newPage(), secondText=await open(second);
    assert.equal(await secondText.inputValue(),'Черновик');
    const request=first.waitForRequest(r=>r.method()==='POST'&&r.url().endsWith('/api/support/messages'));
    await first.locator('.support-send').click();
    await request;
    await secondText.fill('Следующий вопрос');
    release();
    await first.locator('.support-message.user').waitFor();
    assert.equal(await secondText.inputValue(),'Следующий вопрос');

    // Reopening without a tab cursor recovers the latest draft. A different
    // login in the same browser starts with an empty support composer.
    const third=await context.newPage(), thirdText=await open(third);
    assert.equal(await thirdText.inputValue(),'Следующий вопрос');
    await third.close();
    await second.locator('.support-send').click();
    await second.locator('.support-error').waitFor();
    assert.equal(await secondText.inputValue(),'Следующий вопрос');
    await second.reload();
    await secondText.waitFor();
    assert.equal(await secondText.inputValue(),'Следующий вопрос');
    await second.locator('.support-send').click();
    await second.locator('.support-message.user').waitFor();
    assert.equal(sent[1].id,sent[2].id);
    assert.equal(await secondText.inputValue(),'');
    await secondText.fill('Личный черновик');
    await register(credentials());
    const other=await context.newPage(), otherText=await open(other);
    assert.equal(await otherText.inputValue(),'');
    assert.equal(sent.length,3);
    console.log(engine.name()+': draft reload, new window, slow acknowledgement, idempotent reload/retry, account isolation OK');
  } finally {
    await browser.close();
  }
})().catch(error => {console.error(error);process.exitCode=1});
