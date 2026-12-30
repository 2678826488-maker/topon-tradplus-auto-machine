import test from 'node:test';
import assert from 'node:assert/strict';
import {CardController} from '../src/card-controller.mjs';
import {Store,LocalError} from '../src/storage.mjs';
import {Live} from '../src/live.mjs';

test('TradPlus-only preparation offers a source selection before settings', async () => {
  const store={saveCard(){}};
  const prepared={platforms:['tradplus'],apps:{tradplus:[]},project:{name:'SYNTHETIC_01'},categories:{}};
  const live={store,init:async()=>({configured:['tradplus']}),prepare:async()=>prepared};
  const controller=new CardController({live,issue:()=>'',send:async()=>({messageId:'synthetic'}),status:async()=>{}});
  const session={owner:'synthetic',data:{project:'SYNTHETIC_01',platforms:['tradplus']},config:{}};
  await controller.prepare(session);
  assert.equal(session.stage,'source');
});

test('TradPlus source list populates all units and never creates before final confirmation',async()=>{
 const store=new Store(':memory:');store.credentialTag=()=> 'SYNTHETIC_TAG';let created=0;
 const rows=Array.from({length:10},(_,i)=>({id:`SYNTHETIC_UNIT_${i}`,name:`SYNTHETIC_NAME_${i}`,format:'interstitial'}));
 const prepared={project:{name:'RM900',package:'invalid.synthetic'},platforms:['tradplus'],apps:{tradplus:[{id:'SYNTHETIC_APP',name:'SYNTHETIC_APP'}]},categories:{tradplus:{first_category:[{id:1,name_cn:'应用'}],sub_category:[{id:2,pid:1,name_cn:'工具'}]}},workbenchAccounts:[],tradplusCredentialTag:'SYNTHETIC_TAG'};
 const live={store,init:async()=>({configured:['tradplus'],templates:[],toponCategories:{}}),prepare:async()=>prepared,source:async(_owner,id,p)=>{assert.equal(id,'SYNTHETIC_APP');assert.equal(p,'tradplus');return rows;},plan:async(_owner,p,d)=>({project:p.project,platforms:p.platforms,rules:{tradplus:d.tradplusUnits},extra:d.extra,workbenchAccounts:{}}),execute:async()=>{created++;return{id:'SYNTHETIC_JOB'};}};
 const controller=new CardController({live,issue:()=>'',send:async()=>({messageId:`om_SYNTHETIC_${Math.random()}`}),remove:async()=>true,status:async()=>{}});
 const id=await controller.start('ou_SYNTHETIC','oc_SYNTHETIC');
 async function action(name,values={}){const s=store.card(id);await controller.callback({type:'card.action.trigger',action_tag:'button',operator_id:s.owner,chat_id:s.chat,message_id:s.messageId,action_name:`ca_${id}_${s.rev}_${name}`,form_value:JSON.stringify(values)});}
 await action('project',{project:'RM900',platforms:['tradplus']});assert.equal(store.card(id).stage,'source');
 await action('source',{sourceId:'SYNTHETIC_APP'});assert.equal(store.card(id).stage,'settings');assert.equal(store.card(id).config.tradplusCount,10);
 await action('settings',{tradplusCategoryId:'2'});assert.equal(store.card(id).stage,'units');
 await action('units');const card=store.card(id);assert.equal(card.stage,'confirm');assert.equal(card.plan.rules.tradplus.length,10);assert.deepEqual(card.plan.rules.tradplus.map(x=>x.sourcePlacement),rows.map(x=>x.id));assert.equal(created,0);
});

