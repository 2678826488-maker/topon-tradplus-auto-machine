import {requireValue} from './storage.mjs';

// A deliberately narrow, fail-closed snapshot. No platform credentials or
// advertising-source identifiers belong in a copy plan.
const allowedNames=new Set(['device_contype','app_ver','device_type','device_mak','week','time','user_age','user_gender','sdk_ver','device_osv','device_ram','device_cpu','user_level','user_iap_amount','user_iap_currency','user_iap_count','channel','sub_channel','user_id','device_idfa','device_idfa_auth','segment_tag','app_instimespan','user_custom']);
const allowedTypes=new Set(['int','float','version','complex']);
const allowedOps=new Set(['in','notIn','>','<','>=','<=','=','range','大于','小于','大于等于','小于等于']);
const stringFields=['country','city','segment_tag','preset_country'];
const numericFields=['cache_num','bidding_adsource_cache_num','bidding_floor_price','min_cache','ad_fill_callback','sdk_request_adsource_timeout','sdk_bidding_timeout','sdk_c2s_bidding_timeout','sdk_load_max_wait_time','frequency_capping_hour','frequency_capping_day','frequency_pacing_min','request_fail_retry','is_refresh','refresh_time'];

export function normalizeTradplusPlacement(unit){
 requireValue(unit&&typeof unit.id==='string'&&/^[\w-]+$/.test(unit.id)&&typeof unit.name==='string'&&unit.name.trim()&&['interstitial','app_open','native','banner'].includes(unit.format),'TRADPLUS_PLACEMENT_UNSUPPORTED');
 const raw=unit.raw;
 requireValue(raw&&raw.adseat_label==='normal'&&!raw.share_adseat_uuid&&[undefined,null,0,'0'].includes(raw.is_server_callback)&&[undefined,null,0,'0'].includes(raw.imp_is_server_callback),'TRADPLUS_PLACEMENT_UNSUPPORTED');
 const parameters={};
 const keys=['cache_num','use_frequency','frequency_limit','frequency_unit_count','frequency_unit',...(unit.format==='native'?['ad_type_template']:[]),...(unit.format==='app_open'?['skip_time','countdown_time','is_skip']:[]),...(['native','banner'].includes(unit.format)?['refresh_time']:[])];
 for(const key of keys)if(raw[key]!==undefined&&raw[key]!==null&&raw[key]!==''){const n=Number(raw[key]);requireValue(Number.isFinite(n)&&Number.isInteger(n),'TRADPLUS_PLACEMENT_UNSUPPORTED');parameters[key]=n;}
 requireValue(Number.isInteger(parameters.cache_num)&&parameters.cache_num>=1&&parameters.cache_num<=(unit.format==='app_open'?5:20)&&[0,1].includes(parameters.use_frequency),'TRADPLUS_PLACEMENT_UNSUPPORTED');
 if(parameters.use_frequency===0){delete parameters.frequency_limit;delete parameters.frequency_unit_count;delete parameters.frequency_unit;}
 else requireValue(parameters.frequency_limit>0&&parameters.frequency_unit_count>0&&[1,2,3].includes(parameters.frequency_unit),'TRADPLUS_PLACEMENT_UNSUPPORTED');
 if(parameters.refresh_time===0)delete parameters.refresh_time;
 if(parameters.refresh_time!==undefined)requireValue(unit.format==='banner'&&parameters.refresh_time>=15&&parameters.refresh_time<=150,'TRADPLUS_PLACEMENT_UNSUPPORTED');
 if(unit.format==='native')requireValue(parameters.ad_type_template===1,'TRADPLUS_PLACEMENT_UNSUPPORTED');
 if(unit.format==='app_open')requireValue(Number.isInteger(parameters.skip_time)&&Number.isInteger(parameters.countdown_time)&&[0,1].includes(parameters.is_skip)&&parameters.skip_time>=0&&parameters.skip_time<=10&&parameters.countdown_time>=3&&parameters.countdown_time<=10&&parameters.countdown_time>parameters.skip_time,'TRADPLUS_PLACEMENT_UNSUPPORTED');
 return {id:unit.id,name:unit.name,format:unit.format,parameters};
}

function normalizeRules(value){
 let x;try{x=typeof value==='string'?JSON.parse(value):value;}catch{requireValue(false,'TRADPLUS_GROUP_RULE_INVALID');}
 requireValue(x&&typeof x==='object'&&!Array.isArray(x),'TRADPLUS_GROUP_RULE_INVALID');
 if(Object.keys(x).length===0)return '{}';
 requireValue(Object.keys(x).every(k=>['rules','timezoneOffset'].includes(k))&&Array.isArray(x.rules),'TRADPLUS_GROUP_RULE_INVALID');
 for(const r of x.rules){
  requireValue(r&&typeof r==='object'&&!Array.isArray(r)&&Object.keys(r).every(k=>['name','type','op','data'].includes(k))&&allowedNames.has(r.name)&&allowedTypes.has(r.type)&&allowedOps.has(r.op)&&r.data!==undefined,'TRADPLUS_GROUP_RULE_UNSUPPORTED');
 }
 return JSON.stringify(x);
}

