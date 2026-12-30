import test from 'node:test';
import assert from 'node:assert/strict';
import {locateManualWriteback,requireBlankManualApps,writeManualResult} from '../src/manual-writeback.mjs';
import {progressCard} from '../src/interaction-cards.mjs';

function fixture({withEventSheet=false}={}){
 const data=new Map(),writes=[];
 const project={name:'AB10',sourceSheet:'m',sourceRef:'m:1',sourceTitle:'AB10（深圳）'};
 const metadata=[{sheet_id:'m',title:'AB物料信息',row_count:8}];
 if(withEventSheet)metadata.push({sheet_id:'e',title:'事件参数-AB（深圳）',row_count:8,column_count:4});
 const sheets={metadata:async()=>metadata,
  read:async(id,range)=>{
   if(id==='m'&&range==='B1')return [['AB10（深圳）']];
   if(id==='m'&&range==='A1:A8')return [['字段'],['TOPON APP ID'],['TOPON APP KEY'],['TRADPLUS APP ID'],['正式广告位ID：插屏ID'],['测试广告位ID：TEST插屏ID'],['正式广告位ID：开屏ID'],['预留字段']];
   if(id==='e'&&range==='A1:D1')return [['字段','AB10（深圳）']];
   if(id==='e'&&range==='A1:A8')return [['字段'],['TopOn插屏'],['TopOn TEST插屏'],['TradPlus插屏'],['TradPlus TEST插屏']];
   return [[data.get(`${id}:${range}`)??'']];
  },command:async(args,payload)=>{assert.ok(args.includes('--allow-overwrite=false'));writes.push(payload);for(const w of payload){const key=`${w.sheet_id}:${w.range}`;assert.equal(data.get(key)??'','');data.set(key,w.cells[0][0].value);}return {ok:true};}};
 return {sheets,project,data,writes};
}

test('manual writeback uses only the material sheet, maps production and test fields, and is idempotent',async()=>{
 const {sheets,project,data,writes}=fixture({withEventSheet:true});
 const target=await locateManualWriteback(sheets,project,['topon']);
 assert.equal(target.eventSheet,undefined);
 await requireBlankManualApps(sheets,target,['topon']);
 const results={topon:{appId:'SYNTHETIC_APP',appKey:'SYNTHETIC_KEY',units:[
  {name:'Inter',format:'interstitial',id:'SYNTHETIC_PROD'},
  {name:'testint1',format:'interstitial',id:'SYNTHETIC_T1'},
  {name:'testint2',format:'interstitial',id:'SYNTHETIC_T2'},
  {name:'open',format:'app_open',id:'SYNTHETIC_OPEN'}
 ]}};
 const first=await writeManualResult(sheets,target,project,results);
 assert.equal(data.get('m:B2'),'SYNTHETIC_APP');
 assert.equal(data.get('m:B3'),'SYNTHETIC_KEY');
 assert.equal(data.get('m:B5'),'SYNTHETIC_PROD');
 assert.equal(data.get('m:B6'),'testint1：SYNTHETIC_T1\ntestint2：SYNTHETIC_T2');
 assert.equal(data.get('m:B7'),'SYNTHETIC_OPEN');
 assert.equal(first.unmapped.length,0);
 assert.equal([...data.keys()].some(key=>key.startsWith('e:')),false);
 await writeManualResult(sheets,target,project,results);
 assert.equal(writes.length,1);
});

test('manual writeback works when no event-parameter sheet exists',async()=>{
 const {sheets,project,data}=fixture();
 const target=await locateManualWriteback(sheets,project,['tradplus']);
 const result=await writeManualResult(sheets,target,project,{tradplus:{appId:'SYNTHETIC_APP',units:[{name:'inter',format:'interstitial',id:'SYNTHETIC_NEW'}]}});
 assert.equal(data.get('m:B4'),'SYNTHETIC_APP');
 assert.equal(data.get('m:B5'),'SYNTHETIC_NEW');
 assert.equal(result.unmapped.length,0);
});

test('manual writeback never overwrites existing app fields and reports placement conflicts',async()=>{
 const {sheets,project,data,writes}=fixture();
 const target=await locateManualWriteback(sheets,project,['tradplus']);
 data.set('m:B4','SYNTHETIC_OLD');
 await assert.rejects(()=>requireBlankManualApps(sheets,target,['tradplus']),{code:'BACKFILL_CONFLICT'});
 assert.equal(writes.length,0);
 data.delete('m:B4');
 data.set('m:B5','SYNTHETIC_OLD');
 const result=await writeManualResult(sheets,target,project,{tradplus:{appId:'SYNTHETIC_APP',units:[{name:'inter',format:'interstitial',id:'SYNTHETIC_NEW'}]}});
 assert.equal(data.get('m:B5'),'SYNTHETIC_OLD');
 assert.ok(result.unmapped.some(x=>x.reason==='PLACEMENT_FIELD_CONFLICT'));
});

test('dual-platform collisions do not overwrite a shared material placement field',async()=>{
 const {sheets,project,data}=fixture();
 const target=await locateManualWriteback(sheets,project,['topon','tradplus']);
 const result=await writeManualResult(sheets,target,project,{topon:{appId:'TOP_APP',appKey:'TOP_KEY',units:[{name:'inter',format:'interstitial',id:'TOP_UNIT'}]},tradplus:{appId:'TP_APP',units:[{name:'inter',format:'interstitial',id:'TP_UNIT'}]}});
 assert.equal(data.get('m:B5'),undefined);
 assert.ok(result.unmapped.some(x=>x.reason==='PLACEMENT_FIELD_AMBIGUOUS'));
});

test('result card reports incomplete material mappings without event-parameter wording',()=>{
 const card=progressCard({id:'SYNTHETIC',rev:1},{project:'AB10',status:'SUCCESS',step:'COMPLETE',results:{},sheet:'https://example.invalid',synced:true,unmapped:[{platform:'topon',location:'material',units:[{name:'inter',id:'UNIT'}]}]},{publicResult:true});
 const serialized=JSON.stringify(card);
 assert.match(serialized,/部分字段需人工处理/);
 assert.match(serialized,/UNIT/);
 assert.match(serialized,/物料信息/);
 assert.doesNotMatch(serialized,/事件参数/);
});
