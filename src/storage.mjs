import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { randomUUID, createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadVaultKey, sealWithKey, openWithKey } from './linux-vault.mjs';
import { runtimePath } from './runtime-path.mjs';

export class LocalError extends Error { constructor(code) { super(code); this.code=code; } }
export const requireValue=(ok,code)=>{if(!ok)throw new LocalError(code);};
export async function protect(value, decrypt=false) {
  if (process.platform !== 'win32') {
    let key; try { key = await loadVaultKey(); } catch { throw new LocalError('VAULT_UNAVAILABLE'); }
    try { return decrypt ? openWithKey(value, key) : sealWithKey(value, key); }
    catch { throw new LocalError('VAULT_INVALID'); }
    finally { key.fill(0); }
  }
  const script = `$ErrorActionPreference='Stop';try{Add-Type -AssemblyName System.Security;$inputText=[Console]::In.ReadToEnd();$bytes=[Convert]::FromBase64String($inputText);$result=[Security.Cryptography.ProtectedData]::${decrypt?'Unprotect':'Protect'}($bytes,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser);[Console]::Out.Write([Convert]::ToBase64String($result))}catch{exit 1}`;
  return new Promise((resolve,reject)=>{
    const p=spawn('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{windowsHide:true,stdio:['pipe','pipe','pipe']});
    let out='';p.stdout.on('data',d=>{if(out.length<200000)out+=d;});p.stderr.on('data',()=>{});p.stdin.on('error',()=>{});
    p.on('error',()=>reject(new LocalError('VAULT_UNAVAILABLE')));
    p.on('close',code=>{if(code!==0)return reject(new LocalError('VAULT_UNAVAILABLE'));try{resolve(decrypt?JSON.parse(Buffer.from(out,'base64').toString('utf8')):out);}catch{reject(new LocalError('VAULT_INVALID'));}});
    p.stdin.end(decrypt?value:Buffer.from(JSON.stringify(value)).toString('base64'));
  });
}
export class Store {
  constructor(path=runtimePath('state.sqlite')) {
    mkdirSync(runtimePath(),{recursive:true});
    this.db=new DatabaseSync(path instanceof URL?fileURLToPath(path):path);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS credentials(owner TEXT, platform TEXT, sealed TEXT NOT NULL, PRIMARY KEY(owner,platform));
      CREATE TABLE IF NOT EXISTS credential_tags(owner TEXT, platform TEXT, sealed_hash TEXT NOT NULL, stable_tag TEXT NOT NULL, PRIMARY KEY(owner,platform));
      CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY, owner TEXT NOT NULL, scope TEXT NOT NULL UNIQUE, body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS messages(id TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS public_alerts(signature TEXT PRIMARY KEY,state TEXT NOT NULL,message_id TEXT);
      CREATE TABLE IF NOT EXISTS templates(owner TEXT, name TEXT, body TEXT, PRIMARY KEY(owner,name));`);
    this.db.exec('CREATE TABLE IF NOT EXISTS card_sessions(id TEXT PRIMARY KEY,owner TEXT NOT NULL,chat TEXT NOT NULL,body TEXT NOT NULL)');
  }
  async saveCredentials(owner,platform,value){
    const sealed=await protect(value);
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare('INSERT OR REPLACE INTO credentials VALUES(?,?,?)').run(owner,platform,sealed);
      this.db.prepare('DELETE FROM credential_tags WHERE owner=? AND platform=?').run(owner,platform);
      this.db.exec('COMMIT');
    } catch { this.db.exec('ROLLBACK'); throw new LocalError('VAULT_UNAVAILABLE'); }
  }
  async saveCredentialsBatch(owner,entries){
    requireValue(Array.isArray(entries)&&entries.length>0&&entries.every(([platform])=>['topon','tradplus'].includes(platform)),'CREDENTIALS_INVALID');
    const sealed=[];for(const [platform,value] of entries)sealed.push([platform,await protect(value)]);
    this.db.exec('BEGIN IMMEDIATE');
    try{const put=this.db.prepare('INSERT OR REPLACE INTO credentials VALUES(?,?,?)'),clear=this.db.prepare('DELETE FROM credential_tags WHERE owner=? AND platform=?');for(const [platform,value] of sealed){put.run(owner,platform,value);clear.run(owner,platform);}this.db.exec('COMMIT');}
    catch{this.db.exec('ROLLBACK');throw new LocalError('VAULT_UNAVAILABLE');}
  }
  async credentials(owner,platform){const r=this.db.prepare('SELECT sealed FROM credentials WHERE owner=? AND platform=?').get(owner,platform);return r?protect(r.sealed,true):null;}
  configured(owner){return this.db.prepare('SELECT platform FROM credentials WHERE owner=?').all(owner).map(r=>r.platform);}
  credentialTag(owner,platform){
    const r=this.db.prepare('SELECT sealed FROM credentials WHERE owner=? AND platform=?').get(owner,platform);requireValue(r,'CREDENTIALS_REQUIRED');
    const current=createHash('sha256').update(r.sealed).digest('hex');
    const saved=this.db.prepare('SELECT sealed_hash,stable_tag FROM credential_tags WHERE owner=? AND platform=?').get(owner,platform);
    return saved?.sealed_hash===current?saved.stable_tag:current;
  }
  createJob(owner,plan,cardSession){
    const packages=plan.projects?.length>1?plan.projects.map(p=>p.package).sort():plan.project.package;
    const scope=createHash('sha256').update(JSON.stringify([owner,packages,[...plan.platforms].sort()])).digest('hex');
    const existing=this.db.prepare('SELECT id FROM jobs WHERE scope=?').get(scope);
    requireValue(!existing,'DUPLICATE_JOB');
    const job={id:randomUUID(),owner,plan,status:'QUEUED',step:'PREFLIGHT',updatedAt:Date.now(),results:{},journal:{},sheet:null,synced:false};
    if(cardSession){
      requireValue(cardSession.owner===owner&&cardSession.stage==='confirm'&&cardSession.processing===true&&cardSession.messageId,'CARD_CONFIRM_CHECKPOINT_INVALID');
      const linked={...cardSession,jobId:job.id,stage:'submitted'};
      this.db.exec('BEGIN IMMEDIATE');
      try{
        this.db.prepare('INSERT INTO jobs VALUES(?,?,?,?)').run(job.id,owner,scope,JSON.stringify(job));
        const changed=this.db.prepare("UPDATE card_sessions SET body=? WHERE id=? AND owner=? AND json_extract(body,'$.messageId')=? AND json_extract(body,'$.rev')=? AND json_extract(body,'$.stage')='confirm' AND COALESCE(json_extract(body,'$.processing'),0)=1 AND json_extract(body,'$.jobId') IS NULL")
          .run(JSON.stringify(linked),cardSession.id,owner,cardSession.messageId,cardSession.rev).changes;
        requireValue(changed===1,'CARD_CONFIRM_CHECKPOINT_INVALID');
        this.db.exec('COMMIT');
      }catch(e){this.db.exec('ROLLBACK');throw e;}
      cardSession.jobId=job.id;cardSession.stage='submitted';
    }else this.db.prepare('INSERT INTO jobs VALUES(?,?,?,?)').run(job.id,owner,scope,JSON.stringify(job));
    return job;
  }
  save(job){job.updatedAt=Date.now();this.db.prepare('UPDATE jobs SET body=? WHERE id=? AND owner=?').run(JSON.stringify(job),job.id,job.owner);}
  claimStoppedJob(job){
    const before=JSON.stringify(job),next={...job,status:'RUNNING',updatedAt:Date.now()};
    const claimed=this.db.prepare('UPDATE jobs SET body=? WHERE id=? AND owner=? AND body=?').run(JSON.stringify(next),job.id,job.owner,before).changes===1;
    if(claimed){job.status='RUNNING';job.updatedAt=next.updatedAt;}
    return claimed;
  }
  get(owner,id){const r=this.db.prepare('SELECT body FROM jobs WHERE owner=? AND id=?').get(owner,id);requireValue(r,'JOB_NOT_FOUND');return JSON.parse(r.body);}
  list(owner){return this.db.prepare('SELECT body FROM jobs WHERE owner=? ORDER BY rowid DESC LIMIT 20').all(owner).map(r=>JSON.parse(r.body));}
  workbenchAccountIds(owner){
    const ids=new Set();
    for(const {body} of this.db.prepare('SELECT body FROM jobs WHERE owner=?').all(owner)){
      const job=JSON.parse(body);
      if(job.status!=='SUCCESS'||job.synced!==true)continue;
      for(const id of Object.values(job.plan?.workbenchAccounts??{}))if(typeof id==='string'&&id)ids.add(id);
    }
    return ids;
  }
  markMessage(id){return this.db.prepare('INSERT OR IGNORE INTO messages VALUES(?)').run(id).changes===1;}
  claimPublicAlert(signature){return this.db.prepare("INSERT OR IGNORE INTO public_alerts(signature,state) VALUES(?,'SENDING')").run(signature).changes===1;}
  publicAlertState(signature){return this.db.prepare('SELECT state FROM public_alerts WHERE signature=?').get(signature)?.state??null;}
  finishPublicAlert(signature,messageId){requireValue(this.db.prepare("UPDATE public_alerts SET state='SENT',message_id=? WHERE signature=? AND state='SENDING'").run(messageId,signature).changes===1,'PUBLIC_ALERT_STATE_INVALID');}
  templates(owner){return this.db.prepare('SELECT name,body FROM templates WHERE owner=?').all(owner).map(r=>({name:r.name,rules:JSON.parse(r.body)}));}
  saveTemplate(owner,name,rules){requireValue(typeof name==='string'&&name.trim().length>0&&name.length<=60,'TEMPLATE_NAME_INVALID');this.db.prepare('INSERT OR REPLACE INTO templates VALUES(?,?,?)').run(owner,name.trim(),JSON.stringify(rules));}
  saveCard(session){
    // Public send receipts are committed by claimPublicResult/finishPublicResult.
    // A concurrent private-card refresh must never roll them back from a stale snapshot.
    const current=this.card(session.id);
    if(current?.publicResult)session.publicResult=current.publicResult;
    if(current?.priorFailureMessageId&&!session.priorFailureMessageId)session.priorFailureMessageId=current.priorFailureMessageId;
    if(current?.priorFailureRecalled)session.priorFailureRecalled=true;
    if(current?.finalPrivateRemoved)session.finalPrivateRemoved=true;
    this.db.prepare('INSERT INTO card_sessions VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body WHERE owner=excluded.owner AND chat=excluded.chat').run(session.id,session.owner,session.chat,JSON.stringify(session));
  }
  claimPublicResult(session,signature){
    const marker={signature,state:'SENDING'};
    const next={...session,publicResult:marker};
    const changed=this.db.prepare("UPDATE card_sessions SET body=? WHERE id=? AND owner=? AND json_extract(body,'$.rev')=? AND COALESCE(json_extract(body,'$.publicResult.signature'),'')<>?")
      .run(JSON.stringify(next),session.id,session.owner,session.rev,signature).changes===1;
    if(changed)session.publicResult=marker;
    return changed;
  }
  finishPublicResult(session,signature,messageId){
    requireValue(session.publicResult?.signature===signature&&session.publicResult.state==='SENDING','PUBLIC_RESULT_STATE_INVALID');
    const marker={signature,state:'SENT',messageId};
    const next={...session,publicResult:marker};
    const changed=this.db.prepare("UPDATE card_sessions SET body=? WHERE id=? AND owner=? AND json_extract(body,'$.publicResult.signature')=? AND json_extract(body,'$.publicResult.state')='SENDING'")
      .run(JSON.stringify(next),session.id,session.owner,signature).changes===1;
    requireValue(changed,'PUBLIC_RESULT_STATE_INVALID');
    session.publicResult=marker;
  }
  cardForMessage(owner,chat,messageId){const rows=this.db.prepare('SELECT body FROM card_sessions WHERE owner=? AND chat=?').all(owner,chat);return rows.map(r=>JSON.parse(r.body)).find(s=>s.messageId===messageId)||null;}
  claimCard(previous,next){return this.db.prepare("UPDATE card_sessions SET body=? WHERE id=? AND owner=? AND json_extract(body,'$.messageId')=? AND json_extract(body,'$.rev')=? AND COALESCE(json_extract(body,'$.processing'),0)=0 AND COALESCE(json_extract(body,'$.superseded'),0)=0").run(JSON.stringify(next),previous.id,previous.owner,previous.messageId,previous.rev).changes===1;}
  openCards(owner,chat){return this.db.prepare('SELECT body FROM card_sessions WHERE owner=? AND chat=?').all(owner,chat).map(r=>JSON.parse(r.body)).filter(s=>!s.jobId&&!s.superseded);}
  card(id){const r=this.db.prepare('SELECT body FROM card_sessions WHERE id=?').get(id);return r?JSON.parse(r.body):null;}
  cardJobs(){return this.db.prepare('SELECT body FROM card_sessions').all().map(r=>JSON.parse(r.body)).filter(s=>s.jobId);}
  processingCards(){return this.db.prepare('SELECT body FROM card_sessions').all().map(r=>JSON.parse(r.body)).filter(s=>s.processing&&!s.jobId&&!s.superseded);}
  recover(){const rows=this.db.prepare('SELECT body FROM jobs').all();for(const r of rows){const j=JSON.parse(r.body);if(['RUNNING','QUEUED'].includes(j.status)){j.status='REVIEW_REQUIRED';j.error_code='INTERRUPTED_NO_AUTORETRY';this.save(j);}}}
}
