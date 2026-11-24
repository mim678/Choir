import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
test('Support service worker: private notification, focus existing app, cold launch and exclude public pages',async()=>{
 const handlers={},shown=[],opened=[],posted=[];let focused=0,clients=[];
 const self={location:{origin:'https://choir.test'},addEventListener:(type,fn)=>handlers[type]=fn,registration:{showNotification:async(title,options)=>shown.push({title,options})},clients:{matchAll:async()=>clients,openWindow:async url=>opened.push(url)}};
 vm.runInNewContext(readFileSync(new URL('../public/sw.js',import.meta.url),'utf8'),{self,URL});
 let work;handlers.push({waitUntil:p=>work=p,data:{json:()=>({body:'secret user text',url:'https://evil.test'})}});await work;
 assert.equal(shown.length,1);assert.equal(shown[0].options.body.includes('secret'),false);assert.equal(shown[0].options.data.url,'/?support=1');
 const event={notification:{close(){},data:{url:'https://evil.test'}},waitUntil:p=>work=p};
 clients=[{url:'https://choir.test/?share=token',focus:async()=>focused++,postMessage:m=>posted.push(m)}];handlers.notificationclick(event);await work;assert.deepEqual(opened,['/?support=1']);assert.equal(focused,0);
 clients=[{url:'https://choir.test/',focus:async()=>focused++,postMessage:m=>posted.push(m)}];handlers.notificationclick(event);await work;assert.equal(focused,1);assert.equal(posted[0].type,'CHOIR_SUPPORT_OPEN');
});
