import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,writeFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {makeSafeLogger} from '../src/safe-log.mjs';

test('status logger serializes fixed fields and rotates with two backups',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'synthetic-safe-log-'));
 try{
  const logger=makeSafeLogger(dir,{limit:512,runId:'synthetic'});
  await Promise.all(Array.from({length:20},()=>logger.write('SYNTHETIC','SUCCESS')));
  for(const name of ['errorlg.txt','errorlg.txt.1','errorlg.txt.2']){
   const contents=await readFile(join(dir,name),'utf8');
   assert.ok(Buffer.byteLength(contents)<=512);
   for(const line of contents.trim().split('\n'))assert.equal(JSON.parse(line).step,'SYNTHETIC');
  }
  await logger.write('sensitive sample','SUCCESS','sensitive sample');
  const contents=await readFile(join(dir,'errorlg.txt'),'utf8');
  assert.ok(!contents.includes('sensitive sample'));
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('logger explicitly reports an unwritable output target',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'synthetic-safe-log-'));
 try{
  const conflict=join(dir,'not-a-directory');await writeFile(conflict,'synthetic');
  const logger=makeSafeLogger(join(conflict,'nested'));
  await assert.rejects(logger.write('SYNTHETIC','FAILED','TEST_FAILURE'));
 }finally{await rm(dir,{recursive:true,force:true});}
});
