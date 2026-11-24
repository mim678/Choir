import test from 'node:test';
import assert from 'node:assert/strict';
import {songCatalog,catalogTitles} from '../lib/song-catalog.mjs';
import {suggestionTitles,matchingTitles} from '../lib/repertoire.mjs';

test('All three supplied volumes have complete numbering including letter variants',()=>{
 assert.equal(songCatalog.length,1294);
 for(const [volume,count] of [[1,800],[2,251],[3,240]]){
  const songs=songCatalog.filter(song=>song.volume===volume);
  const expected=Array.from({length:count},(_,i)=>i+1).flatMap(number=>volume===3&&[137,142,226].includes(number)?[`${number}а`,`${number}б`]:[number]);
  assert.deepEqual(songs.map(song=>song.number),expected);
  assert.ok(songs.every(song=>song.title.trim()===song.title&&song.title.length>0));
 }
 assert.equal(new Set(catalogTitles).size,1834);
 assert.ok(catalogTitles.includes('Слушайте повесть любви в простоте (т.1 №1)'));
 assert.ok(catalogTitles.includes('Благодать Иисуса Христа (т.1 №800)'));
 assert.ok(catalogTitles.includes('Вместе мы с вами верили (т.3 №240)'));
 assert.deepEqual(matchingTitles(catalogTitles,'Кто посеял'),['Кто посеял Божье семя (т.3 №226а)','Кто посеял Божье семя (Народный вариант) (т.3 №226б)']);
});
test('Same-title works keep their volume, number and supplied author',()=>{
 assert.ok(catalogTitles.includes('Лишь Один приходил (т.2 №107)'));
 assert.deepEqual(matchingTitles(catalogTitles,'Отче наш').filter(t=>t.includes('(т.2 ')),['Отче наш (Д. Бортнянский) (т.2 №39)','Отче наш (Г. Давидовский) (т.2 №40)']);
 assert.deepEqual(matchingTitles(catalogTitles,'О, дивный день').filter(t=>t.includes('(т.2 ')),['О, дивный день (т.2 №229)','О, дивный день (т.2 №230)']);
 assert.deepEqual(matchingTitles(catalogTitles,'Боже, услышь нас'),['Боже, услышь нас (т.2 №71)','Боже, услышь нас (т.3 №55)']);
 assert.ok(catalogTitles.includes('Он воскрес — С. Бичковский (т.2 №122)'));
 assert.ok(catalogTitles.includes('Он воскрес — М. Виноградов (т.2 №125)'));
});
test('An empty account has catalogue suggestions, personal variants stay local',()=>{
 const empty=suggestionTitles([],catalogTitles);
 assert.equal(empty.length,1834);
 assert.deepEqual(matchingTitles(empty,'ЛИШЬ ОДИН'),['Лишь Один приходил (т.2 №107)']);
 const personal=suggestionTitles(['Моя новая песня','моя   новая песня',catalogTitles[0]],catalogTitles);
 assert.equal(personal.length,1835);assert.deepEqual(matchingTitles(personal,'Моя новая'),['Моя новая песня']);
 assert.deepEqual(matchingTitles(empty,'Моя новая'),[]);
});
