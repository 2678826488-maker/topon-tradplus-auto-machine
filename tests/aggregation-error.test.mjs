import test from 'node:test';
import assert from 'node:assert/strict';
import {platformFromField} from '../src/iteration-matching.mjs';
import {robotErrorDetail} from '../src/robot-cards.mjs';
test('missing and unrecognized aggregation values have distinct error codes',()=>{
 for(const value of ['',null,'  '])assert.throws(()=>platformFromField(value),{code:'AGGREGATION_TYPE_MISSING'});
 assert.throws(()=>platformFromField('unknown'),{code:'AGGREGATION_TYPE_INVALID'});
 assert.equal(platformFromField('TopOn'),'topon');assert.equal(platformFromField('TradPlus'),'tradplus');
});
test('robot failure tells colleagues what action to take',()=>{
 assert.match(robotErrorDetail('AGGREGATION_TYPE_MISSING'),/聚合类型.*空/);
 assert.match(robotErrorDetail('AGGREGATION_TYPE_INVALID'),/聚合类型.*无法识别/);
 assert.equal(robotErrorDetail('OTHER_ERROR'),'OTHER_ERROR');
});
