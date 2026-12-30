import { randomBytes } from 'node:crypto';
import { stageCard,progressCard,informationCard,processingCard,toponCategoryRows,tradplusCategoryRows,defaultToponCategoryPair,defaultToolCategory,validateInteractiveCard,settingsCategoryModes } from './interaction-cards.mjs';
import { planHash,DEFAULT_TRADPLUS,presetUnits } from './planning.mjs';
import {publishTerminalResult,publishPublicAlert} from './public-results.mjs';
import { LocalError,requireValue } from './storage.mjs';
const messages={REQUEST_QUEUE_BUSY:'当前请求较多，请稍后再试；尚未开始的操作不会创建资源。',PLATFORM_RATE_LIMITED:'平台暂时限流，已暂停请求，请稍后再试。',CREDENTIALS_REQUIRED:'请先用“首次绑定／更换本人凭证”在本机绑定账号，再刷新状态。',PROJECT_REQUIRED:'请填写项目编号。',PROJECT_INVALID:'请填写有效项目编号；多个项目可用逗号、顿号、分号、斜杠或空格分隔。',PROJECT_DUPLICATE:'同一批次有重复的项目编号，请删除重复项。',PROJECT_BATCH_TOO_LARGE:'单次最多提交 10 个项目，请分批提交。',PROJECT_PACKAGE_DUPLICATE:'多个项目对应同一个正式包名，请核对资料后再提交。',PLATFORMS_INVALID:'请选择至少一个创建平台。',PROJECT_SHEET_NOT_FOUND:'未找到该项目系列的物料信息页签，请检查项目编号。',EXISTING_PACKAGE_REVIEW_REQUIRED:'本人账号已存在相同包名应用，已停止，避免重复创建。',UNIT_COUNT_INVALID:'请选择 1 至 16 个广告位。',TOO_MANY_PLACEMENTS:'两平台合计最多创建 20 个广告位，请减少数量。',TOPON_PARAMETERS_REQUIRED:'请填写完整的 TopOn 分类、方向和合规选项。',TRADPLUS_CATEGORY_REQUIRED:'请选择 TradPlus 分类。',TRADPLUS_CATEGORY_AMBIGUOUS:'TradPlus 二级分类名称未唯一匹配，请按后台名称填写。',TRADPLUS_PARAMETERS_REQUIRED:'请检查 TradPlus 上架、方向和开屏时间设置。',UNIT_NAME_INVALID:'请检查每个广告位名称，最多 100 字。',UNIT_FORMAT_INVALID:'请检查每个广告位类型。',SOURCE_PLACEMENT_REQUIRED:'请检查每个 TopOn 广告位的来源。',PLACEMENT_NAMES_DUPLICATE:'同一平台的广告位名称不能重复，请检查列表。',SOURCE_AB_TEST_UNSUPPORTED:'来源广告位存在实验或待生效分组，请换一个来源。',GROUP_RULE_UNSUPPORTED:'来源广告位含有当前无法安全复制的流量分组规则，请更换来源广告位，或返回上一步跳过来源并手填广告位。',GROUP_RULE_CONTEXT_DEPENDENT:'来源广告位含有依赖原应用配置的流量分组规则，不能直接复制；请更换来源广告位，或跳过来源并手填广告位。',CARD_OPTION_LIMIT:'选项较多，请缩小来源范围。',PROJECT_NOT_FOUND:'未找到该编号的资料，请检查编号。',WORKBENCH_ACCOUNT_SELECTION_REQUIRED:'所选工作台账号不可用，请选择“暂无”或联系管理员。',DUPLICATE_JOB:'该项目已有提交任务，不会重复创建。'};
messages.CREDENTIALS_REQUIRED='请先点击“绑定或更新平台凭证”在群内仅本人可见卡片完成绑定。';
messages.CREDENTIALS_INVALID='凭证未填完整，请检查后重新提交。';
messages.LARK_SCOPE_REQUIRED='服务器尚未获得飞书表格所需权限，请联系管理员完成应用权限审核后再重试；这不是 TopOn 或 TradPlus Key 问题。';
messages.LARK_LOGIN_REQUIRED='服务器的飞书用户授权尚未完成，请完成授权后再重试；这不是平台 Key 问题。';
messages.LARK_USER_REAUTHORIZE='服务器的飞书用户授权已失效，请重新授权后再重试。';
messages.LARK_WORKSPACE_BINDING_REQUIRED='服务器的飞书工作区绑定尚未完成，请联系管理员处理后再重试。';
messages.CREDENTIALS_EMPTY='请至少填写一个平台的凭证；已绑定平台不需要更换时可以直接返回项目页。';
messages.TRADPLUS_CREDENTIALS_INCOMPLETE='TradPlus API Key 和 Secret 需同时填写；留空则保持原凭证。';
messages.ACCOUNT_BUSY='当前账号仍有创建任务在运行，请等任务结束后更换凭证。';
messages.CARD_SEND_FAILED='仅本人可见卡片发送失败，请稍后重试或联系管理员。';
messages.TOPON_CATEGORY_AMBIGUOUS='TopOn 二级分类名称未唯一匹配，请按后台名称填写。';
messages.CARD_SCHEMA_INVALID='卡片结构校验失败，本次未创建平台资源。';
messages.CARD_INITIAL_OPTION_INVALID='卡片保留了已失效的旧选项，本次未创建平台资源。';
messages.CARD_COMPONENT_NAME_INVALID='卡片字段标识冲突，本次未创建平台资源。';
messages.CARD_FORM_INVALID='卡片表单结构无效，本次未创建平台资源。';
messages.CARD_SCHEMA_REJECTED='飞书拒绝了卡片结构，本次未创建平台资源。';
messages.CARD_API_REJECTED='飞书未接受本次卡片发送，本次未创建平台资源。';
messages.CARD_SEND_TIMEOUT='飞书卡片发送确认较慢，当前页面已保留；请稍后继续操作。';
messages.CARD_SEND_PROCESS_FAILED='本机卡片发送进程异常，本次未创建平台资源。';
messages.CARD_SEND_NETWORK_FAILED='飞书卡片发送网络异常，当前页面已保留，请稍后重试。';
messages.CARD_RATE_LIMITED='飞书卡片发送暂时限流，当前页面已保留，请稍后重试。';
messages.CARD_SEND_RESPONSE_TOO_LARGE='飞书卡片发送响应异常，本次未创建平台资源。';
messages.CARD_OPTION_INVALID='卡片候选项不完整，本次未创建平台资源。';
messages.DUPLICATE_OPTIONS='卡片候选项重复，本次未创建平台资源。';
messages.PUBLISHED_STORE_DETAILS_REQUIRED='本批次有项目未填写商店 URL 或域名，不能选择“已上架 Google Play”；请选“未上架”或补齐源表资料。';
messages.SOURCE_PLACEMENT_LIMIT='所选来源应用的广告位超过卡片选项上限，请换一个来源应用，或跳过来源后手填广告位。';
messages.SOURCE_PLACEMENTS_EMPTY='所选来源应用没有可复制的广告位，请换一个来源应用，或跳过来源后手填广告位。';
messages.CONFIRMATION_REQUIRED='请先核对项目、包名和广告位，并选择“已核对，创建真实资源”。';
messages.CARD_TOO_LARGE='来源广告位较多，当前数量无法放入一张卡片；请减少 TopOn 广告位数量、换来源应用，或跳过来源后手填。';
messages.DIRECTION_REQUIRED='请选择两平台各自的屏幕方向，再继续。';
messages.SOURCE_APP_REQUIRED='请选择一个来源应用，或点击“跳过来源”手动填写广告位。';
messages.STORE_URL_INVALID='所选已上架状态需要有效的商店链接；请核对源表，或返回参数页选“未上架”。';
messages.STORE_PACKAGE_MISMATCH='商店链接中的包名与项目包名不一致；请核对源表，或返回参数页选“未上架”。';
messages.PLAN_EXPIRED='最终确认的资料与当前计划不一致；请返回修改广告位，再重新预览并确认。';
messages.SOURCE_KEY_CHANGED='所选平台的 Key 已更换，请先点击“搜索全部可见应用”或“刷新当前 Key 应用列表”。';
messages.TRADPLUS_PLACEMENT_UNSUPPORTED='来源包含暂不支持安全复制的广告位类型或特殊设置，请选择其他来源，或跳过并手动填写。';
messages.TRADPLUS_GROUP_UNSUPPORTED='来源包含暂不支持安全复制的特殊分组，请选择其他来源，或跳过并手动填写。';
messages.TRADPLUS_GROUP_AB_UNSUPPORTED='来源包含实验分组，暂不能安全复制；请选择其他来源，或跳过并手动填写。';
messages.TRADPLUS_GROUP_RULE_UNSUPPORTED='来源包含暂不支持的分组规则；请选择其他来源，或跳过并手动填写。';
messages.TRADPLUS_GROUP_ORDER_UNCONFIRMED='来源有多个自定义分组，暂无法确认它们的优先级；请选择其他来源，或跳过并手动填写。';
messages.TRADPLUS_GROUP_RULE_INVALID='来源的分组规则不完整，暂不能安全复制；请选择其他来源，或跳过并手动填写。';
messages.TRADPLUS_GROUPS_INVALID='来源的分组信息不完整，暂不能安全复制；请选择其他来源，或跳过并手动填写。';
messages.RULE_COUNT_TOO_SMALL='广告位总数不能少于所选规则包含的数量；如不使用该规则，请改选“手动配置”。';
const publicSystemErrors=new Set(['LARK_REQUEST_FAILED','LARK_NETWORK_FAILED','LARK_SCOPE_REQUIRED','LARK_LOGIN_REQUIRED','LARK_USER_REAUTHORIZE','LARK_WORKSPACE_BINDING_REQUIRED','LARK_API_REJECTED','PLATFORM_READ_FAILED','CARD_SEND_FAILED','CARD_FEEDBACK_FAILED','CARD_SCHEMA_REJECTED','CARD_API_REJECTED','CARD_SEND_PROCESS_FAILED']);
const parse=v=>typeof v==='string'?JSON.parse(v):v;
const list=v=>Array.isArray(v)?v.map(String):typeof v==='string'?[v]:[];
export class CardController {
 constructor({live,issue,send,sendPublic=async()=>null,remove=async()=>{},update=async()=>false,status=async()=>{}}){this.live=live;this.store=live.store;this.issue=issue;this.send=send;this.sendPublic=sendPublic;this.remove=remove;this.status=status;this.update=update;this.replies=new Map();this.busy=new Set();this.starting=new Set();this.entryCooldown=new Map();this.polling=false;}
 async publish(s,card){
  validateInteractiveCard(card);
  const reply=this.replies.get(s.id);
  if(reply&&reply.remaining>0&&reply.messageId===s.messageId){reply.remaining--;if(await this.update(reply.token,card)){this.store.saveCard(s);await this.status('CARD_FEEDBACK','SUCCESS');return;}}
  const receipt=await this.send(s.chat,s.owner,card);requireValue(receipt?.messageId,'CARD_SEND_FAILED');
  const old=s.messageId;s.messageId=receipt.messageId;this.store.saveCard(s);
  if(old&&old!==s.messageId){try{if(await this.remove(old)!==true)await this.status('CARD_CLEANUP','FAILED','CARD_REMOVE_FAILED');}catch{await this.status('CARD_CLEANUP','FAILED','CARD_REMOVE_FAILED');}}
  await this.status('PRIVATE_ENTRY_CARD','SUCCESS');
 }
 async render(s,error,notice){
  await this.publish(s,stageCard(s,{error,notice}));
 }
 async syncRuleSelection(event){
  if(![event.operator_id,event.chat_id,event.message_id].every(v=>typeof v==='string'&&v.length>0)){await this.status('CARD_ACTION','FAILED','CARD_ROUTE_NOT_MATCHED');return;}
  const s=this.store.cardForMessage(event.operator_id,event.chat_id,event.message_id);
  if(!s||s.stage!=='settings'||s.owner!==event.operator_id||s.chat!==event.chat_id||s.messageId!==event.message_id||s.superseded||s.jobId){await this.status('CARD_ACTION','FAILED','CARD_ROUTE_NOT_MATCHED');return;}
  if(this.busy.has(s.id)||s.processing){await this.status('CARD_DUPLICATE','SUCCESS');return;}
  let values={};try{values=parse(event.form_value||'{}')||{};}catch{}
  const nested=values[`form_${s.id}_${s.rev}`];if(nested&&typeof nested==='object')values=nested;
  const option=String(event.option||'');let platform=event.action_name==='toponRule'?'topon':event.action_name==='tradplusRule'?'tradplus':null;
  if(!platform){
   const byValue=s.prepared.platforms.filter(p=>Object.hasOwn(values,`${p}Rule`)&&(!option||String(values[`${p}Rule`])===option));
   if(byValue.length===1)platform=byValue[0];
  }
  if(!platform&&option){
   if(option.startsWith('topon_'))platform='topon';else if(option.startsWith('tradplus_'))platform='tradplus';
   else{
    const valid=s.prepared.platforms.filter(p=>presetUnits(p,option)||/^template:\d+$/.test(option)&&Array.isArray(s.init.templates?.[Number(option.slice(9))]?.rules?.[p]));
    const changed=valid.filter(p=>s.config?.[`${p}Rule`]!==option);if(changed.length===1)platform=changed[0];else if(valid.length===1)platform=valid[0];
   }
  }
  if(!platform)return false;
  const selected=String(values[`${platform}Rule`]??option);let ruleCount=null;
  if(selected==='source')ruleCount=Array.isArray(platform==='topon'?s.placements:s.tradplusPlacements)?(platform==='topon'?s.placements:s.tradplusPlacements).length:0;
  else if(selected!=='manual'){
   const preset=presetUnits(platform,selected);
   if(preset)ruleCount=preset.length;
   else{
    const match=selected.match(/^template:(\d+)$/),rules=match?s.init.templates?.[Number(match[1])]?.rules?.[platform]:null;
    if(Array.isArray(rules)&&rules.length)ruleCount=rules.length;else{await this.status('CARD_ACTION','FAILED','RULE_PRESET_INVALID');return;}
   }
  }
  if(selected==='source'&&(!(platform==='topon'?s.config?.sourceId:s.config?.tradplusSourceId)||ruleCount<1)){await this.status('CARD_ACTION','FAILED','RULE_PRESET_INVALID');return true;}
  if(ruleCount!==null&&(!Number.isInteger(ruleCount)||ruleCount<1||ruleCount>16)){await this.status('CARD_ACTION','FAILED','UNIT_COUNT_INVALID');return true;}
  const countKey=`${platform}Count`,ruleKey=`${platform}Rule`;
  if(s.config?.[ruleKey]===selected&&(ruleCount===null||s.config?.[countKey]===ruleCount)){await this.status('CARD_RULE_SYNC','SUCCESS');return true;}
  const original=structuredClone(s);s.rev++;s.config={...s.config,[ruleKey]:selected,...(ruleCount===null?{}:{[countKey]:ruleCount})};
  if(!this.store.claimCard(original,s)){await this.status('CARD_DUPLICATE','SUCCESS');return true;}
  this.busy.add(s.id);if(event.token)this.replies.set(s.id,{token:event.token,messageId:s.messageId,remaining:2});
  try{
   const notice=ruleCount===null?`已切换为${selected==='manual'?'手动配置':'来源复制'}；广告位总数保持不变。`:`已同步为 ${ruleCount} 个广告位；如需追加，可将总数调大。`;
   await this.render(s,undefined,notice);await this.status('CARD_RULE_SYNC','SUCCESS');
  }catch(error){this.store.saveCard(original);await this.status('CARD_RULE_SYNC','FAILED',error instanceof LocalError?error.code:'CARD_SEND_FAILED');}
  finally{this.replies.delete(s.id);this.busy.delete(s.id);}
  return true;
 }
 async start(owner,chat){
  if(this.starting.has(owner)||Date.now()-(this.entryCooldown.get(owner)||0)<15000)return;
  this.starting.add(owner);this.entryCooldown.set(owner,Date.now());
  try{
  const s={id:randomBytes(8).toString('hex'),owner,chat,rev:0,stage:'project',init:await this.live.init(owner),data:{},config:{extra:{},workbenchAccounts:{}}};
  const old=this.store.openCards(owner,chat);
  await this.render(s);
  for(const prior of old){prior.superseded=true;this.store.saveCard(prior);try{await this.remove(prior.messageId);}catch{}}
  return s.id;
  }finally{this.starting.delete(owner);}
 }
 async callback(event){
  if(event.type!=='card.action.trigger')return;
  if(event.action_tag==='select_static'){await this.syncRuleSelection(event);return;}
  if(event.action_tag!=='button')return;
  await this.status('CARD_CALLBACK_RECEIVED','SUCCESS');
  if(![event.operator_id,event.chat_id,event.message_id].every(v=>typeof v==='string'&&v.length>0)){await this.status('CARD_ACTION','FAILED','CARD_ROUTE_NOT_MATCHED');return;}
  let id,rev,action,f={};
  try{f=parse(event.form_value||'{}')||{};}catch{await this.status('CARD_ACTION','FAILED','CARD_FORM_INVALID');return;}
  try{
   const match=String(event.action_name||'').match(/^ca_([0-9a-f]{16})_(\d+)_([a-z_]+)$/);
   if(match){[,id,rev,action]=match;rev=Number(rev);}
   else{const v=event.action_value?parse(event.action_value):null;id=v?.session;rev=v?.revision;action=v?.action;}
  }catch{}
  if(id&&Number.isInteger(Number(rev))&&action){
   const formName=`form_${id}_${rev}${action==='search'?'_search':''}`;
   if(f?.[formName]&&typeof f[formName]==='object')f=f[formName];
  }
  let s=typeof id==='string'?this.store.card(id):null;
  if(!s&&!id){
   s=this.store.cardForMessage(event.operator_id,event.chat_id,event.message_id);
   if(s){const searchForm=f['form_'+s.id+'_'+s.rev+'_search'];const nested=f['form_'+s.id+'_'+s.rev];
    if(searchForm&&typeof searchForm==='object'){f=searchForm;action='search';}
    else if(nested&&typeof nested==='object')f=nested;
    const route={project:['project','project'],credential:['publisher_key','credential_submit'],project_choice:['projectChoice','project_choice'],source:['sourceId','source'],source_filter:['filter','filter'],settings:['toponUnitCount','settings'],topon:['unitCount','topon'],topon_sub:['sub_category','topon_sub'],topon_unit:['targetName','topon_unit'],tradplus:['unitCount','tradplus'],tradplus_sub:['category_id','tradplus_sub'],tradplus_unit:['targetName','tradplus_unit'],confirm:['confirmAck','confirm']}[s.stage];
    if(s.stage==='source'&&Object.hasOwn(f,'searchQuery'))action='search';else if(s.stage==='confirm'&&f.confirmAck==='confirmed')action='confirm';else if(s.stage==='settings'&&(Object.hasOwn(f,'toponUnitCount')||Object.hasOwn(f,'tradplusUnitCount')))action='settings';else if(s.stage==='units'&&(Object.hasOwn(f,'topon_0_name')||Object.hasOwn(f,'tradplus_0_name')))action='units';else if(route&&Object.hasOwn(f,route[0]))action=route[1];
    if(s.stage==='credential'&&['publisher_key','bear','secret'].some(key=>Object.hasOwn(f,key)))action='credential_submit';
    if(action){id=s.id;rev=s.rev;}else{s=null;}
   }
  }
  if(!s||s.owner!==event.operator_id||s.chat!==event.chat_id||s.messageId!==event.message_id){await this.status('CARD_ACTION','FAILED','CARD_ROUTE_NOT_MATCHED');return;}
  if(this.busy.has(id)||s.processing||s.rev!==rev||s.superseded){await this.status('CARD_DUPLICATE','SUCCESS');return;}
  if(this.busy.size>=2){await this.send(s.chat,s.owner,informationCard('当前请求较多','本次尚未提交创建，请稍后点击原卡片重试。'));await this.status('BOT_HANDLER','FAILED','REQUEST_QUEUE_BUSY');return;}
  const allowed={project:['project','refresh','bind_credentials'],credential:['credential_submit','back_to_project'],project_choice:['project_choice'],source:['source','search','clear_search','refresh_sources','skip_source','prev_sources','next_sources','filter_hint','back_prior_source'],source_filter:['filter','back_sources','skip_source'],settings:['settings','back_to_source','back_to_project'],units:['units','back_to_settings','skip_source'],topon:['topon'],topon_sub:['topon_sub'],topon_unit:['topon_unit'],topon_unit_review:['topon_unit_confirm','topon_unit_back'],tradplus:['tradplus'],tradplus_sub:['tradplus_sub'],tradplus_unit:['tradplus_unit'],tradplus_unit_review:['tradplus_unit_confirm','tradplus_unit_back'],confirm:['confirm','back_to_units'],submitted:['status','retry','scope_retry','scope_skip']};
  if(!allowed[s.stage]?.includes(action)){await this.status('CARD_ACTION','FAILED','CARD_STAGE_MISMATCH');return;}
  const original=structuredClone(s);s.rev++;s.processing=true;s.processingAt=Date.now();s.phase='REQUEST_ACCEPTED';s.lastAction=action;delete s.lastError;
  if(!this.store.claimCard(original,s)){await this.status('CARD_DUPLICATE','SUCCESS');return;}
  this.busy.add(id);if(event.token)this.replies.set(id,{token:event.token,messageId:s.messageId,remaining:2});
  try{
   await this.publish(s,processingCard(action));
   await this.status('CARD_REQUEST_ACCEPTED','SUCCESS');
   if(action==='refresh'){s.init=await this.live.init(s.owner);}
   else if(action==='back_to_project'){s.stage='project';}
   else if(action==='back_to_source'){s.sourcePlatform=s.prepared.platforms.includes('tradplus')?'tradplus':'topon';s.sourceFilter='';s.stage='source';}
   else if(action==='back_prior_source'){requireValue(s.sourcePlatform==='tradplus'&&s.prepared.platforms.includes('topon'),'CARD_STAGE_MISMATCH');s.sourcePlatform='topon';s.sourceFilter='';s.stage='source';}
   else if(action==='back_to_settings'){s.stage='settings';}
   else if(action==='back_to_units'){s.stage='units';}
   else if(action==='bind_credentials'){
    s.stage='credential';
   }else if(action==='credential_submit'){
    await this.live.bindSelected(s.owner,{topon:{publisher_key:f.publisher_key},tradplus:{bear:f.bear,secret:f.secret}});
    s.init=await this.live.init(s.owner);s.stage='project';
   }
   else if(action==='project'){
    s.data={project:String(f.project??s.data?.project??'').trim(),platforms:list(f.platforms??s.data?.platforms??s.init.configured)};
    await this.prepare(s);
   }else if(action==='project_choice'){
    const choice=String(f.projectChoice||'');
    if(s.choiceFor){s.data.projectChoices??={};s.data.projectChoices[s.choiceFor]=choice;}
    else s.data.projectChoice=choice;
    await this.prepare(s);
   }
   else if(action==='filter_hint')s.stage='source_filter';
   else if(action==='back_sources')s.stage='source';
   else if(action==='clear_search'){s.sourceFilter='';s.searchDraft='';s.sourcePage=0;}
   else if(['filter','search','refresh_sources'].includes(action)){
    if(action!=='refresh_sources')s.searchDraft=String(action==='search'?f.searchQuery??'':f.filter??'').trim().slice(0,100);
    const platform=s.sourcePlatform||'topon',credentialTag=this.store.credentialTag(s.owner,platform);
    const apps=await this.live.sourceApps(s.owner,s.prepared.project.name,{platform,heartbeat:()=>{s.phaseAt=Date.now();this.store.saveCard(s);}});
    requireValue(this.store.credentialTag(s.owner,platform)===credentialTag,'ACCOUNT_CHANGED');
    s.prepared.apps[platform]=apps;s.prepared[`${platform}CredentialTag`]=credentialTag;s.sourceFilter=action==='refresh_sources'?s.sourceFilter||'':s.searchDraft;
    s.searchDraft=null;s.sourcePage=0;s.stage='source';
   }
   else if(action==='next_sources'||action==='prev_sources')s.sourcePage=0; // Old card controls reopen the new long list.
   else if(action==='skip_source'){
    const fromUnits=s.stage==='units',platform=fromUnits?'topon':s.sourcePlatform||'topon';
    if(platform==='topon'){s.config.sourceId=null;s.config.toponRule='manual';s.placements=[];}else{s.config.tradplusSourceId=null;s.config.tradplusRule='manual';s.tradplusPlacements=[];}
    if(fromUnits){s.config.toponUnits=[];if(s.unitsDraft)delete s.unitsDraft.topon;s.stage='units';}
    else this.nextSource(s,platform);
   }
   else if(action==='source'){
    const platform=s.sourcePlatform||'topon',tag=s.prepared[`${platform}CredentialTag`];
    if(tag)requireValue(this.store.credentialTag(s.owner,platform)===tag,'SOURCE_KEY_CHANGED');
    requireValue(s.prepared.apps[platform].some(a=>a.id===f.sourceId),'SOURCE_APP_REQUIRED');
    const placements=await this.live.source(s.owner,f.sourceId,platform);
    if(tag)requireValue(this.store.credentialTag(s.owner,platform)===tag,'SOURCE_KEY_CHANGED');
    requireValue(placements.length>0,'SOURCE_PLACEMENTS_EMPTY');
    requireValue(placements.length<=16,'SOURCE_PLACEMENT_LIMIT');
    if(platform==='topon'){s.config.sourceId=f.sourceId;s.config.toponRule='source';s.config.toponCount=placements.length;s.config.toponUnits=[];s.placements=placements;}
    else{s.config.tradplusSourceId=f.sourceId;s.config.tradplusRule='source';s.config.tradplusCount=placements.length;s.tradplusPlacements=placements;s.config.tradplusUnits=placements.map(u=>({name:u.name,format:u.format,sourcePlacement:u.id}));}
    this.nextSource(s,platform);
   }else if(action==='settings'){
    const selected=s.prepared.platforms,next={...s.config,extra:{...s.config.extra},workbenchAccounts:{...s.config.workbenchAccounts}},modes=settingsCategoryModes(s);
    const count=(value)=>{const n=Number(value);requireValue(Number.isInteger(n)&&n>=1&&n<=16,'UNIT_COUNT_INVALID');return n;};
    const chosenUnits=(platform,value)=>{
     if(value==='manual'||value==='source')return [];
     const system=presetUnits(platform,value);if(system)return system;
     const match=String(value).match(/^template:(\d+)$/),template=match?s.init.templates?.[Number(match[1])]:null;
     requireValue(Array.isArray(template?.rules?.[platform])&&template.rules[platform].length,'RULE_PRESET_INVALID');
     return structuredClone(template.rules[platform]).map(unit=>{const copy={...unit};delete copy.sourcePlacement;delete copy.sourceName;return copy;});
    };
    if(selected.includes('topon')){
     const rule=String(f.toponRule??s.config?.toponRule??(s.config?.sourceId?'source':'manual'));
     const units=chosenUnits('topon',rule);
     if(rule==='source'){
      requireValue(s.config?.sourceId&&Array.isArray(s.placements)&&s.placements.length>0,'SOURCE_PLACEMENTS_EMPTY');
      next.toponRule='source';next.toponCount=count(s.placements.length);next.toponUnits=[];
     }else{
      const requested=count(f.toponUnitCount??s.config?.toponCount??'2');requireValue(requested>=units.length,'RULE_COUNT_TOO_SMALL');next.toponRule=rule;next.toponCount=requested;next.toponUnits=units;
     }
     if(rule!=='source'){next.sourceId=null;s.placements=[];}
     const prior=s.config?.extra?.topon,defaultPair=defaultToponCategoryPair(s.prepared.project.name,s.init.toponCategories),fallback=defaultPair?JSON.parse(defaultPair):[];
     let category,sub_category;
     if(modes.toponDirect){
      const priorPair=prior?.sub_category?JSON.stringify([prior.category,prior.sub_category]):undefined;
      const pair=modes.toponRows.find(row=>row.id===String(f.toponCategoryPair??priorPair??defaultPair??''));requireValue(pair,'TOPON_PARAMETERS_REQUIRED');
      [category,sub_category]=JSON.parse(pair.id);
     }else{
      category=String(f.toponParentCategory??prior?.category??fallback[0]??'');
      const name=String(f.toponSubcategoryName??prior?.sub_category??fallback[1]??'').trim();
      requireValue(Array.isArray(s.init.toponCategories?.[category]),'TOPON_PARAMETERS_REQUIRED');
      const matches=s.init.toponCategories[category].filter(value=>String(value).trim()===name);requireValue(matches.length===1,'TOPON_CATEGORY_AMBIGUOUS');sub_category=matches[0];
     }
      next.extra.topon={category,sub_category,direction:'1',coppa:'1',ccpa:'1'};
     next.workbenchAccounts.topon=String(f.toponWorkbench??s.config?.workbenchAccounts?.topon??'none');
    }
    if(selected.includes('tradplus')){
     const rule=String(f.tradplusRule??s.config?.tradplusRule??'manual');const units=chosenUnits('tradplus',rule);
     if(rule==='source'){
      requireValue(s.config?.tradplusSourceId&&Array.isArray(s.tradplusPlacements)&&s.tradplusPlacements.length>0,'SOURCE_PLACEMENTS_EMPTY');
      next.tradplusRule=rule;next.tradplusCount=count(s.tradplusPlacements.length);next.tradplusUnits=s.tradplusPlacements.map(u=>({name:u.name,format:u.format,sourcePlacement:u.id}));
     }else{const requested=count(f.tradplusUnitCount??s.config?.tradplusCount??'4');requireValue(requested>=units.length,'RULE_COUNT_TOO_SMALL');next.tradplusRule=rule;next.tradplusCount=requested;next.tradplusUnits=units;next.tradplusSourceId=null;}
     const categories=s.prepared.categories.tradplus,rows=tradplusCategoryRows(categories),tool=defaultToolCategory(s.prepared.project.name,categories);
     let categoryId=String(f.tradplusCategoryId??s.config?.extra?.tradplus?.category_id??tool?.id??'');
     if(!modes.tradplusDirect){
      const priorCategory=categories.sub_category.find(c=>String(c.id)===String(s.config?.extra?.tradplus?.category_id??''));
      const parent=String(f.tradplusParentCategory??(priorCategory?priorCategory.pid:tool?.parent)??''),name=String(f.tradplusSubcategoryName??(priorCategory?priorCategory.name_cn||priorCategory.name_en:parent===tool?.parent?tool.name:'')??'').trim();
      requireValue(categories.first_category.some(c=>String(c.id)===parent),'TRADPLUS_CATEGORY_REQUIRED');
      const matches=categories.sub_category.filter(c=>String(c.pid)===parent&&[c.name_cn,c.name_en].some(v=>typeof v==='string'&&v.trim()===name));
      requireValue(matches.length===1,'TRADPLUS_CATEGORY_AMBIGUOUS');categoryId=String(matches[0].id);
     }else requireValue(rows.some(row=>row.id===categoryId),'TRADPLUS_CATEGORY_REQUIRED');
      next.extra.tradplus={category_id:categoryId,direction:'1',is_release:String(f.tradplusRelease??s.config?.extra?.tradplus?.is_release??'1'),skip_time:'3',countdown_time:'5',is_skip:'1'};
     next.workbenchAccounts.tradplus=String(f.tradplusWorkbench??s.config?.workbenchAccounts?.tradplus??'none');
    }
    requireValue((next.toponCount||0)+(next.tradplusCount||0)<=20,'TOO_MANY_PLACEMENTS');
    if(typeof this.live.validateExtras==='function')for(const platform of selected)this.live.validateExtras(platform,next.extra[platform],s.prepared.categories.tradplus);
    const nextCard=stageCard({...s,config:next,unitsDraft:null,stage:'units'});
    requireValue(Buffer.byteLength(JSON.stringify(nextCard),'utf8')<30000,'CARD_TOO_LARGE');
    s.config=next;s.unitsDraft=null;s.stage='units';
   }else if(action==='units'){
    const draft={};
    for(const platform of s.prepared.platforms){
     const count=platform==='topon'?s.config.toponCount:s.config.tradplusCount;
     const sourceUnits=platform==='topon'&&s.config.sourceId?s.placements:null;
     draft[platform]=Array.from({length:count},(_,i)=>{
      const prior=s.unitsDraft?.[platform]?.[i]??s.config?.[`${platform}Units`]?.[i];
      const defaultUnit=platform==='tradplus'?DEFAULT_TRADPLUS[i]:undefined;
      const name=String(f[`${platform}_${i}_name`]??prior?.name??defaultUnit?.name??'').trim();
      if(sourceUnits){const source=sourceUnits[i];return {name:name||source?.name||'',sourcePlacement:source?.id||''};}
      const format=String(f[`${platform}_${i}_format`]??prior?.format??defaultUnit?.format??'');const allowed=platform==='topon'?['interstitial','app_open','banner','native','rewarded']:['interstitial','app_open','banner','native'];return {name,format:allowed.includes(format)?format:'',...(platform==='tradplus'&&s.config.tradplusSourceId?{sourcePlacement:prior?.sourcePlacement}:{} )};
     });
    }
    s.unitsDraft=draft;
    for(const platform of s.prepared.platforms){
     const names=new Set();
     for(const unit of draft[platform]){
      requireValue(unit.name.length>0&&unit.name.length<=100,'UNIT_NAME_INVALID');
      requireValue(!names.has(unit.name),'PLACEMENT_NAMES_DUPLICATE');names.add(unit.name);
      if(platform==='topon'&&s.config.sourceId)requireValue(unit.sourcePlacement,'SOURCE_PLACEMENT_REQUIRED');
      else requireValue(unit.format,'UNIT_FORMAT_INVALID');
     }
    }
    for(const platform of s.prepared.platforms)s.config[`${platform}Units`]=draft[platform];
    await this.buildPlan(s);
   }else if(action==='topon'){
    const count=Number(f.unitCount);requireValue(Number.isInteger(count)&&count>=1&&count<=16,'UNIT_COUNT_INVALID');
    s.config.toponCount=count;s.config.toponUnits=[];s.config.workbenchAccounts.topon=String(f.workbench||'none');
    s.config.extra.topon={direction:String(f.direction||''),coppa:'1',ccpa:'1'};
    if(f.categoryPair||defaultToponCategoryPair(s.prepared.project.name,s.init.toponCategories)){
     const pair=toponCategoryRows(s.init.toponCategories).find(row=>row.id===String(f.categoryPair||defaultToponCategoryPair(s.prepared.project.name,s.init.toponCategories)));requireValue(pair,'TOPON_PARAMETERS_REQUIRED');
     [s.config.extra.topon.category,s.config.extra.topon.sub_category]=JSON.parse(pair.id);s.unitIndex=0;s.unitDraft=null;s.stage='topon_unit';
    }else{s.config.extra.topon.category=String(f.category||'');s.stage='topon_sub';}
   }else if(action==='topon_sub'){
    s.config.extra.topon.sub_category=String(f.sub_category||'');s.unitIndex=0;s.unitDraft=null;s.stage='topon_unit';
   }else if(action==='topon_unit'){
    const sourcePlacement=String(f.sourcePlacement||''),name=String(f.targetName||'').trim();
    requireValue(name.length>0&&name.length<=100,'UNIT_NAME_INVALID');
    requireValue(!s.config.toponUnits.some(unit=>unit.name===name),'PLACEMENT_NAMES_DUPLICATE');
    if(s.config.sourceId){
     requireValue(s.placements.some(unit=>unit.id===sourcePlacement),'SOURCE_PLACEMENT_REQUIRED');
     const preview=await this.live.previewToponUnit(s.owner,s.config.sourceId,sourcePlacement);
     s.unitDraft={sourcePlacement,name,sourceName:preview.sourceName,format:preview.format,groupNames:preview.groupNames};
    }else{
     const format=String(f.format||'');requireValue(['interstitial','app_open','banner','native','rewarded'].includes(format),'UNIT_FORMAT_INVALID');
     s.unitDraft={name,format,groupNames:[]};
    }
    s.stage='topon_unit_review';
   }else if(action==='topon_unit_back')s.stage='topon_unit';
   else if(action==='topon_unit_confirm'){
    requireValue(s.unitDraft?.name&&s.unitDraft?.format,'UNIT_NAME_INVALID');
    s.config.toponUnits.push(s.unitDraft.sourcePlacement?{sourcePlacement:s.unitDraft.sourcePlacement,name:s.unitDraft.name}:{name:s.unitDraft.name,format:s.unitDraft.format});
    s.unitIndex++;s.unitDraft=null;
    if(s.unitIndex<s.config.toponCount)s.stage='topon_unit';else await this.nextPlatform(s);
   }else if(action==='tradplus'){
    const count=Number(f.unitCount);requireValue(Number.isInteger(count)&&count>=1&&count<=16,'UNIT_COUNT_INVALID');
    s.config.tpParent=String(f.parentCategory||'');s.config.workbenchAccounts.tradplus=String(f.workbench||'none');
    s.config.tradplusCount=count;s.config.tradplusUnits=[];
     s.config.extra.tradplus={direction:'1',is_release:String(f.is_release||'1'),skip_time:'3',countdown_time:'5',is_skip:'1'};
    const categoryId=String(f.category_id||'');
    if(categoryId){requireValue(tradplusCategoryRows(s.prepared.categories.tradplus).some(row=>row.id===categoryId),'TRADPLUS_CATEGORY_REQUIRED');s.config.extra.tradplus.category_id=categoryId;s.unitIndex=0;s.unitDraft=null;s.stage='tradplus_unit';}
    else s.stage='tradplus_sub';
   }else if(action==='tradplus_sub'){
    s.config.extra.tradplus.category_id=String(f.category_id||'');s.unitIndex=0;s.unitDraft=null;s.stage='tradplus_unit';
   }else if(action==='tradplus_unit'){
    const name=String(f.targetName||'').trim(),format=String(f.format||'');
    requireValue(name.length>0&&name.length<=100,'UNIT_NAME_INVALID');
    requireValue(['interstitial','app_open','banner','native'].includes(format),'UNIT_FORMAT_INVALID');
    requireValue(!s.config.tradplusUnits.some(unit=>unit.name===name),'PLACEMENT_NAMES_DUPLICATE');
    s.unitDraft={name,format};s.stage='tradplus_unit_review';
   }else if(action==='tradplus_unit_back')s.stage='tradplus_unit';
   else if(action==='tradplus_unit_confirm'){
    requireValue(s.unitDraft?.name&&s.unitDraft?.format,'UNIT_NAME_INVALID');
    s.config.tradplusUnits.push({name:s.unitDraft.name,format:s.unitDraft.format});
    s.unitIndex++;s.unitDraft=null;
    if(s.unitIndex<s.config.tradplusCount)s.stage='tradplus_unit';else await this.buildPlan(s);
   }else if(action==='confirm'){
    requireValue(f.confirmAck==='confirmed','CONFIRMATION_REQUIRED');
    if(typeof f.templateName==='string'&&f.templateName.trim())this.store.saveTemplate(s.owner,f.templateName,s.plan.rules);
    const job=await this.live.execute(s.owner,s.plan,planHash(s.plan),s);s.jobId=job.id;s.stage='submitted';this.store.saveCard(s);
    s.processing=false;await this.progress(s,true);await this.status('CARD_ACTION','SUCCESS');return;
   }else if(action==='status'){s.processing=false;await this.progress(s,true);await this.status('CARD_ACTION','SUCCESS');return;}
   else if(action==='retry'){await this.live.retryDelivery(s.owner,s.jobId);s.processing=false;await this.progress(s,true);await this.status('CARD_ACTION','SUCCESS');return;}
   else if(action==='scope_retry'||action==='scope_skip'){
    await this.live.decideTradplusScope(s.owner,s.jobId,action==='scope_skip'?'skip':'retry');
    s.processing=false;await this.progress(s,true);await this.status('CARD_ACTION','SUCCESS');return;
   }
   s.processing=false;await this.render(s,null,action==='credential_submit'?'凭证验证并保存成功，请继续填写项目。':action==='refresh'?'凭证状态已刷新。':'本步处理成功，请继续下一步。');await this.status('CARD_ACTION','SUCCESS');
  }catch(e){
   s.processing=false;s.lastError=Object.hasOwn(messages,e.code)?e.code:'CARD_ACTION_FAILED';
   await this.status('CARD_ACTION','FAILED',s.lastError);
   if(!s.jobId&&((!Object.hasOwn(messages,e.code)&&!(e instanceof LocalError))||publicSystemErrors.has(e.code))){
    const alertKind=['LARK_SCOPE_REQUIRED','LARK_LOGIN_REQUIRED','LARK_USER_REAUTHORIZE','LARK_WORKSPACE_BINDING_REQUIRED'].includes(e.code)?'FEISHU_AUTH_REQUIRED':'CARD_SYSTEM_FAILURE';
     await publishPublicAlert({store:this.store,session:s,kind:alertKind,signature:`alert:card-error:${s.id}:${s.processingAt}`,send:this.sendPublic,status:this.status});
   }
    const text=messages[e.code]||(e instanceof LocalError?e.code:'表单处理失败，请检查必填项后重试。');
    const contractFailure=!s.jobId&&action!=='confirm'&&(/^(?:CARD_|DUPLICATE_OPTIONS$)/.test(String(e.code||'')));
    if(contractFailure){
     const failedRev=s.rev,failedMessage=s.messageId,restored=structuredClone(original);
     Object.assign(s,restored,{rev:failedRev,messageId:failedMessage,processing:false,lastError:s.lastError});
    }
   try{if(s.jobId)await this.progress(s,true);else await this.render(s,text);}catch{
     if(!s.jobId){const restored=structuredClone(original);Object.assign(s,restored,{processing:false,lastError:s.lastError});this.store.saveCard(s);}
    try{const receipt=await this.send(s.chat,s.owner,informationCard('本步处理失败',`${text} 本次未提交平台创建；请重新 @机器人 创建后继续。`));if(receipt?.messageId){s.messageId=receipt.messageId;this.store.saveCard(s);await this.status('CARD_FEEDBACK','SUCCESS');}else await this.status('BOT_HANDLER','FAILED','CARD_FEEDBACK_FAILED');}
    catch{await this.status('BOT_HANDLER','FAILED','CARD_FEEDBACK_FAILED');}
   }
  }finally{s.processing=false;this.store.saveCard(s);this.replies.delete(id);this.busy.delete(id);}
 }
 async prepare(s){
  s.init=await this.live.init(s.owner);requireValue(s.data.platforms.length>0&&s.data.platforms.every(p=>s.init.configured.includes(p)),'CREDENTIALS_REQUIRED');
  const phases={PROJECT_READ:'正在读取项目资料',TOPON_APPS:'正在核对 TopOn 应用列表',TRADPLUS_APPS:'正在核对 TradPlus 应用列表',TRADPLUS_CATEGORIES:'正在读取 TradPlus 分类',WORKBENCH_ACCOUNTS:'正在核对工作台账号'};
  const p=await this.live.prepare(s.owner,s.data,{heartbeat:()=>{s.phaseAt=Date.now();this.store.saveCard(s);},progress:async phase=>{
   s.phase=phase;s.phaseAt=Date.now();this.store.saveCard(s);
   try{await this.publish(s,informationCard('读取进度',phases[phase]||'正在处理，请稍候。'));}
   catch{await this.status('CARD_FEEDBACK','FAILED','CARD_PROGRESS_SEND_FAILED');}
  }});
  if(p.selectionRequired){s.choices=p.choices;s.choiceFor=p.choiceFor;s.stage='project_choice';return;}
  s.prepared=p;s.config={extra:{},workbenchAccounts:{}};s.sourcePlatform=p.platforms.includes('topon')?'topon':'tradplus';s.stage='source';
 }
 nextSource(s,platform){s.sourceFilter='';s.searchDraft='';if(platform==='topon'&&s.prepared.platforms.includes('tradplus')){s.sourcePlatform='tradplus';s.stage='source';}else s.stage='settings';}
 async nextPlatform(s){if(s.prepared.platforms.includes('tradplus')){s.unitIndex=0;s.unitDraft=null;s.stage=s.config.extra.tradplus?.category_id?'tradplus_unit':'tradplus';}else await this.buildPlan(s);}
 async buildPlan(s){s.plan=await this.live.plan(s.owner,s.prepared,s.config,{writebackMode:s.chat==='oc_d60435abe6f2d2fba1cd4bd4d1dcccdf'?'manual-material':undefined});s.stage='confirm';}
 async progress(s,force=false){
  const job=this.live.view(this.store.get(s.owner,s.jobId));
  const signature=planHash({status:job.status,step:job.step,results:job.results,sheet:job.sheet,synced:job.synced,error:job.error_code});
  if(['SUCCESS','FAILED','REVIEW_REQUIRED'].includes(job.status))await publishTerminalResult({store:this.store,session:s,job,signature,send:this.sendPublic,status:this.status});
  if(job.status==='SUCCESS'&&s.publicResult?.signature===signature&&s.publicResult.state==='SENT'){
   if(!s.finalPrivateRemoved&&s.messageId){
    try{if(await this.remove(s.messageId)===true){s.finalPrivateRemoved=true;await this.status('FINAL_PRIVATE_CARD_REMOVED','SUCCESS');}
    else await this.status('FINAL_PRIVATE_CARD_REMOVED','FAILED','CARD_REMOVE_FAILED');}
    catch{await this.status('FINAL_PRIVATE_CARD_REMOVED','FAILED','CARD_REMOVE_FAILED');}
   }
   s.progressSignature=signature;this.store.saveCard(s);return;
  }
  if(force||s.progressSignature!==signature){s.rev++;await this.publish(s,progressCard(s,job));s.progressSignature=signature;this.store.saveCard(s);}
 }
 async poll(){
  if(this.polling)return;
  this.polling=true;
  try{
   for(const s of this.store.processingCards()){
    // A slow, active form read is not a failure. Only recover work left behind
    // by an absent handler, and never warn the group about an unfinished form.
    if(this.busy.has(s.id)||Date.now()-(s.phaseAt||s.processingAt||0)<600000)continue;
   const confirm=s.lastAction==='confirm';
    if(confirm)await publishPublicAlert({store:this.store,session:s,kind:'CONFIRM_STALLED',signature:`alert:card-stalled:${s.id}:${s.processingAt}`,send:this.sendPublic,status:this.status});
   s.processing=false;s.rev++;s.lastError='CARD_HANDLER_INTERRUPTED';
   if(confirm)s.stage='interrupted';
   this.store.saveCard(s);
   const notice=confirm?'最终确认处理被中断，创建状态待核查；请勿重新提交。':'处理被中断，请重新提交本步；本次尚未创建平台资源。';
   try{await this.render(s,notice);await this.status('CARD_RECOVERY','SUCCESS');}
   catch{try{await this.send(s.chat,s.owner,informationCard('处理被中断',notice));}catch{}await this.status('CARD_RECOVERY','FAILED','CARD_FEEDBACK_FAILED');}
  }
  for(const s of this.store.cardJobs()){
  const j=this.store.get(s.owner,s.jobId);
  if(['RUNNING','QUEUED'].includes(j.status)&&Date.now()-(j.updatedAt??j.plan?.createdAt??Date.now())>=180000){
   await publishPublicAlert({store:this.store,session:s,kind:'JOB_STALLED',signature:`alert:job-stalled:${j.id}:${j.updatedAt??j.plan?.createdAt}`,send:this.sendPublic,status:this.status});
  }
  if(this.busy.has(s.id))continue;
  if(['SUCCESS','FAILED','REVIEW_REQUIRED'].includes(j.status)&&s.terminalSent===j.status+':'+j.step)continue;
  this.busy.add(s.id);try{await this.progress(s);if(['SUCCESS','FAILED','REVIEW_REQUIRED'].includes(j.status)&&s.publicResult?.state==='SENT'){s.terminalSent=j.status+':'+j.step;this.store.saveCard(s);}}catch{await this.status('BOT_HANDLER','FAILED','HANDLER_FAILED');}finally{this.busy.delete(s.id);}
  }
  }finally{this.polling=false;}
 }
}


