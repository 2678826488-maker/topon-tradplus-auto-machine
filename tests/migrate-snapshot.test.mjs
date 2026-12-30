import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { Store } from '../src/storage.mjs';
import { openWithKey } from '../src/linux-vault.mjs';

test('offline migration preserves synthetic state, credentials and tags without modifying source', {skip:process.platform!=='win32'},async()=>{
 const dir=await mkdtemp(join(tmpdir(),'assistant-migration-test-'));
 try {
  const source=join(dir,'source.sqlite'),target=join(dir,'target.sqlite'),keyPath=join(dir,'vault.key'),key=randomBytes(32);
  await writeFile(keyPath,key);const before=new Store(source);
  await before.saveCredentials('test-owner','topon',{token:'synthetic'});
  const tag=before.credentialTag('test-owner','topon');before.db.close();
  const script=fileURLToPath(new URL('../scripts/migrate-snapshot.mjs',import.meta.url));
  const out=await promisify(execFile)(process.execPath,[script,source,target,keyPath]);
  assert.match(out.stdout,/"status":"SUCCESS"/);
  const after=new Store(target);
  try {const sealed=after.db.prepare('SELECT sealed FROM credentials WHERE owner=? AND platform=?').get('test-owner','topon').sealed;
   assert.deepEqual(openWithKey(sealed,key),{token:'synthetic'});assert.equal(after.credentialTag('test-owner','topon'),tag);
  }finally{after.db.close();}
  const original=new Store(source);try{assert.equal(original.credentialTag('test-owner','topon'),tag);}finally{original.db.close();}
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('migration refuses an active synthetic job before creating a destination', {skip:process.platform!=='win32'},async()=>{
 const dir=await mkdtemp(join(tmpdir(),'assistant-migration-active-'));
 try{
  const source=join(dir,'source.sqlite'),target=join(dir,'target.sqlite'),keyPath=join(dir,'vault.key');
  await writeFile(keyPath,randomBytes(32));
  const store=new Store(source);
  try{store.db.prepare('INSERT INTO jobs(id,owner,scope,body) VALUES(?,?,?,?)').run('synthetic','synthetic','synthetic',JSON.stringify({status:'RUNNING'}));}
  finally{store.db.close();}
  const script=fileURLToPath(new URL('../scripts/migrate-snapshot.mjs',import.meta.url));
  await assert.rejects(promisify(execFile)(process.execPath,[script,source,target,keyPath]),e=>/TASKS_ACTIVE/.test(e.stdout));
  await assert.rejects(access(target));
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('failed credential conversion removes its own incomplete snapshot and permits a retry', {skip:process.platform!=='win32'},async()=>{
 const dir=await mkdtemp(join(tmpdir(),'assistant-migration-retry-'));
 try{
  const source=join(dir,'source.sqlite'),target=join(dir,'target.sqlite'),keyPath=join(dir,'vault.key');
  await writeFile(keyPath,randomBytes(32));
  const store=new Store(source);
  await store.saveCredentials('test-owner','topon',{token:'synthetic'});
  store.db.prepare('UPDATE credentials SET sealed=?').run('synthetic-invalid');
  store.db.close();
  const script=fileURLToPath(new URL('../scripts/migrate-snapshot.mjs',import.meta.url));
  await assert.rejects(promisify(execFile)(process.execPath,[script,source,target,keyPath]));
  await assert.rejects(access(target));
  const repaired=new Store(source);
  await repaired.saveCredentials('test-owner','topon',{token:'synthetic'});repaired.db.close();
  const out=await promisify(execFile)(process.execPath,[script,source,target,keyPath]);
  assert.match(out.stdout,/"status":"SUCCESS"/);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('an existing destination is preserved after the migration refuses it', {skip:process.platform!=='win32'},async()=>{
 const dir=await mkdtemp(join(tmpdir(),'assistant-migration-existing-'));
 try{
  const source=join(dir,'source.sqlite'),target=join(dir,'target.sqlite'),keyPath=join(dir,'vault.key');
  await writeFile(keyPath,randomBytes(32));await writeFile(target,'synthetic-existing');
  const store=new Store(source);store.db.close();
  const script=fileURLToPath(new URL('../scripts/migrate-snapshot.mjs',import.meta.url));
  await assert.rejects(promisify(execFile)(process.execPath,[script,source,target,keyPath]));
  assert.equal(await readFile(target,'utf8'),'synthetic-existing');
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('a failed restore removes its own incomplete snapshot and permits retry', {skip:process.platform!=='win32'},async()=>{
 const dir=await mkdtemp(join(tmpdir(),'assistant-restore-retry-'));
 try{
  const source=join(dir,'source.sqlite'),linux=join(dir,'server.sqlite'),restored=join(dir,'restored.sqlite'),keyPath=join(dir,'vault.key');
  const key=randomBytes(32);await writeFile(keyPath,key);
  const initial=new Store(source);await initial.saveCredentials('test-owner','topon',{token:'synthetic'});initial.db.close();
  const forward=fileURLToPath(new URL('../scripts/migrate-snapshot.mjs',import.meta.url));
  const back=fileURLToPath(new URL('../scripts/restore-snapshot.mjs',import.meta.url));
  await promisify(execFile)(process.execPath,[forward,source,linux,keyPath]);
  const db=new DatabaseSync(linux);const saved=db.prepare('SELECT sealed FROM credentials').get().sealed;
  db.prepare('UPDATE credentials SET sealed=?').run('synthetic-invalid');db.close();
  await assert.rejects(promisify(execFile)(process.execPath,[back,linux,restored,keyPath]));
  await assert.rejects(access(restored));
  const repaired=new DatabaseSync(linux);repaired.prepare('UPDATE credentials SET sealed=?').run(saved);repaired.close();
  const result=await promisify(execFile)(process.execPath,[back,linux,restored,keyPath]);
  assert.equal(JSON.parse(result.stdout).status,'SUCCESS');
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('a newer offline server snapshot can be converted back without replacing the source', {skip:process.platform!=='win32'},async()=>{
 const dir=await mkdtemp(join(tmpdir(),'assistant-restore-test-'));
 try{
  const source=join(dir,'original.sqlite'),linux=join(dir,'server.sqlite'),restored=join(dir,'restored.sqlite'),keyPath=join(dir,'vault.key');
  await writeFile(keyPath,randomBytes(32));
  const initial=new Store(source);
  await initial.saveCredentials('test-owner','topon',{token:'synthetic'});
  const tag=initial.credentialTag('test-owner','topon');initial.db.close();
  const forward=fileURLToPath(new URL('../scripts/migrate-snapshot.mjs',import.meta.url));
  const back=fileURLToPath(new URL('../scripts/restore-snapshot.mjs',import.meta.url));
  await promisify(execFile)(process.execPath,[forward,source,linux,keyPath]);
  const serverDb=new DatabaseSync(linux);
  serverDb.prepare('INSERT INTO messages VALUES(?)').run('synthetic-message-after-cutover');
  serverDb.prepare('INSERT INTO jobs VALUES(?,?,?,?)').run('synthetic-job','test-owner','synthetic-unique-scope',JSON.stringify({status:'SUCCESS'}));
  serverDb.prepare('INSERT INTO card_sessions VALUES(?,?,?,?)').run('synthetic-card','test-owner','synthetic-chat',JSON.stringify({processing:false,stage:'settings'}));
  serverDb.close();
  const result=await promisify(execFile)(process.execPath,[back,linux,restored,keyPath]);
  assert.equal(JSON.parse(result.stdout).status,'SUCCESS');
  const after=new Store(restored);
  try {
   assert.deepEqual(await after.credentials('test-owner','topon'),{token:'synthetic'});assert.equal(after.credentialTag('test-owner','topon'),tag);
   assert.ok(after.db.prepare('SELECT 1 FROM messages WHERE id=?').get('synthetic-message-after-cutover'));
   assert.ok(after.db.prepare('SELECT 1 FROM jobs WHERE scope=?').get('synthetic-unique-scope'));
   assert.equal(JSON.parse(after.db.prepare('SELECT body FROM card_sessions WHERE id=?').get('synthetic-card').body).stage,'settings');
  }
  finally {after.db.close();}
  await assert.rejects(promisify(execFile)(process.execPath,[back,linux,restored,keyPath]));
 }finally{await rm(dir,{recursive:true,force:true});}
});
