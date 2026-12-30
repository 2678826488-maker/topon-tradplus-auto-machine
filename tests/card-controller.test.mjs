import test from 'node:test';
import assert from 'node:assert/strict';
import {Store,LocalError} from '../src/storage.mjs';
import {CardController} from '../src/card-controller.mjs';
import {stageCard,progressCard,defaultToolCategory} from '../src/interaction-cards.mjs';
import {projectKeys} from '../src/planning.mjs';
function harness(){
 const store=new Store(':memory:'),sent=[],publicSent=[],removed=[],jobs=new Map(),bindings=[];let creates=0;
 store.credentialTag=()=> 'SYNTHETIC_TAG';
 const prepared={project:{name:'FR900',package:'invalid.synthetic.fixture',sourceTitle:'FR900'},platforms:['tradplus'],apps:{},workbenchAccounts:[{id:'SYNTHETIC_ACCOUNT',platform:'tradplus',name:'合成账号'}],categories:{tradplus:{first_category:[{id:1,name_cn:'合成一级'}],sub_category:[{id:2,pid:1,name_cn:'合成二级'}]}}};
 const live={store,init:async()=>({configured:['tradplus'],toponCategories:{App:['Tools']},templates:[],jobs:[]}),bindSelected:async(owner,request)=>{assert.equal(owner,'ou_SYNTHETIC_USER');bindings.push(request);return {configured:true};},prepare:async()=>prepared,
 previewToponUnit:async()=>({sourceName:'SYNTHETIC_SOURCE_NAME',format:'interstitial',groupNames:['SYNTHETIC_GROUP']}),
 plan:async(_owner,p,d)=>({project:p.project,platforms:p.platforms,rules:{topon:d.toponUnits,tradplus:d.tradplusUnits},extra:d.extra,workbenchAccounts:Object.fromEntries(Object.entries(d.workbenchAccounts).map(([platform,id])=>[platform,id==='none'?null:id]))}),
 execute:async(owner,plan)=>{creates++;const j={id:'SYNTHETIC_JOB',owner,plan,project:plan.project.name,status:'QUEUED',step:'PREFLIGHT',results:{},sheet:null,synced:false};jobs.set(j.id,j);return j;},view:j=>j};
 store.get=(owner,id)=>{const j=jobs.get(id);if(j?.owner!==owner)throw new LocalError('JOB_NOT_FOUND');return j;};
 const c=new CardController({live,issue:()=> 'http://127.0.0.1:8787/#'+'a'.repeat(43),send:async(chat,owner,card)=>{const messageId='om_SYNTHETIC_'+sent.length;sent.push({chat,owner,card,messageId});return{messageId};},sendPublic:async(chat,card,key)=>{const messageId='om_PUBLIC_SYNTHETIC_'+publicSent.length;publicSent.push({chat,card,key,messageId});return {messageId};},remove:async id=>{removed.push(id);return true;}});
 async function submit(id,action,values={},overrides={}){const s=store.card(id);return c.callback({type:'card.action.trigger',action_tag:'button',operator_id:s.owner,chat_id:s.chat,message_id:s.messageId,action_name:`ca_${s.id}_${s.rev}_${action}`,form_value:JSON.stringify(values),...overrides});}
 async function selectRule(id,name,option,values={},overrides={}){const s=store.card(id);return c.callback({type:'card.action.trigger',action_tag:'select_static',operator_id:s.owner,chat_id:s.chat,message_id:s.messageId,action_name:name,option,form_value:JSON.stringify({...values,[name]:option}),token:'SYNTHETIC_TOKEN',...overrides});}
 return {c,store,sent,publicSent,removed,submit,selectRule,jobs,creates:()=>creates,binds:()=>bindings.length,bindings};
}
test('private card workflow runs in chat, binds actor and sends staged progress without secret inputs',async()=>{
 const h=harness(),id=await h.c.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
 const first=h.store.card(id);
 await h.submit(id,'project',{project:'FR900',platforms:['tradplus']},{operator_id:'ou_OTHER'});
 assert.equal(h.store.card(id).stage,'project');
 await h.submit(id,'project',{project:'FR900',platforms:['tradplus']});assert.equal(h.store.card(id).stage,'source');await h.submit(id,'skip_source');assert.equal(h.store.card(id).stage,'settings');
 const count=h.sent.length;await h.c.callback({type:'card.action.trigger',action_tag:'button',operator_id:first.owner,chat_id:first.chat,message_id:first.messageId,action_name:`ca_${id}_0_project`,form_value:'{}'});assert.equal(h.sent.length,count);
 await h.submit(id,'settings',{tradplusCategoryId:'2',tradplusDirection:'1',tradplusRelease:'1',tradplusUnitCount:'2',tradplusSkipTime:'3',tradplusCountdownTime:'5',tradplusIsSkip:'1',tradplusWorkbench:'none'});
 assert.equal(h.store.card(id).stage,'units');
 const bulk=h.sent.at(-1).card.body.elements.find(e=>e.tag==='form');
 assert.deepEqual(bulk.elements.filter(e=>e.name?.endsWith('_name')).map(e=>e.name),['tradplus_0_name','tradplus_1_name']);
 await h.submit(id,'units',{tradplus_0_name:'testint1',tradplus_0_format:'interstitial',tradplus_1_name:'testopen2',tradplus_1_format:'app_open'});
 assert.equal(h.store.card(id).stage,'confirm');
 assert.equal(h.creates(),0);assert.match(JSON.stringify(h.sent.at(-1).card),/工作台：暂无，不同步/);
 const confirming=h.store.card(id);await h.submit(id,'confirm',{confirmAck:'confirmed'});assert.equal(h.creates(),1);assert.equal(h.store.card(id).stage,'submitted');
 await h.c.callback({type:'card.action.trigger',action_tag:'button',operator_id:confirming.owner,chat_id:confirming.chat,message_id:confirming.messageId,action_name:`ca_${id}_${confirming.rev}_confirm`,form_value:'{"confirm":"yes"}'});assert.equal(h.creates(),1);
 const j=h.jobs.get('SYNTHETIC_JOB');j.status='RUNNING';j.step='TRADPLUS_CREATE_APP';await h.c.poll();
 assert.match(JSON.stringify(h.sent.at(-1).card),/创建 TradPlus 应用/);
 j.status='SUCCESS';j.step='COMPLETE';j.sheet='https://example.invalid/sheet';j.synced=true;await h.c.poll();
 assert.equal(h.store.card(id).finalPrivateRemoved,true);
 assert.equal(h.publicSent.length,1);assert.equal(h.publicSent[0].chat,'oc_SYNTHETIC_GROUP');
 assert.match(JSON.stringify(h.publicSent[0].card),/创建完成/);
 assert.doesNotMatch(JSON.stringify(h.publicSent[0].card),/刷新任务状态|仅补做回填/);
 const done=h.sent.length;await h.c.poll();assert.equal(h.sent.length,done);
 assert.equal(h.publicSent.length,1);
 assert.ok(h.sent.every(m=>m.owner==='ou_SYNTHETIC_USER'&&m.chat==='oc_SYNTHETIC_GROUP'&&m.card.config.enable_forward===false));
 function walk(v){return v&&typeof v==='object'?[v,...Object.values(v).flatMap(walk)]:[];}
 assert.ok(!h.sent.filter(m=>!m.card.body.elements.some(e=>e.tag==='form'&&e.elements.some(x=>x.input_type==='password'))).flatMap(m=>walk(m.card)).some(x=>x.tag==='input'&&/secret|key|bear/i.test(x.name)));
});
test('scope prompt stays private, has two actions, and accepts an old card without a form expiry',async()=>{
 const h=harness(),id=await h.c.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
 const s=h.store.card(id);s.stage='submitted';s.jobId='SYNTHETIC_JOB';s.expires=Date.now()-86400000;h.store.saveCard(s);
 const job={id:s.jobId,owner:s.owner,plan:{project:{name:'RM900'}},status:'WAITING_USER',step:'TRADPLUS_CREATE_PLACEMENT',error_code:'TRADPLUS_APP_SCOPE_DENIED',project:'RM900',results:{tradplus:{appId:'SYNTHETIC_APP',units:[]}},sheet:null,synced:false};
 h.jobs.set(job.id,job);
 const choices=[];h.c.live.decideTradplusScope=async(_owner,_id,choice)=>{choices.push(choice);job.status='RUNNING';return job;};
 await h.c.progress(s,true);
 const body=JSON.stringify(h.sent.at(-1).card);
 assert.match(body,/已授权，继续原任务/);assert.match(body,/跳过本批 TradPlus 广告单元并回填/);
 assert.equal(h.publicSent.length,0);
 await h.submit(id,'scope_skip');assert.deepEqual(choices,['skip']);
 assert.equal(h.store.card(id).stage,'submitted');
});
test('invalid batch input stays on the same private step with a useful error and no public system alarm',async()=>{
 const h=harness(),id=await h.c.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
 const prepare=h.c.live.prepare;h.c.live.prepare=async(...args)=>{projectKeys(args[1].project);return prepare(...args);};
 await h.submit(id,'project',{project:'RM900、bad-value',platforms:['tradplus']});
 assert.equal(h.store.card(id).stage,'project');
 assert.equal(h.store.card(id).lastError,'PROJECT_INVALID');
 assert.equal(h.creates(),0);
 assert.equal(h.publicSent.length,0);
 assert.match(JSON.stringify(h.sent.at(-1).card),/多个项目可用逗号/);
 await h.submit(id,'project',{project:'RM900',platforms:['tradplus']});
 await h.submit(id,'skip_source');
 assert.equal(h.store.card(id).stage,'settings');
 assert.equal(h.creates(),0);
});
test('both platform credentials share one actor-only card without creating resources or retaining secrets',async()=>{
 const h=harness(),id=await h.c.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
 await h.submit(id,'bind_credentials');
 const binding=h.store.card(id);
 assert.equal(binding.stage,'credential');assert.equal(binding.chat,'oc_SYNTHETIC_GROUP');
 const fields=h.sent.at(-1).card.body.elements.find(e=>e.tag==='form').elements.filter(e=>e.tag==='input');
 assert.deepEqual(fields.map(e=>[e.name,e.input_type,e.required]),[['publisher_key','password',false],['bear','password',false],['secret','password',false]]);
 assert.ok(h.sent.every(m=>m.owner==='ou_SYNTHETIC_USER'&&m.chat==='oc_SYNTHETIC_GROUP'));
 const event={type:'card.action.trigger',action_tag:'button',operator_id:binding.owner,chat_id:binding.chat,message_id:binding.messageId,action_name:`ca_${binding.id}_${binding.rev}_credential_submit`,form_value:JSON.stringify({publisher_key:'SYNTHETIC_TOPON',bear:'SYNTHETIC_BEAR',secret:'SYNTHETIC_SECRET'})};
 await h.c.callback({...event,operator_id:'ou_OTHER'});assert.equal(h.binds(),0);
 await h.c.callback({...event,chat_id:'oc_OTHER_GROUP'});assert.equal(h.binds(),0);
 await h.c.callback(event);assert.equal(h.binds(),1);assert.equal(h.creates(),0);
 assert.equal(h.bindings[0].topon.publisher_key,'SYNTHETIC_TOPON');assert.equal(h.bindings[0].tradplus.bear,'SYNTHETIC_BEAR');
 await h.c.callback(event);assert.equal(h.binds(),1);
 assert.equal(h.store.card(binding.id).stage,'project');
 assert.doesNotMatch(JSON.stringify(h.store.card(binding.id))+' '+JSON.stringify(h.sent)+' '+JSON.stringify(h.publicSent),/SYNTHETIC_TOPON|SYNTHETIC_BEAR|SYNTHETIC_SECRET/);
});
test('failed credential validation keeps unified form and never stores secret in cards',async()=>{
 const h=harness(),id=await h.c.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
 await h.submit(id,'bind_credentials');const binding=h.store.card(id);
 const form=h.sent.at(-1).card.body.elements.find(e=>e.tag==='form');
 assert.deepEqual(form.elements.filter(e=>e.tag==='input').map(e=>[e.name,e.input_type]),[['publisher_key','password'],['bear','password'],['secret','password']]);
 h.c.live.bindSelected=async()=>{throw new LocalError('CREDENTIALS_INVALID');};
 await h.c.callback({type:'card.action.trigger',action_tag:'button',operator_id:binding.owner,chat_id:binding.chat,message_id:binding.messageId,action_name:`ca_${binding.id}_${binding.rev}_credential_submit`,form_value:JSON.stringify({bear:'SYNTHETIC_BEAR',secret:'SYNTHETIC_SECRET'})});
 assert.equal(h.store.card(binding.id).stage,'credential');assert.equal(h.creates(),0);
 assert.doesNotMatch(JSON.stringify(h.sent)+' '+JSON.stringify(h.store.card(binding.id))+' '+JSON.stringify(h.publicSent),/SYNTHETIC_BEAR|SYNTHETIC_SECRET/);
});
test('private credential card delivery failure never submits a create',async()=>{
 const h=harness(),id=await h.c.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
 h.c.send=async()=>null;
 await h.submit(id,'bind_credentials');
 assert.equal(h.creates(),0);
 assert.equal(h.publicSent.length,1);
 assert.equal(h.publicSent[0].chat,'oc_SYNTHETIC_GROUP');
});
test('group-private credential form routes by exact message when Feishu omits action metadata',async()=>{
 const h=harness(),id=await h.c.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
 await h.submit(id,'bind_credentials');const binding=h.store.card(id);
 await h.c.callback({type:'card.action.trigger',action_tag:'button',operator_id:binding.owner,chat_id:binding.chat,message_id:binding.messageId,action_name:'',action_value:'{}',form_value:JSON.stringify({bear:'SYNTHETIC_BEAR',secret:'SYNTHETIC_SECRET'})});
 assert.equal(h.binds(),1);assert.equal(h.store.card(binding.id).stage,'project');assert.equal(h.creates(),0);
});
test('source choices use one long searchable dropdown and hide optional full-list search',()=>{
 const s={id:'0123456789abcdef',rev:0,stage:'source',sourcePage:8,prepared:{project:{name:'FR900',package:'invalid.synthetic.fixture'},apps:{topon:Array.from({length:180},(_,i)=>({id:'SYNTHETIC_'+i,name:'FR'+i}))}}};
 const card=stageCard(s),elements=card.body.elements,forms=elements.filter(e=>e.tag==='form');
 assert.equal(forms.length,1);assert.equal(forms[0].elements[0].name,'sourceId');assert.equal(forms[0].elements[0].options.length,155);
 assert.equal(forms[0].elements[0].options[154].value,'SYNTHETIC_154');
 assert.doesNotMatch(JSON.stringify(card),/上一页|下一页|第 \d+ \/ \d+ 页/);
 const search=elements.find(e=>e.tag==='button'&&e.text?.content?.includes('🔍 搜索全部可见应用（可选）'));
 assert.ok(search);assert.ok(elements.indexOf(search)>elements.indexOf(forms[0]));
 assert.match(JSON.stringify(card),/🔍 展开后滚动或搜索来源应用/);
 assert.match(JSON.stringify(card),/仅显示靠前的候选/);
 s.prepared.apps.topon=s.prepared.apps.topon.slice(0,120);
 const withinLimit=stageCard(s);assert.equal(withinLimit.body.elements.filter(e=>e.tag==='form')[0].elements[0].options.length,120);
 assert.doesNotMatch(JSON.stringify(withinLimit),/仅显示靠前的候选/);
 s.stage='source_filter';const filter=stageCard(s);assert.equal(filter.body.elements.filter(e=>e.tag==='form').length,1);assert.match(JSON.stringify(filter),/应用名或 App ID（可选）/);
});
test('source card rejects missing option names instead of showing undefined',()=>{
 const s={id:'0123456789abcdef',rev:0,stage:'source',prepared:{project:{name:'FR900',package:'invalid.synthetic.fixture'},apps:{topon:[{id:'SYNTHETIC_APP'}]}}};
 assert.throws(()=>stageCard(s),/CARD_OPTION_INVALID/);
});
test('optional TopOn source can be skipped and manual units reach final review without a create call',async()=>{
 const h=harness(),id=await h.c.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
 h.c.live.init=async()=>({configured:['topon','tradplus'],toponCategories:{App:['Tools']},templates:[],jobs:[]});
 h.c.live.prepare=async()=>({project:{name:'FR900',package:'invalid.synthetic.fixture'},platforms:['topon','tradplus'],apps:{topon:[{id:'SYNTHETIC_APP',name:'FR899'}]},workbenchAccounts:[],categories:{tradplus:{first_category:[{id:1,name_cn:'合成一级'}],sub_category:[{id:2,pid:1,name_cn:'合成二级'}]}}});
 h.c.live.source=async()=>{throw new Error('SOURCE_READ_NOT_EXPECTED');};
 h.c.live.previewToponUnit=async()=>{throw new Error('SOURCE_PREVIEW_NOT_EXPECTED');};
 await h.submit(id,'project',{project:'FR900',platforms:['topon','tradplus']});
 assert.equal(h.store.card(id).stage,'source');
 const sourceCard=JSON.stringify(h.sent.at(-1).card);
 assert.match(sourceCard,/复制对应类型和流量分组/);assert.match(sourceCard,/跳过来源，手动填写广告位/);
 await h.submit(id,'skip_source');assert.equal(h.store.card(id).stage,'source');await h.submit(id,'skip_source');assert.equal(h.store.card(id).stage,'settings');
 const settingsCard=h.sent.at(-1).card,forms=settingsCard.body.elements.filter(e=>e.tag==='form');
 assert.equal(forms.length,1);assert.match(JSON.stringify(forms[0]),/创建 2 个 TopOn 广告位/);
 assert.match(JSON.stringify(forms[0]),/创建 4 个 TradPlus 广告位/);
 assert.doesNotMatch(JSON.stringify(settingsCard),/"name":"toponCoppa"|"name":"toponCcpa"/);
 await h.submit(id,'settings',{toponUnitCount:'1',toponDirection:'1',toponWorkbench:'none',tradplusUnitCount:'1',tradplusCategoryId:'2',tradplusDirection:'1',tradplusRelease:'1',tradplusSkipTime:'3',tradplusCountdownTime:'5',tradplusIsSkip:'1',tradplusWorkbench:'none'});
 assert.equal(h.store.card(id).stage,'units');
 assert.equal(h.store.card(id).config.extra.topon.sub_category,'Tools');
 assert.equal(h.store.card(id).config.extra.topon.coppa,'1');
 assert.equal(h.store.card(id).config.extra.topon.ccpa,'1');
 const bulk=h.sent.at(-1).card.body.elements.find(e=>e.tag==='form');
 assert.deepEqual(bulk.elements.filter(e=>e.name?.endsWith('_name')).map(e=>e.name),['topon_0_name','tradplus_0_name']);
 await h.submit(id,'units',{topon_0_name:'SYNTHETIC_MANUAL',topon_0_format:'interstitial',tradplus_0_name:'SYNTHETIC_TP',tradplus_0_format:'interstitial'});
 const final=h.store.card(id);assert.equal(final.stage,'confirm');assert.equal(h.creates(),0);
 assert.deepEqual(final.config.toponUnits,[{name:'SYNTHETIC_MANUAL',format:'interstitial'}]);
 const finalCard=h.sent.at(-1).card;assert.match(JSON.stringify(finalCard),/确认并创建真实资源/);
 assert.doesNotMatch(JSON.stringify(finalCard),/是否确认创建/);
});
test('selected TopOn source reaches the same combined settings page',async()=>{
 const h=harness(),id=await h.c.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
 h.c.live.init=async()=>({configured:['topon'],toponCategories:{App:['Tools']},templates:[],jobs:[]});
 h.c.live.prepare=async()=>({project:{name:'FR900',package:'invalid.synthetic.fixture'},platforms:['topon'],apps:{topon:[{id:'SYNTHETIC_APP',name:'FR899'}]},workbenchAccounts:[],categories:{}});
 h.c.live.source=async()=>[{id:'SYNTHETIC_SOURCE_PLACEMENT',name:'SYNTHETIC_OLD',format:'interstitial'}];
 await h.submit(id,'project',{project:'FR900',platforms:['topon']});
 await h.submit(id,'source',{sourceId:'SYNTHETIC_APP'});
 assert.equal(h.store.card(id).stage,'settings');assert.equal(h.creates(),0);
 await h.submit(id,'settings',{toponUnitCount:'1',toponDirection:'1',toponCoppa:'2',toponCcpa:'2'});
 assert.equal(h.store.card(id).stage,'units');
 assert.equal(h.store.card(id).config.extra.topon.coppa,'1');
 assert.equal(h.store.card(id).config.extra.topon.ccpa,'1');
 await h.submit(id,'units',{topon_0_source:'SYNTHETIC_SOURCE_PLACEMENT',topon_0_name:'SYNTHETIC_NEW'});
 assert.equal(h.store.card(id).stage,'confirm');assert.equal(h.creates(),0);
});
test('settings exposes system presets and a TopOn preset remains editable before final confirmation',async()=>{
 const h=harness(),id=await h.c.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
 h.c.live.init=async()=>({configured:['topon'],toponCategories:{App:['Tools']},templates:[],jobs:[]});
 h.c.live.prepare=async()=>({project:{name:'FR900',package:'invalid.synthetic.fixture'},platforms:['topon'],apps:{topon:[]},workbenchAccounts:[],categories:{tradplus:{first_category:[],sub_category:[]}}});
 await h.submit(id,'project',{project:'FR900',platforms:['topon']});
 await h.submit(id,'skip_source');
 const settings=JSON.stringify(h.sent.at(-1).card);
 assert.match(settings,/系统预设：TEST_Inter、Inter（2 个）/);assert.match(settings,/系统预设：Native、Reward、Splash、Inter（4 个）/);assert.match(settings,/系统预设：TEST_Native、TEST_Inter、TEST_Splash、TEST_Reward、Native、Inter、Splash、Reward（8 个）/);
 await h.submit(id,'settings',{toponRule:'topon_basic_four',toponUnitCount:'6',toponCategoryPair:JSON.stringify(['App','Tools']),toponDirection:'1',toponWorkbench:'none'});
 const session=h.store.card(id);assert.equal(session.stage,'units');assert.equal(session.config.toponCount,6);
 assert.deepEqual(session.config.toponUnits.map(unit=>unit.name),['Native','Reward','Splash','Inter']);
 assert.equal(h.creates(),0);assert.match(JSON.stringify(h.sent.at(-1).card),/激励视频/);
});
test('choosing a preset immediately synchronizes the visible total without creating resources',async()=>{
 const h=harness(),id=await h.c.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
 h.c.live.init=async()=>({configured:['topon'],toponCategories:{App:['Tools']},templates:[],jobs:[]});
 h.c.live.prepare=async()=>({project:{name:'FR900',package:'invalid.synthetic.fixture'},platforms:['topon'],apps:{topon:[]},workbenchAccounts:[],categories:{tradplus:{first_category:[],sub_category:[]}}});
 await h.submit(id,'project',{project:'FR900',platforms:['topon']});await h.submit(id,'skip_source');
 await h.selectRule(id,'toponRule','topon_basic_four');
 const session=h.store.card(id);assert.equal(session.stage,'settings');assert.equal(session.config.toponRule,'topon_basic_four');assert.equal(session.config.toponCount,4);assert.equal(h.creates(),0);
 const card=h.sent.at(-1).card,fields=card.body.elements.find(e=>e.tag==='form').elements;
 const standalone=card.body.elements.find(e=>e.tag==='select_static'&&e.name==='toponRule');
 assert.equal(standalone.initial_option,'topon_basic_four');
 assert.equal(fields.some(e=>e.name==='toponRule'),false);
 assert.equal(fields.find(e=>e.name==='toponUnitCount').initial_option,'4');
 assert.match(JSON.stringify(h.sent.at(-1).card),/已同步为 4 个/);
 const sent=h.sent.length;await h.selectRule(id,'toponRule','topon_basic_four');assert.equal(h.sent.length,sent);assert.equal(h.creates(),0);
});
test('standalone presets synchronize each platform while manual mode preserves the chosen count',async()=>{
 const h=harness(),id=await h.c.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
 h.c.live.init=async()=>({configured:['topon','tradplus'],toponCategories:{App:['Tools']},templates:[{name:'合成个人规则',rules:{topon:[{name:'A',format:'interstitial'},{name:'B',format:'app_open'},{name:'C',format:'native'}],tradplus:[{name:'D',format:'banner'}]}}],jobs:[]});
 h.c.live.prepare=async()=>({project:{name:'FR900',package:'invalid.synthetic.fixture'},platforms:['topon','tradplus'],apps:{topon:[]},workbenchAccounts:[],categories:{tradplus:{first_category:[{id:'1',name_cn:'应用'}],sub_category:[{id:'2',pid:'1',name_cn:'工具'}]}}});
 await h.submit(id,'project',{project:'FR900',platforms:['topon','tradplus']});await h.submit(id,'skip_source');
 await h.submit(id,'skip_source');
 let card=h.sent.at(-1).card,form=card.body.elements.find(e=>e.tag==='form');
 assert.ok(card.body.elements.some(e=>e.tag==='select_static'&&e.name==='toponRule'));
 assert.ok(card.body.elements.some(e=>e.tag==='select_static'&&e.name==='tradplusRule'));
 assert.ok(!form.elements.some(e=>e.name==='toponRule'||e.name==='tradplusRule'));
 await h.selectRule(id,'toponRule','topon_test_and_live_eight');
 assert.equal(h.store.card(id).config.toponCount,8);
 await h.selectRule(id,'tradplusRule','tradplus_six');
 assert.equal(h.store.card(id).config.tradplusCount,6);
 await h.selectRule(id,'toponRule','template:0');
 assert.equal(h.store.card(id).config.toponCount,3);
 const s=h.store.card(id);s.config.toponCount=5;h.store.saveCard(s);
 await h.selectRule(id,'toponRule','manual');
 assert.equal(h.store.card(id).config.toponCount,5);
 assert.equal(h.creates(),0);
});
test('a rule select without the expected action name is routed from its form value',async()=>{
 const h=harness(),id=await h.c.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
 h.c.live.init=async()=>({configured:['topon'],toponCategories:{App:['Tools']},templates:[],jobs:[]});
 h.c.live.prepare=async()=>({project:{name:'FR900',package:'invalid.synthetic.fixture'},platforms:['topon'],apps:{topon:[]},workbenchAccounts:[],categories:{tradplus:{first_category:[],sub_category:[]}}});
 await h.submit(id,'project',{project:'FR900',platforms:['topon']});await h.submit(id,'skip_source');
 await h.selectRule(id,'toponRule','topon_test_and_live_eight',{}, {action_name:''});
 const s=h.store.card(id);assert.equal(s.config.toponRule,'topon_test_and_live_eight');assert.equal(s.config.toponCount,8);assert.equal(h.creates(),0);
});
test('a preset total cannot be reduced below its defined units',async()=>{
 const h=harness(),id=await h.c.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
 h.c.live.init=async()=>({configured:['topon'],toponCategories:{App:['Tools']},templates:[],jobs:[]});
 h.c.live.prepare=async()=>({project:{name:'FR900',package:'invalid.synthetic.fixture'},platforms:['topon'],apps:{topon:[]},workbenchAccounts:[],categories:{tradplus:{first_category:[],sub_category:[]}}});
 await h.submit(id,'project',{project:'FR900',platforms:['topon']});await h.submit(id,'skip_source');
 await h.submit(id,'settings',{toponRule:'topon_basic_four',toponUnitCount:'2',toponCategoryPair:JSON.stringify(['App','Tools']),toponWorkbench:'none'});
 const session=h.store.card(id);assert.equal(session.stage,'settings');assert.equal(h.creates(),0);assert.match(JSON.stringify(h.sent.at(-1).card),/广告位总数不能少于所选规则包含的数量/);
});
test('skipping a stale source rule falls back to a valid manual selection',()=>{
 const s={id:'0123456789abcdef',rev:1,stage:'settings',init:{toponCategories:{App:['Tools']},templates:[]},prepared:{project:{name:'FR900',package:'invalid.synthetic.fixture'},platforms:['topon'],workbenchAccounts:[],categories:{tradplus:{first_category:[],sub_category:[]}}},config:{sourceId:null,toponRule:'source',toponCount:2,extra:{},workbenchAccounts:{}}};
 const card=stageCard(s),selects=[];
 const walk=value=>{if(!value||typeof value!=='object')return;if(value.tag==='select_static')selects.push(value);for(const child of Object.values(value))if(typeof child==='object')walk(child);};
 walk(card);
 const rule=selects.find(item=>item.name==='toponRule');assert.equal(rule.initial_option,'manual');
 assert.equal(selects.every(item=>!item.initial_option||item.options.some(option=>option.value===item.initial_option)),true);
});
test('too many source placements returns to source choice instead of trapping the card',async()=>{
 const h=harness(),id=await h.c.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
 h.c.live.init=async()=>({configured:['topon'],toponCategories:{App:['Tools']},templates:[],jobs:[]});
 h.c.live.prepare=async()=>({project:{name:'FR900',package:'invalid.synthetic.fixture'},platforms:['topon'],apps:{topon:[{id:'SYNTHETIC_SOURCE',name:'FR899'}]},workbenchAccounts:[],categories:{}});
 h.c.live.source=async()=>Array.from({length:101},(_,i)=>({id:`SYNTHETIC_${i}`,name:`SYNTHETIC_UNIT_${i}`,format:'interstitial'}));
 await h.submit(id,'project',{project:'FR900',platforms:['topon']});
 await h.submit(id,'source',{sourceId:'SYNTHETIC_SOURCE'});
 assert.equal(h.store.card(id).stage,'source');
 assert.equal(h.store.card(id).lastError,'SOURCE_PLACEMENT_LIMIT');
 assert.equal(h.creates(),0);
 await h.submit(id,'skip_source');
 assert.equal(h.store.card(id).stage,'settings');
});
test('empty source application leaves a usable source choice and skip action',async()=>{
 const h=harness(),id=await h.c.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
 h.c.live.init=async()=>({configured:['topon'],toponCategories:{App:['Tools']},templates:[],jobs:[]});
 h.c.live.prepare=async()=>({project:{name:'FR900',package:'invalid.synthetic.fixture'},platforms:['topon'],apps:{topon:[{id:'SYNTHETIC_SOURCE',name:'FR899'}]},workbenchAccounts:[],categories:{}});
 h.c.live.source=async()=>[];
 await h.submit(id,'project',{project:'FR900',platforms:['topon']});
 await h.submit(id,'source',{sourceId:'SYNTHETIC_SOURCE'});
 assert.equal(h.store.card(id).stage,'source');
 assert.equal(h.store.card(id).lastError,'SOURCE_PLACEMENTS_EMPTY');
 await h.submit(id,'skip_source');
 assert.equal(h.store.card(id).stage,'settings');
 assert.equal(h.creates(),0);
});
test('unsupported copied rule can be skipped on the same card, then edited before final create',async()=>{
 const h=harness(),id=await h.c.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
 h.c.live.init=async()=>({configured:['topon'],toponCategories:{App:['Tools']},templates:[],jobs:[]});
 h.c.live.prepare=async()=>({project:{name:'FR900',package:'invalid.synthetic.fixture'},platforms:['topon'],apps:{topon:[{id:'SYNTHETIC_SOURCE',name:'FR899'}]},workbenchAccounts:[],categories:{}});
 h.c.live.source=async()=>[{id:'SYNTHETIC_UNIT',name:'SYNTHETIC_SOURCE_UNIT',format:'interstitial'}];
 await h.submit(id,'project',{project:'FR900',platforms:['topon']});
 await h.submit(id,'source',{sourceId:'SYNTHETIC_SOURCE'});
 await h.submit(id,'settings',{toponUnitCount:'1',toponDirection:'1'});
 const validPlan=h.c.live.plan;h.c.live.plan=async()=>{throw new LocalError('GROUP_RULE_UNSUPPORTED');};
 await h.submit(id,'units',{topon_0_source:'SYNTHETIC_UNIT',topon_0_name:'SYNTHETIC_TARGET'});
 assert.equal(h.store.card(id).stage,'units');assert.equal(h.store.card(id).lastError,'GROUP_RULE_UNSUPPORTED');
 assert.match(JSON.stringify(h.sent.at(-1).card),/跳过来源，手动填写 TopOn 广告位/);
 await h.submit(id,'skip_source');
 assert.equal(h.store.card(id).stage,'units');assert.equal(h.store.card(id).config.sourceId,null);
 h.c.live.plan=validPlan;
 await h.submit(id,'units',{topon_0_name:'SYNTHETIC_TARGET',topon_0_format:'interstitial'});
 assert.equal(h.store.card(id).stage,'confirm');assert.equal(h.creates(),0);
 await h.submit(id,'back_to_units');assert.equal(h.store.card(id).stage,'units');assert.equal(h.creates(),0);
 await h.submit(id,'back_to_settings');assert.equal(h.store.card(id).stage,'settings');assert.equal(h.creates(),0);
});
test('TopOn source name is the default when the target name is blank',async()=>{
 const h=harness(),id=await h.c.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
 h.c.live.init=async()=>({configured:['topon'],toponCategories:{App:['Tools']},templates:[],jobs:[]});
 h.c.live.prepare=async()=>({project:{name:'FR900',package:'invalid.synthetic.fixture'},platforms:['topon'],apps:{topon:[{id:'SYNTHETIC_APP',name:'FR899'}]},workbenchAccounts:[],categories:{}});
 h.c.live.source=async()=>[{id:'SYNTHETIC_SOURCE_PLACEMENT',name:'SYNTHETIC_SOURCE_NAME',format:'interstitial'}];
 await h.submit(id,'project',{project:'FR900',platforms:['topon']});
 await h.submit(id,'source',{sourceId:'SYNTHETIC_APP'});
 await h.submit(id,'settings',{toponUnitCount:'1',toponDirection:'1'});
 const field=h.sent.at(-1).card.body.elements.find(e=>e.tag==='form').elements.find(e=>e.name==='topon_0_name');
 assert.equal(field.required,false);
 await h.submit(id,'units',{topon_0_source:'SYNTHETIC_SOURCE_PLACEMENT',topon_0_name:''});
 assert.equal(h.store.card(id).stage,'confirm');
 assert.equal(h.store.card(id).config.toponUnits[0].name,'SYNTHETIC_SOURCE_NAME');
 assert.equal(h.creates(),0);
});
test('TopOn source copy keeps every placement even when a stale form count says two',async()=>{
 const h=harness(),id=await h.c.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
 const placements=Array.from({length:10},(_,i)=>({id:`SYNTHETIC_SOURCE_${i+1}`,name:`SYNTHETIC_UNIT_${i+1}`,format:i%2?'app_open':'interstitial'}));
 h.c.live.init=async()=>({configured:['topon'],toponCategories:{App:['Tools']},templates:[],jobs:[]});
 h.c.live.prepare=async()=>({project:{name:'FR900',package:'invalid.synthetic.fixture'},platforms:['topon'],apps:{topon:[{id:'SYNTHETIC_APP',name:'FR899'}]},workbenchAccounts:[],categories:{}});
 h.c.live.source=async()=>placements;
 await h.submit(id,'project',{project:'FR900',platforms:['topon']});
 await h.submit(id,'source',{sourceId:'SYNTHETIC_APP'});
 let session=h.store.card(id);
 assert.equal(session.placements.length,10);
 assert.equal(session.config.toponRule,'source');
 assert.equal(session.config.toponCount,10);
 let fields=h.sent.at(-1).card.body.elements.find(e=>e.tag==='form').elements;
 assert.equal(fields.some(e=>e.name==='toponUnitCount'),false);
 await h.submit(id,'settings',{toponRule:'source',toponUnitCount:'2',toponCategoryPair:JSON.stringify(['App','Tools'])});
 session=h.store.card(id);
 assert.equal(session.stage,'units');
 assert.equal(session.config.toponCount,10);
 fields=h.sent.at(-1).card.body.elements.find(e=>e.tag==='form').elements;
 assert.equal(fields.filter(e=>e.name?.endsWith('_source')).length,0);
 assert.equal(fields.filter(e=>e.name?.endsWith('_name')).length,10);
 const values={};
 placements.forEach((placement,i)=>{values[`topon_${i}_source`]=placement.id;values[`topon_${i}_name`]='';});
 await h.submit(id,'units',values);
 session=h.store.card(id);
 assert.equal(session.stage,'confirm');
 assert.equal(session.plan.rules.topon.length,10);
 assert.deepEqual(session.plan.rules.topon.map(unit=>unit.sourcePlacement),placements.map(unit=>unit.id));
 assert.deepEqual(session.plan.rules.topon.map(unit=>unit.name),placements.map(unit=>unit.name));
 assert.equal(h.creates(),0);
});
test('large TradPlus category list can be resolved on the same settings page',async()=>{
 const h=harness(),id=await h.c.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
 const categories={first_category:[{id:1,name_cn:'合成一级'}],sub_category:Array.from({length:101},(_,i)=>({id:i+1,pid:1,name_cn:`合成二级${i+1}`}))};
 h.c.live.prepare=async()=>({project:{name:'FR900',package:'invalid.synthetic.fixture'},platforms:['tradplus'],apps:{},workbenchAccounts:[],categories:{tradplus:categories}});
 await h.submit(id,'project',{project:'FR900',platforms:['tradplus']});
 await h.submit(id,'skip_source');
 const card=JSON.stringify(h.sent.at(-1).card);
 assert.match(card,/按后台名称填写/);assert.doesNotMatch(card,/下一步：选择子分类/);
 await h.submit(id,'settings',{tradplusUnitCount:'1',tradplusParentCategory:'1',tradplusSubcategoryName:'合成二级42',tradplusDirection:'1',tradplusRelease:'1',tradplusSkipTime:'3',tradplusCountdownTime:'5',tradplusIsSkip:'1'});
 assert.equal(h.store.card(id).stage,'units');assert.equal(h.store.card(id).config.extra.tradplus.category_id,'42');assert.equal(h.creates(),0);
});
test('FR RM VD category defaults choose the unique App Tools entry in both card layouts',()=>{
 const categories={first_category:[{id:'1',name_cn:'游戏',name_en:'Game'},{id:'2',name_cn:'应用',name_en:'App'}],sub_category:[{id:'9',pid:'2',name_cn:'工具',name_en:'Tools'}]};
 for(const project of ['FR900','RM900','VD900']){
  const s={id:'0123456789abcdef',rev:0,stage:'settings',prepared:{project:{name:project,package:'invalid.synthetic.fixture'},platforms:['topon','tradplus'],categories:{tradplus:categories},workbenchAccounts:[]},init:{toponCategories:{App:['Tools']}},config:{extra:{},workbenchAccounts:{}}};
  const fields=stageCard(s).body.elements.find(e=>e.tag==='form').elements;
  assert.equal(fields.find(e=>e.name==='toponCategoryPair').initial_option,JSON.stringify(['App','Tools']));
  assert.equal(fields.find(e=>e.name==='tradplusCategoryId').initial_option,'9');
  assert.ok(!fields.some(e=>['toponCoppa','toponCcpa'].includes(e.name)));
  assert.equal(defaultToolCategory(project,categories)?.id,'9');
 }
 assert.equal(defaultToolCategory('BG900',categories),null);
 const many={...categories,sub_category:[...categories.sub_category,...Array.from({length:100},(_,i)=>({id:String(i+100),pid:'2',name_cn:`合成类别${i}`}))]};
 const s={id:'0123456789abcdef',rev:0,stage:'settings',prepared:{project:{name:'FR900',package:'invalid.synthetic.fixture'},platforms:['tradplus'],categories:{tradplus:many},workbenchAccounts:[]},init:{},config:{extra:{},workbenchAccounts:{}}};
 const fields=stageCard(s).body.elements.find(e=>e.tag==='form').elements;
 assert.equal(fields.find(e=>e.name==='tradplusParentCategory').initial_option,'2');
 assert.equal(fields.find(e=>e.name==='tradplusSubcategoryName').default_value,'工具');
 assert.equal(defaultToolCategory('FR900',{...categories,sub_category:[...categories.sub_category,{id:'10',pid:'2',name_cn:'工具类'}]}),null);
});
test('TradPlus Tools default survives an unchanged selection omitted from callback',async()=>{
 const h=harness(),id=await h.c.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
 h.c.live.prepare=async()=>({project:{name:'RM900',package:'invalid.synthetic.fixture'},platforms:['tradplus'],apps:{},workbenchAccounts:[],categories:{tradplus:{first_category:[{id:'2',name_cn:'应用',name_en:'App'}],sub_category:[{id:'9',pid:'2',name_cn:'工具',name_en:'Tools'}]}}});
 await h.submit(id,'project',{project:'RM900',platforms:['tradplus']});
 await h.submit(id,'skip_source');
 await h.submit(id,'settings',{tradplusUnitCount:'1',tradplusDirection:'1',tradplusRelease:'1',tradplusSkipTime:'3',tradplusCountdownTime:'5',tradplusIsSkip:'1'});
 assert.equal(h.store.card(id).config.extra.tradplus.category_id,'9');
 assert.equal(h.store.card(id).stage,'units');
 assert.equal(h.creates(),0);
});
test('unchanged preselected counts, release settings and unit defaults survive omitted callback values',async()=>{
 const h=harness(),id=await h.c.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
 await h.submit(id,'project',{project:'FR900',platforms:['tradplus']});
 await h.submit(id,'skip_source');
 await h.submit(id,'settings',{tradplusCategoryId:'2',tradplusDirection:'1'});
 const settings=h.store.card(id);
 assert.equal(settings.stage,'units');
 assert.equal(settings.config.tradplusCount,4);
 assert.equal(settings.config.extra.tradplus.is_release,'1');
 assert.equal(settings.config.extra.tradplus.skip_time,'3');
 assert.equal(settings.config.extra.tradplus.countdown_time,'5');
 await h.submit(id,'units',{});
 const preview=h.store.card(id);
 assert.equal(preview.stage,'confirm');
 assert.deepEqual(preview.config.tradplusUnits.map(unit=>unit.name),['testint1','testint2','testopen1','testopen2']);
 assert.deepEqual(preview.config.tradplusUnits.map(unit=>unit.format),['interstitial','interstitial','app_open','app_open']);
 assert.equal(h.creates(),0);
});
test('TopOn unit is previewed and confirmed separately without creating resources',async()=>{
 const h=harness(),id=await h.c.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
 const s=h.store.card(id);s.stage='topon';s.placements=[{id:'SYNTHETIC_PLACEMENT',name:'SYNTHETIC_ONLY',format:'interstitial'}];
 s.prepared={project:{name:'FR900',package:'invalid.synthetic.fixture'},platforms:['topon'],workbenchAccounts:[{id:'SYNTHETIC_ACCOUNT',platform:'topon',name:'合成账号'}]};s.config.sourceId='SYNTHETIC_SOURCE';h.store.saveCard(s);
 const fields={category:'App',direction:'1',coppa:'1',ccpa:'1',workbench:'none'};
 await h.submit(id,'topon',{...fields,unitCount:'1'});
 assert.equal(h.store.card(id).stage,'topon_unit');
 await h.submit(id,'topon_unit',{sourcePlacement:'SYNTHETIC_PLACEMENT',targetName:'SYNTHETIC_NEW_NAME'});
 assert.equal(h.store.card(id).stage,'topon_unit_review');
 assert.equal(h.store.card(id).unitDraft.name,'SYNTHETIC_NEW_NAME');
 assert.deepEqual(h.store.card(id).unitDraft.groupNames,['SYNTHETIC_GROUP']);
 assert.equal(h.creates(),0);
 await h.submit(id,'topon_unit_confirm');assert.equal(h.store.card(id).stage,'confirm');assert.equal(h.creates(),0);
});
test('both platforms configure all placements on one card before one final confirmation',async()=>{
 const h=harness(),id=await h.c.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
 h.c.live.init=async()=>({configured:['topon','tradplus'],toponCategories:{App:['Tools']},templates:[],jobs:[]});
 h.c.live.prepare=async()=>({project:{name:'FR900',package:'invalid.synthetic.fixture'},platforms:['topon','tradplus'],apps:{topon:[{id:'SYNTHETIC_APP',name:'FR899'}]},workbenchAccounts:[],categories:{tradplus:{first_category:[{id:1,name_cn:'合成一级'}],sub_category:[{id:2,pid:1,name_cn:'合成二级'}]}}});
 h.c.live.source=async()=>[
  {id:'SYNTHETIC_SOURCE_1',name:'SYNTHETIC_OLD_1',format:'interstitial'},
  {id:'SYNTHETIC_SOURCE_2',name:'SYNTHETIC_OLD_2',format:'app_open'},
 ];
 await h.submit(id,'project',{project:'FR900',platforms:['topon','tradplus']});
 await h.submit(id,'source',{sourceId:'SYNTHETIC_APP'});
 await h.submit(id,'skip_source');
 await h.submit(id,'settings',{toponUnitCount:'2',toponDirection:'1',tradplusUnitCount:'2',tradplusCategoryId:'2',tradplusDirection:'1',tradplusRelease:'1',tradplusSkipTime:'3',tradplusCountdownTime:'5',tradplusIsSkip:'1'});
 assert.equal(h.store.card(id).stage,'units');
 const card=h.sent.at(-1).card,fields=card.body.elements.find(e=>e.tag==='form').elements;
 assert.deepEqual(fields.filter(e=>e.name?.endsWith('_name')).map(e=>e.name),['topon_0_name','topon_1_name','tradplus_0_name','tradplus_1_name']);
 assert.deepEqual(fields.filter(e=>e.name?.endsWith('_source')).map(e=>e.name),[]);
 assert.match(JSON.stringify(card),/SYNTHETIC&#95;OLD&#95;1.*SYNTHETIC&#95;OLD&#95;2/);
 assert.equal(h.creates(),0);
 await h.submit(id,'units',{topon_0_name:'Inter',topon_0_source:'SYNTHETIC_SOURCE_1',topon_1_name:'test inter',topon_1_source:'SYNTHETIC_SOURCE_2',tradplus_0_name:'testint1',tradplus_0_format:'interstitial',tradplus_1_name:'testopen1',tradplus_1_format:'app_open'});
 const review=h.store.card(id);
 assert.equal(review.stage,'confirm');assert.equal(h.creates(),0);
 assert.deepEqual(review.config.toponUnits.map(u=>u.name),['Inter','test inter']);
 assert.deepEqual(review.config.tradplusUnits.map(u=>u.name),['testint1','testopen1']);
 assert.deepEqual(review.plan.workbenchAccounts,{topon:null,tradplus:null});
 assert.match(JSON.stringify(h.sent.at(-1).card),/Inter.*test inter.*testint1.*testopen1/);
});
test('bulk form keeps entered values on validation error and never creates before final confirmation',async()=>{
 const h=harness(),id=await h.c.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
 await h.submit(id,'project',{project:'FR900',platforms:['tradplus']});
 await h.submit(id,'skip_source');
 await h.submit(id,'settings',{tradplusCategoryId:'2',tradplusDirection:'1',tradplusRelease:'1',tradplusUnitCount:'2',tradplusSkipTime:'3',tradplusCountdownTime:'5',tradplusIsSkip:'1'});
 await h.submit(id,'units',{tradplus_0_name:'SYNTHETIC_DUP',tradplus_0_format:'interstitial',tradplus_1_name:'SYNTHETIC_DUP',tradplus_1_format:'app_open'});
 assert.equal(h.store.card(id).stage,'units');assert.equal(h.creates(),0);
 const retry=h.sent.at(-1).card.body.elements.find(e=>e.tag==='form').elements;
 assert.equal(retry.find(e=>e.name==='tradplus_0_name').default_value,'SYNTHETIC_DUP');
 assert.equal(retry.find(e=>e.name==='tradplus_1_name').default_value,'SYNTHETIC_DUP');
 await h.submit(id,'units',{tradplus_0_name:'SYNTHETIC_DUP',tradplus_0_format:'interstitial',tradplus_1_name:'SYNTHETIC_UNIQUE',tradplus_1_format:'app_open'},{action_name:'',action_value:'{}'});
 assert.equal(h.store.card(id).stage,'confirm');assert.equal(h.creates(),0);
});
test('returning to settings keeps chosen fields and a complete form reaches review without creating',async()=>{
 const h=harness(),id=await h.c.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
 h.c.live.init=async()=>({configured:['topon','tradplus'],toponCategories:{App:['Tools','Business']},templates:[],jobs:[]});
 h.c.live.prepare=async()=>({project:{name:'FR900',package:'invalid.synthetic.fixture'},platforms:['topon','tradplus'],apps:{topon:[]},workbenchAccounts:[],categories:{tradplus:{first_category:[{id:1,name_cn:'应用'}],sub_category:[{id:2,pid:1,name_cn:'工具'},{id:3,pid:1,name_cn:'商务'}]}}});
 await h.submit(id,'project',{project:'FR900',platforms:['topon','tradplus']});
 await h.submit(id,'skip_source');
 await h.submit(id,'skip_source');
 await h.submit(id,'settings',{toponUnitCount:'1',toponCategoryPair:JSON.stringify(['App','Business']),toponDirection:'2',tradplusUnitCount:'1',tradplusCategoryId:'3',tradplusDirection:'0',tradplusRelease:'1',tradplusSkipTime:'2',tradplusCountdownTime:'6',tradplusIsSkip:'0'});
 assert.equal(h.store.card(id).stage,'units');
 await h.submit(id,'back_to_settings');
 const fields=h.sent.at(-1).card.body.elements.find(e=>e.tag==='form').elements;
 assert.equal(fields.find(e=>e.name==='toponCategoryPair').initial_option,JSON.stringify(['App','Business']));
 assert.equal(fields.find(e=>e.name==='tradplusCategoryId').initial_option,'3');
 for(const name of ['toponDirection','tradplusDirection','tradplusSkipTime','tradplusCountdownTime','tradplusIsSkip'])assert.equal(fields.find(e=>e.name===name),undefined);
 await h.submit(id,'settings',{});
 const s=h.store.card(id);assert.equal(s.stage,'units');
 assert.equal(s.config.extra.topon.sub_category,'Business');assert.equal(s.config.extra.tradplus.category_id,'3');
 assert.equal(s.config.extra.topon.direction,'1');assert.deepEqual(s.config.extra.tradplus,{category_id:'3',direction:'1',is_release:'1',skip_time:'3',countdown_time:'5',is_skip:'1'});
 await h.submit(id,'units',{topon_0_name:'SYNTHETIC_TOPON',topon_0_format:'interstitial',tradplus_0_name:'SYNTHETIC_TRADPLUS',tradplus_0_format:'app_open'});
 assert.equal(h.store.card(id).stage,'confirm');assert.equal(h.creates(),0);
});
test('maximum configured unit count stays in one compact form',()=>{
 const s={id:'0123456789abcdef',rev:0,stage:'units',prepared:{project:{name:'FR900',package:'invalid.synthetic.fixture'},platforms:['topon','tradplus']},config:{toponCount:16,tradplusCount:4,sourceId:'SYNTHETIC_APP',toponUnits:[],tradplusUnits:[]},placements:Array.from({length:16},(_,i)=>({id:`SYNTHETIC_SOURCE_${i}`,name:`SYNTHETIC_PLACEMENT_${i}`,format:'interstitial'}))};
 const forms=stageCard(s).body.elements.filter(e=>e.tag==='form');
 assert.equal(forms.length,1);
 assert.equal(forms[0].elements.filter(e=>e.tag==='input'||e.tag==='select_static').length,24);
 assert.equal(forms[0].elements.length,43);
});
test('an oversized copied-source form cannot silently truncate and can switch to manual mode',async()=>{
 const h=harness(),id=await h.c.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
 const s=h.store.card(id);s.stage='settings';s.prepared={project:{name:'FR900',package:'invalid.synthetic.fixture'},platforms:['topon'],workbenchAccounts:[],categories:{tradplus:{first_category:[],sub_category:[]}}};
 s.config.sourceId='SYNTHETIC_APP';s.placements=Array.from({length:100},(_,i)=>({id:'SYNTHETIC_SOURCE_'+i,name:'SYNTHETIC_PLACEMENT_'+i,format:'interstitial'}));h.store.saveCard(s);
 await h.submit(id,'settings',{toponUnitCount:'16',toponDirection:'1'});
 assert.equal(h.store.card(id).stage,'settings');assert.equal(h.store.card(id).lastError,'UNIT_COUNT_INVALID');assert.equal(h.creates(),0);
 await h.submit(id,'skip_source');
 await h.submit(id,'settings',{toponRule:'manual',toponUnitCount:'1',toponDirection:'1'});
 assert.equal(h.store.card(id).stage,'units');assert.equal(h.creates(),0);
});
test('old source filter refreshes the actor-owned list and returns to the long dropdown',async()=>{
 const h=harness(),id=await h.c.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
 const s=h.store.card(id);s.stage='source';s.prepared={project:{name:'FR900',package:'invalid.synthetic.fixture'},apps:{topon:[{id:'SYNTHETIC_1',name:'FR899'},{id:'SYNTHETIC_2',name:'FR901'}]}};h.store.saveCard(s);
 h.c.live.sourceApps=async owner=>{assert.equal(owner,s.owner);return s.prepared.apps.topon;};
 await h.submit(id,'filter_hint');assert.equal(h.store.card(id).stage,'source_filter');
 await h.submit(id,'filter',{filter:'FR901'});assert.equal(h.store.card(id).stage,'source');
 const last=h.sent.at(-1).card.body.elements.filter(x=>x.tag==='form');assert.equal(last.length,1);assert.equal(last[0].elements[0].options.length,1);
 assert.equal(h.creates(),0);
});
test('optional search finds an app beyond the long dropdown limit and never creates',async()=>{
 const h=harness(),id=await h.c.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
 const s=h.store.card(id),full=Array.from({length:190},(_,i)=>({id:`SYNTHETIC_${i}`,name:i===189?'SYNTHETIC_TARGET':`SYNTHETIC_OTHER_${i}`}));
 s.stage='source';s.prepared={project:{name:'FR900',package:'invalid.synthetic.fixture'},apps:{topon:full.slice(0,10)}};h.store.saveCard(s);
 let reads=0;h.c.live.sourceApps=async(owner,requested,{heartbeat})=>{assert.equal(owner,s.owner);assert.equal(requested,'FR900');reads++;await heartbeat();return full;};
 await h.submit(id,'filter_hint');assert.equal(h.store.card(id).stage,'source_filter');
 await h.submit(id,'filter',{filter:'target'});
 assert.equal(reads,1);assert.equal(h.store.card(id).stage,'source');assert.equal(h.store.card(id).sourceFilter,'target');
 let card=h.sent.at(-1).card;assert.equal(card.body.elements.filter(x=>x.tag==='form')[0].elements[0].options[0].value,'SYNTHETIC_189');
 await h.submit(id,'clear_search');assert.equal(h.store.card(id).sourceFilter,'');
 card=h.sent.at(-1).card;assert.equal(card.body.elements.filter(x=>x.tag==='form')[0].elements[0].options.length,155);
 assert.equal(card.body.elements.filter(x=>x.tag==='form')[0].elements[0].options.some(x=>x.value==='SYNTHETIC_189'),false);
 await h.submit(id,'next_sources');assert.equal(h.store.card(id).sourcePage,0); // Legacy button restores the current long-list card.
 assert.equal(h.creates(),0);
});
test('a failed live source search preserves the prior list and keeps search text for retry',async()=>{
 const h=harness(),id=await h.c.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
 const s=h.store.card(id);s.stage='source';s.prepared={project:{name:'FR900',package:'invalid.synthetic.fixture'},apps:{topon:[{id:'SYNTHETIC_OLD',name:'SYNTHETIC_OLD_NAME'}]}};h.store.saveCard(s);
 h.c.live.sourceApps=async()=>{throw new LocalError('PLATFORM_READ_FAILED');};
 await h.submit(id,'search',{searchQuery:'SYNTHETIC_TARGET'});
 const after=h.store.card(id);assert.equal(after.stage,'source');assert.equal(after.sourceFilter??'','');assert.equal(after.searchDraft,'SYNTHETIC_TARGET');assert.equal(after.prepared.apps.topon[0].id,'SYNTHETIC_OLD');assert.equal(h.creates(),0);
 await h.submit(id,'filter_hint');
 assert.equal(h.sent.at(-1).card.body.elements.filter(x=>x.tag==='form')[0].elements[0].default_value,'SYNTHETIC_TARGET');
});
test('a changed owner Key blocks selection from an old source list until refreshed',async()=>{
 const h=harness(),id=await h.c.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
 const s=h.store.card(id);s.stage='source';s.prepared={project:{name:'FR900',package:'invalid.synthetic.fixture'},apps:{topon:[{id:'SYNTHETIC_OLD',name:'FR899'}]},toponCredentialTag:'SYNTHETIC_PREVIOUS_TAG'};h.store.saveCard(s);
 await h.submit(id,'source',{sourceId:'SYNTHETIC_OLD'});
 assert.equal(h.store.card(id).stage,'source');assert.equal(h.store.card(id).lastError,'SOURCE_KEY_CHANGED');assert.equal(h.creates(),0);
 h.c.live.sourceApps=async()=>[{id:'SYNTHETIC_NEW',name:'FR901'}];
 await h.submit(id,'refresh_sources');
 assert.equal(h.store.card(id).prepared.toponCredentialTag,'SYNTHETIC_TAG');
 assert.equal(h.store.card(id).prepared.apps.topon[0].id,'SYNTHETIC_NEW');
 assert.equal(h.creates(),0);
});
test('final creation needs an explicit acknowledgement even when callback omits action metadata',async()=>{
 const h=harness(),id=await h.c.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
 const s=h.store.card(id);s.stage='confirm';s.plan={project:{name:'FR900',package:'invalid.synthetic.fixture'},platforms:['tradplus'],rules:{tradplus:[{name:'SYNTHETIC',format:'interstitial'}]},extra:{tradplus:{}},workbenchAccounts:{tradplus:null}};s.prepared={workbenchAccounts:[]};h.store.saveCard(s);
 assert.equal(h.creates(),0);
 await h.c.callback({type:'card.action.trigger',action_tag:'button',operator_id:s.owner,chat_id:s.chat,message_id:s.messageId,action_name:'',action_value:'{}',form_value:'{}'});
 assert.equal(h.creates(),0);assert.equal(h.store.card(id).stage,'confirm');
 await h.c.callback({type:'card.action.trigger',action_tag:'button',operator_id:s.owner,chat_id:s.chat,message_id:s.messageId,action_name:'',action_value:'{}',form_value:'{"confirmAck":"confirmed"}'});
 assert.equal(h.creates(),1);assert.equal(h.store.card(id).stage,'submitted');
});
test('an incomplete final form stays on review and cannot create',async()=>{
 const h=harness(),id=await h.c.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
 const s=h.store.card(id);s.stage='confirm';s.plan={project:{name:'FR900',package:'invalid.synthetic.fixture'},platforms:['tradplus'],rules:{tradplus:[]},extra:{tradplus:{}},workbenchAccounts:{}};s.prepared={workbenchAccounts:[]};h.store.saveCard(s);
 await h.submit(id,'confirm',{});
 assert.equal(h.creates(),0);assert.equal(h.store.card(id).stage,'confirm');assert.equal(h.store.card(id).lastError,'CONFIRMATION_REQUIRED');
 assert.match(JSON.stringify(h.sent.at(-1).card),/已核对，创建真实资源/);
});

test('callback without action metadata routes only through the exact private message and form',async()=>{
 const h=harness(),id=await h.c.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
 await h.submit(id,'project',{project:'FR900',platforms:['tradplus']},{action_name:'',action_value:'{}'});
 assert.equal(h.store.card(id).stage,'source');assert.equal(h.creates(),0);
 await assert.doesNotReject(h.c.callback({type:'card.action.trigger',action_tag:'button',action_value:'{}',operator_id:'ou_OTHER',chat_id:'oc_SYNTHETIC_GROUP',message_id:'om_UNKNOWN'}));
});
test('processing acknowledgement replaces controls before reading and final response uses same card',async()=>{
 const h=harness(),id=await h.c.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');const original=h.store.card(id).messageId;const updates=[];
 h.c.update=async(token,card)=>{assert.equal(token,'SYNTHETIC_TOKEN');updates.push(card);return true;};
 h.c.live.prepare=async()=>{assert.match(JSON.stringify(updates[0]),/处理中/);assert.ok(!JSON.stringify(updates[0]).includes('form_action_type'));return {project:{name:'FR900',package:'invalid.synthetic'},platforms:['tradplus'],workbenchAccounts:[],categories:{tradplus:{first_category:[{id:'1',name_cn:'应用'}],sub_category:[{id:'2',pid:'1',name_cn:'工具'}]}}};};
 await h.submit(id,'project',{project:'FR900',platforms:['tradplus']},{token:'SYNTHETIC_TOKEN'});
 assert.equal(updates.length,2);assert.equal(h.store.card(id).messageId,original);assert.equal(h.store.card(id).processing,false);assert.match(JSON.stringify(updates[1]),/本步处理成功/);
});
test('rapid repeated confirm callbacks and a second controller cannot create twice',async()=>{
 const h=harness(),id=await h.c.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');let s=h.store.card(id);s.stage='confirm';s.plan={project:{name:'FR900'},platforms:['tradplus'],rules:{tradplus:[]},workbenchAccounts:{}};s.prepared={workbenchAccounts:[]};h.store.saveCard(s);
 let release,entered;const waiting=new Promise(r=>release=r),started=new Promise(r=>entered=r);const execute=h.c.live.execute;
 h.c.live.execute=async(...args)=>{const j=await execute(...args);entered();await waiting;return j;};
 const event={type:'card.action.trigger',action_tag:'button',operator_id:s.owner,chat_id:s.chat,message_id:s.messageId,action_name:'ca_'+id+'_'+s.rev+'_confirm',form_value:'{"confirmAck":"confirmed"}'};
 const first=h.c.callback(event);await started;
 const other=new CardController({live:h.c.live,issue:h.c.issue,send:h.c.send});
 await Promise.all([h.c.callback(event),h.c.callback(event),other.callback(event)]);assert.equal(h.creates(),1);release();await first;assert.equal(h.creates(),1);assert.equal(h.store.card(id).stage,'submitted');
});
test('a new entry retires old forms and failures return a visible message',async()=>{
 const h=harness(),id=await h.c.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');h.c.entryCooldown.clear();const newer=await h.c.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');assert.equal(h.store.card(id).superseded,true);
 h.c.live.prepare=async()=>{throw new LocalError('PROJECT_NOT_FOUND');};await h.submit(newer,'project',{project:'FR900',platforms:['tradplus']});assert.match(JSON.stringify(h.sent.at(-1).card),/未找到该编号/);assert.equal(h.store.card(newer).processing,false);assert.equal(h.creates(),0);
});
test('slow preparation reports each safe phase and then an actionable failure',async()=>{
 const h=harness(),id=await h.c.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
 h.c.live.prepare=async(_owner,_data,{progress})=>{await progress('PROJECT_READ');await progress('TOPON_APPS');throw new LocalError('PROJECT_NOT_FOUND');};
 await h.submit(id,'project',{project:'FR900',platforms:['tradplus']});
 const cards=h.sent.map(x=>JSON.stringify(x.card));
 assert.ok(cards.some(x=>x.includes('正在读取项目资料')));
 assert.ok(cards.some(x=>x.includes('正在核对 TopOn 应用列表')));
 assert.match(cards.at(-1),/未找到该编号/);
 assert.equal(h.store.card(id).processing,false);assert.equal(h.creates(),0);
});
test('stale preparation recovers its private form without starting creation',async()=>{
 const h=harness(),id=await h.c.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
  const s=h.store.card(id);s.processing=true;s.processingAt=Date.now()-660000;s.phaseAt=s.processingAt;h.store.saveCard(s);
  await h.c.poll();assert.equal(h.store.card(id).processing,false);assert.equal(h.creates(),0);assert.equal(h.publicSent.length,0);assert.match(JSON.stringify(h.sent.at(-1).card),/处理被中断/);
});

