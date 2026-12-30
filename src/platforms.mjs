import { createHash, randomBytes } from 'node:crypto';
import { LocalError, requireValue } from './storage.mjs';
import {normalizeTradplusGroups} from './tradplus-groups.mjs';
const md5=v=>createHash('md5').update(v).digest('hex').toUpperCase();
const HOSTS={topon:'https://api.toponad.net',tradplus:'https://openapi.tradplusad.com'};
const TYPE={topon:{native:'native',interstitial:'interstitial',app_open:'splash',banner:'banner',rewarded:'rewarded_video'},tradplus:{native:1,interstitial:2,app_open:3,banner:4,rewarded:5}};
const paths={topon:new Set(['/v1/apps','/v1/placements','/v3/apps','/v1/deal_placement','/v3/mediation_segment']),tradplus:new Set(['/api/app/apps','/api/app/store','/api/app/allcategory','/api/seat/seats','/api/seat/store','/api/intermediary/group_list','/api/intermediary/store','/api/intermediary/update_group_sort'])};
import {sharedRequest} from './request-gate.mjs';
const hasErrors=value=>Array.isArray(value)?value.length>0:value!==undefined&&value!==null&&value!==''&&value!==false;
export function signedRequest(platform,c,method,path,body,stamp,nonce) {
  const base=path.split('?')[0],raw=body===undefined?'':JSON.stringify(body),headers={'Content-Type':'application/json','Accept':'application/json'};
  let resource=path;
  if(platform==='tradplus') {headers.bear=c.bear;resource=base+'?'+new URLSearchParams({sign:md5(c.secret+stamp+nonce+base),timestamp:stamp,nonce});}
  else {headers['X-Up-Key']=c.publisher_key;headers['X-Up-Timestamp']=stamp;headers['X-Up-Signature']=md5([method,md5(raw),'application/json',`X-Up-Key:${c.publisher_key}\nX-Up-Timestamp:${stamp}`,base].join('\n'));}
  return {url:HOSTS[platform]+resource,headers,raw};
}
export class Platform {
  constructor(platform,credentials,{fetcher=fetch,scope='default'}={}){requireValue(Object.hasOwn(HOSTS,platform),'PLATFORM_INVALID');this.platform=platform;this.c=credentials;this.fetcher=fetcher;this.scope=platform+':'+scope;}
  async call(method,path,body,write=false){
    const base=path.split('?')[0];
    requireValue(paths[this.platform].has(base)||(this.platform==='topon'&&/^\/v3\/(mediation_group\/[\w-]+|mediation_segment\/\d+|mediation_segment_priority\/\d+|mediation_segment\/\d+\/segment_id\/\d+\/attributes)$/.test(base)),'API_PATH_REJECTED');
    return sharedRequest(this.platform,async gate=>{
      const req=signedRequest(this.platform,this.c,method,path,body,String(this.platform==='topon'?Date.now():Math.floor(Date.now()/1000)),randomBytes(8).toString('hex'));
      let r,value;
      try{r=await this.fetcher(req.url,{method,headers:req.headers,body:body===undefined?undefined:req.raw,signal:AbortSignal.timeout(25000),redirect:'error'});
        if(r.status===429){gate.cooldown(60000);throw new LocalError(write?'WRITE_RESULT_UNKNOWN':'PLATFORM_RATE_LIMITED');}
        if(r.status===401||r.status===403)gate.cooldown(30000);
        const raw=await r.text();requireValue(raw.length<8_000_000,'RESPONSE_TOO_LARGE');value=JSON.parse(raw);
      }catch(e){if(e instanceof LocalError)throw e;throw new LocalError(write?'WRITE_RESULT_UNKNOWN':'PLATFORM_READ_FAILED');}
      if(!r.ok)throw new LocalError(write?'WRITE_RESULT_UNKNOWN':[401,403,600,601,603].includes(r.status)?'PLATFORM_CREDENTIALS_REJECTED':'PLATFORM_READ_FAILED');
      if(this.platform==='tradplus'){
        if(value?.code===200&&value?.status===200101)throw new LocalError('TRADPLUS_APP_SCOPE_DENIED');
        if(value?.code===200&&value?.status===200103)throw new LocalError('TRADPLUS_PERMISSION_DENIED');
        requireValue(value?.code===200&&value?.status===0,write?'PLATFORM_WRITE_REJECTED':'PLATFORM_CREDENTIALS_REJECTED');
      }
      else requireValue(value&&typeof value==='object'&&!hasErrors(value.error)&&!hasErrors(value.errors)&&!hasErrors(value.errs)&&[undefined,0,200].includes(value.code),write?'PLATFORM_WRITE_REJECTED':'PLATFORM_READ_FAILED');
      return value;
    // Keep one request in flight per platform across local assistant sessions.
    // A confirmed job may wait for the shared lane, but is not failed merely
    // because another session holds it longer than the old 12-second budget.
    },{gapMs:2000,waitMs:120000});
  }
  async apps({onPage=async()=>{}}={}){
    let out=[],seen=new Set();
    for(let i=0;i<500;i++){
      const r=await this.call('POST',this.platform==='topon'?'/v1/apps':'/api/app/apps',this.platform==='topon'?{start:i*100,limit:100}:{page:i+1});
      const a=this.platform==='topon'?(Array.isArray(r)?r:r.data):r.data?.app_list;
      requireValue(Array.isArray(a),'APPS_RESPONSE_INVALID');
      for(const item of a){
        const id=String((this.platform==='topon'?item.app_id:item.app_uuid)??'');
        const name=item.app_name;
        requireValue(id&&!seen.has(id)&&typeof name==='string'&&name.trim()&&name.trim()!=='undefined','APPS_RESPONSE_INVALID');
        seen.add(id);out.push({id,name:name.trim(),package:item.package_name,...(this.platform==='topon'?{appKey:String(item.app_key??'')}:{ }),raw:item});
      }
      await onPage();
      if(this.platform==='topon'&&a.length<100)return out;
      if(this.platform==='tradplus'&&[0,'0'].includes(r.data?.has_more))return out;
      requireValue(a.length>0&&(this.platform==='topon'||[1,'1'].includes(r.data?.has_more)),'APPS_PAGINATION_INVALID');
    }throw new LocalError('APPS_PAGINATION_LIMIT');
  }
  async categories(){const r=await this.call('POST','/api/app/allcategory',{});requireValue(Array.isArray(r.data?.first_category)&&Array.isArray(r.data?.sub_category),'CATEGORIES_INVALID');return r.data;}
  async placements(appId){
    requireValue(/^[\w-]+$/.test(appId),'APP_ID_INVALID');let out=[],seen=new Set();
    for(let i=0;i<500;i++){
      const r=await this.call('POST',this.platform==='topon'?'/v1/placements':'/api/seat/seats',this.platform==='topon'?{app_ids:[appId],start:i*100,limit:100}:{app_uuid:appId,page:i+1});
      const a=this.platform==='topon'?(Array.isArray(r)?r:r.data):r.data?.adseat_list;
      requireValue(Array.isArray(a),'PLACEMENTS_RESPONSE_INVALID');
      for(const p of a){requireValue(String(this.platform==='topon'?p.app_id:p.app_uuid)===appId,'PLACEMENT_SCOPE_MISMATCH');const id=String(p.placement_id||p.adseat_uuid||'');requireValue(id&&!seen.has(id),'PLACEMENTS_RESPONSE_INVALID');seen.add(id);
        const format=Object.entries(TYPE[this.platform]).find(([,v])=>String(v)===String(p.adformat??p.ad_type))?.[0];requireValue(format,'FORMAT_UNSUPPORTED');out.push({id,name:p.placement_name??p.seat_name??p.adseat_name,format,raw:p});}
      if(this.platform==='topon'&&a.length<100)return out;
      if(this.platform==='tradplus'){
        const more=r.data?.has_more;
        if([0,'0',false].includes(more))return out;
        // For a single app_uuid, TradPlus also returns the complete seat list
        // without has_more. Accept that documented scoped shape only here.
        if(more===undefined||more===null){
          const total=r.data?.total;
          requireValue(total===undefined||total===null||String(total)===String(out.length),'PLACEMENTS_PAGINATION_INVALID');
          return out;
        }
        requireValue([1,'1',true].includes(more),'PLACEMENTS_PAGINATION_INVALID');
      }
      requireValue(a.length>0,'PLACEMENTS_PAGINATION_INVALID');
    }throw new LocalError('PLACEMENTS_PAGINATION_LIMIT');
  }
  async groups(placementId){
    const g=await this.call('GET','/v3/mediation_group/'+placementId);const groups=g.data??g;
    requireValue(Array.isArray(groups)&&groups.length===1&&groups[0].is_pending===false&&groups[0].abtest_group_item_id===0,'SOURCE_AB_TEST_UNSUPPORTED');
    const gid=groups[0].mediation_group_id;requireValue(Number.isInteger(gid),'GROUP_ID_INVALID');
    const r=await this.call('GET','/v3/mediation_segment/'+gid);return {gid,groups:normalizeGroups(r.data??r)};
  }
  async tradplusGroups(placementId,format){
    requireValue(this.platform==='tradplus'&&/^[\w-]+$/.test(placementId),'API_PATH_REJECTED');
    const r=await this.call('POST','/api/intermediary/group_list',{currency:'USD',adseat_uuid:placementId});
    return normalizeTradplusGroups(r.data,format);
  }
  async createApp(project,extra){
    let body,path;
    if(this.platform==='topon') {path='/v3/apps';body={items:[{platform:1,name:project.name,package_name:project.package,store_on_sale:1,category:extra.category,sub_category:extra.sub_category,screen_orientation:Number(extra.direction),coppa:Number(extra.coppa),ccpa:Number(extra.ccpa)}]};}
    else{path='/api/app/store';body={app_list:[{app_name:project.name,os:1,package_name:project.package,category_id:Number(extra.category_id),direction:Number(extra.direction),is_release:Number(extra.is_release),...(String(extra.is_release)==='2'?{app_url:project.store_url,domain:project.domain,other_app_market:13}:{})}]};}
    const r=await this.call('POST',path,body,true);const a=this.platform==='topon'?r.items:r.data?.list;
    requireValue(Array.isArray(a)&&a.length===1&&!a[0].error_message&&!hasErrors(a[0].errors),'WRITE_RESULT_UNKNOWN');
    const id=a[0].uuid??a[0].app_uuid;requireValue(typeof id==='string'&&id,'WRITE_RESULT_UNKNOWN');return {appId:id,appKey:a[0].app_key||'',units:[]};
  }
  async createPlacement(appId,unit,extra){
    let body,path;
    if(this.platform==='topon'){path='/v1/deal_placement';body={count:1,app_id:appId,placements:[{placement_name:unit.name,adformat:TYPE.topon[unit.format],...(unit.format==='native'?{template:0}:{})}]};}
    else{path='/api/seat/store';const u={app_uuid:appId,seat_name:unit.name,ad_type:TYPE.tradplus[unit.format]};if(unit.format==='app_open')Object.assign(u,{skip_time:Number(extra.skip_time),countdown_time:Number(extra.countdown_time),is_skip:Number(extra.is_skip)});if(unit.format==='native')u.ad_type_template=1;requireValue(unit.format!=='rewarded','REWARDED_PARAMS_REQUIRED');if(unit.sourceParameters){const allowed=['cache_num','use_frequency','frequency_limit','frequency_unit_count','frequency_unit','ad_type_template','skip_time','countdown_time','is_skip','refresh_time'];requireValue(Object.entries(unit.sourceParameters).every(([k,v])=>allowed.includes(k)&&Number.isSafeInteger(v)),'TRADPLUS_PLACEMENT_UNSUPPORTED');Object.assign(u,unit.sourceParameters);}body={adseat_list:[u]};}
    const r=await this.call('POST',path,body,true);const a=this.platform==='topon'?(r.data??r):r.data?.list;
    requireValue(Array.isArray(a)&&a.length===1&&!a[0].error_message&&!hasErrors(a[0].errors),'WRITE_RESULT_UNKNOWN');const id=a[0].placement_id??a[0].adseat_uuid;requireValue(typeof id==='string'&&id,'WRITE_RESULT_UNKNOWN');return {id,name:unit.name,format:unit.format};
  }
}
// Preserve documented TopOn rule contracts exactly. Context-bound rules cannot
// be copied safely across apps without translating their referenced objects.
const portableRuleMethods=new Map([
  [20,[7,8]],[21,[7,8]],[22,[7,8]],[23,[0,1,11]],[24,[0,1,11]],
  [25,[9]],[26,[7,8]],[29,[4]],[30,[0,1,2,3]],[31,[0,1]],
  [33,[0,1,2,3,4]],[35,[7,8,9]],[36,[9]],[37,[9]],[38,[4]],
  [39,[7,8,9]],[46,[0,1]],[48,[0,1]],[52,[0,1]],[54,[0]],
]);
export function normalizeGroups(rows){
  requireValue(Array.isArray(rows)&&rows.length>0,'GROUPS_INVALID');let defaults=0;const names=new Set();
  const out=rows.map(g=>{
    requireValue(Number.isInteger(g.segment_id)&&g.segment_id>=0&&Number.isInteger(g.priority)&&Array.isArray(g.rules),'GROUPS_INVALID');
    if(g.segment_id===0)defaults++;
    requireValue(typeof g.segment_name==='string'&&!names.has(g.segment_name),'GROUPS_INVALID');names.add(g.segment_name);
    const rules=g.rules.map(r=>{
      requireValue(r&&typeof r==='object','GROUP_RULE_UNSUPPORTED');
      requireValue(![43,53].includes(r.type),'GROUP_RULE_CONTEXT_DEPENDENT');
      const legacy=[0,1,2,3,4,5,8,9,10,11,12,16,17,19].includes(r.type)&&[0,1,2,3,4,5,6,7,8,9].includes(r.rule);
      const current=portableRuleMethods.get(r.type)?.includes(r.rule);
      requireValue((legacy||current)&&r.content!==undefined,'GROUP_RULE_UNSUPPORTED');
      return {type:r.type,rule:r.rule,content:structuredClone(r.content)};
    });
    if(g.segment_id===0)requireValue(rules.length===0,'DEFAULT_GROUP_INVALID');
    const attrs={};for(const key of ['parallel_request_number','auto_load','hour_cap','day_cap','pacing']){requireValue(Number.isInteger(g[key]),'GROUP_ATTRIBUTES_MISSING');attrs[key]=g[key];}
    return {name:g.segment_name,isDefault:g.segment_id===0,priority:g.priority,rules,attributes:attrs};
  });requireValue(defaults===1,'DEFAULT_GROUP_INVALID');return out.sort((a,b)=>a.priority-b.priority);
}
export async function copyGroups(api,appId,placementId,source,write){
  const target=await api.groups(placementId);requireValue(target.groups.length===1,'TARGET_GROUPS_NOT_EMPTY');const ids=[];
  for(let i=0;i<source.length;i++){
    const g=source[i];let id=0;
    if(!g.isDefault){const r=await write('group_'+i,()=>api.call('POST','/v3/mediation_segment',{app_id:appId,placement_id:placementId,mediation_group_id:target.gid,segment_name:g.name,rules:g.rules},true));id=r.id??r.data?.id;requireValue(Number.isInteger(id)&&id>0,'WRITE_RESULT_UNKNOWN');ids.push(id);}
    await write('group_attributes_'+i,()=>api.call('POST',`/v3/mediation_segment/${target.gid}/segment_id/${id}/attributes`,g.attributes,true));
  }
  if(ids.length)await write('group_priority',()=>api.call('PUT','/v3/mediation_segment_priority/'+target.gid,{app_id:appId,placement_id:placementId,segment_ids:ids},true));
  const after=await api.groups(placementId);requireValue(after.groups.length===source.length,'GROUP_COPY_VERIFICATION_FAILED');
  for(let i=0;i<source.length;i++){const a=after.groups[i],b=source[i];requireValue(a.isDefault===b.isDefault&&(b.isDefault||a.name===b.name)&&JSON.stringify(a.rules)===JSON.stringify(b.rules)&&JSON.stringify(a.attributes)===JSON.stringify(b.attributes),'GROUP_COPY_VERIFICATION_FAILED');}
}

