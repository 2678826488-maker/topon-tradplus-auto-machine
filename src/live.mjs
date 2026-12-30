import { Store, LocalError, requireValue } from './storage.mjs';
import { Platform, copyGroups } from './platforms.mjs';
import {normalizeTradplusPlacement,copyTradplusGroups,tradplusGroupsMatch} from './tradplus-groups.mjs';
import { Sheets } from './lark-local.mjs';
import { Workbench } from './workbench.mjs';
import { projectKey, projectKeys, rankSourceApps, planHash, DEFAULT_TRADPLUS } from './planning.mjs';
import {locateManualWriteback,requireBlankManualApps,writeManualResult} from './manual-writeback.mjs';

const TOPON_CATEGORIES={App:['Daydream','Android Wear','Art & Design','Auto & Vehicles','Beauty','Books & Reference','Business','Comics','Communication','Dating','Education','Entertainment','Events','Finance','Food & Drink','Health & Fitness','House & Home','Libraries & Demo','Lifestyle','Maps & Navigation','Medical','Music & Audio','News & Magazines','Parenting','Personalisation','Photography','Productivity','Shopping','Social','Sports','Tools','Travel & Local','Video Players & Editors','Weather'],Game:['Action','Adventure','Arcade','Board','Card','Casino','Casual','Educational','Music','Puzzle','Racing','Role Playing','Simulation','Sports','Strategy','Trivia','Word'],Family:['Ages 5 & Under','Ages 6-8','Ages 9 & Over','Action & Adventure','Brain Games','Creativity','Education','Music and video','Pretend play']};
export class Live {
  constructor({store=new Store(),sheets=new Sheets(),workbench=new Workbench(),platform=(p,c,o)=>new Platform(p,c,{scope:o}),recover=false}={}){
    this.store=store;this.sheets=sheets;this.workbench=workbench;this.platform=platform;this.running=new Set();this.writeQueue=Promise.resolve();if(recover)this.store.recover();
  }
  async api(owner,p){const c=await this.store.credentials(owner,p);requireValue(c,'CREDENTIALS_REQUIRED');return this.platform(p,c,owner);}
  async availableWorkbenchAccounts(owner){
    const allowed=this.store.workbenchAccountIds(owner);
    if(!allowed.size)return [];
    return (await this.workbench.accounts()).filter(account=>allowed.has(account.id));
  }
  async init(owner){let accounts=[];try{accounts=await this.availableWorkbenchAccounts(owner);}catch{}return {configured:this.store.configured(owner),workbenchAccounts:accounts,toponCategories:TOPON_CATEGORIES,templates:this.store.templates(owner),jobs:this.store.list(owner).map(j=>this.view(j))};}
  async bind(owner,d){
    requireValue(!this.store.list(owner).some(j=>['RUNNING','QUEUED'].includes(j.status)),'ACCOUNT_BUSY');
    requireValue(['topon','tradplus'].includes(d.platform)&&d.credentials&&typeof d.credentials==='object','CREDENTIALS_INVALID');
    const keys=d.platform==='topon'?['publisher_key']:['bear','secret'];const c={};
    for(const k of keys){requireValue(typeof d.credentials[k]==='string'&&d.credentials[k].trim().length>0&&d.credentials[k].length<4096,'CREDENTIALS_INVALID');c[k]=d.credentials[k].trim();}
    const api=this.platform(d.platform,c,owner);const apps=await api.apps();let categories;
    if(d.platform==='tradplus')categories=await api.categories();
    await this.store.saveCredentials(owner,d.platform,c);return {configured:true,apps:apps.map(({id,name})=>({id,name})),categories};
  }
  async bindSelected(owner,fields){
    requireValue(!this.store.list(owner).some(j=>['RUNNING','QUEUED'].includes(j.status)),'ACCOUNT_BUSY');
    const rawTopon=fields?.topon?.publisher_key,rawBear=fields?.tradplus?.bear,rawSecret=fields?.tradplus?.secret;
    requireValue([rawTopon,rawBear,rawSecret].every(v=>v===undefined||typeof v==='string'),'CREDENTIALS_INVALID');
    const topon=String(rawTopon??'').trim(),bear=String(rawBear??'').trim(),secret=String(rawSecret??'').trim();
    requireValue(!(Boolean(bear)!==Boolean(secret)),'TRADPLUS_CREDENTIALS_INCOMPLETE');
    requireValue(Boolean(topon)||Boolean(bear),'CREDENTIALS_EMPTY');
    requireValue([topon,bear,secret].every(v=>v.length<4096),'CREDENTIALS_INVALID');
    const entries=[];
    if(topon)entries.push(['topon',{publisher_key:topon}]);
    if(bear)entries.push(['tradplus',{bear,secret}]);
    for(const [platform,credentials] of entries){
      const api=this.platform(platform,credentials,owner);
      await api.apps();
      if(platform==='tradplus')await api.categories();
    }
    await this.store.saveCredentialsBatch(owner,entries);
    return {configured:true};
  }
  async prepare(owner,d,{progress=async()=>{},heartbeat=async()=>{}}={}){
    const names=projectKeys(d.project);requireValue(Array.isArray(d.platforms)&&d.platforms.length>0&&new Set(d.platforms).size===d.platforms.length&&d.platforms.every(p=>['topon','tradplus'].includes(p)),'PLATFORMS_INVALID');
    const projects=[];
    for(const name of names){
      await progress('PROJECT_READ');
      const selected=d.projectChoices?.[name]??(names.length===1?d.projectChoice:undefined);
      const project=await this.sheets.project(name,selected);
      if(project.selectionRequired)return {...project,choiceFor:name};
      projects.push(project);
    }
    requireValue(new Set(projects.map(p=>p.package)).size===projects.length,'PROJECT_PACKAGE_DUPLICATE');
    const project=projects[0],apps={},categories={};let toponCredentialTag,tradplusCredentialTag;
    for(const p of d.platforms){await progress(p==='topon'?'TOPON_APPS':'TRADPLUS_APPS');const tag=this.store.credentialTag(owner,p);const api=await this.api(owner,p);const all=await api.apps({onPage:heartbeat});requireValue(this.store.credentialTag(owner,p)===tag,'ACCOUNT_CHANGED');requireValue(!projects.some(project=>all.some(a=>a.package===project.package)),'EXISTING_PACKAGE_REVIEW_REQUIRED');apps[p]=rankSourceApps(all,names[0]).map(a=>({id:a.id,name:a.name}));if(p==='topon')toponCredentialTag=tag;if(p==='tradplus'){tradplusCredentialTag=tag;await progress('TRADPLUS_CATEGORIES');categories.tradplus=await api.categories();requireValue(this.store.credentialTag(owner,p)===tag,'ACCOUNT_CHANGED');}}
    let workbenchAccounts=[];
    if(this.store.workbenchAccountIds(owner).size){
      await progress('WORKBENCH_ACCOUNTS');
      try{workbenchAccounts=await this.availableWorkbenchAccounts(owner);}catch{}
    }
    return {project,projects,platforms:d.platforms,apps,categories,workbenchAccounts,toponCredentialTag,tradplusCredentialTag};
  }
  async sourceApps(owner,requested,{heartbeat=async()=>{},platform='topon'}={}){
    requireValue(['topon','tradplus'].includes(platform),'PLATFORMS_INVALID');
    const tag=this.store.credentialTag(owner,platform);
    const api=await this.api(owner,platform);
    const all=await api.apps({onPage:heartbeat});
    requireValue(this.store.credentialTag(owner,platform)===tag,'ACCOUNT_CHANGED');
    return rankSourceApps(all,requested).map(({id,name})=>({id,name}));
  }
  async source(owner,sourceId,platform='topon'){
    requireValue(['topon','tradplus'].includes(platform),'PLATFORMS_INVALID');
    const api=await this.api(owner,platform);const apps=await api.apps();requireValue(apps.some(a=>a.id===sourceId),'SOURCE_APP_NOT_VISIBLE');
    const rows=await api.placements(sourceId);
    if(platform==='tradplus')for(const row of rows)normalizeTradplusPlacement(row);
    return rows.map(p=>({id:p.id,name:p.name,format:p.format}));
  }
  async previewToponUnit(owner,sourceId,placementId){
    const api=await this.api(owner,'topon');
    const placements=await api.placements(sourceId);
    const selected=placements.find(p=>p.id===placementId);
    requireValue(selected&&selected.raw.type!==2&&!selected.raw.share_pl_id,'PLACEMENT_NOT_REGULAR');
    const groups=await api.groups(placementId);
    return {sourceName:selected.name,format:selected.format,groupNames:groups.groups.map(group=>group.name)};
  }
  validateExtras(p,e,categories){
    requireValue(e&&(p==='topon'?[1,2,3]:[0,1,2]).includes(Number(e.direction)),'DIRECTION_REQUIRED');
    if(p==='topon')requireValue(TOPON_CATEGORIES[e.category]?.includes(e.sub_category)&&[1,2].includes(Number(e.coppa))&&[1,2].includes(Number(e.ccpa)),'TOPON_PARAMETERS_REQUIRED');
    else{
      requireValue(categories?.sub_category?.some(c=>String(c.id)===String(e.category_id)),'TRADPLUS_CATEGORY_REQUIRED');
      const skip=Number(e.skip_time),duration=Number(e.countdown_time);
      requireValue(['1','2'].includes(String(e.is_release))&&[0,1].includes(Number(e.is_skip))&&Number.isInteger(skip)&&skip>=0&&skip<=10&&Number.isInteger(duration)&&duration>=3&&duration<=10&&duration>skip,'TRADPLUS_PARAMETERS_REQUIRED');
    }
  }
  async plan(owner,prepared,d,{writebackMode}={}){
    requireValue(prepared,'PREPARE_REQUIRED');const p=prepared.project;
    const extra={},rules={},workbenchAccounts={},credentialTags={};
    for(const platform of prepared.platforms){
      this.validateExtras(platform,d.extra?.[platform],prepared.categories.tradplus);extra[platform]=structuredClone(d.extra[platform]);
      if(platform==='tradplus'&&String(extra[platform].is_release)==='2'){
        for(const project of (prepared.projects?.length?prepared.projects:[prepared.project])){
          requireValue(project.store_url&&project.domain,'PUBLISHED_STORE_DETAILS_REQUIRED');
          let parsed;try{parsed=new URL(project.store_url);}catch{throw new LocalError('STORE_URL_INVALID');}
          requireValue(parsed.protocol==='https:'&&parsed.hostname==='play.google.com'&&parsed.searchParams.get('id')===project.package,'STORE_PACKAGE_MISMATCH');
        }
      }
      credentialTags[platform]=this.store.credentialTag(owner,platform);
      const selected=d.workbenchAccounts?.[platform];
      if(selected===undefined||selected===null||selected===''||selected==='none')workbenchAccounts[platform]=null;
      else{const account=prepared.workbenchAccounts.find(a=>a.id===selected&&a.platform===platform);requireValue(account,'WORKBENCH_ACCOUNT_SELECTION_REQUIRED');workbenchAccounts[platform]=account.id;}
      if(platform==='topon'){
        const choices=Array.isArray(d.toponUnits)?d.toponUnits:d.placementIds?.map(id=>({sourcePlacement:id}));
        requireValue(Array.isArray(choices)&&choices.length>0&&choices.length<=16,'PLACEMENTS_REQUIRED');
        rules.topon=[];
        if(d.sourceId){
          requireValue(prepared.apps.topon.some(a=>a.id===d.sourceId),'SOURCE_APP_REQUIRED');const api=await this.api(owner,'topon');const available=await api.placements(d.sourceId);
          for(const choice of choices){
            const unit=available.find(a=>a.id===choice.sourcePlacement);
            requireValue(unit&&unit.raw.type!==2&&!unit.raw.share_pl_id,'PLACEMENT_NOT_REGULAR');
            const name=choice.name===undefined?unit.name:String(choice.name).trim();
            requireValue(typeof name==='string'&&name.length>0&&name.length<=100,'PLACEMENT_RULE_INVALID');
            const groups=await api.groups(choice.sourcePlacement);
            rules.topon.push({name,sourceName:unit.name,format:unit.format,trafficGroups:groups.groups,sourcePlacement:choice.sourcePlacement});
          }
        }else for(const choice of choices){
          requireValue(!choice.sourcePlacement&&typeof choice.name==='string'&&choice.name.trim().length>0&&choice.name.length<=100&&['interstitial','app_open','banner','native','rewarded'].includes(choice.format),'PLACEMENT_RULE_INVALID');
          rules.topon.push({name:choice.name.trim(),format:choice.format});
        }
      }else{
        const supplied=d.tradplusUnits??DEFAULT_TRADPLUS;
        requireValue(Array.isArray(supplied)&&supplied.length>0&&supplied.length<=16,'PLACEMENTS_REQUIRED');
        if(d.tradplusSourceId){
          requireValue(prepared.apps.tradplus.some(a=>a.id===d.tradplusSourceId),'SOURCE_APP_REQUIRED');
          requireValue(prepared.tradplusCredentialTag&&this.store.credentialTag(owner,'tradplus')===prepared.tradplusCredentialTag,'SOURCE_KEY_CHANGED');
          const api=await this.api(owner,'tradplus'),available=await api.placements(d.tradplusSourceId);rules.tradplus=[];
          for(const choice of supplied){
            requireValue(typeof choice.name==='string'&&choice.name.trim()&&choice.name.length<=100,'PLACEMENT_RULE_INVALID');
            const source=available.find(x=>x.id===choice.sourcePlacement);requireValue(source,'SOURCE_CHANGED');
            const snapshot=normalizeTradplusPlacement(source);
            rules.tradplus.push({name:choice.name.trim(),sourceName:snapshot.name,sourcePlacement:snapshot.id,format:snapshot.format,sourceParameters:snapshot.parameters});
          }
          requireValue(this.store.credentialTag(owner,'tradplus')===prepared.tradplusCredentialTag,'ACCOUNT_CHANGED');
        }else rules.tradplus=supplied.map(u=>{requireValue(typeof u.name==='string'&&u.name.trim().length>0&&u.name.length<=100&&['interstitial','app_open','banner','native'].includes(u.format),'PLACEMENT_RULE_INVALID');return {name:u.name.trim(),format:u.format};});
      }
      requireValue(new Set(rules[platform].map(u=>u.name)).size===rules[platform].length,'PLACEMENT_NAMES_DUPLICATE');
    }
    requireValue(Object.values(rules).flat().length<=20,'TOO_MANY_PLACEMENTS');
    const projects=prepared.projects?.length?prepared.projects:[p];
    let projectLocations=null;
    if(writebackMode==='manual-material'){projectLocations=[];for(const project of projects){const target=await locateManualWriteback(this.sheets,project,prepared.platforms);await requireBlankManualApps(this.sheets,target,prepared.platforms);projectLocations.push(target);}}
    const location=projectLocations?.[0]??await this.sheets.planLocation(rules.topon?.length||0,rules.tradplus?.length||0);
    return {mode:'live',project:p,...(prepared.projects?.length>1?{projects:prepared.projects}:{}),...(projectLocations?{projectLocations}:{}),platforms:prepared.platforms,extra,rules,sourceId:d.sourceId,tradplusSourceId:d.tradplusSourceId,workbenchAccounts,credentialTags,location,createdAt:Date.now()};
  }
  async verifyTradplusSource(api,plan){
    if(!plan.tradplusSourceId)return;
    const available=await api.placements(plan.tradplusSourceId);
    for(const rule of plan.rules.tradplus){
      const source=available.find(p=>p.id===rule.sourcePlacement);requireValue(source,'SOURCE_CHANGED');
      const snap=normalizeTradplusPlacement(source);requireValue(snap.name===rule.sourceName&&snap.format===rule.format&&JSON.stringify(snap.parameters)===JSON.stringify(rule.sourceParameters),'SOURCE_CHANGED');
      if(Array.isArray(rule.trafficGroups))requireValue(JSON.stringify(await api.tradplusGroups(snap.id,snap.format))===JSON.stringify(rule.trafficGroups),'SOURCE_CHANGED');
    }
  }
  async resumeTradplusGroups(api,job,unit,rule,prefix){
    if(!Array.isArray(rule.trafficGroups))return;
    const attempted=Object.keys(job.journal).some(k=>k.startsWith(prefix+'group_'));
    if(attempted){requireValue(await tradplusGroupsMatch(api,unit.id,rule.format,rule.trafficGroups),'WRITE_RESULT_UNKNOWN');return;}
    job.step='TRADPLUS_COPY_GROUPS';this.store.save(job);
    await copyTradplusGroups(api,unit.id,rule.format,rule.trafficGroups,async(key,fn)=>{
      const k=prefix+key;requireValue(!job.journal[k],'WRITE_ALREADY_ATTEMPTED');job.journal[k]={status:'SENDING'};this.store.save(job);
      const result=await fn();job.journal[k]={status:'RECEIVED',result};this.store.save(job);return result;
    });
  }
  async execute(owner,plan,hash,cardSession){
    // The final preview may remain open while the submitter reviews it.
    // run()/runBatch() re-read source details and account state before writes.
    requireValue(plan&&planHash(plan)===hash,'PLAN_EXPIRED');
    const job=this.store.createJob(owner,plan,cardSession);this.running.add(job.id);
    // One local coordinator serializes jobs to prevent sheet placement races.
    this.writeQueue=this.writeQueue.then(()=>job.plan.projects?.length>1?this.runBatch(job):this.run(job)).catch(()=>{}).finally(()=>this.running.delete(job.id));return this.view(job);
  }
  view(j){
    const names=j.plan.projects?.map(p=>p.name);
    const results=names?Object.fromEntries(Object.entries(j.results).flatMap(([name,byPlatform])=>Object.entries(byPlatform).map(([platform,result])=>[`${name} · ${platform}`,result]))):j.results;
    const unmapped=names?(j.batchDeliveries??[]).flatMap((delivery,i)=>(delivery?.unmapped??[]).map(item=>({...item,project:names[i]}))):(j.unmapped??[]);
    return {id:j.id,status:j.status,step:j.step,error_code:j.error_code??null,project:names?.join('、')??j.plan.project.name,results,sheet:j.sheet,synced:j.synced,unmapped,tradplusSkipped:!!j.skipTradplusUnits,scopeDecisionAvailable:['WAITING_USER','FAILED'].includes(j.status)&&this.scopeDecisionAllowed(j),workbenchRequested:Object.entries(j.plan.workbenchAccounts??{}).some(([p,id])=>id&&!(p==='tradplus'&&j.skipTradplusUnits))};
  }
  scopeDecisionAllowed(job,index=job.batchIndex??0){
    if(job.step!=='TRADPLUS_CREATE_PLACEMENT'||job.error_code!=='TRADPLUS_APP_SCOPE_DENIED')return false;
    const key=job.plan.projects?.length>1?`${index}_tradplus`:'tradplus';
    const project=job.plan.projects?.[index]??job.plan.project;
    const result=job.plan.projects?.length>1?job.results?.[project?.name]?.tradplus:job.results?.tradplus;
    const top=job.plan.projects?.length>1?job.results?.[project?.name]?.topon:job.results?.topon;
    return !!(project&&result?.appId&&Array.isArray(result.units)&&result.units.length===0&&
      job.journal?.[`${key}_app`]?.status==='RECEIVED'&&job.journal[`${key}_app`].result?.appId===result.appId&&
      (job.plan.rules?.tradplus?.length??0)>0&&job.plan.rules.tradplus.every((_,i)=>{
        const entry=job.journal[`${key}_unit_${i}`];return !entry||entry.status==='SENDING';
      })&&(!job.plan.platforms.includes('topon')||
      (top?.appId&&top.units?.length===job.plan.rules.topon.length)));
  }
  pauseForScope(job,e){
    job.error_code=e instanceof LocalError?e.code:'LOCAL_EXECUTION_FAILED';
    job.status=this.scopeDecisionAllowed(job)?'WAITING_USER':e?.code==='WRITE_RESULT_UNKNOWN'?'REVIEW_REQUIRED':'FAILED';
    this.store.save(job);
  }
  async runBatch(job){
    const save=()=>this.store.save(job);
    const write=async(key,fn)=>{
      requireValue(!job.journal[key],'WRITE_ALREADY_ATTEMPTED');
      job.journal[key]={status:'SENDING'};save();
      const result=await fn();job.journal[key]={status:'RECEIVED',result};save();return result;
    };
    try{
      job.status='RUNNING';save();
      const projects=job.plan.projects;
      for(let index=job.batchIndex??0;index<projects.length;index++){
        const project=projects[index];job.batchIndex=index;job.step='PREFLIGHT';save();
        const fresh=await this.sheets.project(project.name,project.sourceRef);
        requireValue(!fresh.selectionRequired&&fresh.package===project.package&&fresh.store_url===project.store_url,'PROJECT_CHANGED');
        const location=job.plan.location?.kind==='manual-material-v1'?await locateManualWriteback(this.sheets,project,job.plan.platforms):await this.sheets.planLocation(job.plan.rules.topon?.length||0,job.plan.rules.tradplus?.length||0);
        if(job.plan.projectLocations)requireValue(JSON.stringify(location)===JSON.stringify(job.plan.projectLocations[index]),'DESTINATION_CHANGED');
        else if(index===0)requireValue(JSON.stringify(location)===JSON.stringify(job.plan.location),'DESTINATION_CHANGED');
        if(location.kind==='manual-material-v1')await requireBlankManualApps(this.sheets,location,job.plan.platforms);
        job.batchLocations??=[];job.batchLocations[index]=location;save();
        const apis={};
        for(const platform of job.plan.platforms){
          requireValue(this.store.credentialTag(job.owner,platform)===job.plan.credentialTags[platform],'ACCOUNT_CHANGED');
          apis[platform]=await this.api(job.owner,platform);
          requireValue(!(await apis[platform].apps()).some(a=>a.package===fresh.package),'EXISTING_PACKAGE_REVIEW_REQUIRED');
        }
        if(apis.topon&&job.plan.sourceId){
          const source=await apis.topon.placements(job.plan.sourceId);
          for(const rule of job.plan.rules.topon){
            requireValue(source.some(u=>u.id===rule.sourcePlacement&&u.name===(rule.sourceName??rule.name)&&u.format===rule.format),'SOURCE_CHANGED');
            const snapshot=await apis.topon.groups(rule.sourcePlacement);
            requireValue(JSON.stringify(snapshot.groups)===JSON.stringify(rule.trafficGroups),'SOURCE_CHANGED');
          }
        }
        if(apis.tradplus&&job.plan.tradplusSourceId)await this.verifyTradplusSource(apis.tradplus,job.plan);
        const results={};job.results[project.name]=results;save();
        for(const platform of job.plan.platforms){
          job.step=platform.toUpperCase()+'_CREATE_APP';save();
          const result=await write(`${index}_${platform}_app`,()=>apis[platform].createApp(project,job.plan.extra[platform]));
          if(platform==='tradplus'&&job.skipTradplusUnits)result.skipped=true;
          results[platform]=result;save();
          for(let unitIndex=0;unitIndex<(platform==='tradplus'&&job.skipTradplusUnits?0:job.plan.rules[platform].length);unitIndex++){
            job.step=platform.toUpperCase()+'_CREATE_PLACEMENT';save();
            const rule=job.plan.rules[platform][unitIndex];
            const unit=await write(`${index}_${platform}_unit_${unitIndex}`,()=>apis[platform].createPlacement(result.appId,rule,job.plan.extra[platform]));
            result.units.push(unit);save();
            if(platform==='topon'&&Array.isArray(rule.trafficGroups)){
              job.step='TOPON_COPY_GROUPS';save();
              await copyGroups(apis[platform],result.appId,unit.id,rule.trafficGroups,(key,fn)=>write(`${index}_${platform}_${unitIndex}_${key}`,fn));
            }
            if(platform==='tradplus'&&Array.isArray(rule.trafficGroups)){
              job.step='TRADPLUS_COPY_GROUPS';save();
              await copyTradplusGroups(apis[platform],unit.id,rule.format,rule.trafficGroups,(key,fn)=>write(`${index}_${platform}_${unitIndex}_${key}`,fn));
            }
          }
          job.step=platform.toUpperCase()+'_READBACK';save();
          if(!(platform==='tradplus'&&job.skipTradplusUnits)){
            const apps=await apis[platform].apps();
            const app=apps.find(a=>a.id===result.appId&&a.package===project.package);requireValue(app,'APP_READBACK_FAILED');
            if(platform==='topon'){requireValue(!result.appKey||!app.appKey||result.appKey===app.appKey,'APP_KEY_READBACK_FAILED');result.appKey=result.appKey||app.appKey;requireValue(result.appKey,'APP_KEY_READBACK_FAILED');save();}
            const units=await apis[platform].placements(result.appId);
            requireValue(result.units.every(u=>units.some(x=>x.id===u.id&&x.name===u.name&&x.format===u.format)),'PLACEMENT_READBACK_FAILED');
            if(platform==='tradplus'&&job.plan.tradplusSourceId)for(let i=0;i<result.units.length;i++){
              const actual=normalizeTradplusPlacement(units.find(u=>u.id===result.units[i].id)),expected=job.plan.rules.tradplus[i].sourceParameters;
              requireValue(Object.entries(expected).every(([k,v])=>actual.parameters[k]===v),'PLACEMENT_READBACK_FAILED');
            }
          }
        }
        await this.deliverBatchItem(job,index);
        job.batchIndex=index+1;save();
      }
      job.sheet=job.batchDeliveries.at(-1)?.sheet??null;
      job.synced=job.batchDeliveries.every(item=>item?.synced);
      job.status='SUCCESS';job.step='COMPLETE';delete job.error_code;save();
    }catch(e){
      this.pauseForScope(job,e);
    }
  }
  async deliverBatchItem(job,index){
    const project=job.plan.projects[index],results=job.results[project.name],location=job.batchLocations?.[index];
    requireValue(location&&results&&job.plan.platforms.every(p=>results[p]?.appId),'BATCH_CHECKPOINT_INVALID');
    job.batchDeliveries??=[];const delivery=job.batchDeliveries[index]??={sheet:null,synced:false};
    if(!delivery.sheet){
      job.step='SHEET_WRITEBACK';this.store.save(job);
      if(location.kind==='manual-material-v1'){const result=await writeManualResult(this.sheets,location,project,results);delivery.sheet=result.url;delivery.unmapped=result.unmapped;}
      else delivery.sheet=await this.sheets.writeResult(location,project,results);this.store.save(job);
    }
    if(!delivery.synced){
      if(Object.values(job.plan.workbenchAccounts??{}).some(Boolean)){
        job.step='WORKBENCH_SYNC';this.store.save(job);
        await this.workbench.sync({plan:{...job.plan,project,workbenchAccounts:{...job.plan.workbenchAccounts,...(job.skipTradplusUnits?{tradplus:null}:{})}},results});
      }
      delivery.synced=true;this.store.save(job);
    }
  }
  async run(job){
    const save=()=>this.store.save(job);
    const write=async(key,fn)=>{
      requireValue(!job.journal[key],'WRITE_ALREADY_ATTEMPTED');job.journal[key]={status:'SENDING'};save();
      const r=await fn();job.journal[key]={status:'RECEIVED',result:r};save();return r;
    };
    try{
      job.status='RUNNING';job.step='PREFLIGHT';save();
      const fresh=await this.sheets.project(job.plan.project.name,job.plan.project.sourceRef);requireValue(!fresh.selectionRequired&&fresh.package===job.plan.project.package&&fresh.store_url===job.plan.project.store_url,'PROJECT_CHANGED');
      const location=job.plan.location?.kind==='manual-material-v1'?await locateManualWriteback(this.sheets,job.plan.project,job.plan.platforms):await this.sheets.planLocation(job.plan.rules.topon?.length||0,job.plan.rules.tradplus?.length||0);
      requireValue(JSON.stringify(location)===JSON.stringify(job.plan.location),'DESTINATION_CHANGED');
      if(location.kind==='manual-material-v1')await requireBlankManualApps(this.sheets,location,job.plan.platforms);
      const apis={};for(const p of job.plan.platforms){
        if(job.plan.credentialTags)requireValue(this.store.credentialTag(job.owner,p)===job.plan.credentialTags[p],'ACCOUNT_CHANGED');
        apis[p]=await this.api(job.owner,p);requireValue(!(await apis[p].apps()).some(a=>a.package===fresh.package),'EXISTING_PACKAGE_REVIEW_REQUIRED');
      }
      if(apis.topon&&job.plan.sourceId){
        const source=await apis.topon.placements(job.plan.sourceId);
        for(const rule of job.plan.rules.topon){
          requireValue(source.some(u=>u.id===rule.sourcePlacement&&u.name===(rule.sourceName??rule.name)&&u.format===rule.format),'SOURCE_CHANGED');
          const snapshot=await apis.topon.groups(rule.sourcePlacement);
          requireValue(JSON.stringify(snapshot.groups)===JSON.stringify(rule.trafficGroups),'SOURCE_CHANGED');
        }
      }
      if(apis.tradplus&&job.plan.tradplusSourceId)await this.verifyTradplusSource(apis.tradplus,job.plan);
      for(const p of job.plan.platforms){
        job.step=p.toUpperCase()+'_CREATE_APP';save();
        const result=await write(p+'_app',()=>apis[p].createApp(job.plan.project,job.plan.extra[p]));job.results[p]=result;save();
        for(let i=0;i<(p==='tradplus'&&job.skipTradplusUnits?0:job.plan.rules[p].length);i++){
          job.step=p.toUpperCase()+'_CREATE_PLACEMENT';save();const rule=job.plan.rules[p][i];
          const u=await write(p+'_unit_'+i,()=>apis[p].createPlacement(result.appId,rule,job.plan.extra[p]));result.units.push(u);save();
          if(p==='topon'&&Array.isArray(rule.trafficGroups)){job.step='TOPON_COPY_GROUPS';save();await copyGroups(apis[p],result.appId,u.id,rule.trafficGroups,(key,fn)=>write(`${p}_${i}_${key}`,fn));}
          if(p==='tradplus'&&Array.isArray(rule.trafficGroups)){job.step='TRADPLUS_COPY_GROUPS';save();await copyTradplusGroups(apis[p],u.id,rule.format,rule.trafficGroups,(key,fn)=>write(`${p}_${i}_${key}`,fn));}
        }
        job.step=p.toUpperCase()+'_READBACK';save();
        if(!(p==='tradplus'&&job.skipTradplusUnits)){
          const apps=await apis[p].apps();const app=apps.find(a=>a.id===result.appId&&a.package===job.plan.project.package);requireValue(app,'APP_READBACK_FAILED');
          if(p==='topon'){requireValue(!result.appKey||!app.appKey||result.appKey===app.appKey,'APP_KEY_READBACK_FAILED');result.appKey=result.appKey||app.appKey;requireValue(result.appKey,'APP_KEY_READBACK_FAILED');save();}
          const units=await apis[p].placements(result.appId);requireValue(result.units.every(u=>units.some(x=>x.id===u.id&&x.name===u.name&&x.format===u.format)),'PLACEMENT_READBACK_FAILED');
          if(p==='tradplus'&&job.plan.tradplusSourceId)for(let i=0;i<result.units.length;i++){
            const actual=normalizeTradplusPlacement(units.find(u=>u.id===result.units[i].id)),expected=job.plan.rules.tradplus[i].sourceParameters;
            requireValue(Object.entries(expected).every(([k,v])=>actual.parameters[k]===v),'PLACEMENT_READBACK_FAILED');
          }
        }
      }
      await this.deliver(job);
    }catch(e){this.pauseForScope(job,e);}
  }
  async deliver(job){
    if(!job.sheet){job.step='SHEET_WRITEBACK';this.store.save(job);if(job.plan.location?.kind==='manual-material-v1'){const result=await writeManualResult(this.sheets,job.plan.location,job.plan.project,job.results);job.sheet=result.url;job.unmapped=result.unmapped;}else job.sheet=await this.sheets.writeResult(job.plan.location,job.plan.project,job.results);this.store.save(job);}
    if(!job.synced){
      if(Object.values(job.plan.workbenchAccounts??{}).some(Boolean)){
        job.step='WORKBENCH_SYNC';this.store.save(job);await this.workbench.sync(job.skipTradplusUnits?{...job,plan:{...job.plan,workbenchAccounts:{...job.plan.workbenchAccounts,tradplus:null}}}:job);
      }
      job.synced=true;this.store.save(job);
    }
    job.status='SUCCESS';job.step='COMPLETE';delete job.error_code;this.store.save(job);
  }
  async retryDelivery(owner,id){const job=this.store.get(owner,id);
    requireValue(job.status==='FAILED'&&['SHEET_WRITEBACK','WORKBENCH_SYNC','BATCH_PAUSED'].includes(job.step)&&!this.running.has(id),'DELIVERY_RETRY_NOT_ALLOWED');
    if(job.step==='BATCH_PAUSED'){
      const index=job.batchIndex;
      requireValue(job.plan.projects?.length>index&&Number.isInteger(index)&&index>0&&
        job.batchDeliveries?.[index-1]?.sheet&&job.batchDeliveries[index-1].synced===true&&
        !job.results?.[job.plan.projects[index].name],'BATCH_RESUME_CHECKPOINT_INVALID');
      job.status='RUNNING';this.store.save(job);this.running.add(id);
      this.writeQueue=this.writeQueue.then(()=>this.runBatch(job)).catch(()=>{}).finally(()=>this.running.delete(id));
      return this.view(job);
    }
    job.status='RUNNING';this.store.save(job);this.running.add(id);this.writeQueue=this.writeQueue.then(async()=>{try{
      if(job.plan.projects?.length>1){
        await this.deliverBatchItem(job,job.batchIndex);
        job.batchIndex++;this.store.save(job);
        if(job.batchIndex===job.plan.projects.length){job.sheet=job.batchDeliveries.at(-1)?.sheet??null;job.synced=job.batchDeliveries.every(item=>item?.synced);job.status='SUCCESS';job.step='COMPLETE';delete job.error_code;this.store.save(job);}
        else{job.status='FAILED';job.step='BATCH_PAUSED';job.error_code='BATCH_REMAINING_NOT_STARTED';this.store.save(job);}
      }else await this.deliver(job);
    }catch(e){job.status='FAILED';job.error_code=e instanceof LocalError?e.code:'DELIVERY_FAILED';this.store.save(job);}finally{this.running.delete(id);}});return this.view(job);}

