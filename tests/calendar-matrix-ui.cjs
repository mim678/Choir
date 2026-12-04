const browserType=require('playwright')[process.env.BROWSER_NAME||'chromium'];
const assert=require('node:assert/strict');
const fs=require('node:fs');
const base=process.env.BASE_URL||'http://localhost:18610';
(async()=>{
 const browser=await browserType.launch({headless:true,args:browserType.name()==='chromium'?['--no-sandbox']:[]});
 const context=await browser.newContext({viewport:{width:1440,height:1000}});
 const page=await context.newPage();global.debugPage=page;page.setDefaultTimeout(15000);
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const signup=await context.request.post(base+'/auth/login',{headers:{Origin:base},form:{email:'calendar-'+Date.now()+'@example.test',password:'test-password-2026',action:'register'},maxRedirects:0});assert.equal(signup.status(),303);
 async function api(path,body){const r=await context.request.fetch(base+'/api/'+path,{method:body?'POST':'GET',headers:{Origin:base},data:body});assert.ok(r.ok(),await r.text());return r.json()}
 const {id}=await api('choirs',{collectiveType:'choir',name:'Календарь и просторная таблица'});
 async function cmd(type,payload){const d=await api('choirs/'+id);return api('choirs/'+id+'/command',{id:crypto.randomUUID(),revision:d.revision,type,payload})}
 const today=new Date().toLocaleDateString('en-CA',{timeZone:'Europe/Moscow'}),month=today.slice(0,7);
 const previous=new Date(month+'-15T12:00:00Z');previous.setUTCMonth(previous.getUTCMonth()-1);const prev=previous.toISOString().slice(0,7);
 const members=Array.from({length:65},(_,i)=>({id:'m'+i,name:i===0?'Александра Константинопольская':'Участник '+String(i).padStart(2,'0'),voice:i%2?'Тенор':'Сопрано',history:[{from:prev+'-01',status:'active',level:'main'}]}));
 const events=Array.from({length:16},(_,i)=>({id:'e'+i,date:prev+'-'+String(i+1).padStart(2,'0'),time:'19:00',title:'Спевка '+i,kind:'rehearsal',source:'import',status:'held',reason:''}));
 const marks=Object.fromEntries(events.map((e,index)=>[e.id,Object.fromEntries(members.filter((_,i)=>i!==3).map((m,i)=>[m.id,[i===0?'absent':i===1?(index%2?'present':'absent'):'present',false,null]]))]));
 for(const [i,status] of ['held','cancelled','planned'].entries())events.push({id:'today'+i,date:today,time:(18+i)+':00',title:'Сегодня '+status,kind:'rehearsal',source:'extra',status,reason:status==='cancelled'?'Отмена для проверки':''});
 await cmd('import',{data:{format:'choir-import-v1',members,events,marks}});
 await page.goto(base);await page.locator('.month-calendar').waitFor();
 async function nav(name){if(page.viewportSize().width<=760&&!await page.locator('.sidebar').evaluate(el=>el.classList.contains('open')))await page.getByRole('button',{name:'Открыть меню'}).click();await page.getByRole('button',{name,exact:true}).click();await page.waitForFunction(()=>!document.querySelector('.sidebar').classList.contains('open')&&(innerWidth>760||document.querySelector('.sidebar').getBoundingClientRect().right<=0))}
 const checks=[];
 for(const width of [320,360,390,768,1440]){
  await page.setViewportSize({width,height:1000});await nav('Посещаемость');
  assert.equal(await page.locator('.calendar-days').evaluate(e=>getComputedStyle(e).gridTemplateColumns.split(' ').length),7);
  assert.equal(await page.locator('.calendar-number[aria-current=date]').count(),1);
  assert.equal(await page.locator('.calendar-day').count(),new Date(+month.slice(0,4),+month.slice(5),0).getDate());
  const offset=(new Date(month+'-01T12:00:00').getDay()+6)%7;assert.equal(await page.locator('.calendar-day').first().evaluate(e=>[...e.parentElement.children].indexOf(e)),offset);
  const todayCell=page.locator('.calendar-day[data-date="'+today+'"]');assert.equal(await todayCell.locator('button').count(),3);
  const colors=[];for(const status of ['held','cancelled','planned']){const button=todayCell.locator('.calendar-'+status);colors.push(await button.evaluate(e=>getComputedStyle(e).backgroundColor));await button.click();await page.locator('.attendance h2').filter({hasText:'Сегодня '+status}).waitFor();assert.equal(await button.getAttribute('aria-pressed'),'true')}
  assert.equal(new Set(colors).size,3);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  if(width===390||width===1440)await page.locator('.month-calendar').screenshot({path:'/work/outputs/calendar-'+width+'.png'});
  await page.getByLabel('Предыдущий месяц',{exact:true}).click();assert.equal(await page.locator('.calendar-number[aria-current=date]').count(),0);assert.equal(await page.locator('.calendar-meeting').count(),16);
  await page.getByRole('button',{name:'Текущий месяц',exact:true}).click();assert.equal(await page.locator('.calendar-number[aria-current=date]').count(),1);
  await nav('Статистика');await page.getByRole('button',{name:'Вся история',exact:true}).click();await page.getByRole('tab',{name:'Таблица',exact:true}).click();
  const table=page.locator('.attendance-matrix');assert.equal(await table.locator('tbody tr').count(),65);assert.equal(await table.locator('.matrix-dates th').count(),20);
  const natural=await page.locator('.matrix-scroll').evaluate(e=>({client:e.clientHeight,scroll:e.scrollHeight,height:e.getBoundingClientRect().height}));assert.ok(natural.height>2000);assert.ok(natural.scroll<=natural.client+1,'no nested vertical viewport');
  const values=await table.locator('tbody .attendance-percent').evaluateAll(els=>els.slice(0,4).map(e=>({text:e.textContent,color:getComputedStyle(e).backgroundColor})));
  assert.deepEqual(values.map(v=>v.text),['0%','50%','100%','—']);assert.equal(new Set(values.map(v=>v.color)).size,4);assert.deepEqual(values.slice(0,3).map(v=>v.color),['rgb(255, 82, 82)','rgb(255, 240, 190)','rgb(40, 207, 106)']);
  const name=table.locator('tbody th').first(),percent=table.locator('tbody .matrix-percent').first();const before=[await name.boundingBox(),await percent.boundingBox()];await page.locator('.matrix-scroll').evaluate(e=>e.scrollLeft=700);const after=[await name.boundingBox(),await percent.boundingBox()];assert.ok(Math.abs(before[0].x-after[0].x)<1,'sticky name');const horizontalOffset=await page.locator('.matrix-scroll').evaluate(e=>e.scrollLeft);assert.ok(Math.abs(before[1].x-after[1].x-horizontalOffset)<1,'percentage scrolls with dates');if(width<=760)assert.ok(horizontalOffset>60,'mobile scroll exercised');if(width<=760)assert.ok(after[0].width<=112.1,'compact mobile name');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  if(width<=760){
   await table.evaluate(t=>window.scrollTo(0,window.scrollY+t.querySelector('.matrix-dates').getBoundingClientRect().top+450));
   await page.waitForFunction(()=>Math.abs(document.querySelector('.matrix-dates').getBoundingClientRect().top)<1);
   const pinned=await table.evaluate(t=>{
    const row=t.querySelector('.matrix-dates'),header=[...row.cells].find((c,i)=>i>1&&c.getBoundingClientRect().left>=row.cells[0].getBoundingClientRect().right&&c.getBoundingClientRect().right<=innerWidth);
    const r=header.getBoundingClientRect(),cell=t.tBodies[0].rows[0].cells[header.cellIndex].getBoundingClientRect();
    return {aligned:Math.abs(r.left-cell.left)<1,onTop:document.elementFromPoint(r.left+2,r.top+2).closest('tr')===row,yearBottom:t.querySelector('.matrix-years').getBoundingClientRect().bottom,totalsBottom:t.querySelector('.matrix-total:last-child').getBoundingClientRect().bottom,toolsBottom:t.closest('.matrix-panel').querySelector('.matrix-tools').getBoundingClientRect().bottom};
   });
   assert.equal(pinned.aligned,true,'pinned dates align after horizontal scroll');assert.equal(pinned.onTop,true,'date row paints over participants');assert.ok(pinned.yearBottom<0&&pinned.totalsBottom<0&&pinned.toolsBottom<0,'only date row remains visible');
   await page.locator('.matrix-scroll').evaluate(e=>e.scrollLeft=0);assert.ok(Math.abs((await table.locator('.matrix-dates th').nth(2).boundingBox()).x-(await table.locator('tbody tr').first().locator('td').nth(1).boundingBox()).x)<1,'dates still track horizontal scroll while pinned');
   if(width===390)await page.screenshot({path:'/work/outputs/matrix-dates-pinned-mobile.png'});
   await page.setViewportSize({width,height:300});await table.evaluate(t=>window.scrollTo(0,window.scrollY+t.tBodies[0].getBoundingClientRect().bottom+20));
   await page.waitForFunction(()=>document.querySelector('.matrix-dates').getBoundingClientRect().bottom<=0);
   await page.setViewportSize({width,height:1000});await page.evaluate(()=>window.scrollTo(0,0));
   await page.waitForFunction(()=>document.querySelector('.matrix-dates').style.getPropertyValue('--date-offset')==='0px');
  }
  await page.getByRole('button',{name:'На весь экран',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Таблица посещаемости на весь экран',exact:true});await dialog.waitFor();
  const box=await dialog.boundingBox();assert.equal(box.x,0);assert.equal(box.y,0);assert.equal(box.width,width);assert.equal(box.height,1000);
  const scroll=dialog.locator(width<=760?'.matrix-panel':'.matrix-scroll'),horizontal=dialog.locator('.matrix-scroll');const fullName=await dialog.locator('tbody th').first().boundingBox(),fullPercent=await dialog.locator('tbody .matrix-percent').first().boundingBox();await scroll.evaluate(e=>e.scrollTop=850);await horizontal.evaluate(e=>e.scrollLeft=300);assert.ok(Math.abs(fullName.x-(await dialog.locator('tbody th').first().boundingBox()).x)<1,'fullscreen sticky name');assert.ok(Math.abs(fullPercent.x-(await dialog.locator('tbody .matrix-percent').first().boundingBox()).x-await horizontal.evaluate(e=>e.scrollLeft))<1,'fullscreen percentage scrolls');await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));const header=await dialog.locator(width<=760?'.matrix-dates th':'thead').first().boundingBox(),viewport=await scroll.boundingBox();assert.ok(Math.abs(header.y-viewport.y)<3,'sticky header');
  if(width<=760){const totals=await dialog.locator('.matrix-total').last().boundingBox(),year=await dialog.locator('.matrix-years').boundingBox(),tools=await dialog.locator('.matrix-tools').boundingBox();assert.ok(totals.y+totals.height<viewport.y&&year.y+year.height<viewport.y&&tools.y+tools.height<viewport.y,'fullscreen only dates stay');if(width===390)await page.screenshot({path:'/work/outputs/matrix-dates-pinned-fullscreen.png'})}
  await dialog.getByLabel('Найти участника в статистике').fill('Участник 64');assert.equal(await dialog.locator('tbody tr').count(),1);await dialog.getByLabel('Найти участника в статистике').fill('');
  await scroll.evaluate(e=>e.scrollTop=0);await horizontal.evaluate(e=>e.scrollLeft=0);if(width===390||width===1440)await page.screenshot({path:'/work/outputs/matrix-fullscreen-'+width+'.png'});
  if(width===360)await page.keyboard.press('Escape');else await dialog.getByRole('button',{name:'Свернуть таблицу',exact:true}).click();await dialog.waitFor({state:'hidden'});assert.equal(await page.evaluate(()=>document.body.style.overflow),'');assert.equal(await page.getByRole('button',{name:'На весь экран',exact:true}).evaluate(e=>e===document.activeElement),true);
  checks.push({width,calendar:true,noOverflow:true,rows:65,dates:18,scale:values,naturalHeight:natural.height,fullscreen:true,stickyName:true,scrollingPercentage:true,nameWidth:after[0].width,stickyHeader:true,onlyDatesPinned:width<=760,headerLeavesTable:width<=760});
 }
 assert.deepEqual(errors,[]);fs.writeFileSync('/work/outputs/calendar-matrix-results.json',JSON.stringify({passed:true,checks},null,2));console.log('PASS: calendar, all 65 rows / 18 dates, color scale, full screen, mobile dates-only sticky row, sticky names, scrolling percentages, search, Escape, 320/360/390/768/1440');await browser.close();
})().catch(async e=>{if(global.debugPage)await debugPage.screenshot({path:'/work/outputs/calendar-matrix-failure.png'});console.error(e);process.exit(1)});
