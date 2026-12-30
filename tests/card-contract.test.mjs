import test from 'node:test';
import assert from 'node:assert/strict';
import {select,stageCard,validateInteractiveCard,settingsCategoryModes} from '../src/interaction-cards.mjs';
import {classifyCardSendFailure} from '../src/safe-cli.mjs';

const syntheticSettings=()=>({
 id:'0123456789abcdef',rev:7,stage:'settings',
 init:{configured:['topon','tradplus'],toponCategories:{App:['Tools','Business']},templates:[{name:'旧模板',rules:{topon:[{name:'Old',format:'interstitial'}]}}]},
 prepared:{project:{name:'FR900',package:'invalid.synthetic.fixture'},platforms:['topon','tradplus'],workbenchAccounts:[{id:'SYNTHETIC_WB_TOPON',name:'合成 TopOn 工作台',platform:'topon'},{id:'SYNTHETIC_WB_TP',name:'合成 TradPlus 工作台',platform:'tradplus'}],categories:{tradplus:{first_category:[{id:'1',name_cn:'应用'}],sub_category:[{id:'2',pid:'1',name_cn:'工具'}]}}},
 config:{sourceId:null,toponRule:'source',tradplusRule:'template:99',toponCount:2,tradplusCount:6,extra:{topon:{category:'Removed',sub_category:'Removed',direction:'9'},tradplus:{category_id:'999',direction:'9',is_release:'9',is_skip:'9'}},workbenchAccounts:{topon:'REMOVED',tradplus:'REMOVED'}},
});

const collect=(value,tag,result=[])=>{if(!value||typeof value!=='object')return result;if(value.tag===tag)result.push(value);for(const child of Object.values(value))if(child&&typeof child==='object')collect(child,tag,result);return result;};

test('all stale single and multi select defaults are removed before card delivery',()=>{
 const one=select('one','One',[{id:'valid',name:'Valid'}],'removed');
 const many=select('many','Many',[{id:'a',name:'A'},{id:'b',name:'B'}],['a','removed','a'],true,true);
 assert.equal(one.initial_option,undefined);assert.deepEqual(many.selected_values,['a']);
 const card=stageCard(syntheticSettings());
 for(const field of collect(card,'select_static'))assert.equal(field.initial_option===undefined||field.options.some(option=>option.value===field.initial_option),true);
 assert.doesNotThrow(()=>validateInteractiveCard(card));
});

test('settings card contract rejects duplicate names, invalid defaults and oversized payloads locally',()=>{
 const base=stageCard(syntheticSettings());
 const duplicate=structuredClone(base),form=collect(duplicate,'form')[0];form.elements[1].name=form.elements[0].name;
 assert.throws(()=>validateInteractiveCard(duplicate),/CARD_COMPONENT_NAME_INVALID/);
 const invalid=structuredClone(base),field=collect(invalid,'select_static')[0];field.initial_option='missing';
 assert.throws(()=>validateInteractiveCard(invalid),/CARD_INITIAL_OPTION_INVALID/);
 const huge=structuredClone(base);huge.body.elements.push({tag:'markdown',content:'x'.repeat(30000)});
 assert.throws(()=>validateInteractiveCard(huge),/CARD_TOO_LARGE/);
});

test('settings rule selectors are standalone so their selection callback carries option immediately',()=>{
 const card=stageCard(syntheticSettings()),form=collect(card,'form')[0];
 for(const name of ['toponRule','tradplusRule']){
  const root=card.body.elements.find(item=>item.tag==='select_static'&&item.name===name);
  assert.ok(root,name);
  assert.equal(form.elements.some(item=>item.name===name),false);
 }
 assert.ok(form.elements.some(item=>item.name==='toponUnitCount'));
 assert.ok(form.elements.some(item=>item.name==='tradplusUnitCount'));
 assert.doesNotThrow(()=>validateInteractiveCard(card));
});

