import {DatabaseSync} from 'node:sqlite';
import {mkdirSync} from 'node:fs';
import {dirname} from 'node:path';
import {randomUUID} from 'node:crypto';
import {LocalError} from './storage.mjs';
export class RequestGate {
 constructor(path){mkdirSync(dirname(path),{recursive:true});this.db=new DatabaseSync(path);this.db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=1000; CREATE TABLE IF NOT EXISTS request_lanes(lane TEXT PRIMARY KEY, owner TEXT, expires INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL DEFAULT 0)');this.pending=0;}
 async run(lane,fn,{gapMs=2000,waitMs=12000,leaseMs=120000,maxPending=12}={}){
  if(!/^[a-z0-9:_-]{1,100}$/.test(lane))throw new LocalError('REQUEST_LANE_INVALID');
  if(this.pending>=maxPending)throw new LocalError('REQUEST_QUEUE_BUSY');
  this.pending++;const owner=randomUUID(),deadline=Date.now()+waitMs;let acquired=false,cooldown=gapMs;
  try{
   while(!acquired){const now=Date.now();try{this.db.exec('BEGIN IMMEDIATE');this.db.prepare('INSERT OR IGNORE INTO request_lanes(lane) VALUES(?)').run(lane);const row=this.db.prepare('SELECT * FROM request_lanes WHERE lane=?').get(lane);if(row.next_at<=now&&(!row.owner||row.expires<=now)){this.db.prepare('UPDATE request_lanes SET owner=?,expires=? WHERE lane=?').run(owner,now+leaseMs,lane);acquired=true;}this.db.exec('COMMIT');}catch(error){try{this.db.exec('ROLLBACK');}catch{}const transient=/busy|locked|database is locked/i.test(String(error?.message??''));if(!transient||Date.now()>=deadline)throw new LocalError('REQUEST_GATE_UNAVAILABLE');await new Promise(r=>setTimeout(r,75));continue;}
    if(!acquired){if(now>=deadline)throw new LocalError('REQUEST_QUEUE_BUSY');await new Promise(r=>setTimeout(r,75));}}
   return await fn({cooldown:ms=>{cooldown=Math.max(cooldown,ms);}});
  }finally{if(acquired)this.db.prepare('UPDATE request_lanes SET owner=NULL,expires=0,next_at=MAX(next_at,?) WHERE lane=? AND owner=?').run(Date.now()+cooldown,lane,owner);this.pending--;}
 }
 close(){this.db.close();}
}
let shared;
export function sharedRequest(lane,fn,options){
 const path=process.env.CREATE_ASSISTANT_REQUEST_DB || (process.platform==='win32'?'D:/Users/Administrator/Documents/ChatGPT/shared-request-control/requests.sqlite':null);
 if(!path)throw new LocalError('REQUEST_GATE_UNAVAILABLE');
 shared??=new RequestGate(path);return shared.run(lane,fn,options);
}