test('slow active forms stay private; only abandoned final confirmation alerts the group',async()=>{
 for(const stage of ['project','confirm']){
  const h=harness(),id=await h.c.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
   const s=h.store.card(id);s.stage=stage;s.processing=true;s.lastAction=stage==='confirm'?'confirm':'project';s.processingAt=Date.now()-660000;s.phaseAt=s.processingAt;h.store.saveCard(s);
   h.c.busy.add(id);await h.c.poll();assert.equal(h.publicSent.length,0);assert.equal(h.store.card(id).processing,true);h.c.busy.delete(id);
  await h.c.poll();await h.c.poll();
   assert.equal(h.publicSent.length,stage==='confirm'?1:0);assert.equal(h.creates(),0);
  if(stage==='confirm'){
    assert.match(JSON.stringify(h.publicSent[0].card),/最终提交待核查/);
   assert.equal(h.store.card(id).stage,'interrupted');
   assert.match(JSON.stringify(h.sent.at(-1).card),/请勿重新提交/);
  }
 }
});

test('stalled job publishes a safe warning once and still publishes final result',async()=>{
 const h=harness(),id=await h.c.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
 const s=h.store.card(id);s.jobId='SYNTHETIC_JOB';s.stage='submitted';h.store.saveCard(s);
 const j={id:'SYNTHETIC_JOB',owner:s.owner,status:'RUNNING',step:'TRADPLUS_CREATE_APP',updatedAt:Date.now()-240000,project:'FR900',results:{},sheet:null,synced:false};h.jobs.set(j.id,j);
 await h.c.poll();await h.c.poll();assert.equal(h.publicSent.length,1);
 assert.match(JSON.stringify(h.publicSent[0].card),/创建进度异常/);
 j.status='SUCCESS';j.step='COMPLETE';j.updatedAt=Date.now();
 await h.c.poll();assert.equal(h.publicSent.length,2);
 assert.match(JSON.stringify(h.publicSent[1].card),/创建完成/);
});

