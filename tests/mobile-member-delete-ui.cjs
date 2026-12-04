const assert = require('node:assert/strict');
const {chromium, webkit} = require('playwright');

const base = process.env.BASE_URL || 'http://127.0.0.1:18610';
assert.ok(['127.0.0.1', 'localhost'].includes(new URL(base).hostname), 'Disposable local runtime only');

async function check(engine, width) {
  const browser = await engine.launch();
  try {
    const context = await browser.newContext({
      viewport: {width, height: width === 320 ? 568 : 844},
      isMobile: true, hasTouch: true, locale: 'ru-RU',
    });
    const page = await context.newPage();
    await page.addInitScript(() => Object.defineProperty(navigator, 'onLine', {get: () => true}));
    const auth = await context.request.post(base + '/auth/login', {
      headers: {Origin: base}, maxRedirects: 0,
      form: {action: 'register', email: 'mobile-' + crypto.randomUUID() + '@example.test', password: 'test-password-2026'},
    });
    assert.equal(auth.status(), 303);
    async function api(path, data) {
      const res = await context.request.fetch(base + '/api/' + path, {
        method: data ? 'POST' : 'GET', headers: {Origin: base}, data,
      });
      assert.ok(res.ok(), await res.text());
      return res.json();
    }
    const {id} = await api('choirs', {collectiveType:'choir',name: 'Проверка состава'});
    const docPath = 'choirs/' + id;
    const name = 'Тестовая участница';
    await api(docPath + '/command', {
      id: crypto.randomUUID(), revision: 0, type: 'member',
      payload: {name, voice: 'Альт', from: '2025-01-01', level: 'main'},
    });
    async function openRoster() {
      await page.getByRole('button', {name: 'Закрыть уведомление об установке'}).tap();
      await page.getByRole('button', {name: 'Открыть меню'}).tap();
      await page.locator('.sidebar').getByRole('button', {name: 'Состав', exact: true}).tap();
    }
    await page.goto(base);
    await openRoster();
    const modal = page.getByRole('dialog', {name: /Карточка участника|Участие в коллективе/});
    const actions = width === 320 ? ['Редактировать ', 'Статус: '] : ['Статус: ', 'Редактировать '];
    for (const action of actions) {
      await page.getByRole('button', {name: action + name, exact: true}).tap();
      const button = modal.getByRole('button', {name: 'Удалить участника', exact: true});
      const appearance = await button.evaluate(el => {
        const rect = el.getBoundingClientRect(), style = getComputedStyle(el);
        let surface = el;
        while (surface.parentElement && getComputedStyle(surface).backgroundColor === 'rgba(0, 0, 0, 0)') {
          surface = surface.parentElement;
        }
        const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
        return {
          text: el.innerText.trim(), color: style.color, background: getComputedStyle(surface).backgroundColor,
          height: rect.height, inView: rect.top >= 0 && rect.bottom <= visualViewport.height &&
            rect.left >= 0 && rect.right <= visualViewport.width && el.contains(hit),
        };
      });
      assert.notEqual(appearance.color, appearance.background, JSON.stringify(appearance));
      assert.equal(appearance.text, 'Удалить участника');
      assert.ok(appearance.height >= 44 && appearance.inView, JSON.stringify(appearance));
      const revision = (await api(docPath)).revision;
      page.once('dialog', async dialog => {
        assert.ok(dialog.message().includes(name));
        await dialog.dismiss();
      });
      await button.tap();
      assert.equal((await api(docPath)).revision, revision);
      if (action === actions[0]) {
        await modal.getByRole('button', {name: 'Назад'}).tap();
      } else {
        page.once('dialog', dialog => dialog.accept());
        await button.tap();
        await modal.waitFor({state: 'hidden'});
      }
    }
    await page.reload();
    await openRoster();
    assert.equal((await api(docPath)).state.members.length, 0);
    assert.equal(await page.locator('.member-row').count(), 0);
    console.log(engine.name(), width, 'visible label, touch target, cancel, delete and reload OK');
  } finally {
    await browser.close();
  }
}

(async () => {
  for (const engine of [chromium, webkit]) {
    for (const width of [320, 390]) await check(engine, width);
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