test('source plan skips groups and refuses changed placement settings before writes',async()=>{
 const store=new Store(':memory:');store.credentialTag=()=> 'SYNTHETIC_TAG';
 const group={bucket_id:'0',group_id:'0',group_name:'SYNTHETIC_DEFAULT',is_preset:'0',is_cold_scene:'0',status:'1',cache_num:'2',bidding_adsource_cache_num:'-1',bidding_floor_price:'0',country:'',city:'',segment_tag:'',preset_country:'',rule_json:'{}'};
 const placement={id:'SYNTHETIC_UNIT',name:'SYNTHETIC_INTER',format:'interstitial',raw:{adseat_label:'normal',share_adseat_uuid:'',cache_num:2,use_frequency:0,secret_key:'SYNTHETIC_SECRET'}};
 let changed=false;
 const api={apps:async()=>[{id:'SYNTHETIC_APP'}],placements:async()=>[{...placement,raw:{...placement.raw,cache_num:changed?3:2}}],tradplusGroups:async()=>{throw Error('GROUP_READ_NOT_ALLOWED');}};
 const live=new Live({store,sheets:{planLocation:async()=>({range:'SYNTHETIC'})},workbench:{}});live.api=async()=>api;
 const prepared={project:{name:'RM900',package:'invalid.synthetic'},platforms:['tradplus'],apps:{tradplus:[{id:'SYNTHETIC_APP',name:'SOURCE'}]},tradplusCredentialTag:'SYNTHETIC_TAG',workbenchAccounts:[],categories:{tradplus:{sub_category:[{id:2}]}}};
 const config={tradplusSourceId:'SYNTHETIC_APP',tradplusUnits:[{name:'SYNTHETIC_INTER',sourcePlacement:'SYNTHETIC_UNIT'}],extra:{tradplus:{category_id:'2',direction:'1',is_release:'1',skip_time:'3',countdown_time:'5',is_skip:'1'}},workbenchAccounts:{}};
 assert.equal((await live.source('ou_SYNTHETIC','SYNTHETIC_APP','tradplus')).length,1);
 const plan=await live.plan('ou_SYNTHETIC',prepared,config);assert.equal(plan.rules.tradplus.length,1);assert.equal(plan.rules.tradplus[0].trafficGroups,undefined);assert.doesNotMatch(JSON.stringify(plan),/SYNTHETIC_SECRET/);
 await live.verifyTradplusSource(api,plan);changed=true;await assert.rejects(()=>live.verifyTradplusSource(api,plan),/SOURCE_CHANGED/);
});

test('new source plan creates placements without reading or writing groups',async()=>{
 const store=new Store(':memory:');store.credentialTag=()=> 'SYNTHETIC_TAG';store.save=()=>{};
 const source={id:'SYNTHETIC_UNIT',name:'SYNTHETIC_INTER',format:'interstitial',raw:{adseat_label:'normal',share_adseat_uuid:'',cache_num:2,use_frequency:0}};
 let appCreated=false,unitCreated=false,delivered=0;const calls=[];
 const api={apps:async()=>appCreated?[{id:'SYNTHETIC_NEW_APP',package:'invalid.synthetic'}]:[],
  placements:async app=>app==='SYNTHETIC_APP'?[source]:(unitCreated?[{...source,id:'SYNTHETIC_NEW_UNIT'}]:[]),
  tradplusGroups:async()=>{throw Error('GROUP_READ_NOT_ALLOWED');},
  createApp:async()=>{calls.push('app');appCreated=true;return{appId:'SYNTHETIC_NEW_APP',units:[]};},
  createPlacement:async()=>{calls.push('unit');unitCreated=true;return{id:'SYNTHETIC_NEW_UNIT',name:source.name,format:source.format};},
  call:async()=>{throw Error('GROUP_CALL_NOT_ALLOWED');}};
 const project={name:'RM900',package:'invalid.synthetic',store_url:''},location={range:'SYNTHETIC'};
 const live=new Live({store,sheets:{project:async()=>project,planLocation:async()=>location,writeResult:async()=>{delivered++;return'SYNTHETIC';}},workbench:{}});live.api=async()=>api;
 const rule={name:source.name,sourceName:source.name,sourcePlacement:source.id,format:source.format,sourceParameters:{cache_num:2,use_frequency:0}};
 const job={owner:'ou_SYNTHETIC',plan:{project,location,platforms:['tradplus'],tradplusSourceId:'SYNTHETIC_APP',credentialTags:{tradplus:'SYNTHETIC_TAG'},rules:{tradplus:[rule]},extra:{tradplus:{}},workbenchAccounts:{}},journal:{},results:{}};
 await live.run(job);assert.equal(job.status,'SUCCESS');assert.deepEqual(calls,['app','unit']);assert.equal(delivered,1);
});

