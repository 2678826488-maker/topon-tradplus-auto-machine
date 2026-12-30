import {DEFAULT_TRADPLUS,SYSTEM_UNIT_PRESETS} from './planning.mjs';
const plain=content=>({tag:'plain_text',content:String(content)});
export const escapeCard=value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&#60;').replaceAll('>','&#62;').replaceAll('*','&#42;').replaceAll('_','&#95;').replaceAll('[','&#91;').replaceAll(']','&#93;').replaceAll('`','&#96;');
const md=content=>({tag:'markdown',content});
const box=content=>({tag:'column_set',flex_mode:'none',background_style:'blue-50',columns:[{tag:'column',width:'weighted',weight:1,padding:'12px',elements:[md(content)]}]});
const cardError=code=>{const error=new Error(code);error.code=code;throw error;};
export function callbackButton(session,action,title){return {tag:'button',type:'default',text:plain(title),behaviors:[{type:'callback',value:{session:session.id,revision:session.rev,action}}]};}
export function input(name,label,value='',required=true,multiline=false){return {tag:'input',name,label:plain(label),placeholder:plain(label),required,...(value?{default_value:value}:{}),...(multiline?{input_type:'multiline_text',rows:4}:{}),max_length:1000};}
export function select(name,title,rows,initial,required=true,multi=false,maxOptions=100){
 if(rows.length>maxOptions)cardError('CARD_OPTION_LIMIT');
 const values=new Set();const options=rows.map(r=>{
  if(typeof r?.id!=='string'&&typeof r?.id!=='number'||typeof r?.name!=='string'||!r.name.trim()||r.name.trim()==='undefined')cardError('CARD_OPTION_INVALID');
  const value=String(r.id);if(!value||value==='undefined')cardError('CARD_OPTION_INVALID');
  if(values.has(value))cardError('DUPLICATE_OPTIONS');values.add(value);return {text:plain(r.name.trim().slice(0,100)),value};
 });
 const base={tag:multi?'multi_select_static':'select_static',name,required,placeholder:plain(title),width:'fill',options};
 if(multi){
  const selected=[...new Set((Array.isArray(initial)?initial:initial===undefined||initial===''?[]:[initial]).map(String).filter(value=>values.has(value)))];
  if(selected.length)base.selected_values=selected;
 }else if(initial!==undefined&&initial!==''&&values.has(String(initial)))base.initial_option=String(initial);
 return base;
}
function ruleSelect(name,title,rows,initial){
 const field=select(name,title,rows,initial);
 delete field.required;
 return field;
}
export function form(session,action,title,elements,suffix=''){return {tag:'form',name:`form_${session.id}_${session.rev}${suffix?'_'+suffix:''}`,elements:[...elements,{tag:'button',name:`ca_${session.id}_${session.rev}_${action}`,form_action_type:'submit',type:'primary_filled',width:'fill',text:plain(title)}]};}

