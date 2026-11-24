import test from 'node:test';
import assert from 'node:assert/strict';
import {singingFrequency} from '../lib/singing-frequency.mjs';

test('frequency uses zero and the period maximum, never the minimum visible count',()=>{
 assert.equal(singingFrequency(0,200).percent,0);
 assert.equal(singingFrequency(1,200).percent,.5);
 assert.equal(singingFrequency(50,200).percent,25);
 assert.equal(singingFrequency(200,200).percent,100);
 assert.equal(singingFrequency(0,0).percent,0);
 assert.equal(singingFrequency(1,1).percent,100);
 assert.ok(singingFrequency(1,200).hue<singingFrequency(50,200).hue);
 assert.ok(singingFrequency(50,200).hue<singingFrequency(200,200).hue);
});