test('legacy synthetic plan journals placement and group writes once and verifies before delivery',async()=>{
 const store=new Store(':memory:');store.credentialTag=()=> 'SYNTHETIC_TAG';store.save=()=>{};
 const group={bucket_id:'0',group_id:'0',group_name:'SYNTHETIC_DEFAULT',is_preset:'0',is_cold_scene:'0',status:'1',cache_num:'2',bidding_adsource_cache_num:'-1',bidding_floor_price:'0',country:'',city:'',segment_tag:'',preset_country:'',rule_json:'{}'};
 const source={id:'SYNTHETIC_UNIT',name:'SYNTHETIC_INTER',format:'interstitial',raw:{adseat_label:'normal',share_adseat_uuid:'',cache_num:2,use_frequency:0}};
 const {normalizeTradplusGroups}=await import('../src/tradplus-groups.mjs');const groups=normalizeTradplusGroups([group],'interstitial');
 let appCreated=false,unitCreated=false,delivered=0;const calls=[];
 const api={apps:async()=>appCreated?[{id:'SYNTHETIC_NEW_APP',package:'invalid.synthetic'}]:[],
  placements:async app=>app==='SYNTHETIC_APP'?[source]:(unitCreated?[{...source,id:'SYNTHETIC_NEW_UNIT'}]:[]),
  tradplusGroups:async()=>groups,
  createApp:async()=>{calls.push('app');appCreated=true;return{appId:'SYNTHETIC_NEW_APP',units:[]};},
  createPlacement:async()=>{calls.push('unit');unitCreated=true;return{id:'SYNTHETIC_NEW_UNIT',name:source.name,format:source.format};},
  call:async(_method,path)=>{if(path==='/api/intermediary/group_list')return{data:[group]};if(path==='/api/intermediary/store'){calls.push('group');return{data:{list:[{group_id:'0',error_message:''}]}};}throw Error('unexpected');}};
 const project={name:'RM900',package:'invalid.synthetic',store_url:''},location={range:'SYNTHETIC'};
 const live=new Live({store,sheets:{project:async()=>project,planLocation:async()=>location,writeResult:async()=>{delivered++;return'SYNTHETIC';}},workbench:{}});live.api=async()=>api;
 const rule={name:source.name,sourceName:source.name,sourcePlacement:source.id,format:source.format,sourceParameters:{cache_num:2,use_frequency:0},trafficGroups:groups};
 const job={owner:'ou_SYNTHETIC',plan:{project,location,platforms:['tradplus'],tradplusSourceId:'SYNTHETIC_APP',credentialTags:{tradplus:'SYNTHETIC_TAG'},rules:{tradplus:[rule]},extra:{tradplus:{}},workbenchAccounts:{}},journal:{},results:{}};
 await live.run(job);assert.equal(job.status,'SUCCESS');assert.deepEqual(calls,['app','unit','group']);assert.equal(delivered,1);assert.equal(job.journal.tradplus_0_group_0.status,'RECEIVED');
});

