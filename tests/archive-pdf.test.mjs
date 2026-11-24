import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {initial,statistics} from '../lib/domain.mjs';
import {permissionsAt} from '../lib/permissions.mjs';
import {exportArchive} from '../lib/archive-data.mjs';
import {createArchivePdf,attendanceCell,archiveEvents} from '../lib/archive-pdf.mjs';
const fonts=Object.fromEntries([['normal','Regular'],['bold','Bold']].map(([key,file])=>[key,readFileSync(new URL('../public/fonts/ArchiveSans-'+file+'.ttf',import.meta.url)).toString('base64')]));
const out=new URL('../outputs/compact-pdf-1736/pdf/',import.meta.url);mkdirSync(out,{recursive:true});
import {sample} from './archive-fixture.mjs';

function archive(s){return exportArchive(s,{access:permissionsAt('edit'),owner:true,revision:42,from:'2026-01-01',to:'2026-12-31',exportedAt:'2026-11-22T23:00:00.000Z',songTitles:['Личный хоровой словарь'],singingTitles:['Отдельный словарь общины']})}
test('Complete JSON retains raw data, dictionaries and schedules; excludes security tokens',()=>{
 const s=sample(),a=archive(s);assert.deepEqual(a.members,s.members);assert.deepEqual(a.events,s.events);assert.deepEqual(a.marks,s.marks);assert.deepEqual(a.schedules,s.schedules);assert.deepEqual(a.repertoire,s.repertoire);assert.deepEqual(a.singing,s.singing);assert.deepEqual(a.songTitles,['Личный хоровой словарь']);assert.deepEqual(a.singingTitles,['Отдельный словарь общины']);assert.equal(JSON.stringify(a).includes(s.share.token),false);assert.equal(a.invite,undefined);assert.deepEqual(a.statistics.rows,statistics(s,a.period.from,a.period.to).rows);
});
test('Printable attendance preserves unknown, cancellation, exclusion and archived marks',()=>{
 const a=archive(sample()),e=a.events[0],m=a.members[0];assert.equal(attendanceCell(a,m,e),'Н');delete a.marks[e.id][m.id];assert.equal(attendanceCell(a,m,e),'?');m.history=[{from:'2026-02-01',status:'active',level:'main'}];assert.equal(attendanceCell(a,m,e),'—');a.marks[e.id][m.id]=['present',true,5];assert.equal(attendanceCell(a,m,e),'О5*');assert.equal(attendanceCell(a,m,a.events[2]),'ОТМ');assert.equal(archiveEvents(a).length,a.events.length);
});
for(const [members,days]of [[0,0],[1,1],[12,10],[35,11],[70,31],[150,65]])test(`A4 portrait pagination: ${members} participants, ${days} dates`,()=>{
 const s=sample(members,days);delete s.repertoire;const a=archive(s),pdf=createArchivePdf(a,'attendance',fonts);
 for(let i=1;i<=pdf.getNumberOfPages();i++){pdf.setPage(i);assert.ok(Math.abs(pdf.internal.pageSize.getWidth()-210)<.1);assert.ok(Math.abs(pdf.internal.pageSize.getHeight()-297)<.1)}
 writeFileSync(new URL(`attendance-${members}-${days}.pdf`,out),Buffer.from(pdf.output('arraybuffer')));assert.ok(pdf.getNumberOfPages()>=1);
});
for(const kind of ['repertoire','singing','members','statistics','settings'])test('Cyrillic PDF report with long contents: '+kind,()=>{
 const pdf=createArchivePdf(archive(sample()),kind,fonts),landscape=['repertoire','singing'].includes(kind);assert.ok(Math.abs(pdf.internal.pageSize.getWidth()-(landscape?297:210))<.1);writeFileSync(new URL(kind+'.pdf',out),Buffer.from(pdf.output('arraybuffer')));
});
test('PDF factory rejects denied sections',()=>{const a=archive(sample());a.sections=['singing'];a.scope='permitted-sections';assert.throws(()=>createArchivePdf(a,'repertoire',fonts),/Нет доступа/);assert.throws(()=>createArchivePdf(a,'settings',fonts),/Нет доступа/)});

test('Archive cutoff follows choir timezone at UTC day boundary',()=>{const s=sample(),a=exportArchive(s,{access:permissionsAt('edit'),owner:true,from:'2026-01-01',to:'2026-11-23',exportedAt:'2026-11-22T23:30:00Z'});assert.equal(a.asOf,'2026-11-23')});

for(const kind of ['attendance','repertoire','singing','members','statistics','settings'])test('Optional detailed PDF: '+kind,()=>{const a=archive(sample()),before=JSON.stringify(a),pdf=createArchivePdf(a,kind,fonts,{details:true});writeFileSync(new URL(kind+'-detailed.pdf',out),Buffer.from(pdf.output('arraybuffer')));assert.equal(JSON.stringify(a),before)});
