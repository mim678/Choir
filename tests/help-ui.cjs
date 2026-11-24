// Only browser-local fixtures: every API request is intercepted, writes fail the test.
const {chromium, webkit} = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const base = process.env.BASE_URL || 'http://127.0.0.1:18610';
const stage = process.env.STAGE || 'preview';
const capture = process.env.CAPTURE_HELP === '1';
fs.mkdirSync('outputs', {recursive: true});

(async () => {
  const {initial} = await import('../lib/domain.mjs');
  const {permissionsAt, visibleState} = await import('../lib/permissions.mjs');
  function fixture() {
    const state = initial('Учебный хор');
    state.lateEnabled = true;
    state.schedules = [{from:'2026-11-01', weekdays:[4], time:'19:00'}];
    state.members = ['Анна Примерова','Мария Учебная','Иван Примеров','Пётр Учебный','Елена Примерова','Алексей Учебный'].map((name,i) => ({id:'member-'+i,name,voice:['Сопрано','Альт','Тенор','Бас'][i%4],history:[{from:'2026-01-01',status:'active',level:'main',reason:''}]}));
    state.events = ['15','22','08'].map((day,i) => ({id:'event-'+i,date:'2026-11-'+day,time:'19:00',kind:'rehearsal',title:'Спевка',status:['held','planned','cancelled'][i],source:'manual',reason:i===2?'Учебный пример отмены':''}));
    state.marks = Object.fromEntries(state.events.map(event => [event.id,Object.fromEntries(state.members.map((m,i) => [m.id,[i===3?'absent':'present',i===2,i===2?5:null]]))]));
    state.conductors = ['Анна Примерова','Иван Примеров'];
    state.repertoire = {meetings:state.events.map((event,i) => ({id:'meeting-'+i,eventId:event.id,date:event.date,kind:'rehearsal',label:'',participation:'sang',version:1,notes:'Повторить второй куплет. Следить за общим дыханием.',items:[{id:'piece-1',title:'Слушайте повесть любви в простоте (т.1 №1)',rehearsedBy:'Анна Примерова',conductedBy:''},{id:'piece-2',title:'Учебная песня хора',rehearsedBy:'Иван Примеров',conductedBy:''}]})),titles:['Учебная песня хора'],imports:[]};
    state.singing = {regents:['Анна Примерова','Иван Примеров'],pianists:['Мария Учебная'],settingsVersion:1,days:[{id:'service-1',date:'2026-11-22',version:1,regent:'Анна Примерова',pianist:'Мария Учебная',items:[{id:'song-1',value:'1',regent:'',pianist:''},{id:'song-2',value:'25',regent:'',pianist:''},{id:'song-3',value:'Учебная песня общины',regent:'',pianist:''}]}]};
    return state;
  }
  const results=[];
  async function setup(browser, width, role='owner') {
    const context = await browser.newContext({viewport:{width,height:width===320?568:900},locale:'ru-RU',hasTouch:width<761,serviceWorkers:'block',reducedMotion:'reduce'});
    await context.addInitScript(()=>Object.defineProperty(navigator,'onLine',{get:()=>true}));
    const page = await context.newPage(), errors=[], writes=[], saveAttempts=[];
    let rejectRepertoireSave=false;
    page.setDefaultTimeout(15000);
    await page.clock.setFixedTime(new Date('2026-11-22T12:00:00Z'));
    page.on('pageerror', e => errors.push(e.message));
    const state=fixture();
    const access=role==='owner'?permissionsAt('edit'):{...permissionsAt('none'),repertoire:'view'};
    await context.route('**/api/**', async route => {
      const request=route.request(),path=new URL(request.url()).pathname;
      if(request.method()!=='GET'){
        if(rejectRepertoireSave&&path==='/api/choirs/demo/command'&&request.postDataJSON()?.type==='repertoireSave'){
          saveAttempts.push(path);return route.fulfill({status:503,json:{error:'Учебная ошибка связи: ввод сохранён в открытом редакторе'}});
        }
        writes.push(path);return route.fulfill({status:500,json:{error:'Writes forbidden by help test'}});
      }
      if(path==='/api/me')return route.fulfill({json:{id:'help-demo'}});
      if(path==='/api/table-import/notifications')return route.fulfill({json:{notifications:[]}});
      if(path==='/api/choirs')return route.fulfill({json:{choirs:role==='empty'?[]:[{id:'demo',name:state.name}]}});
      if(path==='/api/choirs/demo')return route.fulfill({json:{id:'demo',owner:role==='owner',access,revision:1,state:visibleState(state,access,role==='owner'),songTitles:['Учебная песня хора'],singingTitles:role==='owner'?['Учебная песня общины']:[]}});
      throw new Error('Unexpected API request: '+path);
    });
    await page.goto(base);
    await page.getByRole('button',{name:'Закрыть уведомление об установке'}).click();
    await page.locator('.sidebar').waitFor({state:'attached'});
    async function nav(name) {
      if(width<=760&&!await page.locator('.sidebar').evaluate(node=>node.classList.contains('open')))await page.getByRole('button',{name:'Открыть меню',exact:true}).click();
      await page.locator('.sidebar').getByRole('button',{name,exact:true}).click();
      if(width<=760)await page.waitForFunction(()=>document.querySelector('.sidebar').getBoundingClientRect().right<=0);
    }
    return {context,page,errors,writes,saveAttempts,rejectAutosave:()=>{rejectRepertoireSave=true},nav};
  }
  if(capture) {
    const browser=await chromium.launch({args:['--no-sandbox']});
    try {
      const {context,page,nav,errors,writes}=await setup(browser,1440);
      fs.mkdirSync('public/help',{recursive:true});
      if(process.env.CAPTURE_MEMBERS_ONLY==='1'){
        await nav('Состав');assert.equal(await page.locator('.conductor-card').count(),2);
        await page.locator('.content').screenshot({path:'public/help/members-v2.png'});
        assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);await context.close();return;
      }
      await page.locator('.month-calendar').screenshot({path:'public/help/calendar-v1.png'});
      await page.getByRole('region',{name:'Посещаемость выбранной встречи'}).screenshot({path:'public/help/attendance-v2.png'});
      await nav('Состав');
      await page.locator('.content').screenshot({path:'public/help/members-v2.png'});
      await nav('Исполняемый репертуар');
      await page.locator('.repertoire-day[data-date="2026-11-22"]').click();
      await page.getByRole('combobox',{name:'Произведение 1',exact:true}).waitFor();
      await page.getByRole('region',{name:'Репертуар на дату'}).getByText('Сохранено автоматически',{exact:true}).waitFor();
      await page.getByRole('region',{name:'Репертуар на дату'}).screenshot({path:'public/help/repertoire-v2.png'});
      await nav('Общее пение');
      await page.locator('.singing-day[data-date="2026-11-22"]').click();
      await page.getByRole('region',{name:'Песни выбранного служения'}).getByText('Сохранено автоматически',{exact:true}).waitFor();
      await page.getByRole('region',{name:'Песни выбранного служения'}).screenshot({path:'public/help/singing-v2.png'});
      await nav('Статистика');
      await page.getByRole('region',{name:'Отчёт посещаемости'}).screenshot({path:'public/help/statistics-v2.png'});
      await nav('Настройки');
      await page.getByRole('button',{name:'Выгрузка и печать',exact:true}).click();
      await page.locator('.content').screenshot({path:'public/help/archive-v1.png'});
      assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
      fs.cpSync('public/help','dist-local/client/help',{recursive:true});
      await context.close();
    }finally{await browser.close()}
  }
  if(process.env.CAPTURE_ONLY==='1')return;
  for(const engine of [chromium,webkit]) {
    const browser=await engine.launch({headless:true,args:engine===chromium?['--no-sandbox']:[]});
    try {
      for(const width of [320,390,768,1440]) {
        const {context,page,errors,writes,saveAttempts,rejectAutosave,nav}=await setup(browser,width);
        await nav('Инструкции');
        await page.getByRole('heading',{name:'Инструкции',exact:true}).waitFor();
        assert.equal(await page.locator('.sidebar-bottom>button').nth(0).innerText(),'Настройки');
        assert.equal(await page.locator('.sidebar-bottom>button').nth(1).innerText(),'Инструкции');
        const total=await page.locator('.help-question').count();
        assert.ok(total>=50);assert.equal(await page.locator('.help-question[open]').count(),0);
        await page.locator('.help-question summary').first().focus();
        await page.keyboard.press('Enter');
        await page.locator('.help-question[open]').first().waitFor();
        assert.match(await page.locator('.help-question[open]').innerText(),/Создать аккаунт/);
        await page.locator('.help-question summary').first().press('Space');
        await page.waitForFunction(()=>!document.querySelector('.help-question[open]'));
        const search=page.getByRole('searchbox',{name:'Поиск по инструкциям'});
        // Body-only text, ё/е and mixed case. Search must not depend on the question's wording.
        await search.fill('ШЕСТИЗНАЧНЫЙ');assert.equal(await page.locator('.help-question').count(),1);
        assert.match(await page.locator('.help-question summary').innerText(),/коду из Telegram/);
        await search.fill('ЗЕЛЕНОМУ');assert.ok(await page.locator('.help-question').count()>0);
        await search.fill('19:00');assert.equal(await page.locator('#help-question-calendar-colors').count(),1);
        await search.fill('цветным');assert.equal(await page.locator('#help-question-print').count(),1);
        await search.fill('нетсовпадений1727');await page.getByRole('heading',{name:'Подходящих вопросов нет'}).waitFor();
        await page.getByRole('button',{name:'Сбросить поиск и тему'}).click();
        assert.equal(await page.locator('.help-question').count(),total);
        if(width<=760)await page.getByRole('combobox',{name:'Тема инструкций'}).selectOption('singing');
        else await page.getByRole('group',{name:'Темы инструкций'}).getByRole('button',{name:/^Общее пение 6$/}).click();
        assert.equal(await page.locator('.help-section').count(),1);assert.equal(await page.locator('.help-question').count(),6);
        await page.getByRole('button',{name:'Развернуть ответы',exact:true}).click();
        await page.waitForFunction(()=>document.querySelectorAll('.help-question[open]').length===6);
        const photo=page.locator('.help-answer img');await photo.scrollIntoViewIfNeeded();
        await page.waitForFunction(()=>[...document.querySelectorAll('.help-answer img')].every(img=>img.complete&&img.naturalWidth>0));
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
        await page.getByRole('button',{name:'Свернуть ответы'}).click();
        await page.waitForFunction(()=>!document.querySelector('.help-question[open]'));
        await page.locator('#help-question-singing-number').click();
        await page.locator('#help-question-singing-number').scrollIntoViewIfNeeded();
        await page.screenshot({path:`outputs/help-${stage}-${engine.name()}-${width}.png`,fullPage:true});
        // Back to all topics, all answers and all local illustrations load successfully.
        if(width<=760)await page.getByRole('combobox',{name:'Тема инструкций'}).selectOption('all');
        else await page.getByRole('group',{name:'Темы инструкций'}).getByRole('button',{name:/^Все темы/}).click();
        await page.getByRole('button',{name:'Свернуть ответы'}).click();
        await page.getByRole('button',{name:'Развернуть ответы'}).click();
        for(const image of await page.locator('.help-answer img').all()) {
          await image.scrollIntoViewIfNeeded();
          await page.waitForFunction(img=>img.complete&&img.naturalWidth>0,await image.elementHandle());
        }
        assert.equal(await page.locator('.help-answer img').count(),7);
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
        assert.deepEqual(errors,[]);
        // Opening help must preserve an unsaved repertoire draft.
        await nav('Исполняемый репертуар');
        await page.locator('.repertoire-day[data-date="2026-11-22"]').click();
        const piece=page.getByRole('combobox',{name:'Произведение 1',exact:true});
        rejectAutosave();
        await piece.fill('Несохранённый учебный черновик');
        await page.getByRole('region',{name:'Репертуар на дату'}).getByText('Не удалось сохранить',{exact:true}).waitFor();
        await nav('Инструкции');await page.getByRole('heading',{name:'Инструкции',exact:true}).waitFor();
        await page.waitForTimeout(700); // past repertoire debounce; a failed draft must remain mounted
        await nav('Исполняемый репертуар');assert.equal(await piece.inputValue(),'Несохранённый учебный черновик');
        assert.equal(saveAttempts.length,1);
        if(width===390){
          await nav('Общее пение');
          await page.locator('.singing-day[data-date="2026-11-22"]').click();
          const song=page.getByRole('combobox',{name:'Песня 1',exact:true});
          // Invalid number prevents any autosave request but leaves a real dirty draft.
          await song.fill('9999');
          await page.getByText('Проверьте номер песни',{exact:true}).waitFor();
          await nav('Инструкции');await page.getByRole('heading',{name:'Инструкции',exact:true}).waitFor();
          await page.waitForTimeout(600); // past the 450 ms autosave window
          await nav('Общее пение');assert.equal(await song.inputValue(),'9999');
        }
        // WebKit can report a deferred resize delivery when the existing multiline
        // repertoire editor goes from hidden to visible. Keep it in the report;
        // all other errors and any error on the help screen itself fail above.
        const resizeWarnings=errors.filter(error=>error==='ResizeObserver loop completed with undelivered notifications.');
        assert.deepEqual(errors.filter(error=>!resizeWarnings.includes(error)),[]);assert.deepEqual(writes,[]);
        results.push({engine:engine.name(),width,total,search:true,keyboard:true,photos:7,draftPreserved:true,mockedSaveFailures:saveAttempts.length,resizeWarnings:resizeWarnings.length,serverWrites:0});
        await context.close();
      }
      for(const role of ['empty','helper']) {
        const {context,page,errors,writes,nav}=await setup(browser,390,role);
        await nav('Инструкции');await page.getByRole('heading',{name:'Инструкции',exact:true}).waitFor();
        assert.ok(await page.locator('.help-question').count()>=50);
        if(role==='helper')assert.equal(await page.locator('.sidebar nav button').count(),1);
        await page.locator('.help-question summary').first().click();
        assert.equal(await page.locator('.onboarding:visible').count(),0);
        assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
        results.push({engine:engine.name(),role,accessible:true,serverWrites:0});
        await context.close();
      }
    }finally{await browser.close()}
  }
  fs.writeFileSync(`outputs/help-${stage}-ui.json`,JSON.stringify(results,null,2));
  console.log(JSON.stringify({stage,passed:true,results}));
})().catch(error=>{console.error(error);process.exit(1)});
