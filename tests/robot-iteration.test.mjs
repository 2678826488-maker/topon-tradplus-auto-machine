import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRobotSyncMessage, parseRobotSyncEvent, chooseRobotCategory, robotOwnerFromRows, prepareRobotProject, ROBOT_GROUP_ID } from '../src/robot-iteration.mjs';

test('parses one line with two projects and one source',()=>assert.deepEqual(parseRobotSyncMessage('已创建 FR30、FR30B 项目，复制来源：FR18'),[{project:'FR30',source:'FR18'},{project:'FR30B',source:'FR18'}]));
test('accepts a message without spaces around the project keyword',()=>assert.deepEqual(parseRobotSyncMessage('已创建FR30项目，复制来源：FR18B'),[{project:'FR30',source:'FR18B'}]));
test('accepts equivalent unambiguous labels, separators and full-width text',()=>{
 for(const value of ['已创建 FR30 项目，复制来源：FR18','已创建ＦＲ３０项目；复制来源项目为ＦＲ１８。','已建立 FR30 应用，参考项目: FR18','创建完成：FR30，来源应用 FR18','已创建 FR30 项目 复制来源 FR18'])
  assert.deepEqual(parseRobotSyncMessage(value),[{project:'FR30',source:'FR18'}]);
});
test('rejects missing, ambiguous, or multiple sources',()=>{
 for(const value of ['已创建 FR30 项目，复制来源：FR18、FR19','已创建 FR30 项目，复制来源：','已创建 FR30 项目，参考项目：FR18，来源：FR19','已创建 FR30 项目'])
  assert.throws(()=>parseRobotSyncMessage(value));
});
test('keeps an explicit no-source item for a public project-level explanation',()=>assert.deepEqual(parseRobotSyncMessage('已创建 FR30 项目，复制来源：无'),[{project:'FR30',source:null}]));
test('accepts any number of lines and keeps each line sequentially addressable',()=>assert.deepEqual(parseRobotSyncMessage('已创建 FR30, FR30B 项目, 复制来源: FR18\n已创建 FR31 项目，复制来源：FR16B\n已创建 FR32 项目，复制来源：无'),[{project:'FR30',source:'FR18'},{project:'FR30B',source:'FR18'},{project:'FR31',source:'FR16B'},{project:'FR32',source:null}]));
test('does not cap the number of message lines while keeping two projects per line',()=>{
 const content=Array.from({length:12},(_,i)=>`已创建 FR${40+i} 项目，复制来源：FR18`).join('\n');
 assert.equal(parseRobotSyncMessage(content).length,12);
});
test('rejects malformed, duplicate and per-line over-limit commands before I/O',()=>{for(const value of ['', '创建 FR30', '已创建 FR30 FR30 项目，复制来源：FR18', '已创建 FR1、FR2、FR3 项目，复制来源：FR0'])assert.throws(()=>parseRobotSyncMessage(value));});
test('accepts only a bot message in the robot group mentioning this bot',()=>{const now=Date.now(),base={type:'im.message.receive_v1',sender_type:'bot',message_type:'text',chat_type:'group',chat_id:ROBOT_GROUP_ID,sender_id:'ou_worker',message_id:'om_message',create_time:String(now),content:'@_assistant_ 已创建 FR30 项目，复制来源：FR18',mentions:[{id:'ou_self',key:'@_assistant_'}]};assert.deepEqual(parseRobotSyncEvent(base,{selfId:'ou_self',startedAt:now}),{messageId:'om_message',entries:[{project:'FR30',source:'FR18'}]});assert.equal(parseRobotSyncEvent({...base,chat_id:'oc_other'},{selfId:'ou_self',startedAt:now}),null);});
test('uses official defaults and refuses ambiguous TradPlus tools',()=>{assert.deepEqual(chooseRobotCategory('topon',{}),{category:'App',sub_category:'Tools'});assert.deepEqual(chooseRobotCategory('tradplus',{}, {sub_category:[{id:2,pid:1,name_cn:'工具'}]}),{category_id:'2',parent:'1'});assert.throws(()=>chooseRobotCategory('tradplus',{}, {sub_category:[]}),{code:'TRADPLUS_TOOL_CATEGORY_NOT_FOUND'});});
test('credential owner must be unique',()=>{assert.equal(robotOwnerFromRows([{owner:'ou_a',platform:'topon'},{owner:'ou_a',platform:'tradplus'}]),'ou_a');assert.throws(()=>robotOwnerFromRows([{owner:'ou_a',platform:'topon'},{owner:'ou_b',platform:'tradplus'}]),{code:'ROBOT_CREDENTIALS_NOT_CONFIGURED'});});
test('robot TradPlus copies placements without reading traffic groups',async()=>{
 const project={name:'RM900',package:'invalid.synthetic',platform:'tradplus'};
 const api={apps:async()=>[{id:'source',name:'RM899',package:'other.synthetic'}],placements:async()=>[{id:'unit',name:'inter',format:'interstitial',raw:{adseat_label:'normal',share_adseat_uuid:'',cache_num:2,use_frequency:0}}],categories:async()=>({sub_category:[{id:2,pid:1,name_cn:'工具'}]}),tradplusGroups:async()=>{throw Error('GROUP_READ_NOT_ALLOWED');}};
 const live={store:{credentialTag:()=> 'tag'},plan:async(_owner,_prepared,config)=>({config})};
 const result=await prepareRobotProject({owner:'synthetic',entry:{project:'RM900',source:'RM899'},sheets:{projectForIteration:async()=>project},apiFor:async()=>api,live});
 assert.deepEqual(result.plan.config.tradplusUnits,[{name:'inter',sourcePlacement:'unit'}]);
});

test('robot source falls back to the exact material package when app name omits the project code',async()=>{
 const target={name:'RL08B',package:'invalid.synthetic.target',platform:'tradplus'};
 const source={name:'RL08',package:'invalid.synthetic.source',platform:'tradplus'};
 const api={
  apps:async()=>[{id:'source',name:'Location Sharing',package:source.package}],
  placements:async()=>[{id:'unit',name:'inter',format:'interstitial',raw:{adseat_label:'normal',share_adseat_uuid:'',cache_num:2,use_frequency:0}}],
  categories:async()=>({sub_category:[{id:2,pid:1,name_cn:'工具'}]}),
 };
 const sheets={projectForIteration:async name=>name==='RL08B'?target:source};
 const live={store:{credentialTag:()=> 'tag'},plan:async(_owner,_prepared,config)=>({config})};
 const result=await prepareRobotProject({owner:'synthetic',entry:{project:'RL08B',source:'RL08'},sheets,apiFor:async()=>api,live});
 assert.equal(result.source.id,'source');
 assert.deepEqual(result.plan.config.tradplusUnits,[{name:'inter',sourcePlacement:'unit'}]);
});
