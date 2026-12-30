import test from 'node:test';
import assert from 'node:assert/strict';
import {IterationSheets} from '../src/iteration-sheets.mjs';
function fixture(values,materialLabels=[['聚合类型']]){
 let reads=0;const delays=[];
 const sheets={project:async()=>({name:'VD90',sourceRef:'sheet:1'}),metadata:async()=>[{sheet_id:'sheet',row_count:2}],read:async(_id,range)=>range==='A1:A2'?materialLabels:[[values[Math.min(reads++,values.length-1)]]]};
 return {instance:new IterationSheets({sheets,sleep:async ms=>delays.push(ms)}),get reads(){return reads},delays};
}
test('waits for an initially empty aggregation value and proceeds when it appears',async()=>{
 const f=fixture(['','','TopOn']);const p=await f.instance.projectForIteration('VD90');
 assert.equal(p.platform,'topon');assert.deepEqual(f.delays,[5000,10000]);assert.equal(f.reads,3);
});
test('empty aggregation stops after bounded rereads',async()=>{
 const f=fixture(['']);await assert.rejects(()=>f.instance.projectForIteration('VD90'),{code:'AGGREGATION_TYPE_MISSING'});
 assert.deepEqual(f.delays,[5000,10000,20000]);assert.equal(f.reads,4);
});
test('unknown nonempty aggregation is not guessed or retried',async()=>{
 const f=fixture(['unknown']);await assert.rejects(()=>f.instance.projectForIteration('VD90'),{code:'AGGREGATION_TYPE_INVALID'});
 assert.equal(f.reads,1);assert.deepEqual(f.delays,[]);
});
test('missing aggregation falls back to the only platform named by material fields',async()=>{
 for(const [label,platform] of [['TOPON APP ID','topon'],['TRADPLUS APP ID','tradplus']]){
  const f=fixture([''],[['聚合类型'],[label]]);assert.equal((await f.instance.projectForIteration('VD90')).platform,platform);
 }
});
test('fallback refuses material fields that indicate both platforms or neither',async()=>{
 for(const labels of [[['聚合类型'],['TOPON APP ID'],['TRADPLUS APP ID']],[['聚合类型'],['无关字段']]]){
  const f=fixture([''],labels);await assert.rejects(()=>f.instance.projectForIteration('VD90'),{code:'AGGREGATION_TYPE_MISSING'});
 }
});
test('explicit field takes precedence and invalid values never use fallback',async()=>{
 const f=fixture(['TradPlus'],[['聚合类型'],['TOPON APP ID']]);assert.equal((await f.instance.projectForIteration('VD90')).platform,'tradplus');
 const invalid=fixture(['unrecognized'],[['聚合类型'],['TOPON APP ID']]);await assert.rejects(()=>invalid.instance.projectForIteration('VD90'),{code:'AGGREGATION_TYPE_INVALID'});
});
test('missing aggregation field uses unique platform labels without treating ad unit IDs as application IDs',async()=>{
 const f=fixture([''],[['ＴＯＰＯＮ ID']]);assert.equal((await f.instance.projectForIteration('VD90')).platform,'topon');assert.equal(f.reads,0);
 const unclear=fixture([''],[['TOPON 广告位 ID']]);await assert.rejects(()=>unclear.instance.projectForIteration('VD90'),{code:'AGGREGATION_TYPE_MISSING'});
});