  async resumePreflight(owner,id){
    const job=this.store.get(owner,id);
    const empty=value=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===0;
    const batchSafe=!job.plan.projects?.length||((job.batchIndex===undefined||job.batchIndex===0)&&
      (!job.batchLocations||job.batchLocations.length===0)&&(!job.batchDeliveries||job.batchDeliveries.length===0));
    requireValue(job.status==='FAILED'&&job.step==='PREFLIGHT'&&job.error_code==='REQUEST_QUEUE_BUSY'&&
      empty(job.journal)&&empty(job.results)&&!job.sheet&&!job.synced&&batchSafe&&!this.running.has(id),
      'PREFLIGHT_RESUME_NOT_ALLOWED');
    requireValue(this.store.claimStoppedJob(job),'RESUME_BUSY');
    delete job.error_code;this.store.save(job);this.running.add(id);
    this.writeQueue=this.writeQueue.then(()=>job.plan.projects?.length>1?this.runBatch(job):this.run(job)).catch(()=>{}).finally(()=>this.running.delete(id));
    return this.view(job);
  }

  // The scope decision continues the original checkpoint. It never creates an app or repeats TopOn writes.
  async decideTradplusScope(owner,id,choice){
    const job=this.store.get(owner,id);
    requireValue(['retry','skip'].includes(choice)&&['WAITING_USER','FAILED'].includes(job.status)&&this.scopeDecisionAllowed(job),'SCOPE_DECISION_NOT_ALLOWED');
    requireValue(!this.running.has(id),'RESUME_BUSY');
    requireValue(this.store.claimStoppedJob(job),'RESUME_BUSY');
    this.running.add(id);
    this.writeQueue=this.writeQueue.then(()=>this.finishTradplusScope(job,choice)).catch(()=>{}).finally(()=>this.running.delete(id));
    return this.view(job);
  }
  // Recover the one failed skip callback without repeating any received write.
  async recoverFailedSkip(owner,id,sessionId,chat){
    const job=this.store.get(owner,id);
    const projects=job.plan?.projects;
    const cards=this.store.cardJobs().filter(s=>s.jobId===id&&!s.superseded);
    const card=cards[0],first=projects?.[0],second=projects?.[1];
    requireValue(projects?.length===2&&second?.name==='RL06B'&&
      cards.length===1&&card.id===sessionId&&card.owner===owner&&card.chat===chat&&
      card.stage==='submitted'&&card.lastAction==='scope_skip'&&
      job.status==='FAILED'&&job.step==='TRADPLUS_CREATE_PLACEMENT'&&
      job.error_code==='APP_READBACK_FAILED'&&job.batchIndex===0&&
      !job.skipTradplusUnits&&!this.running.has(id),'SKIP_RECOVERY_CHECKPOINT_CHANGED');
    const top=job.results?.[first.name]?.topon,tp=job.results?.[first.name]?.tradplus;
    requireValue(top?.appId&&top.units?.length===job.plan.rules.topon.length&&
      tp?.appId&&Array.isArray(tp.units)&&tp.units.length===0&&
      job.journal?.['0_topon_app']?.status==='RECEIVED'&&
      job.journal?.['0_tradplus_app']?.status==='RECEIVED'&&
      job.journal['0_tradplus_app'].result?.appId===tp.appId&&
      !job.results?.[second.name]&&
      !Object.keys(job.journal).some(key=>key.startsWith('1_'))&&
      !job.batchDeliveries?.[0]&&
      !this.store.db.prepare('SELECT body FROM jobs').all().some(({body})=>['RUNNING','QUEUED'].includes(JSON.parse(body).status)),
      'SKIP_RECOVERY_CHECKPOINT_CHANGED');
    requireValue(this.store.claimStoppedJob(job),'RESUME_BUSY');
    this.running.add(id);
    this.writeQueue=this.writeQueue.then(()=>this.finishTradplusScope(job,'skip')).catch(()=>{}).finally(()=>this.running.delete(id));
    return this.view(job);
  }
  async finishTradplusScope(job,choice){
    const index=job.plan.projects?.length>1?job.batchIndex??0:0;
    const project=job.plan.projects?.[index]??job.plan.project;
    const prefix=job.plan.projects?.length>1?`${index}_tradplus`:'tradplus';
    const result=job.plan.projects?.length>1?job.results[project.name].tradplus:job.results.tradplus;
    const save=()=>this.store.save(job);
    try{
      if(job.plan.credentialTags)requireValue(this.store.credentialTag(job.owner,'tradplus')===job.plan.credentialTags.tradplus,'ACCOUNT_CHANGED');
      if(choice==='skip'){
        requireValue(job.journal?.[`${prefix}_app`]?.status==='RECEIVED'&&job.journal[`${prefix}_app`].result?.appId===result.appId&&Array.isArray(result.units)&&result.units.length===0,'BATCH_CHECKPOINT_INVALID');
        result.skipped=true;job.skipTradplusUnits=true;save();
      }else{
        const api=await this.api(job.owner,'tradplus');
        if(job.plan.tradplusSourceId)await this.verifyTradplusSource(api,job.plan);
        const apps=await api.apps();
        requireValue(apps.some(a=>a.id===result.appId&&a.package===project.package),'APP_READBACK_FAILED');
        const rules=job.plan.rules.tradplus;
        let remote;
        try{remote=await api.placements(result.appId);}catch(e){
          if(e?.code==='TRADPLUS_APP_SCOPE_DENIED'){job.status='WAITING_USER';job.step='TRADPLUS_CREATE_PLACEMENT';job.error_code=e.code;save();return;}
          throw e;
        }
        for(let i=0;i<rules.length;i++){
          const rule=rules[i],key=`${prefix}_unit_${i}`;
          remote=await api.placements(result.appId);
          const same=remote.filter(u=>u.name===rule.name&&u.format===rule.format);
          requireValue(same.length<=1&&!remote.some(u=>u.name===rule.name&&u.format!==rule.format),'RESUME_REMOTE_AMBIGUOUS');
          let unit=same[0];
          if(!unit){
            requireValue(!job.journal[key]||job.journal[key].status==='SENDING','RESUME_CHECKPOINT_INVALID');
            job.step='TRADPLUS_CREATE_PLACEMENT';job.journal[key]={status:'SENDING'};save();
            unit=await api.createPlacement(result.appId,rule,job.plan.extra.tradplus);
          }
          const adopted={id:unit.id,name:rule.name,format:rule.format};
          requireValue(adopted.id,'PLACEMENT_READBACK_FAILED');
          job.journal[key]={status:'RECEIVED',result:adopted};
          if(!result.units.some(u=>u.id===adopted.id))result.units.push(adopted);
          save();
          await this.resumeTradplusGroups(api,job,adopted,rule,job.plan.projects?.length>1?`${index}_tradplus_${i}_`:`tradplus_${i}_`);
        }
        job.step='TRADPLUS_READBACK';save();
        remote=await api.placements(result.appId);
        requireValue(result.units.length===rules.length&&result.units.every(u=>remote.some(x=>x.id===u.id&&x.name===u.name&&x.format===u.format)),'PLACEMENT_READBACK_FAILED');
        if(job.plan.tradplusSourceId)for(let i=0;i<result.units.length;i++){
          const actual=normalizeTradplusPlacement(remote.find(u=>u.id===result.units[i].id));
          requireValue(Object.entries(rules[i].sourceParameters).every(([k,v])=>actual.parameters[k]===v),'PLACEMENT_READBACK_FAILED');
        }
      }
      if(job.plan.projects?.length>1){
        await this.deliverBatchItem(job,index);
        job.batchIndex=index+1;save();
        if(job.batchIndex<job.plan.projects.length)await this.runBatch(job);
        else{job.sheet=job.batchDeliveries.at(-1)?.sheet??null;job.synced=job.batchDeliveries.every(item=>item?.synced);job.status='SUCCESS';job.step='COMPLETE';delete job.error_code;save();}
      }else await this.deliver(job);
    }catch(e){this.pauseForScope(job,e);}
  }

