import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {exportLogs,diagnoseLogs} from '../src/log-tools.mjs';

test('fixed status export and diagnosis exclude raw synthetic content',async()=>{
 const root=await mkdtemp(join(tmpdir(),'synthetic-log-tools-'));
 try{
  const source=join(root,'source'),out=join(root,'export');await mkdir(source);
  await writeFile(join(source,'errorlg.txt'),JSON.stringify({step:'SUPERVISOR_START',status:'RUNNING'})+'\n'+JSON.stringify({step:'SUPERVISOR_EXIT',status:'FAILED',message:'SYNTHETIC_SECRET'})+'\n');
  await exportLogs(source,out);await diagnoseLogs(out,join(root,'result'));
  assert.equal(await readFile(join(root,'result'),'utf8'),'SERVICE_FAILED\n');
  await assert.rejects(exportLogs(source,out));await assert.rejects(diagnoseLogs(out,join(root,'result')));
 } finally {await rm(root,{recursive:true,force:true});}
});

test('incomplete run is not reported as success',async()=>{
 const root=await mkdtemp(join(tmpdir(),'synthetic-log-tools-'));
 try{await writeFile(join(root,'errorlg.txt'),JSON.stringify({step:'SUPERVISOR_START',status:'RUNNING'})+'\n');
  await diagnoseLogs(root,join(root,'result'));assert.equal(await readFile(join(root,'result'),'utf8'),'NO_COMPLETE_MARKER\n');
 }finally{await rm(root,{recursive:true,force:true});}
});
