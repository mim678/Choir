import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {handleApi} from '../lib/api.ts';
import {sqliteAdapter} from '../standalone/sqlite-adapter.mjs';
import {initial,applyCommand,today} from '../lib/domain.mjs';
import {deviceTimezone,timezoneOptions,validTimezone} from '../lib/timezones.mjs';

test('Device detection handles missing Intl support; list retains saved aliases and fractional zones',t=>{
 assert.ok(validTimezone(deviceTimezone()));
 const saved='US/Pacific',detected='Asia/Kathmandu';
 const options=timezoneOptions(saved,detected);
 for(const zone of [saved,detected,'UTC','Asia/Novosibirsk','Europe/Moscow'])assert.ok(options.includes(zone));
 t.mock.method(Intl,'supportedValuesOf',()=>{throw Error('Unavailable')});
 assert.ok(timezoneOptions(saved,detected).includes(detected));
 t.mock.method(Intl,'DateTimeFormat',()=>{throw Error('Unavailable')});
 assert.equal(deviceTimezone(),null);
});

test('Creation accepts device timezone, keeps legacy default and rejects invalid types without writes',async()=>{
 const db=new DatabaseSync(':memory:');
 try{
  db.exec(readFileSync(new URL('../drizzle/0000_graceful_wasp.sql',import.meta.url),'utf8'));
  const adapter=sqliteAdapter(db);
  const create=body=>handleApi(new Request('https://choir.test/api/choirs',{method:'POST',body:JSON.stringify(body)}),adapter,async()=>({userId:'owner'}));
  for(const timezone of ['Asia/Kathmandu','America/New_York','Pacific/Kiritimati',undefined]){
   const r=await create({name:'Хор',timezone,collectiveType:'choir'});assert.equal(r.status,201);const {id}=await r.json();
   assert.equal(JSON.parse(db.prepare('SELECT state FROM choirs WHERE id=?').get(id).state).timezone,timezone||'Europe/Moscow');
  }
  for(const timezone of ['',null,[],{},23,'Mars/Base']){
   const r=await create({name:'Хор',timezone,collectiveType:'choir'});assert.equal(r.status,400);
   assert.equal((await r.json()).error,'Неизвестный часовой пояс');
  }
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM choirs').get().n,4);
 }finally{db.close()}
});

test('Settings timezone is owner-only, validated, and leaves event wall times intact',()=>{
 const s=initial('Хор','Asia/Novosibirsk');s.events=[{id:'e',date:'2026-01-01',time:'19:00',kind:'rehearsal',status:'planned'}];s.editors=['helper'];
 const command=timezone=>({id:crypto.randomUUID(),type:'settings',payload:{name:'Хор',lateEnabled:false,timezone}});
 assert.throws(()=>applyCommand(s,command('UTC'),'helper',false),/прав|владельц/i);
 const next=applyCommand(s,command('America/Los_Angeles'),'owner',true);
 assert.equal(next.timezone,'America/Los_Angeles');assert.deepEqual(next.events,s.events);assert.equal(s.timezone,'Asia/Novosibirsk');
 for(const zone of ['',null,{},'Invalid/Zone'])assert.throws(()=>applyCommand(s,command(zone),'owner',true),/Неизвестный часовой пояс/);
 assert.equal(applyCommand(s,command(undefined),'owner',true).timezone,s.timezone);
});

test('Day and event guards follow the shared choir timezone across the year boundary',t=>{
 t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-31T20:30:00Z')});
 assert.equal(today('Asia/Novosibirsk'),'2027-01-01');assert.equal(today('America/New_York'),'2026-12-31');
 const s=initial('Хор','Europe/Moscow');s.events=[{id:'e',date:'2027-01-01',time:'19:00',kind:'rehearsal',status:'planned'}];
 const held={id:crypto.randomUUID(),type:'eventStatus',payload:{eventId:'e',status:'held'}};
 assert.throws(()=>applyCommand(s,held,'owner',true),/Будущую/);
 const next=applyCommand(s,{id:crypto.randomUUID(),type:'settings',payload:{name:'Хор',timezone:'Asia/Novosibirsk'}},'owner',true);
 assert.equal(applyCommand(next,held,'owner',true).events[0].status,'held');
 assert.equal(next.events[0].time,'19:00');
});