export function validateInteractiveCard(card){
 if(card?.schema!=='2.0'||!Array.isArray(card?.body?.elements))cardError('CARD_SCHEMA_INVALID');
 if(Buffer.byteLength(JSON.stringify(card),'utf8')>=30000)cardError('CARD_TOO_LARGE');
 const names=new Set();let components=0,forms=0,formFields=0;
 const reserveName=value=>{if(typeof value!=='string'||!value.trim()||names.has(value))cardError('CARD_COMPONENT_NAME_INVALID');names.add(value);};
 const walk=(value,inForm=false)=>{
  if(!value||typeof value!=='object')return;
  if(Array.isArray(value)){for(const item of value)walk(item,inForm);return;}
  if(value.tag){
   components++;
   if(value.tag==='form'){
    if(inForm||!Array.isArray(value.elements))cardError('CARD_FORM_INVALID');
    forms++;reserveName(value.name);
    if(!value.elements.some(item=>item?.tag==='button'&&item.form_action_type==='submit'))cardError('CARD_FORM_INVALID');
    walk(value.elements,true);return;
   }
   if(inForm&&['input','select_static','multi_select_static','button','date_picker','picker_time','picker_datetime'].includes(value.tag)){
    reserveName(value.name);formFields++;
   }
   if(value.tag==='select_static'||value.tag==='multi_select_static'){
    if(!Array.isArray(value.options)||!value.options.length)cardError('CARD_OPTION_INVALID');
    const optionValues=new Set();
    for(const option of value.options){
     const optionValue=option?.value;
     if(typeof optionValue!=='string'||!optionValue||optionValues.has(optionValue)||option?.text?.tag!=='plain_text'||!String(option.text.content||'').trim())cardError('CARD_OPTION_INVALID');
     optionValues.add(optionValue);
    }
    if(value.initial_option!==undefined&&!optionValues.has(String(value.initial_option)))cardError('CARD_INITIAL_OPTION_INVALID');
    if(value.selected_values!==undefined&&(!Array.isArray(value.selected_values)||new Set(value.selected_values).size!==value.selected_values.length||value.selected_values.some(item=>!optionValues.has(String(item)))))cardError('CARD_INITIAL_OPTION_INVALID');
   }
  }
  for(const child of Object.values(value))if(child&&typeof child==='object')walk(child,inForm);
 };
 walk(card.body.elements,false);
 return {components,forms,formFields,bytes:Buffer.byteLength(JSON.stringify(card),'utf8')};
}
const enums=values=>values.map(([id,name])=>({id,name}));
const unitCounts=platform=>Array.from({length:16},(_,i)=>({id:String(i+1),name:`创建 ${i+1} 个 ${platform} 广告位`}));
const tradplusUnitFormats=enums([['interstitial','插屏'],['app_open','开屏'],['banner','横幅'],['native','原生']]);
const toponUnitFormats=enums([['interstitial','插屏'],['app_open','开屏'],['banner','横幅'],['native','原生'],['rewarded','激励视频']]);
const formatLabel=format=>({interstitial:'插屏',app_open:'开屏',banner:'横幅',native:'原生',rewarded:'激励视频'}[format]||String(format||''));
const ruleOptions=(s,platform)=>[
 ...((platform==='topon'?s.config?.sourceId:s.config?.tradplusSourceId)?[{id:'source',name:platform==='topon'?'复制来源广告位和流量分组':'复制来源广告位（不复制流量分组）'}]:[]),
 {id:'manual',name:'手动配置'},
 ...SYSTEM_UNIT_PRESETS[platform].map(item=>({id:item.id,name:item.name})),
 ...(s.init.templates||[]).map((item,index)=>({id:`template:${index}`,name:`我的规则：${item.name}`})).filter((_,index)=>Array.isArray(s.init.templates[index]?.rules?.[platform])&&s.init.templates[index].rules[platform].length),
];
const ruleInitial=(s,platform)=>{
 const candidate=s.config?.[`${platform}Rule`]||((platform==='topon'?s.config?.sourceId:s.config?.tradplusSourceId)?'source':'manual');
 return ruleOptions(s,platform).some(option=>option.id===candidate)?candidate:'manual';
};
const workbenchOptions=(s,platform)=>[{id:'none',name:'暂无（不绑定工作台）'},...(s.prepared?.workbenchAccounts??[]).filter(a=>a.platform===platform)];
export const toponCategoryRows=categories=>Object.entries(categories||{}).flatMap(([category,subs])=>subs.map(sub=>({id:JSON.stringify([category,sub]),name:`${category} / ${sub}`})));
export const tradplusCategoryRows=categories=>{
 const parents=new Map((categories?.first_category||[]).map(c=>[String(c.id),c.name_cn||c.name_en||String(c.id)]));
 return (categories?.sub_category||[]).map(c=>({id:String(c.id),name:`${parents.get(String(c.pid))||'其他'} / ${c.name_cn||c.name_en||String(c.id)}`}));
};
export function settingsCategoryModes(s){
 const toponRows=s.prepared?.platforms?.includes('topon')?toponCategoryRows(s.init?.toponCategories):[];
 const tradplusRows=s.prepared?.platforms?.includes('tradplus')?tradplusCategoryRows(s.prepared?.categories?.tradplus):[];
 const toponDirect=toponRows.length>0&&toponRows.length<=100;
 const tradplusDirect=tradplusRows.length>0&&tradplusRows.length<=100;
 return {toponDirect,tradplusDirect,toponRows,tradplusRows};
}
const toolProject=name=>/^(?:FR|RM|VD)\d/i.test(String(name||''));
export function defaultToponCategoryPair(project,categories){
 return toolProject(project)&&categories?.App?.includes('Tools')?JSON.stringify(['App','Tools']):undefined;
}
export function defaultToolCategory(project,categories){
 if(!toolProject(project))return null;
 const parents=(categories?.first_category||[]).filter(c=>[c.name_cn,c.name_en].some(name=>/^(?:应用|App)$/i.test(String(name||'').trim())));
 const parentIds=new Set(parents.map(c=>String(c.id)));
 const matches=(categories?.sub_category||[]).filter(c=>parentIds.has(String(c.pid))&&[c.name_cn,c.name_en].some(name=>/^(?:工具|工具类|实用工具|Tools)$/i.test(String(name||'').trim())));
 if(matches.length!==1)return null;
 const category=matches[0];return {id:String(category.id),parent:String(category.pid),name:String(category.name_cn||category.name_en)};
}
function projectForm(s){return form(s,'project','读取项目资料并下一步',[
 input('project','项目编号，如 RM16、FR14',s.data?.project||''),
 select('platforms','选择创建平台',enums([['topon','TopOn'],['tradplus','TradPlus']]),s.data?.platforms||s.init.configured.length&&s.init.configured||['topon','tradplus'],true,true),
 ]);}
