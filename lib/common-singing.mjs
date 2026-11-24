import {date,text,DomainError} from './domain.mjs';
import volume1 from './songs/christian-songs-volume-1.json' with {type:'json'};
const fail=(message,status=400)=>{throw new DomainError(message,status)};
export const singingKey=value=>value.trim().replace(/\s+/g,' ').toLocaleLowerCase('ru').replace(/ё/g,'е');
const book=new Map(volume1.map(song=>[String(song.number),song.title]));
export function singingSong(value){
 const clean=String(value).trim();
 if(/^\d+$/.test(clean)){const number=String(Number(clean));return {value:number,title:book.get(number)||'',number:true,key:'number:'+number};}
 return {value:clean,title:clean,number:false,key:'title:'+singingKey(clean)};
}
// Only freely entered titles belong in the personal dictionary, never book numbers.
export function singingTitles(singing){
 const titles=new Map();
 for(const day of singingServices(singing))for(const item of day.items){
  const song=singingSong(item.value);
  if(!song.number&&song.title&&!titles.has(song.key))titles.set(song.key,song.title.replace(/\s+/g,' '));
 }
 return [...titles.values()].sort((a,b)=>a.localeCompare(b,'ru'));
}
const roles=['regents','pianists'];
const optionalName=value=>value===undefined||value===''?'':text(value,200);
const validId=value=>{const id=text(value,100);if(['__proto__','constructor','prototype'].includes(id))fail('Некорректный идентификатор строки');return id};
export const singingServiceId=service=>service.id||service.date;
export function singingServices(singing){
 return (singing?.days||[]).filter(day=>!day.deleted).map(day=>({...day,id:singingServiceId(day),
  regent:day.regent??day.items.find(item=>item.regent)?.regent??'',
  pianist:day.pianist??day.items.find(item=>item.pianist)?.pianist??''}));
}
function cleanDay(raw){
 if(!raw||!Array.isArray(raw.items)||raw.items.length>100)fail('Не более 100 песен за служение');
 const ids=new Set();
 return {...(raw.id!==undefined?{id:validId(raw.id)}:{}),date:date(raw.date),
  ...(raw.regent!==undefined?{regent:optionalName(raw.regent)}:{}),...(raw.pianist!==undefined?{pianist:optionalName(raw.pianist)}:{}),items:raw.items.map(item=>{
  const id=validId(item?.id);if(ids.has(id))fail('Повторный идентификатор строки');ids.add(id);
  const song=singingSong(text(item.value,500));if(song.number&&!song.title)fail('Такого номера нет в первом томе. Проверьте номер или введите название песни.');
  // Deliberately never persist the lookup title of a numbered song.
  return {id,value:song.value,regent:optionalName(item.regent),pianist:optionalName(item.pianist)};
 })};
}
export function validateSinging(raw){
 if(!raw||!Array.isArray(raw.days)||raw.days.length>10000)fail('Некорректный календарь общего пения');
 const result={days:[],regents:[],pianists:[],settingsVersion:0},ids=new Set();
 for(const role of roles){
  if(!Array.isArray(raw[role])||raw[role].length>500)fail('Некорректный список общего пения');
  const names=raw[role].map(n=>text(n,200));if(new Set(names.map(singingKey)).size!==names.length)fail('Повторное имя в списке');result[role]=names;
 }
 for(const rawDay of raw.days){const day=cleanDay(rawDay),id=singingServiceId(day);if(ids.has(id))fail('Повторное служение общего пения');ids.add(id);result.days.push({...day,...(rawDay.deleted===true?{deleted:true,items:[],regent:'',pianist:''}:{}),version:1});}
 return result;
}
export function applySinging(state,type,p){
 const s=state.singing||{days:[],regents:[],pianists:[],settingsVersion:0};
 if(type==='singingSave'){
  const day=cleanDay(p.day),current=s.days.find(d=>singingServiceId(d)===singingServiceId(day));
  if(current?.deleted)fail('Это служение удалено на другом устройстве. Выберите дату заново.',409);
  if(current?.id&&!day.id||!day.id&&s.days.some(d=>d.date===day.date&&d.id))fail('Обновите страницу, чтобы редактировать служения.',409);
  if(current&&current.date!==day.date)fail('Дата служения не совпадает',409);
  if((current?.version??null)!==(p.beforeVersion??null))fail('Это служение изменено на другом устройстве. Откройте его заново.',409);
  const previousService=current?singingServices({days:[current]})[0]:null;
  for(const [field,role] of [['regent','regents'],['pianist','pianists']]){
   const name=day[field];if(name&&!s[role].includes(name)&&name!==previousService?.[field])fail('Список регентов или пианистов изменился. Выберите имя заново.',409);
  }
  for(const item of day.items)for(const [field,role] of [['regent','regents'],['pianist','pianists']]){
   const name=item[field],previous=current?.items.find(i=>i.id===item.id)?.[field];
   if(name&&!s[role].includes(name)&&name!==previous)fail('Список регентов или пианистов изменился. Выберите имя заново.',409);
  }
  const next={...day,version:(current?.version||0)+1};
  if(current)s.days[s.days.indexOf(current)]=next;else{if(s.days.length>=10000)fail('Достигнут лимит служений');s.days.push(next);}
 }else if(type==='singingDelete'){
  const id=validId(p.serviceId),current=s.days.find(d=>singingServiceId(d)===id);
  if(!current||current.deleted)fail('Это служение уже удалено. Выберите дату заново.',409);
  if(current.version!==p.beforeVersion)fail('Это служение изменено на другом устройстве. Откройте его заново перед удалением.',409);
  // Keep only an identity/version tombstone so an old autosave cannot restore it.
  s.days[s.days.indexOf(current)]={id,date:current.date,version:current.version+1,deleted:true,items:[],regent:'',pianist:''};
 }else{
  if(!roles.includes(p.role))fail('Выберите регентов или пианистов');
  if((s.settingsVersion||0)!==p.beforeVersion)fail('Настройки общего пения изменены. Повторите действие.',409);
  const name=text(p.name,200),names=s[p.role];
  if(type==='singingPersonAdd'){
   if(names.length>=500)fail('Не более 500 имён в списке');
   if(names.some(n=>singingKey(n)===singingKey(name)))fail('Это имя уже есть в списке');
   s[p.role]=[...names,name];
  }else if(type==='singingPersonRemove'){
   if(!names.includes(name))fail('Имя уже удалено',409);
   s[p.role]=names.filter(n=>n!==name); // Preserve historical service and legacy row assignments.
  }else fail('Неизвестная операция общего пения');
  s.settingsVersion=(s.settingsVersion||0)+1;
 }
 state.singing=s;
}
export function singingReport(singing,asOf,{from='',to=''}={}){
 date(asOf);const songs=new Map(),year=asOf.slice(0,4);
 const serviceNumbers=new Map();
 for(const day of singingServices(singing)){
  const number=(serviceNumbers.get(day.date)||0)+1;serviceNumbers.set(day.date,number);
  if(from&&day.date<from||to&&day.date>to)continue;
  const seen=new Set();
  for(const item of day.items){
   const song=singingSong(item.value);let record=songs.get(song.key);
   if(!record){record={...song,dates:[],services:[]};songs.set(song.key,record);}
   if(seen.has(song.key))continue;seen.add(song.key);
   record.dates.push(day.date);
   record.services.push({id:singingServiceId(day),date:day.date,number});
  }
 }
 return [...songs.values()].map(song=>{song.dates.sort();song.services.sort((a,b)=>b.date.localeCompare(a.date)||a.number-b.number);const last=song.dates.at(-1)||null;return {...song,last,count:song.dates.length,yearCount:song.dates.filter(d=>d.startsWith(year)).length,daysAgo:last?Math.round((Date.parse(asOf)-Date.parse(last))/86400000):null};});
}
export function singingSummary(singing,asOf,range={}){
 const report=singingReport(singing,asOf,range),services=singingServices(singing).filter(d=>(!range.from||d.date>=range.from)&&(!range.to||d.date<=range.to)&&d.items.length);
 const performances=report.reduce((n,s)=>n+s.count,0),rawServices=new Map((singing?.days||[]).map(d=>[singingServiceId(d),d])),months=new Map(),people={regents:new Map(),pianists:new Map()};
 for(const day of services){
  const count=new Set(day.items.map(i=>singingSong(i.value).key)).size,key=day.date.slice(0,7),month=months.get(key)||{month:key,services:0,performances:0};
  month.services++;month.performances+=count;months.set(key,month);
  for(const [field,role] of [['regent','regents'],['pianist','pianists']]){
   // Legacy rows may carry different people; do not attribute the whole service to the first one.
   const raw=rawServices.get(day.id),byName=new Map();
   for(const item of day.items){const name=raw?.[field]??item[field]??'';if(!name)continue;const k=singingKey(name),entry=byName.get(k)||{name,songs:new Set()};entry.songs.add(singingSong(item.value).key);byName.set(k,entry);}
   for(const [k,entry]of byName){const person=people[role].get(k)||{name:entry.name,services:0,performances:0};person.services++;person.performances+=entry.songs.size;people[role].set(k,person);}
  }
 }
 const rank=map=>[...map.values()].sort((a,b)=>b.services-a.services||b.performances-a.performances||a.name.localeCompare(b.name,'ru'));
 return {songs:report.length,performances,services:services.length,average:services.length?performances/services.length:0,months:[...months.values()].sort((a,b)=>b.month.localeCompare(a.month)),regents:rank(people.regents),pianists:rank(people.pianists)};
}
export function searchSinging(songs,query){const key=singingKey(query).replace(/^№\s*/,'');return songs.filter(s=>!key||singingKey(s.title).startsWith(key)||s.number&&s.value.startsWith(key));}