test('resuming never repeats previously attempted group writes',async()=>{
 const store=new Store(':memory:');store.save=()=>{};const live=new Live({store,sheets:{},workbench:{}});
 const row={bucket_id:'0',group_id:'0',group_name:'SYNTHETIC_DEFAULT',is_preset:'0',is_cold_scene:'0',status:'1',cache_num:'2',bidding_adsource_cache_num:'-1',bidding_floor_price:'0',country:'',city:'',segment_tag:'',preset_country:'',rule_json:'{}'};
 const {normalizeTradplusGroups}=await import('../src/tradplus-groups.mjs');const groups=normalizeTradplusGroups([row],'interstitial');
 let mismatch=false,writes=0;const api={call:async(_method,path)=>{if(path==='/api/intermediary/group_list')return{data:[{...row,cache_num:mismatch?'3':'2'}]};writes++;throw Error('unexpected write');}};
 const job={journal:{tradplus_0_group_0:{status:'SENDING'}}},rule={format:'interstitial',trafficGroups:groups};
 await live.resumeTradplusGroups(api,job,{id:'SYNTHETIC_UNIT'},rule,'tradplus_0_');assert.equal(writes,0);
 mismatch=true;await assert.rejects(()=>live.resumeTradplusGroups(api,job,{id:'SYNTHETIC_UNIT'},rule,'tradplus_0_'),/WRITE_RESULT_UNKNOWN/);assert.equal(writes,0);
});

test('after a simulated TradPlus application-scope denial, retry creates groups and completes',async()=>{
 const store=new Store(':memory:');store.credentialTag=()=> 'SYNTHETIC_TAG';store.save=()=>{};
 const row={bucket_id:'0',group_id:'0',group_name:'SYNTHETIC_DEFAULT',is_preset:'0',is_cold_scene:'0',status:'1',cache_num:'2',bidding_adsource_cache_num:'-1',bidding_floor_price:'0',country:'',city:'',segment_tag:'',preset_country:'',rule_json:'{}'};
 const source={id:'SYNTHETIC_UNIT',name:'SYNTHETIC_INTER',format:'interstitial',raw:{adseat_label:'normal',share_adseat_uuid:'',cache_num:2,use_frequency:0}};
 const {normalizeTradplusGroups}=await import('../src/tradplus-groups.mjs');const groups=normalizeTradplusGroups([row],'interstitial');
 let appsCreated=0,attempts=0,groupsWritten=0,units=[];
 const api={apps:async()=>appsCreated?[{id:'SYNTHETIC_NEW_APP',package:'invalid.synthetic'}]:[],
  placements:async app=>app==='SYNTHETIC_APP'?[source]:units,
  tradplusGroups:async()=>groups,
  createApp:async()=>{appsCreated++;return{appId:'SYNTHETIC_NEW_APP',units:[]};},
  createPlacement:async()=>{attempts++;if(attempts===1)throw new LocalError('TRADPLUS_APP_SCOPE_DENIED');const unit={...source,id:'SYNTHETIC_NEW_UNIT'};units=[unit];return{id:unit.id,name:unit.name,format:unit.format};},
  call:async(_method,path)=>{if(path==='/api/intermediary/group_list')return{data:[row]};if(path==='/api/intermediary/store'){groupsWritten++;return{data:{list:[{group_id:'0',error_message:''}]}};}throw Error('unexpected');}};
 const project={name:'RM900',package:'invalid.synthetic',store_url:''},location={range:'SYNTHETIC'};
 const live=new Live({store,sheets:{project:async()=>project,planLocation:async()=>location,writeResult:async()=> 'SYNTHETIC'},workbench:{}});live.api=async()=>api;
 const rule={name:source.name,sourceName:source.name,sourcePlacement:source.id,format:source.format,sourceParameters:{cache_num:2,use_frequency:0},trafficGroups:groups};
 const job={owner:'ou_SYNTHETIC',plan:{project,location,platforms:['tradplus'],tradplusSourceId:'SYNTHETIC_APP',credentialTags:{tradplus:'SYNTHETIC_TAG'},rules:{tradplus:[rule]},extra:{tradplus:{}},workbenchAccounts:{}},journal:{},results:{}};
 await live.run(job);assert.equal(job.status,'WAITING_USER');assert.equal(appsCreated,1);assert.equal(groupsWritten,0);
 await live.finishTradplusScope(job,'retry');assert.equal(job.status,'SUCCESS');assert.equal(appsCreated,1);assert.equal(attempts,2);assert.equal(groupsWritten,1);
});