export function normalizeTradplusGroups(rows,format){
 requireValue(Array.isArray(rows)&&rows.length>0,'TRADPLUS_GROUPS_INVALID');
 requireValue(new Set(rows.map(r=>String(r.bucket_id))).size===1&&rows.every(r=>String(r.bucket_id)==='0'),'TRADPLUS_GROUP_AB_UNSUPPORTED');
 const normalized=rows.map(row=>{
  requireValue(['0','1'].includes(String(row.is_cold_scene))&&String(row.is_preset)==='0'&&String(row.status)==='1','TRADPLUS_GROUP_UNSUPPORTED');
  requireValue(String(row.is_cold_scene)!=='1'||format==='app_open','TRADPLUS_GROUP_UNSUPPORTED');
  requireValue(typeof row.group_name==='string'&&row.group_name.trim()&&/^\d+$/.test(String(row.group_id)),'TRADPLUS_GROUPS_INVALID');
  const fields={is_preset:0,is_cold_scene:Number(row.is_cold_scene),rule_json:normalizeRules(row.rule_json)};
  for(const k of stringFields){requireValue(typeof row[k]==='string','TRADPLUS_GROUPS_INVALID');fields[k]=row[k];}
  for(const k of numericFields){if(row[k]!==undefined&&row[k]!==null&&row[k]!==''){const n=Number(row[k]);requireValue(Number.isFinite(n),'TRADPLUS_GROUPS_INVALID');fields[k]=n;}}
  requireValue(Number.isInteger(fields.cache_num)&&Number.isInteger(fields.bidding_adsource_cache_num),'TRADPLUS_GROUPS_INVALID');
  if(format!=='app_open'){requireValue(!fields.request_fail_retry,'TRADPLUS_GROUP_UNSUPPORTED');delete fields.request_fail_retry;}
  if(format!=='banner'){requireValue(!fields.is_refresh&&!fields.refresh_time,'TRADPLUS_GROUP_UNSUPPORTED');delete fields.is_refresh;delete fields.refresh_time;}
  else if(fields.is_refresh===0)delete fields.refresh_time;
  return {name:row.group_name,isDefault:String(row.group_id)==='0',fields};
 });
 requireValue(normalized.filter(g=>g.isDefault).length===1&&new Set(normalized.map(g=>g.name)).size===normalized.length,'TRADPLUS_GROUPS_INVALID');
 // TradPlus returns the groups in their current priority order. Preserve that
 // order; the write path creates each custom group, then submits the complete
 // custom ID list to update_group_sort, so multiple custom groups are copied
 // without guessing or collapsing their priority.
 return normalized.sort((a,b)=>Number(a.isDefault)-Number(b.isDefault));
}

export function buildTradplusGroupWrites(groups,target,bucket){
 requireValue(Array.isArray(groups)&&groups.length>0&&typeof target==='string'&&/^[\w-]+$/.test(target)&&Number.isSafeInteger(bucket)&&bucket>=0,'TRADPLUS_GROUPS_INVALID');
 return groups.map(g=>({currency:'USD',group_list:[{...structuredClone(g.fields),group_name:g.name,adseat_uuid:target,bucket_id:bucket,...(g.isDefault?{group_id:0}:{})}]}));
}

export async function copyTradplusGroups(api,target,format,groups,write){
 const existing=await api.call('POST','/api/intermediary/group_list',{currency:'USD',adseat_uuid:target});
 const baseline=normalizeTradplusGroups(existing.data,format);
 requireValue(baseline.length===1&&baseline[0].isDefault,'TRADPLUS_TARGET_GROUPS_NOT_EMPTY');
 const writes=buildTradplusGroupWrites(groups,target,0),ids=[];
 for(let i=0;i<writes.length;i++){
  const result=await write(`group_${i}`,()=>api.call('POST','/api/intermediary/store',writes[i],true));
  const entries=result?.data?.list;requireValue(Array.isArray(entries)&&entries.length===1&&!entries[0].error_message,'WRITE_RESULT_UNKNOWN');
  if(!groups[i].isDefault){const id=Number(entries[0].group_id);requireValue(Number.isSafeInteger(id)&&id>0&&!ids.includes(id),'WRITE_RESULT_UNKNOWN');ids.push(id);}
 }
 if(ids.length){
  const body={currency:'USD',adseat_uuid:target,bucket_id:0,group_list:ids};
  const r=await write('group_sort',()=>api.call('POST','/api/intermediary/update_group_sort',body,true));
  requireValue(Array.isArray(r?.data?.group_list)&&JSON.stringify(r.data.group_list.map(Number))===JSON.stringify(ids),'WRITE_RESULT_UNKNOWN');
 }
 const after=await api.call('POST','/api/intermediary/group_list',{currency:'USD',adseat_uuid:target});
 requireValue(JSON.stringify(normalizeTradplusGroups(after.data,format))===JSON.stringify(groups),'TRADPLUS_GROUP_VERIFY_FAILED');
}

export async function tradplusGroupsMatch(api,target,format,groups){
 const current=await api.call('POST','/api/intermediary/group_list',{currency:'USD',adseat_uuid:target});
 return JSON.stringify(normalizeTradplusGroups(current.data,format))===JSON.stringify(groups);
}