test('public final result is sent even if the private progress card cannot be updated',async()=>{
 const h=harness(),id=await h.c.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
 const s=h.store.card(id);s.jobId='SYNTHETIC_JOB';s.stage='submitted';h.store.saveCard(s);
 h.jobs.set('SYNTHETIC_JOB',{id:'SYNTHETIC_JOB',owner:s.owner,status:'FAILED',step:'TRADPLUS_CREATE_APP',error_code:'SYNTHETIC_FAILURE',project:'FR900',results:{},sheet:null,synced:false});
 h.c.send=async()=>{throw new Error('SYNTHETIC_PRIVATE_SEND_FAILED');};
 await h.c.poll();assert.equal(h.publicSent.length,1);
 assert.match(JSON.stringify(h.publicSent[0].card),/任务已停止/);
});


test('missing Feishu authorization keeps the project form usable and reports the actual dependency',async()=>{
 const h=harness(),id=await h.c.start('ou_SYNTHETIC_USER','oc_SYNTHETIC_GROUP');
 h.c.live.prepare=async()=>{throw new LocalError('LARK_LOGIN_REQUIRED');};
 await h.submit(id,'project',{project:'FR900',platforms:['tradplus']});
 assert.equal(h.store.card(id).stage,'project');
 assert.equal(h.store.card(id).lastError,'LARK_LOGIN_REQUIRED');
 assert.equal(h.creates(),0);
 assert.match(JSON.stringify(h.sent.at(-1).card),/飞书.*授权/);
 assert.match(JSON.stringify(h.publicSent[0].card),/权限待处理/);
});
