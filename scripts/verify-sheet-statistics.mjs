// Read-only reconciliation; outputs only counts/dates, never names or cell contents.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {initial,statistics} from '../lib/domain.mjs';
const [snapshotPath,importPath]=process.argv.slice(2);
if(!snapshotPath||!importPath)throw Error('Usage: node scripts/verify-sheet-statistics.mjs snapshot.json import.json');
const snapshot=JSON.parse(fs.readFileSync(snapshotPath)),data=JSON.parse(fs.readFileSync(importPath));
const state={...initial('Проверка'),members:data.members,events:data.events,marks:data.marks};
const stats=statistics(state,'1900-01-01','2100-12-31');let checked=0;const formulaDifferences=[];
for(const sheet of snapshot.sheets){
 if(!/^\d{4}$/.test(sheet.properties.title.trim()))continue;
 const rows=sheet.data[0].rowData,v=(r,c)=>rows[r]?.values?.[c]?.formattedValue?.trim()||'';
 const end=rows.findIndex((r,i)=>v(i,0).startsWith('Кол-во пришедших'));
 const stop=rows[1].values.findIndex(c=>c.formattedValue==='Процент');
 for(let c=1;c<stop;c++){
  const number=rows[1].values[c].effectiveValue?.numberValue;if(number===undefined)continue;
  const date=new Date(Date.UTC(1899,11,30)+Math.floor(number)*86400000).toISOString().slice(0,10);
  let present=0,absent=0;
  for(let r=3;r<end;r++){if(!v(r,0))continue;const mark=v(r,c);if(['✓','О'].includes(mark))present++;if(mark==='—')absent++;}
  if(!present&&!absent)continue;
  const event=stats.events.find(e=>e.date===date);assert.ok(event,date);assert.equal(event.present,present,date+' present');assert.equal(event.absent,absent,date+' absent');assert.equal(event.total,present+absent,date+' total');checked++;
  const formula=v(end+2,c);if(formula!==String(present+absent))formulaDifferences.push({date,formula:Number(formula),fromMarks:present+absent});
 }
}
assert.equal(checked,stats.held);
console.log(JSON.stringify({checked,events:stats.events.length,present:stats.present,absent:stats.absent,formulaDifferences},null,2));
