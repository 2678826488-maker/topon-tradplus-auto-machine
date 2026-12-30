import assert from 'node:assert/strict';
import test from 'node:test';
import {CardController} from '../src/card-controller.mjs';
import {stageCard} from '../src/interaction-cards.mjs';
import {Live} from '../src/live.mjs';
import {Store,LocalError} from '../src/storage.mjs';

const SOURCE_APP='SYNTHETIC_SOURCE_APP';
const TOPON_CATEGORY=JSON.stringify(['App','Tools']);
const templates=[{name:'SYNTHETIC_TEMPLATE',rules:{
 topon:[{name:'SYNTHETIC_TEMPLATE_INTER',format:'interstitial'},{name:'SYNTHETIC_TEMPLATE_OPEN',format:'app_open'}],
 tradplus:[{name:'SYNTHETIC_TEMPLATE_TP_INTER',format:'interstitial'},{name:'SYNTHETIC_TEMPLATE_TP_OPEN',format:'app_open'}],
}}];

function harness({sourceCount=2,batch=false}={}){
 const store=new Store(':memory:'),sent=[],removed=[],jobs=new Map();let creates=0;
 store.credentialTag=()=> 'SYNTHETIC_TAG';
 const placements=Array.from({length:sourceCount},(_,i)=>({
  id:`SYNTHETIC_SOURCE_${i+1}`,name:`SYNTHETIC_SOURCE_UNIT_${i+1}`,
  format:['interstitial','app_open','native','rewarded'][i%4],raw:{type:1,share_pl_id:''},
 }));
 const projects=(batch?['RM900','RM901']:['RM900']).map(name=>({name,package:`invalid.synthetic.${name.toLowerCase()}`,store_url:'',domain:'',sourceTitle:name,sourceRef:'SYNTHETIC_REF'}));
 const categories={first_category:[{id:'1',name_cn:'应用'}],sub_category:[{id:'2',pid:'1',name_cn:'工具'}]};
 const apis={
  topon:{apps:async()=>[{id:SOURCE_APP,name:'SYNTHETIC_SOURCE_APP',package:'invalid.synthetic.source'}],placements:async app=>app===SOURCE_APP?structuredClone(placements):[],groups:async id=>({groups:[{id:`SYNTHETIC_GROUP_${id}`,name:'SYNTHETIC_GROUP'}]})},
  tradplus:{},
 };
 const live=new Live({store,recover:false,sheets:{planLocation:async(topon,tradplus)=>({range:'SYNTHETIC_RANGE',topon,tradplus})},workbench:{}});
 live.api=async(_owner,platform)=>apis[platform];
 live.init=async()=>({configured:['topon','tradplus'],toponCategories:{App:['Tools']},templates,jobs:[]});
 live.prepare=async(_owner,data)=>({project:projects[0],...(batch?{projects}:{}),platforms:data.platforms,apps:{topon:[{id:SOURCE_APP,name:'SYNTHETIC_SOURCE_APP'}]},workbenchAccounts:[],categories:{tradplus:categories},toponCredentialTag:'SYNTHETIC_TAG'});
 live.execute=async(owner,plan)=>{creates++;const job={id:`SYNTHETIC_JOB_${creates}`,owner,plan,status:'QUEUED',step:'PREFLIGHT',results:{},sheet:null,synced:false};jobs.set(job.id,job);return job;};
 live.view=job=>job;
 store.get=(owner,id)=>{const job=jobs.get(id);if(job?.owner!==owner)throw new LocalError('JOB_NOT_FOUND');return job;};
 const controller=new CardController({
  live,issue:()=> 'https://example.invalid/synthetic',
  send:async(chat,owner,card)=>{const messageId=`om_SYNTHETIC_${sent.length}`;sent.push({chat,owner,card,messageId});return {messageId};},
  remove:async messageId=>{removed.push(messageId);return true;},
 });
 async function submit(id,action,values={}){const s=store.card(id);await controller.callback({type:'card.action.trigger',action_tag:'button',operator_id:s.owner,chat_id:s.chat,message_id:s.messageId,action_name:`ca_${s.id}_${s.rev}_${action}`,form_value:JSON.stringify(values)});}
 async function selectRule(id,name,option){const s=store.card(id);await controller.callback({type:'card.action.trigger',action_tag:'select_static',operator_id:s.owner,chat_id:s.chat,message_id:s.messageId,action_name:name,option,form_value:JSON.stringify({[name]:option}),token:'SYNTHETIC_TOKEN'});}
 return {store,sent,removed,controller,submit,selectRule,placements,creates:()=>creates};
}

