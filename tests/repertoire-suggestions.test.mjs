import test from 'node:test';
import assert from 'node:assert/strict';
import {matchingTitles,songTitles} from '../lib/repertoire.mjs';
test('Suggestions match the beginning, case/yo/spacing insensitive, with stable display titles',()=>{
 const titles=songTitles({titles:['Ёлочка','ёлочка','У креста мы учимся','У края реки','Песня у креста'],meetings:[]});
 assert.equal(titles.filter(t=>/лочка/.test(t)).length,1);
 assert.deepEqual(matchingTitles(titles,' ЕЛ'),['Ёлочка']);
 assert.deepEqual(matchingTitles(titles,'у   кре'),['У креста мы учимся']);
 assert.deepEqual(matchingTitles(titles,''),[]);assert.deepEqual(matchingTitles(titles,'креста'),[]);
});