test('safe card failure classifier distinguishes platform contract and transport outcomes',()=>{
 assert.equal(classifyCardSendFailure({error:{message:'invalid initial_option in interactive card'}}),'CARD_SCHEMA_REJECTED');
 assert.equal(classifyCardSendFailure({error:{message:'payload too large'}}),'CARD_TOO_LARGE');
 assert.equal(classifyCardSendFailure(null,{timedOut:true}),'CARD_SEND_TIMEOUT');
 assert.equal(classifyCardSendFailure(null,{processFailed:true}),'CARD_SEND_PROCESS_FAILED');
 assert.equal(classifyCardSendFailure('Fetch failed: ECONNRESET'),'CARD_SEND_NETWORK_FAILED');
 assert.equal(classifyCardSendFailure('Too many requests: rate limit'),'CARD_RATE_LIMITED');
 assert.equal(classifyCardSendFailure({error:{message:'permission denied'}}),'CARD_API_REJECTED');
});

test('long source lists and maximum combined unit forms are not rejected by invented component counts',()=>{
 const source=syntheticSettings();source.stage='source';source.prepared.apps={topon:Array.from({length:155},(_,index)=>({id:`SYNTHETIC_${index}`,name:`SYNTHETIC_APP_${index}`}))};
 assert.doesNotThrow(()=>validateInteractiveCard(stageCard(source)));
 const units=syntheticSettings();units.stage='units';units.config.toponCount=16;units.config.tradplusCount=4;units.config.toponUnits=[];units.config.tradplusUnits=[];
 assert.doesNotThrow(()=>validateInteractiveCard(stageCard(units)));
});

test('every active private-card stage renders a locally valid contract',()=>{
 const base=syntheticSettings();
 base.prepared.apps={topon:[{id:'SYNTHETIC_APP',name:'SYNTHETIC_APP'}]};base.placements=[{id:'SYNTHETIC_UNIT',name:'SYNTHETIC_UNIT',format:'interstitial'}];
 base.config={sourceId:null,toponRule:'manual',tradplusRule:'manual',toponCount:1,tradplusCount:1,toponUnits:[{name:'TopOn',format:'interstitial'}],tradplusUnits:[{name:'TradPlus',format:'interstitial'}],extra:{topon:{category:'App',sub_category:'Tools',direction:'1',coppa:'1',ccpa:'1'},tradplus:{category_id:'2',direction:'1',is_release:'1',skip_time:'3',countdown_time:'5',is_skip:'1'}},workbenchAccounts:{topon:'none',tradplus:'none'}};
 base.plan={projects:[base.prepared.project],project:base.prepared.project,platforms:['topon','tradplus'],rules:{topon:base.config.toponUnits,tradplus:base.config.tradplusUnits},extra:base.config.extra,workbenchAccounts:{}};
 const stages=['project','credential','source','source_filter','settings','units','confirm','interrupted'];
 for(const stage of stages){const s=structuredClone(base);s.stage=stage;assert.doesNotThrow(()=>validateInteractiveCard(stageCard(s)),stage);}
 const choice=structuredClone(base);choice.stage='project_choice';choice.choices=[{id:'SYNTHETIC_CHOICE',name:'SYNTHETIC_CHOICE'}];assert.doesNotThrow(()=>validateInteractiveCard(stageCard(choice)));
});

test('large combined category sets stay on one page with official category dropdowns',()=>{
 const s=syntheticSettings();
 s.init.toponCategories={App:Array.from({length:60},(_,i)=>`TopOn_${i}`)};
 s.prepared.categories.tradplus={first_category:[{id:'1',name_cn:'App'}],sub_category:Array.from({length:60},(_,i)=>({id:String(i+1),pid:'1',name_cn:`TradPlus_${i}`}))};
 const modes=settingsCategoryModes(s);assert.equal(modes.toponDirect,true);assert.equal(modes.tradplusDirect,true);
 const card=stageCard(s),fields=card.body.elements.find(item=>item.tag==='form').elements;
 assert.ok(fields.some(item=>item.name==='toponCategoryPair'));
 assert.ok(fields.some(item=>item.name==='tradplusCategoryId'));
 assert.ok(!fields.some(item=>item.name==='tradplusParentCategory'));
 assert.ok(!fields.some(item=>item.name==='tradplusSubcategoryName'));
 for(const name of ['toponDirection','tradplusDirection','tradplusSkipTime','tradplusCountdownTime','tradplusIsSkip'])assert.ok(!fields.some(item=>item.name===name));
 assert.doesNotThrow(()=>validateInteractiveCard(card));
});