function formValues(session){
 const values={};
 if(session.prepared.platforms.includes('topon')){
  if(session.config.sourceId){
   for(let i=0;i<session.config.toponCount;i++){
    values[`topon_${i}_name`]='';
   }
  }else for(let i=0;i<session.config.toponCount;i++){
   const preset=session.config.toponUnits?.[i];
   values[`topon_${i}_name`]=preset?.name||`SYNTHETIC_TOPON_${i+1}`;
   values[`topon_${i}_format`]=preset?.format||'interstitial';
  }
 }
 if(session.prepared.platforms.includes('tradplus'))for(let i=0;i<session.config.tradplusCount;i++){
  const preset=session.config.tradplusUnits?.[i];
  values[`tradplus_${i}_name`]=preset?.name||`SYNTHETIC_TRADPLUS_${i+1}`;
  values[`tradplus_${i}_format`]=preset?.format||'interstitial';
 }
 return values;
}

async function reachSettings(h,id,platforms,{source=false}={}){
 await h.submit(id,'project',{project:'RM900',platforms});
 if(platforms.includes('topon')){
  assert.equal(h.store.card(id).stage,'source');
  if(source)await h.submit(id,'source',{sourceId:SOURCE_APP});
  else await h.submit(id,'skip_source');
 }
 if(platforms.includes('tradplus')){assert.equal(h.store.card(id).stage,'source');await h.submit(id,'skip_source');}
 assert.equal(h.store.card(id).stage,'settings');
}

async function submitSettings(h,id,{toponRule='manual',tradplusRule='manual',toponCount=2,tradplusCount=4}={}){
 const session=h.store.card(id),platforms=session.prepared.platforms;
 if(platforms.includes('topon')&&session.config.toponRule!==toponRule)await h.selectRule(id,'toponRule',toponRule);
 if(platforms.includes('tradplus')&&h.store.card(id).config.tradplusRule!==tradplusRule)await h.selectRule(id,'tradplusRule',tradplusRule);
 const values={};
 if(platforms.includes('topon'))Object.assign(values,{toponCategoryPair:TOPON_CATEGORY,toponWorkbench:'none',...(toponRule==='manual'?{toponUnitCount:String(toponCount)}:{})});
 if(platforms.includes('tradplus'))Object.assign(values,{tradplusCategoryId:'2',tradplusRelease:'1',tradplusWorkbench:'none',...(tradplusRule==='manual'?{tradplusUnitCount:String(tradplusCount)}:{})});
 await h.submit(id,'settings',values);
}

async function finishSyntheticFlow(h,id,label){
 let session=h.store.card(id);
 assert.equal(session.stage,'units',`${label}: settings must reach units (${session.lastError||'NO_ERROR_CODE'})`);
 assert.equal(h.creates(),0,`${label}: no create before unit review`);
 await h.submit(id,'units',formValues(session));
 session=h.store.card(id);
 assert.equal(session.stage,'confirm',`${label}: units must reach confirm`);
 assert.equal(h.creates(),0,`${label}: no create before final confirmation`);
 const expected=session.plan.platforms.reduce((sum,platform)=>sum+session.plan.rules[platform].length,0);
 assert.equal(expected,(session.config.toponCount||0)+(session.config.tradplusCount||0),`${label}: plan count must match card count`);
 await h.submit(id,'confirm',{confirmAck:'confirmed'});
 assert.equal(h.store.card(id).stage,'submitted',`${label}: confirmation must reach submitted`);
 assert.equal(h.creates(),1,`${label}: exactly one synthetic create entry`);
}

test('every selectable manual count and every valid two-platform count pair reaches final synthetic creation',{timeout:120000},async()=>{
 for(const [platform,countKey] of [['topon','toponCount'],['tradplus','tradplusCount']])for(let count=1;count<=16;count++){
  const h=harness(),id=await h.controller.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
  await reachSettings(h,id,[platform]);
  await submitSettings(h,id,{[countKey]:count});
  await finishSyntheticFlow(h,id,`${platform}:${count}`);
 }
 for(let toponCount=1;toponCount<=16;toponCount++)for(let tradplusCount=1;tradplusCount<=16;tradplusCount++){
  if(toponCount+tradplusCount>20)continue;
  const h=harness(),id=await h.controller.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
  await reachSettings(h,id,['topon','tradplus']);
  await submitSettings(h,id,{toponCount,tradplusCount});
  await finishSyntheticFlow(h,id,`both:${toponCount}+${tradplusCount}`);
 }
});

test('every supported TopOn source size copies the full source and reaches final synthetic creation',{timeout:30000},async()=>{
 for(let sourceCount=1;sourceCount<=16;sourceCount++){
  const h=harness({sourceCount}),id=await h.controller.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
  await reachSettings(h,id,['topon'],{source:true});
  const settings=h.store.card(id);
  assert.equal(settings.config.toponCount,sourceCount,`source:${sourceCount}`);
  assert.equal(stageCard(settings).body.elements.find(e=>e.tag==='form').elements.some(e=>e.name==='toponUnitCount'),false,`source:${sourceCount}`);
  await submitSettings(h,id,{toponRule:'source'});
  await finishSyntheticFlow(h,id,`source:${sourceCount}`);
  const plan=h.store.card(id).plan;
  assert.equal(plan.rules.topon.length,sourceCount,`source:${sourceCount}`);
  assert.deepEqual(plan.rules.topon.map(rule=>rule.sourcePlacement),h.placements.map(unit=>unit.id),`source:${sourceCount}`);
 }
});

