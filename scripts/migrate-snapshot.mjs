// Run locally as the original Windows user, against an offline SQLite copy.
// Paths and results stay local; status output contains no business data.
import { DatabaseSync } from 'node:sqlite';
import { open, readFile, lstat, unlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import { protect } from '../src/storage.mjs';
import { sealWithKey, openWithKey } from '../src/linux-vault.mjs';
import { migrateCredentials } from '../src/migrate-credentials.mjs';
import { snapshotReadiness } from '../src/snapshot-readiness.mjs';

const emit=(step,status,error_code=null)=>process.stdout.write(JSON.stringify({step,status,error_code})+'\n');
let db,key,target,targetIdentity,targetReserved=false;
let status='SUCCESS', errorCode=null;
try {
  if(process.platform!=='win32')throw new Error('WINDOWS_USER_REQUIRED');
  const [sourceArg,targetArg,keyArg,...rest]=process.argv.slice(2);
  if(!sourceArg||!targetArg||!keyArg||rest.length)throw new Error('ARGUMENTS_INVALID');
  const source=resolve(sourceArg),keyPath=resolve(keyArg);
  target=resolve(targetArg);
  if(source.toLowerCase()===target.toLowerCase())throw new Error('TARGET_INVALID');
  const info=await lstat(keyPath);if(!info.isFile()||info.isSymbolicLink())throw new Error('KEY_INVALID');
  key=await readFile(keyPath);if(key.length!==32)throw new Error('KEY_INVALID');
  db=new DatabaseSync(source,{readOnly:true});
  const preflight=snapshotReadiness(db);if(preflight!=='STATE_IDLE')throw new Error(preflight);
  // Reserve target atomically: never replace an existing file.
  // These state checks do not replace the required external cutover fence.
  const file=await open(target,'wx',0o600);
  targetReserved=true;
  try {targetIdentity=await file.stat({bigint:true});} finally {await file.close();}
  db.prepare('VACUUM INTO ?').run(target);
  db.close();db=undefined;db=new DatabaseSync(target);
  const copied=snapshotReadiness(db);if(copied!=='STATE_IDLE')throw new Error(copied);
  await migrateCredentials(db,{
    decrypt:value=>protect(value,true),
    encrypt:async value=>{
      const sealed=sealWithKey(value,key);
      // Confirm encryption and decryption locally, without output.
      if(JSON.stringify(openWithKey(sealed,key))!==JSON.stringify(value))throw Error();
      return sealed;
    }
  });
  const result=db.prepare('PRAGMA integrity_check').get();
  if(Object.values(result)[0]!=='ok')throw new Error('INTEGRITY_FAILED');
} catch(e) {
  const allowed=new Set(['WINDOWS_USER_REQUIRED','ARGUMENTS_INVALID','TARGET_INVALID','KEY_INVALID','TASKS_ACTIVE','CARDS_PROCESSING','STATE_UNVERIFIED','MIGRATION_CREDENTIAL_FAILED','INTEGRITY_FAILED']);
  status='FAILED';errorCode=allowed.has(e?.message)?e.message:'SNAPSHOT_FAILED';
} finally {
  try{db?.close();}catch{status='FAILED';errorCode='SNAPSHOT_CLOSE_FAILED';}
  key?.fill(0);
  if(status==='FAILED' && targetReserved && !targetIdentity) errorCode='SNAPSHOT_CLEANUP_UNVERIFIED';
  if(status==='FAILED' && targetIdentity){
    try {
      const current=await lstat(target,{bigint:true});
      if(!current.isFile()||current.isSymbolicLink()||current.dev!==targetIdentity.dev||current.ino!==targetIdentity.ino)
        throw Error('SNAPSHOT_CLEANUP_UNVERIFIED');
      await unlink(target);
    } catch(e) {
      if(e?.code!=='ENOENT') errorCode=e?.message==='SNAPSHOT_CLEANUP_UNVERIFIED'?'SNAPSHOT_CLEANUP_UNVERIFIED':'SNAPSHOT_CLEANUP_FAILED';
    }
  }
  emit('MIGRATION_SNAPSHOT',status,errorCode);
  if(status==='FAILED')process.exitCode=1;
}
