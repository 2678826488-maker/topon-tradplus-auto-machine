// Windows-user-local conversion of an offline Linux snapshot to a NEW file.
// This does not fence the server, replace the live DB, or restart a service.
import { DatabaseSync } from 'node:sqlite';
import { open, readFile, lstat, unlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import { protect } from '../src/storage.mjs';
import { openWithKey } from '../src/linux-vault.mjs';
import { migrateCredentials } from '../src/migrate-credentials.mjs';
import { snapshotReadiness } from '../src/snapshot-readiness.mjs';

const emit=(status,error_code=null)=>process.stdout.write(JSON.stringify({step:'RESTORE_SNAPSHOT',status,error_code})+'\n');
let db,key,target,targetIdentity,targetReserved=false;
let status='SUCCESS',errorCode=null;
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
  let state=snapshotReadiness(db);if(state!=='STATE_IDLE')throw new Error(state);
  const file=await open(target,'wx',0o600);targetReserved=true;
  try {targetIdentity=await file.stat({bigint:true});} finally {await file.close();}
  db.prepare('VACUUM INTO ?').run(target);
  db.close();db=undefined;db=new DatabaseSync(target);
  state=snapshotReadiness(db);if(state!=='STATE_IDLE')throw new Error(state);
  await migrateCredentials(db,{
    decrypt:sealed=>openWithKey(sealed,key),
    encrypt:async value=>{
      const sealed=await protect(value);
      if(JSON.stringify(await protect(sealed,true))!==JSON.stringify(value))throw Error();
      return sealed;
    }
  });
  if(Object.values(db.prepare('PRAGMA integrity_check').get())[0]!=='ok')throw new Error('INTEGRITY_FAILED');
} catch(e) {
  const allowed=new Set(['WINDOWS_USER_REQUIRED','ARGUMENTS_INVALID','TARGET_INVALID','KEY_INVALID','TASKS_ACTIVE','CARDS_PROCESSING','STATE_UNVERIFIED','MIGRATION_CREDENTIAL_FAILED','INTEGRITY_FAILED']);
  status='FAILED';errorCode=allowed.has(e?.message)?e.message:'RESTORE_FAILED';
} finally {
  try{db?.close();}catch{status='FAILED';errorCode='RESTORE_CLOSE_FAILED';}
  key?.fill(0);
  if(status==='FAILED' && targetReserved && !targetIdentity) errorCode='RESTORE_CLEANUP_UNVERIFIED';
  if(status==='FAILED' && targetIdentity){
    try {
      const current=await lstat(target,{bigint:true});
      if(!current.isFile()||current.isSymbolicLink()||current.dev!==targetIdentity.dev||current.ino!==targetIdentity.ino)
        throw Error('RESTORE_CLEANUP_UNVERIFIED');
      await unlink(target);
    } catch(e) {
      if(e?.code!=='ENOENT') errorCode=e?.message==='RESTORE_CLEANUP_UNVERIFIED'?'RESTORE_CLEANUP_UNVERIFIED':'RESTORE_CLEANUP_FAILED';
    }
  }
  emit(status,errorCode);
  if(status==='FAILED')process.exitCode=1;
}
