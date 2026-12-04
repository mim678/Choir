const assert = require('node:assert/strict');
const {chromium, webkit} = require('playwright');

const base = process.env.BASE_URL || 'http://127.0.0.1:18610';
assert.ok(['localhost', '127.0.0.1'].includes(new URL(base).hostname), 'Use a disposable local server');
const engine = process.env.BROWSER === 'webkit' ? webkit : chromium;

async function check(browser, width, reducedMotion) {
  const enabled = reducedMotion === 'no-preference';
  const context = await browser.newContext({
    viewport:{width, height:840}, locale:'ru-RU', reducedMotion, hasTouch:width < 761, serviceWorkers:'block',
  });
  try {
    const register = await context.request.post(base+'/auth/login', {
      form:{action:'register', language:'ru', email:crypto.randomUUID()+'@example.test', password:'disposable-password'},
      headers:{Origin:base}, maxRedirects:0,
    });
    assert.equal(register.status(), 303);
    const create = await context.request.post(base+'/api/choirs', {
      data:{name:'Проверка анимаций', collectiveType:'choir'}, headers:{Origin:base},
    });
    assert.equal(create.status(), 201);

    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'onLine', {get:() => true});
      const animate = Element.prototype.animate;
      const views = [];
      window.viewTransitions = views;
      Element.prototype.animate = function(...args) {
        const animation = animate.apply(this, args);
        queueMicrotask(() => {if(animation.id === 'choir-view') views.push(this.className)});
        return animation;
      };
    });
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const venue = async label => {
      const menu = page.locator('.mobile-menu');
      if(await menu.isVisible()) await menu.click();
      await page.locator('.sidebar').getByRole('button', {name:label, exact:true}).click();
    };
    const animationName = locator => locator.evaluate(el => getComputedStyle(el).animationName);
    await page.goto(base+'/auth/login');
    assert.equal(await animationName(page.locator('main')), enabled ? 'auth-enter' : 'none');
    await page.goto(base);
    await page.locator('.month-calendar').waitFor();
    await page.addLocatorHandler(page.locator('.pwa-install-close'), el => el.click());
    await page.getByLabel('Следующий месяц', {exact:true}).click();
    const calendarMoved = await page.evaluate(() => window.viewTransitions.includes('calendar-days'));
    assert.equal(calendarMoved, enabled);
    await page.locator('.import-bell').click();
    assert.equal(await animationName(page.locator('.import-notice-list')), enabled ? 'choir-menu-in' : 'none');
    await page.locator('.import-bell').click();
    await page.locator('.support-indicator').click();
    const chat = page.locator('.support-dialog[open]');
    assert.equal(await animationName(chat), enabled ? 'choir-surface-in' : 'none');
    await chat.getByRole('button', {name:'Закрыть чат поддержки'}).click();
    await venue('Инструкции');
    const help = page.locator('.help-page');
    await help.waitFor();
    const transitions = () => page.evaluate(() => window.viewTransitions.filter(v => v.startsWith('content')).length);
    const navCount = await transitions();
    assert.equal(navCount > 0, enabled);
    const search = help.getByRole('searchbox');
    await search.fill('пе');
    await search.press('End');
    const focused = await search.evaluate(el => el === document.activeElement);
    assert.ok(focused);
    assert.equal(await transitions(), navCount);
    await search.fill('');
    const question = help.locator('.help-question').first();
    await question.locator('summary').click();
    assert.equal(await animationName(question.locator('.help-answer')), enabled ? 'choir-fade-in' : 'none');
    await venue('Настройки');
    await page.getByRole('button', {name:'Удалить коллектив', exact:true}).click();
    const dialog = page.locator('.collective-delete-dialog[open]');
    assert.equal(await animationName(dialog), enabled ? 'choir-surface-in' : 'none');
    assert.equal(await dialog.getByRole('button', {name:'Отмена'}).evaluate(el => document.activeElement === el), true);
    await page.emulateMedia({reducedMotion:'reduce'});
    assert.equal(await animationName(dialog), 'none');
    await dialog.getByRole('button', {name:'Отмена'}).click();
    assert.equal(await dialog.count(), 0);
    assert.deepEqual(errors, []);
    console.log(engine.name(), width, reducedMotion, 'OK');
  } finally {
    await context.close();
  }
}

(async () => {
  const browser = await engine.launch(engine === chromium ? {args:['--no-sandbox']} : {});
  try {
    for(const width of [390, 1440]) {
      for(const motion of ['no-preference', 'reduce']) await check(browser, width, motion);
    }
  } finally {
    await browser.close();
  }
})().catch(error => {console.error(error); process.exitCode = 1});
