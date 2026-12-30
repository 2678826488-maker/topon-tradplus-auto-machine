import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeTradplusGroups,buildTradplusGroupWrites,normalizeTradplusPlacement,copyTradplusGroups} from '../src/tradplus-groups.mjs';

const base={bucket_id:'0',is_preset:'0',is_cold_scene:'0',status:'1',cache_num:'2',bidding_adsource_cache_num:'-1',bidding_floor_price:'0',country:'',city:'',segment_tag:'',preset_country:'',rule_json:'{}'};
const rows=()=>[{...base,group_id:'45',group_name:'SYNTHETIC_CUSTOM',country:'US'}, {...base,group_id:'0',group_name:'SYNTHETIC_DEFAULT'}];
test('preserves group configuration without copying source identifiers or ad sources',()=>{
 const plan=normalizeTradplusGroups(rows(),'interstitial');
 const writes=buildTradplusGroupWrites(plan,'SYNTHETIC_TARGET',0);
 assert.equal(writes.length,2);
 assert.equal(writes[0].group_list[0].country,'US');
 assert.equal(writes[1].group_list[0].group_id,0);
 assert.ok(writes.every(w=>!('placement_ids' in w.group_list[0])));
 assert.ok(!JSON.stringify(writes).includes('45'));
});
test('rejects experiments and disabled groups rather than silently discarding them',()=>{
 assert.throws(()=>normalizeTradplusGroups([{...rows()[0],bucket_id:'22'},rows()[1]],'interstitial'));
 assert.throws(()=>normalizeTradplusGroups([{...rows()[0],status:'2'},rows()[1]],'interstitial'));
});
test('rejects missing default, unrecognized rule fields and unsafe configurations',()=>{
 assert.throws(()=>normalizeTradplusGroups([rows()[0]],'interstitial'));
 assert.throws(()=>normalizeTradplusGroups([{...rows()[0],rule_json:'{"rules":[{"name":"UNKNOWN","type":"int","op":"in","data":[1]}],"timezoneOffset":"0"}'},rows()[1]],'interstitial'));
 assert.throws(()=>normalizeTradplusGroups([{...rows()[0],is_preset:'1'},rows()[1]],'interstitial'));
 const multiple=normalizeTradplusGroups([rows()[0],{...rows()[0],group_id:'46',group_name:'SYNTHETIC_SECOND'},rows()[1]],'interstitial');
 assert.deepEqual(multiple.map(group=>group.name),['SYNTHETIC_CUSTOM','SYNTHETIC_SECOND','SYNTHETIC_DEFAULT']);
});
test('copies documented placement parameters and excludes callback secrets',()=>{
 const source={id:'SYNTHETIC_ID',name:'SYNTHETIC_OPEN',format:'app_open',raw:{adseat_label:'normal',share_adseat_uuid:'',skip_time:4,countdown_time:7,is_skip:1,cache_num:2,use_frequency:0,frequency_limit:0,frequency_unit_count:0,frequency_unit:0,imp_is_server_callback:0,secret_key:'SYNTHETIC_SECRET'}};
 const result=normalizeTradplusPlacement(source);
 assert.equal(result.parameters.skip_time,4);
 assert.equal(result.parameters.countdown_time,7);
 assert.equal('frequency_unit' in result.parameters,false);
 assert.doesNotMatch(JSON.stringify(result),/SYNTHETIC_SECRET/);
 assert.throws(()=>normalizeTradplusPlacement({...source,raw:{...source.raw,adseat_label:'shared'}}));
 assert.throws(()=>normalizeTradplusPlacement({...source,raw:{...source.raw,imp_is_server_callback:1}}));
 assert.throws(()=>normalizeTradplusPlacement({...source,raw:{...source.raw,use_frequency:1}}));
});
test('copies group configuration only via journalled writes and verifies the result',async()=>{
 const plan=normalizeTradplusGroups(rows(),'interstitial');let next=0,reads=0;const writes=[];
 const api={};
 const journal=async(key,fn)=>{writes.push(key);return fn();};
 api.call=async(_method,path,body)=>{
  if(path==='/api/intermediary/group_list')return {data:++reads===1?[rows()[1]]:rows()};
  if(path==='/api/intermediary/store')return {data:{list:[{group_id:String(++next),error_message:''}]}};
  if(path==='/api/intermediary/update_group_sort')return {data:{group_list:body.group_list}};
  throw Error('unexpected');
 };
 await copyTradplusGroups(api,'SYNTHETIC_TARGET','interstitial',plan,journal);
 assert.deepEqual(writes,['group_0','group_1','group_sort']);
});

test('copies multiple custom groups and submits their source order',async()=>{
 const sourceRows=[
  {...base,group_id:'45',group_name:'SYNTHETIC_CUSTOM_A',country:'US'},
  {...base,group_id:'46',group_name:'SYNTHETIC_CUSTOM_B',country:'CA'},
  {...base,group_id:'0',group_name:'SYNTHETIC_DEFAULT'}
 ];
 const plan=normalizeTradplusGroups(sourceRows,'interstitial');
 let reads=0,next=100;let sortedIds=[];
 const api={call:async(_method,path,body)=>{
  if(path==='/api/intermediary/group_list')return {data:++reads===1?[sourceRows[2]]:sourceRows.map((row,i)=>({...row,group_id:i===2?'0':String(101+i)}))};
  if(path==='/api/intermediary/store')return {data:{list:[{group_id:String(++next),error_message:''}]}};
  if(path==='/api/intermediary/update_group_sort'){sortedIds=body.group_list;return {data:{group_list:sortedIds}};}
  throw Error('unexpected');
 }};
 await copyTradplusGroups(api,'SYNTHETIC_TARGET','interstitial',plan,async(_key,fn)=>fn());
 assert.deepEqual(sortedIds,[101,102]);
});