test('every rule dropdown option and cross-platform rule combination reaches final synthetic creation',{timeout:30000},async()=>{
 const probe=harness({sourceCount:2}),probeId=await probe.controller.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
 await reachSettings(probe,probeId,['topon','tradplus'],{source:true});
 const card=stageCard(probe.store.card(probeId)),selects=[];
 const walk=value=>{if(!value||typeof value!=='object')return;if(value.tag==='select_static')selects.push(value);for(const child of Object.values(value))if(child&&typeof child==='object')walk(child);};walk(card);
 const topRules=selects.find(item=>item.name==='toponRule').options.map(option=>option.value);
 const tradRules=selects.find(item=>item.name==='tradplusRule').options.map(option=>option.value);
 for(const toponRule of topRules)for(const tradplusRule of tradRules){
  const h=harness({sourceCount:2}),id=await h.controller.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
  await reachSettings(h,id,['topon','tradplus'],{source:true});
  await submitSettings(h,id,{toponRule,tradplusRule,toponCount:2,tradplusCount:4});
  await finishSyntheticFlow(h,id,`${toponRule}+${tradplusRule}`);
 }
});

test('all normal back, correction and skip-source exits remain usable without an early create',async()=>{
 const h=harness({sourceCount:10}),id=await h.controller.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
 await reachSettings(h,id,['topon','tradplus'],{source:true});
 await h.submit(id,'back_to_source');assert.equal(h.store.card(id).stage,'source');assert.equal(h.creates(),0);
 await h.submit(id,'back_prior_source');assert.equal(h.store.card(id).sourcePlatform,'topon');
 await h.submit(id,'source',{sourceId:SOURCE_APP});
 await h.submit(id,'skip_source');
 await submitSettings(h,id,{toponRule:'source',tradplusCount:4});assert.equal(h.store.card(id).stage,'units');
 await h.submit(id,'back_to_settings');assert.equal(h.store.card(id).stage,'settings');assert.equal(h.creates(),0);
 await submitSettings(h,id,{toponRule:'source',tradplusCount:4});
 await h.submit(id,'skip_source');let session=h.store.card(id);assert.equal(session.stage,'units');assert.equal(session.config.sourceId,null);assert.equal(h.creates(),0);
 await h.submit(id,'units',formValues(session));assert.equal(h.store.card(id).stage,'confirm');
 await h.submit(id,'back_to_units');session=h.store.card(id);assert.equal(session.stage,'units');assert.equal(h.creates(),0);
 await h.submit(id,'units',formValues(session));
 await h.submit(id,'confirm',{});assert.equal(h.store.card(id).stage,'confirm');assert.equal(h.creates(),0);
 await h.submit(id,'confirm',{confirmAck:'confirmed'});assert.equal(h.store.card(id).stage,'submitted');assert.equal(h.creates(),1);
});

test('invalid but reachable form combinations fail closed and can be corrected on the same card',async()=>{
 const h=harness(),id=await h.controller.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
 await reachSettings(h,id,['topon','tradplus']);
 await submitSettings(h,id,{toponCount:16,tradplusCount:16});
 assert.equal(h.store.card(id).stage,'settings');assert.equal(h.store.card(id).lastError,'TOO_MANY_PLACEMENTS');assert.equal(h.creates(),0);
 await submitSettings(h,id,{toponCount:16,tradplusCount:4});
 let session=h.store.card(id);assert.equal(session.stage,'units');
 const missing=formValues(session);delete missing.topon_0_name;
 await h.submit(id,'units',missing);assert.equal(h.store.card(id).stage,'units');assert.equal(h.creates(),0);
 await h.submit(id,'units',formValues(h.store.card(id)));assert.equal(h.store.card(id).stage,'confirm');
 await h.submit(id,'confirm',{confirmAck:'confirmed'});assert.equal(h.store.card(id).stage,'submitted');assert.equal(h.creates(),1);
});

test('one shared rule set for a multi-project batch reaches one final synthetic creation entry',async()=>{
 const h=harness({sourceCount:4,batch:true}),id=await h.controller.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
 await h.submit(id,'project',{project:'RM900、RM901',platforms:['topon','tradplus']});
 await h.submit(id,'source',{sourceId:SOURCE_APP});
 await h.submit(id,'skip_source');
 await submitSettings(h,id,{toponRule:'source',tradplusRule:'tradplus_standard_six'});
 await finishSyntheticFlow(h,id,'batch');
 assert.equal(h.store.card(id).plan.projects.length,2);
});
