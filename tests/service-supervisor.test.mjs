import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,readFile,rm,writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { supervise } from '../src/service-supervisor.mjs';

test('child output is not saved and failure records only fixed status',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'synthetic-supervisor-'));
 try {
  const status=await supervise({executable:process.execPath,args:['-e',"console.error('SYNTHETIC_PRIVATE_MARKER');process.exit(3)"],logFolder:dir});
  assert.equal(status,1);
  const log=await readFile(join(dir,'errorlg.txt'),'utf8');
  assert.ok(!log.includes('SYNTHETIC_PRIVATE_MARKER'));
  assert.match(log,/CHILD_EXIT_FAILED/);
 } finally {await rm(dir,{recursive:true,force:true});}
});

test('unexpected clean child exit requests a restart',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'synthetic-supervisor-clean-exit-'));
 try {
  const code=await supervise({executable:process.execPath,args:['-e','process.exit(0)'],logFolder:dir});
  assert.equal(code,1);
  assert.match(await readFile(join(dir,'errorlg.txt'),'utf8'),/CHILD_EXIT_UNEXPECTED/);
 } finally {await rm(dir,{recursive:true,force:true});}
});

test('logging failure prevents starting the child',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'synthetic-supervisor-'));
 try {
  const blocked=join(dir,'file');await writeFile(blocked,'synthetic');let called=false;
  const code=await supervise({executable:'unused',args:[],logFolder:join(blocked,'child'),spawnProcess:()=>{called=true;}});
  assert.equal(code,1);assert.equal(called,false);
 } finally {await rm(dir,{recursive:true,force:true});}
});

test('child logging failure is reported and stops the child',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'synthetic-supervisor-'));
 try {
  const source="console.error(JSON.stringify({step:'STATUS_LOG',status:'FAILED',error_code:'LOG_WRITE_FAILED'}));setTimeout(()=>{},30000)";
  const code=await supervise({executable:process.execPath,args:['-e',source],logFolder:dir});
  assert.equal(code,1);
  assert.match(await readFile(join(dir,'errorlg.txt'),'utf8'),/LOG_WRITE_FAILED/);
 } finally {await rm(dir,{recursive:true,force:true});}
});
