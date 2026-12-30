import {sharedRequest} from './request-gate.mjs';
import { requireValue, LocalError } from './storage.mjs';
function workbenchBase(){
  const value=process.env.CREATE_ASSISTANT_WORKBENCH_URL || (process.platform==='win32'?'http://127.0.0.1:8770':'');
  try { const url=new URL(value); if(url.protocol!=='http:'||url.hostname!=='127.0.0.1'||!url.port||url.username||url.password||url.pathname!=='/'||url.search||url.hash)throw new Error(); return url.origin; }
  catch { throw new LocalError('WORKBENCH_UNAVAILABLE'); }
}
export class Workbench {
  async get(path){return sharedRequest('workbench',()=>this.getUngated(path),{gapMs:300});}
  async getUngated(path){let r;try{r=await fetch(workbenchBase()+path,{signal:AbortSignal.timeout(15000),redirect:'error'});requireValue(r.ok,'WORKBENCH_REQUEST_FAILED');return await r.json();}catch{throw new LocalError('WORKBENCH_UNAVAILABLE');}}
  async state(){return this.get('/api/state?env=live');}
  async accounts(){const s=await this.state();requireValue(Array.isArray(s.accounts),'WORKBENCH_STATE_INVALID');return s.accounts.filter(a=>['topon','tradplus'].includes(a.platform)&&!a.archived).map(a=>({id:a.id,platform:a.platform,name:a.alias}));}
  async post(path,body){return sharedRequest('workbench',()=>this.postUngated(path,body),{gapMs:500});}
  async postUngated(path,body){
    const base=workbenchBase();
    const r=await fetch(base+'/',{signal:AbortSignal.timeout(15000),redirect:'error'});const html=await r.text();
    const token=html.match(/<meta\s+name="local-token"\s+content="([^"]+)"/i)?.[1];requireValue(token,'WORKBENCH_SESSION_INVALID');
    let response;try{response=await fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json','X-Local-Token':token,Origin:base},body:JSON.stringify(body),signal:AbortSignal.timeout(30000),redirect:'error'});}catch{throw new LocalError('WORKBENCH_WRITE_UNKNOWN');}
    requireValue(response.ok,'WORKBENCH_WRITE_REJECTED');return response.json();
  }
  async sync(job){
    const selected=job.plan.platforms.filter(p=>Boolean(job.plan.workbenchAccounts?.[p]));
    if(!selected.length)return;
    let state=await this.state();
    for(const p of selected){
      const account=state.accounts.find(a=>a.id===job.plan.workbenchAccounts[p]&&a.platform===p&&!a.archived);requireValue(account,'WORKBENCH_ACCOUNT_NOT_FOUND');
      const visible=await sharedRequest(p,()=>this.post('/api/accounts/apps',{id:account.id}),{gapMs:2000});
      requireValue(visible.apps?.some(a=>a.app_id===job.results[p].appId),'WORKBENCH_ACCOUNT_MISMATCH');
    }
    const matching=state.projects.filter(p=>p.package===job.plan.project.package&&!p.archived);requireValue(matching.length<=1,'WORKBENCH_PROJECT_AMBIGUOUS');
    let project=matching[0];
    if(!project)project=await this.post('/api/projects',{...job.plan.project,env:'live',alias:'assistant',creator:'飞书创建助手'});
    for(const p of selected){
      const result=job.results[p],accountId=job.plan.workbenchAccounts[p];
      let app=state.apps.find(a=>a.account_id===accountId&&a.project_id===project.id&&!a.archived);
      if(app)requireValue(app.app_id===result.appId,'WORKBENCH_APP_CONFLICT');
      else app=await this.post('/api/apps/bind',{project_id:project.id,account_id:accountId,app_id:result.appId,status:'ready',confirmed:true});
      for(const u of result.units){
        const old=state.units.find(x=>x.account_id===accountId&&x.pid===u.id&&!x.archived);
        if(old){requireValue(old.app_id===app.id&&old.format===u.format,'WORKBENCH_UNIT_CONFLICT');continue;}
        const saved=await this.post('/api/units/bind',{app_id:app.id,pid:u.id,name:u.name,format:u.format,mode:'aggregate',confirmed:true,creator:'飞书创建助手'});state.units.push(saved);
      }
    }
    state=await this.state();for(const p of selected)for(const u of job.results[p].units)requireValue(state.units.some(x=>x.pid===u.id&&x.account_id===job.plan.workbenchAccounts[p]),'WORKBENCH_READBACK_FAILED');
  }
}