export function stageCard(s,{credentialUrl,error,notice}={}){
 const header={project:'账号与项目',project_choice:'选择项目资料',source:'选择来源应用',source_filter:'筛选来源应用',settings:'填写应用与广告位参数',units:'一次填写全部广告位',topon:'TopOn 应用参数',topon_sub:'TopOn 子分类',topon_unit:'逐个配置 TopOn 广告位',topon_unit_review:'确认本个 TopOn 广告位',tradplus:'TradPlus 应用参数',tradplus_sub:'TradPlus 子分类',tradplus_unit:'逐个配置 TradPlus 广告位',tradplus_unit_review:'确认本个 TradPlus 广告位',confirm:'确认创建真实资源',submitted:'创建进度',interrupted:'提交状态待核查',credential:'绑定本人平台凭证',credential_done:'凭证绑定完成'}[s.stage]||'创建助手';
 const content=[box(`**${header}**\n${s.prepared?.project?`${escapeCard(s.prepared.project.name)} · ${escapeCard(s.prepared.project.package)}`:'仅本人可见，创建信息直接在此填写。'}`)];
 if(notice)content.push(md('**'+escapeCard(notice)+'**'));
 if(error)content.push(md(`**未继续执行**\n${escapeCard(error)}`));
 if(s.stage==='project'){
  content.push(md(`凭证状态：TopOn ${s.init.configured.includes('topon')?'已绑定':'未绑定'}；TradPlus ${s.init.configured.includes('tradplus')?'已绑定':'未绑定'}。首次使用请在本群的仅本人可见卡片里绑定账号。`));
  content.push(projectForm(s));
  content.push(md('首次使用或更换账号，可在同一张仅你可见的卡片填写两个平台凭证。已绑定的平台留空即可保持原凭证。'));
  content.push(callbackButton(s,'bind_credentials','绑定或更新平台凭证'));
  content.push(callbackButton(s,'refresh','凭证已绑定，刷新状态'));
 }else if(s.stage==='credential'){
  content.push(md('**本群仅你可见**。可一次填写两个平台；只填写一个平台也可以。已绑定平台留空表示保留原凭证。TradPlus API Key 和 Secret 要一起填写。此步只验证并加密保存，不会创建资源。'));
  const password=(name,label)=>({tag:'input',name,label:plain(label),placeholder:plain('留空保持原凭证'),required:false,input_type:'password',show_icon:true,max_length:1000});
  content.push(form(s,'credential_submit','验证并保存填写的凭证',[
   md(`**TopOn · ${s.init.configured.includes('topon')?'已绑定':'未绑定'}**`),password('publisher_key','TopOn Publisher Key'),
   md(`**TradPlus · ${s.init.configured.includes('tradplus')?'已绑定':'未绑定'}**`),password('bear','TradPlus API Key'),password('secret','TradPlus Secret'),
  ]));
  content.push(callbackButton(s,'back_to_project','返回项目页'));
 }else if(s.stage==='interrupted')content.push(md('最终确认的处理已中断，是否创建资源尚未核实。请勿重新提交；等待本机核查后处理。'));
 else if(s.stage==='project_choice')content.push(form(s,'project_choice','使用所选项目资料',[select('projectChoice','选择资料来源',s.choices)]));
 else if(s.stage==='source'){
  const fold=value=>String(value??'').normalize('NFKC').toLowerCase().replace(/[\s\u200b-\u200d]+/g,'');
  const platform=s.sourcePlatform||'topon',platformLabel=platform==='topon'?'TopOn':'TradPlus';
  const filter=fold(s.sourceFilter),all=(s.prepared.apps?.[platform]||[]).filter(a=>!filter||fold(a.name).includes(filter)||fold(a.id).includes(filter));
  const visible=all.slice(0,155);
  content.push(md(`**可选：沿用已有应用的配置（${platformLabel}）**\n展开下方列表，可直接下滚或搜索本人 ${platformLabel} Key 可见的应用。${platform==='topon'?'选中来源后复制对应类型和流量分组':'选中来源后复制广告位，不复制流量分组和广告源'}；也可跳过后手填。`));
  if(platform==='tradplus')content.push(md('TradPlus 暂支持普通插屏、开屏、横幅和标准原生；特殊广告位设置暂不支持复制。'));
  if(all.length>visible.length)content.push(md('列表较长，仅显示靠前的候选；点“🔍 搜索全部可见应用（可选）”可查找完整列表。'));
  if(visible.length)content.push(form(s,'source','读取所选应用广告位',[select('sourceId','🔍 展开后滚动或搜索来源应用',visible,undefined,true,false,155)]));
  else content.push(md('当前 Key 的完整列表中没有匹配项。请核对关键词或此 Key 的应用授权范围，也可跳过来源。'));
  content.push(callbackButton(s,'filter_hint','🔍 搜索全部可见应用（可选）'));
  if(filter)content.push(callbackButton(s,'clear_search','清除搜索，显示全部'));
  content.push(callbackButton(s,'refresh_sources','刷新当前 Key 应用列表'));
  content.push(callbackButton(s,'skip_source','跳过来源，手动填写广告位'));
  if(platform==='tradplus'&&s.prepared.platforms.includes('topon'))content.push(callbackButton(s,'back_prior_source','返回 TopOn 来源'));
 }else if(s.stage==='source_filter'){
  content.push(md('搜索当前 Key 可见的完整应用列表。此步可跳过；留空提交会显示全部应用。'));
  content.push(form(s,'filter','搜索应用',[input('filter','应用名或 App ID（可选）',s.searchDraft??s.sourceFilter??'',false)]));
  content.push(callbackButton(s,'back_sources','返回来源列表'));
  content.push(callbackButton(s,'skip_source','跳过来源，手动填写广告位'));
 }else if(s.stage==='settings'){
  const elements=[],platforms=s.prepared.platforms,modes=settingsCategoryModes(s);
  const sourceCopy=platforms.includes('topon')&&ruleInitial(s,'topon')==='source';
  content.push(md(sourceCopy?'**应用参数一次填完**。已读取来源应用的全部广告位；本页只需确认应用参数，下一页逐项核对复制信息。':'**应用参数一次填完**。选择系统预设或已保存规则后，广告位总数会立即同步为规则数量；如需追加，可将总数调大。下一页统一填写并核对全部广告位。'));
  if(platforms.includes('topon')){
   content.push(md('**TopOn 广告位方案**'));
   content.push(ruleSelect('toponRule','选择方案后立即同步 TopOn 广告位总数',ruleOptions(s,'topon'),ruleInitial(s,'topon')));
   elements.push(md('**TopOn 其他参数**'));
   if(sourceCopy)elements.push(md('来源复制会带入该应用的全部广告位及对应流量分组；下一步可逐项确认来源并修改新广告位名称。'));
   else elements.push(select('toponUnitCount','TopOn 广告位总数（只需调大以追加）',unitCounts('TopOn'),s.config?.toponCount||'2'));
   const prior=s.config?.extra?.topon,defaultPair=defaultToponCategoryPair(s.prepared.project.name,s.init.toponCategories),fallback=defaultPair?JSON.parse(defaultPair):[];
   if(modes.toponDirect)elements.push(select('toponCategoryPair','TopOn 应用分类 / 子分类',modes.toponRows,prior?.sub_category?JSON.stringify([prior.category,prior.sub_category]):defaultPair));
   else{
    elements.push(select('toponParentCategory','TopOn 一级分类',Object.keys(s.init.toponCategories||{}).map(name=>({id:name,name})),prior?.category||fallback[0]));
    elements.push(input('toponSubcategoryName','TopOn 二级分类名称（按后台名称填写）',prior?.sub_category||fallback[1]||''));
   }
   elements.push(select('toponWorkbench','TopOn 工作台绑定（可选）',workbenchOptions(s,'topon'),s.config?.workbenchAccounts?.topon||'none'));
   content.push(md('TopOn 默认竖屏；COPPA：否（非面向 13 岁以下儿童）；CCPA：否（不启用平台的加州隐私限制）。如与应用实际情况不符，请勿提交。'));
  }
  if(platforms.includes('tradplus')){
   const categories=s.prepared.categories.tradplus,rows=modes.tradplusRows,direct=modes.tradplusDirect,tool=defaultToolCategory(s.prepared.project.name,categories);
   content.push(md('**TradPlus 广告位方案**'));
   content.push(ruleSelect('tradplusRule','选择方案后立即同步 TradPlus 广告位总数',ruleOptions(s,'tradplus'),ruleInitial(s,'tradplus')));
   elements.push(md('**TradPlus 其他参数**'));
   if(ruleInitial(s,'tradplus')==='source')elements.push(md('将读取来源应用的全部广告位，下一步统一核对；不复制流量分组和广告源。'));
   else elements.push(select('tradplusUnitCount','TradPlus 广告位总数（只需调大以追加）',unitCounts('TradPlus'),s.config?.tradplusCount||'4'));
   if(direct)elements.push(select('tradplusCategoryId','TradPlus 应用分类 / 子分类',rows,s.config?.extra?.tradplus?.category_id||tool?.id));
   else{
    const priorCategory=categories.sub_category.find(c=>String(c.id)===String(s.config?.extra?.tradplus?.category_id??''));
    elements.push(select('tradplusParentCategory','TradPlus 一级分类',categories.first_category.map(c=>({id:c.id,name:c.name_cn||c.name_en||String(c.id)})),priorCategory?String(priorCategory.pid):tool?.parent));
    elements.push(input('tradplusSubcategoryName','TradPlus 二级分类名称（按后台名称填写）',priorCategory?String(priorCategory.name_cn||priorCategory.name_en||''):tool?.name||''));
   }
   elements.push(select('tradplusRelease','TradPlus 上架状态',enums([['1','未上架'],['2','已上架 Google Play']]),s.config?.extra?.tradplus?.is_release??'1'));
   elements.push(select('tradplusWorkbench','TradPlus 工作台绑定（可选）',workbenchOptions(s,'tradplus'),s.config?.workbenchAccounts?.tradplus||'none'));
   content.push(md('TradPlus 默认竖屏；开屏广告位固定允许跳过，跳过时间 3 秒、倒计时 5 秒。'));
  }
  content.push(form(s,'settings','保存参数，开始配置广告位',elements));
  content.push(callbackButton(s,'back_to_source','返回选择来源应用'));
 }else if(s.stage==='units'){
  const elements=[],draft=s.unitsDraft||{};
  content.push(md('**一次填完本次所有广告位**。TopOn 选来源时会复制其类型和流量分组；新名称留空则沿用所选来源广告位名称，也可自定义。提交后先显示整单预览，只有最终确认才会创建真实资源。'));
  if(s.prepared.platforms.includes('topon')){
   elements.push(md(`**TopOn · ${s.config.toponCount} 个**`));
   const sources=s.config.sourceId?s.placements:null;
   for(let i=0;i<s.config.toponCount;i++){
    const unit=draft.topon?.[i]||s.config.toponUnits?.[i]||{};
    if(sources)elements.push(md(`第 ${i+1} 个来源：${escapeCard(sources[i]?.name||'')} · ${escapeCard(formatLabel(sources[i]?.format))}`));
    elements.push(input(`topon_${i}_name`,`TopOn 第 ${i+1} 个广告位名称${sources?'（留空沿用来源）':''}`,unit.name||'',!sources));
    if(!sources)elements.push(select(`topon_${i}_format`,`第 ${i+1} 个广告位类型`,toponUnitFormats,unit.format));
   }
  }
  if(s.prepared.platforms.includes('tradplus')){
   elements.push(md(`**TradPlus · ${s.config.tradplusCount} 个**`));
   for(let i=0;i<s.config.tradplusCount;i++){
    const unit=draft.tradplus?.[i]||s.config.tradplusUnits?.[i]||DEFAULT_TRADPLUS[i]||{};
    if(s.config.tradplusSourceId)elements.push(md(`来源：${escapeCard(s.tradplusPlacements?.[i]?.name||'')} · ${escapeCard(formatLabel(s.tradplusPlacements?.[i]?.format))}`));
    elements.push(input(`tradplus_${i}_name`,`TradPlus 第 ${i+1} 个广告位名称`,unit.name||''));
    if(!s.config.tradplusSourceId)elements.push(select(`tradplus_${i}_format`,`第 ${i+1} 个广告位类型`,tradplusUnitFormats,unit.format));
   }
  }
  content.push(form(s,'units','预览并核对全部广告位',elements));
  content.push(callbackButton(s,'back_to_settings','返回修改应用参数'));
  if(s.config.sourceId)content.push(callbackButton(s,'skip_source','跳过来源，手动填写 TopOn 广告位'));
 }else if(s.stage==='topon'){
  content.push(md(s.config?.sourceId?'填写应用参数后，逐个选择要参照的广告位并确认新名称。':'填写应用参数后，逐个填写广告位名称和类型；使用平台新建广告位的默认流量分组。'));
  content.push(form(s,'topon','下一步：配置广告位',[
   select('unitCount','要创建几个广告位',unitCounts('TopOn'),s.config?.toponCount||'2'),
   select('categoryPair','应用分类 / 子分类',toponCategoryRows(s.init.toponCategories),s.config?.extra?.topon?.sub_category?JSON.stringify([s.config.extra.topon.category,s.config.extra.topon.sub_category]):defaultToponCategoryPair(s.prepared.project.name,s.init.toponCategories)),
   select('workbench','工作台绑定（可选）',workbenchOptions(s,'topon'),s.config?.workbenchAccounts?.topon||'none'),
  ]));
 }else if(s.stage==='topon_sub')content.push(form(s,'topon_sub','逐个配置广告位',[select('sub_category','子分类',(s.init.toponCategories[s.config.extra.topon.category]||[]).map(v=>({id:v,name:v})))]));
 else if(s.stage==='topon_unit'){
  const index=s.unitIndex||0,draft=s.unitDraft;
  content.push(md(s.config.sourceId?`**第 ${index+1} / ${s.config.toponCount} 个**：选一个来源广告位，填写新名称；类型和流量分组从这个广告位复制。`:`**第 ${index+1} / ${s.config.toponCount} 个**：填写新广告位名称和类型。`));
  content.push(form(s,'topon_unit','预览本个广告位',s.config.sourceId?[
   select('sourcePlacement','来源广告位',s.placements.map(u=>({id:u.id,name:`${u.name} · ${u.format}`})),draft?.sourcePlacement),input('targetName','新广告位名称',draft?.name||''),
  ]:[input('targetName','新广告位名称',draft?.name||''),select('format','广告位类型',toponUnitFormats,draft?.format)]));
 }else if(s.stage==='topon_unit_review'){
  const u=s.unitDraft;
  content.push(md(`**第 ${(s.unitIndex||0)+1} / ${s.config.toponCount} 个**\n新名称：${escapeCard(u.name)}\n类型：${escapeCard(u.format)}\n${u.sourcePlacement?`来源：${escapeCard(u.sourceName)}\n流量分组：${u.groupNames.map(escapeCard).join('、')}`:'流量分组：使用平台默认分组'}`));
  content.push(callbackButton(s,'topon_unit_confirm','确认本个广告位'));
  content.push(callbackButton(s,'topon_unit_back','返回修改'));
 }
 else if(s.stage==='tradplus'){
  const categoryRows=tradplusCategoryRows(s.prepared.categories.tradplus),direct=categoryRows.length>0&&categoryRows.length<=100;
  content.push(md(direct?'填写应用参数、分类和广告位数量，随后逐个确认名称与类型。':'先选择一级分类，随后选择子分类并逐个确认广告位。'));
  content.push(form(s,'tradplus',direct?'下一步：配置广告位':'下一步：选择子分类',[
   direct?select('category_id','应用分类 / 子分类',categoryRows):select('parentCategory','应用一级分类',s.prepared.categories.tradplus.first_category.map(c=>({id:c.id,name:c.name_cn||c.name_en||String(c.id)}))),
   select('is_release','上架状态',enums([['1','未上架'],['2','已上架 Google Play']]),'1'),
   select('unitCount','要创建几个广告位',unitCounts('TradPlus'),s.config?.tradplusCount||'4'),
   select('workbench','工作台绑定（可选）',workbenchOptions(s,'tradplus'),s.config?.workbenchAccounts?.tradplus||'none'),
  ]));
 }else if(s.stage==='tradplus_sub')content.push(form(s,'tradplus_sub','逐个配置广告位',[select('category_id','应用子分类',s.prepared.categories.tradplus.sub_category.filter(c=>String(c.pid)===s.config.tpParent).map(c=>({id:c.id,name:c.name_cn||c.name_en||String(c.id)})))]));
 else if(s.stage==='tradplus_unit'){
  const index=s.unitIndex||0,draft=s.unitDraft||s.config.tradplusUnits?.[index]||DEFAULT_TRADPLUS[index];
  content.push(md(`**第 ${index+1} / ${s.config.tradplusCount} 个**：单独填写本个广告位名称和类型。`));
  content.push(form(s,'tradplus_unit','预览本个广告位',[
   input('targetName','广告位名称',draft?.name||''),
   select('format','广告位类型',tradplusUnitFormats,draft?.format),
  ]));
 }else if(s.stage==='tradplus_unit_review'){
  const u=s.unitDraft;
  content.push(md(`**第 ${(s.unitIndex||0)+1} / ${s.config.tradplusCount} 个**\n名称：${escapeCard(u.name)}\n类型：${escapeCard(u.format)}${u.format==='app_open'?`\n开屏参数：跳过 ${escapeCard(s.config.extra.tradplus.skip_time)} 秒，倒计时 ${escapeCard(s.config.extra.tradplus.countdown_time)} 秒`:''}`));
  content.push(callbackButton(s,'tradplus_unit_confirm','确认本个广告位'));
  content.push(callbackButton(s,'tradplus_unit_back','返回修改'));
 }
 else if(s.stage==='confirm'){
  const p=s.plan;
  const projects=(p.projects?.length?p.projects:[p.project]).map(project=>`${escapeCard(project.name)} · ${escapeCard(project.package)}`).join('\n');
  content.push(md(`**请核对**\n项目与正式包名：\n${projects}\n各项目沿用下方同一套广告位规则，分别创建并回填。\n回填：${p.location?.kind==='manual-material-v1'?'项目物料信息表':'测试表单2'}\n工作台：${Object.values(p.workbenchAccounts??{}).some(Boolean)?'仅同步下方已选账号':'暂无，不同步'}`));
  for(const platform of p.platforms){
   const list=p.rules[platform].map((u,i)=>`${i+1}. ${escapeCard(u.name)} · ${escapeCard(formatLabel(u.format))}${u.sourceName?` · 来源 ${escapeCard(u.sourceName)}`:''}${u.trafficGroups?`\n流量分组：${u.trafficGroups.map(g=>escapeCard(g.name||'默认组')).join('、')}`:''}`).join('\n');
   const extra=p.extra[platform],account=s.prepared.workbenchAccounts.find(a=>a.id===p.workbenchAccounts[platform]);
   const detail=platform==='topon'?`${extra.category} / ${extra.sub_category}；竖屏；COPPA ${String(extra.coppa)==='1'?'否':'是'}；CCPA ${String(extra.ccpa)==='1'?'否':'是'}`:`分类 ${extra.category_id}；竖屏；上架 ${extra.is_release}`;
   content.push(md(`**${platform} · 工作台：${escapeCard(account?.name||'暂无')}**\n${escapeCard(detail)}\n${list}`));
  }
  content.push(form(s,'confirm','确认并创建真实资源',[
   input('templateName','可选：保存本次规则名称','',false),
   select('confirmAck','确认项目、包名和广告位无误',enums([['confirmed','已核对，创建真实资源']]))
  ]));
  content.push(callbackButton(s,'back_to_units','返回修改广告位'));
 }
 return {schema:'2.0',config:{width_mode:'default',update_multi:true,enable_forward:false},header:{title:plain('TopOn / TradPlus 创建助手'),template:'blue'},body:{direction:'vertical',vertical_spacing:'12px',elements:content}};
}
export function informationCard(title,text){return {schema:'2.0',config:{width_mode:'default',enable_forward:false},header:{title:plain(title),template:'blue'},body:{elements:[box('**'+escapeCard(title)+'**'),md(escapeCard(text))]}};}
export function publicAlertCard(kind,runId){
 const copy={
  CONFIRM_STALLED:['最终提交待核查','最终确认后处理超时，是否已创建资源尚未核实。请勿重新提交，等待本机核查。'],
  JOB_STALLED:['创建进度异常','创建任务仍在运行，但较长时间没有阶段更新。请勿重新提交；后续成功、失败或需核查的结果会另发到群里。'],
  CARD_SYSTEM_FAILURE:['表单处理异常','表单步骤发生系统错误，提交人请查看仅本人可见卡片。若已点击最终创建，请勿重新提交，先核对任务状态。'],
  FEISHU_AUTH_REQUIRED:['创建助手权限待处理','服务器访问飞书表格的权限或用户授权未完成，提交人请稍后重试；这不是 TopOn 或 TradPlus Key 问题。'],
 }[kind];
 if(!copy)throw new Error('PUBLIC_ALERT_KIND_INVALID');
 return {schema:'2.0',config:{width_mode:'default',enable_forward:false},header:{title:plain('创建助手 · '+copy[0]),template:'red'},body:{direction:'vertical',vertical_spacing:'12px',elements:[box('**'+escapeCard(copy[0])+'**'),md(escapeCard(copy[1])),md(`排查代码：${escapeCard(kind)} · 排查编号：${escapeCard(String(runId||'').slice(0,8))}`)]}};
}
export function progressCard(session,job,{publicResult=false}={}){
 const steps={PREFLIGHT:'正在检查资料、账号与重复资源',TOPON_CREATE_APP:'正在创建 TopOn 应用',TOPON_CREATE_PLACEMENT:'正在创建 TopOn 广告位',TOPON_COPY_GROUPS:'正在复制 TopOn 流量分组',TOPON_READBACK:'正在核对 TopOn 创建结果',TRADPLUS_CREATE_APP:'正在创建 TradPlus 应用',TRADPLUS_CREATE_PLACEMENT:'正在创建 TradPlus 广告位',TRADPLUS_COPY_GROUPS:'正在复制 TradPlus 流量分组',TRADPLUS_READBACK:'正在核对 TradPlus 创建结果',SHEET_WRITEBACK:'正在回填飞书表格',WORKBENCH_SYNC:'正在同步本机工作台',BATCH_PAUSED:'剩余项目尚未开始',COMPLETE:'全部完成'};
 const terminal=['SUCCESS','FAILED','REVIEW_REQUIRED'].includes(job.status);
 const waiting=job.scopeDecisionAvailable??(job.status==='WAITING_USER'&&job.error_code==='TRADPLUS_APP_SCOPE_DENIED');
 const content=[box(`**${escapeCard(job.project)} · ${job.status==='SUCCESS'?'创建完成':waiting?'等待处理 TradPlus 权限':terminal?'任务已停止':'创建进行中'}**\n${escapeCard(steps[job.step]||'任务已提交，等待执行')}`)];
 if(waiting)content.push(md('TradPlus 应用已创建，但当前 Key 暂无该新应用的广告单元权限。请联系母账号把新应用加入此 Key 的可操作范围，完成后点“已授权，继续原任务”；也可跳过本批次剩余 TradPlus 广告单元。不会重新创建 TopOn 或已建应用。'));
 if(terminal&&job.status!=='SUCCESS'){
  const reason=job.error_code==='TRADPLUS_APP_SCOPE_DENIED'?'TradPlus API Key 未授权本次新应用。请在 TradPlus 后台将新应用加入此 Key 的应用范围；不要重新整单创建。':job.error_code==='TRADPLUS_PERMISSION_DENIED'?'TradPlus API Key 缺少广告位创建或读取权限，请检查 Key 权限；不要重新整单创建。':job.error_code==='BATCH_REMAINING_NOT_STARTED'?'已完成项目的回填已补做；剩余项目尚未创建，可点击下方按钮继续原任务。':job.error_code||'需要本机核对';
  content.push(md(`停止原因：${escapeCard(reason)}。已保留结果，不自动重新创建。`));
 }
 for(const[p,result]of Object.entries(job.results||{}))content.push(md(`**${escapeCard(p)}**\n应用 ID：${escapeCard(result.appId)}${result.appKey?`\nTopOn App Key：${escapeCard(result.appKey)}`:''}\n${result.skipped?'广告单元：已跳过，本次未创建；表格仅回填应用 ID。':result.units.map(u=>`${escapeCard(u.name)} · ${escapeCard(formatLabel(u.format))}：${escapeCard(u.id)}`).join('\n')}`));
 content.push(md(`飞书回填：${job.sheet?(job.unmapped?.length?'部分字段需人工处理':'已完成'):'待完成'}；工作台同步：${job.workbenchRequested?(job.synced?'已完成':'待完成'):'未选择'}。`));
 if(job.unmapped?.length)content.push(md('**以下广告位未能自动匹配或目标已有内容，请人工确认填写：**\n'+job.unmapped.map(item=>`${item.project?escapeCard(item.project)+' · ':''}${escapeCard(item.platform)} · 物料信息：${(item.units??[]).map(u=>`${escapeCard(u.name)}（${escapeCard(u.id)}）`).join('、')}`).join('\n')));
 if(job.sheet)content.push({tag:'button',type:'default',text:plain('打开回填表格'),behaviors:[{type:'open_url',default_url:job.sheet}]});
 if(!publicResult){
  content.push(callbackButton(session,'status','刷新任务状态'));
  if(waiting){content.push(callbackButton(session,'scope_retry','已授权，继续原任务'));content.push(callbackButton(session,'scope_skip','跳过本批 TradPlus 广告单元并回填'));}
  if(terminal&&job.status!=='SUCCESS'&&['SHEET_WRITEBACK','WORKBENCH_SYNC','BATCH_PAUSED'].includes(job.step))content.push(callbackButton(session,'retry',job.step==='BATCH_PAUSED'?'继续创建剩余项目':'仅补做回填／同步'));
 }
 return {schema:'2.0',config:{width_mode:'default',update_multi:true,enable_forward:false},header:{title:plain('创建助手 · '+(terminal?'执行结果':waiting?'权限处理':'进度反馈')),template:job.status==='SUCCESS'?'green':terminal?'red':'blue'},body:{direction:'vertical',vertical_spacing:'12px',elements:content}};
}

export function processingCard(action){
 const titles={project:'正在读取项目资料与平台信息',project_choice:'正在读取所选项目资料',source:'正在读取来源应用广告位',search:'正在搜索本人 Key 可见的全部应用',filter:'正在搜索本人 Key 可见的全部应用',refresh_sources:'正在刷新本人 Key 应用列表',refresh:'正在刷新凭证状态',confirm:'已接收确认，正在创建任务',retry:'正在补做回填或同步',scope_retry:'正在核对授权并继续原任务',scope_skip:'正在跳过 TradPlus 广告单元并回填',status:'正在刷新任务状态'};
 return informationCard('处理中，请勿重复提交',(titles[action]||'正在处理本次提交')+'。本次提交已锁定，完成后会显示下一步或处理结果。');
}