  // Resume only the TradPlus placement stage of an existing, partially created job.
  // No app creation, TopOn write, or fresh job submission occurs here.
  async resumeTradplusPlacements(owner,id,{readOnly=false,settleMs=5000}={}){
    const job=this.store.get(owner,id);
    requireValue(!job.plan.tradplusSourceId,'TRADPLUS_COPY_RESUME_UNSUPPORTED'); // Legacy recovery does not handle group journals; use scope recovery.
    requireValue(['FAILED','WAITING_USER'].includes(job.status)&&job.step==='TRADPLUS_CREATE_PLACEMENT'&&
      ['PLATFORM_WRITE_REJECTED','TRADPLUS_APP_SCOPE_DENIED','TRADPLUS_PERMISSION_DENIED','WRITE_RESULT_UNKNOWN'].includes(job.error_code),'RESUME_NOT_ALLOWED');
    requireValue(!this.running.has(id),'RESUME_BUSY');
    requireValue(job.plan?.platforms?.includes('tradplus')&&job.results?.tradplus?.appId&&
      Array.isArray(job.results.tradplus.units)&&Array.isArray(job.plan.rules?.tradplus),'RESUME_CHECKPOINT_INVALID');
    const result=job.results.tradplus,rules=job.plan.rules.tradplus;
    requireValue(job.journal.tradplus_app?.status==='RECEIVED'&&job.journal.tradplus_app.result?.appId===result.appId,'RESUME_CHECKPOINT_INVALID');
    if(job.plan.platforms.includes('topon')){
      const top=job.results.topon;
      requireValue(top?.appId&&Array.isArray(top.units)&&top.units.length===job.plan.rules.topon.length&&
        job.journal.topon_app?.status==='RECEIVED','RESUME_CHECKPOINT_INVALID');
    }
    let pending=0;
    for(let i=0;i<rules.length;i++){
      const entry=job.journal['tradplus_unit_'+i];
      requireValue(!entry||['SENDING','RECEIVED'].includes(entry.status),'RESUME_CHECKPOINT_INVALID');
      if(entry?.status==='RECEIVED'){
        requireValue(entry.result?.id&&entry.result.name===rules[i].name&&entry.result.format===rules[i].format&&
          result.units.some(u=>u.id===entry.result.id&&u.name===entry.result.name&&u.format===entry.result.format),'RESUME_CHECKPOINT_INVALID');
      }else pending++;
    }
    requireValue(result.units.length===rules.length-pending,'RESUME_CHECKPOINT_INVALID');
    const api=await this.api(owner,'tradplus');
    if(job.plan.credentialTags)requireValue(this.store.credentialTag(owner,'tradplus')===job.plan.credentialTags.tradplus,'ACCOUNT_CHANGED');
    let remote=await api.placements(result.appId);
    const apps=await api.apps();
    requireValue(apps.some(a=>a.id===result.appId&&a.package===job.plan.project.package),'APP_READBACK_FAILED');
    const inspect=()=>{
      for(let i=0;i<rules.length;i++){
        const rule=rules[i],matches=remote.filter(u=>u.name===rule.name&&u.format===rule.format);
        requireValue(matches.length<=1,'RESUME_REMOTE_AMBIGUOUS');
        const entry=job.journal['tradplus_unit_'+i];
        if(entry?.status==='RECEIVED')requireValue(matches.length===1&&matches[0].id===entry.result.id,'PLACEMENT_READBACK_FAILED');
        else requireValue(!remote.some(u=>u.name===rule.name&&u.format!==rule.format),'RESUME_REMOTE_CONFLICT');
      }
    };
    inspect();
    if(readOnly)return {step:'RESUME_PREFLIGHT',status:'SUCCESS',error_code:null};
    requireValue(this.store.claimStoppedJob(job),'RESUME_BUSY');
    this.running.add(id);
    try{
      // A second authoritative read reduces the chance of replay after a delayed write.
      if(settleMs>0)await new Promise(resolve=>setTimeout(resolve,settleMs));
      remote=await api.placements(result.appId);inspect();
      for(let i=0;i<rules.length;i++){
        const rule=rules[i],key='tradplus_unit_'+i,entry=job.journal[key];
        const match=remote.find(u=>u.name===rule.name&&u.format===rule.format);
        if(entry?.status==='RECEIVED')continue;
        if(match){
          const adopted={id:match.id,name:rule.name,format:rule.format};
          job.journal[key]={status:'RECEIVED',result:adopted};result.units.push(adopted);this.store.save(job);continue;
        }
        requireValue(job.error_code!=='WRITE_RESULT_UNKNOWN','RESUME_WRITE_UNCERTAIN');
        job.step='TRADPLUS_CREATE_PLACEMENT';this.store.save(job);
        // Recheck immediately before each write, including after earlier units were created.
        remote=await api.placements(result.appId);inspect();
        requireValue(!remote.some(u=>u.name===rule.name),'RESUME_REMOTE_CONFLICT');
        job.journal[key]={status:'SENDING'};this.store.save(job);
        const created=await api.createPlacement(result.appId,rule,job.plan.extra.tradplus);
        job.journal[key]={status:'RECEIVED',result:created};result.units.push(created);this.store.save(job);
        remote=await api.placements(result.appId);inspect();
      }
      requireValue(result.units.length===rules.length,'RESULT_COUNT_MISMATCH');
      job.step='TRADPLUS_READBACK';this.store.save(job);
      remote=await api.placements(result.appId);inspect();
      await this.deliver(job);
    }catch(e){job.status=e?.code==='WRITE_RESULT_UNKNOWN'||e?.code==='RESUME_WRITE_UNCERTAIN'?'REVIEW_REQUIRED':'FAILED';job.error_code=e instanceof LocalError?e.code:'LOCAL_EXECUTION_FAILED';this.store.save(job);}
    finally{this.running.delete(id);}
    return {step:job.step,status:job.status,error_code:job.error_code??null};
  }
}
