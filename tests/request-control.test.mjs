import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join,resolve,sep} from 'node:path';
import {tmpdir} from 'node:os';
import {spawn} from 'node:child_process';
import {RequestGate} from '../src/request-gate.mjs';
import {eventMonitor,classifyEventFailure,listenerRetryDelay} from '../src/event-diagnostics.mjs';
// Keep the synthetic gate database under the runner's temporary directory.
// The previous Windows-only path existed locally but failed on Ubuntu CI.
const root=tmpdir();
test('independent gate instances serialize and reject bounded overflow',async()=>{
 const dir=await mkdtemp(join(root,'synthetic-gate-'));const a=new RequestGate(join(dir,'test.sqlite')),b=new RequestGate(join(dir,'test.sqlite'));let release;const held=new Promise(r=>release=r),entered=new Promise(resolve=>{a.run('topon',async()=>{resolve();await held;},{gapMs:0});});
 await entered;await assert.rejects(b.run('topon',async()=>assert.fail('must not execute'),{waitMs:0}),/REQUEST_QUEUE_BUSY/);release();await new Promise(r=>setTimeout(r,5));assert.equal(await b.run('topon',async()=>42,{gapMs:0}),42);a.close();b.close();assert.ok(resolve(dir).startsWith(resolve(root)+sep));await rm(dir,{recursive:true});
});
test('rate cooldown survives a separate gate instance without replaying an operation',async()=>{
 const dir=await mkdtemp(join(root,'synthetic-gate-'));const a=new RequestGate(join(dir,'test.sqlite')),b=new RequestGate(join(dir,'test.sqlite'));let calls=0;
 await a.run('tradplus',async gate=>{calls++;gate.cooldown(200);},{gapMs:0});await assert.rejects(b.run('tradplus',async()=>calls++,{waitMs:0}),/REQUEST_QUEUE_BUSY/);assert.equal(calls,1);a.close();b.close();await rm(dir,{recursive:true});
});
test('callback setup error remains specific after child exits',()=>{
 const states=[];const m=eventMonitor({key:'card.action.trigger',status:(...s)=>states.push(s)});m.line('{"error":{');m.line('"message":"EventKey card.action.trigger requires callbacks not subscribed in console: card.action.trigger"');m.line('}}');m.close();assert.deepEqual(states.at(-1),['FAILED','CARD_CALLBACK_NOT_SUBSCRIBED']);assert.equal(classifyEventFailure('only one consumer'),'CALLBACK_CONSUMER_CONFLICT');
});
test('remote event connection blocker is distinct from a local consumer conflict',()=>{
 const states=[];const m=eventMonitor({key:'im.message.receive_v1',status:(...s)=>states.push(s)});
 m.line('Error: another event bus is already connected to this app (1 remote event connection(s) detected via API)');
 m.line('{"error":{"type":"validation","subtype":"failed_precondition"}}');m.close();
 assert.deepEqual(states.at(-1),['FAILED','REMOTE_EVENT_CONNECTION_ACTIVE']);
 assert.equal(classifyEventFailure('only one consumer'),'CALLBACK_CONSUMER_CONFLICT');
});
test('event listener retries are bounded and reset after a ready signal',()=>{
 assert.deepEqual([0,1,2,3,4,9].map(listenerRetryDelay),[30000,60000,120000,240000,300000,300000]);
 assert.throws(()=>listenerRetryDelay(-1),/LISTENER_RETRY_INVALID/);
 const states=[];const m=eventMonitor({key:'im.message.receive_v1',status:(...s)=>states.push(s)});
 m.line('[event] ready event_key=im.message.receive_v1');
 assert.deepEqual(states.at(-1),['RUNNING',null]);
});

test('a different process respects the held platform lease',async()=>{
 const dir=await mkdtemp(join(root,'synthetic-gate-')),path=join(dir,'test.sqlite'),gate=new RequestGate(path);const moduleUrl=new URL('../src/request-gate.mjs',import.meta.url).href;
 const output=await gate.run('topon',()=>new Promise((resolve,reject)=>{
  const code='import {RequestGate} from '+JSON.stringify(moduleUrl)+';const g=new RequestGate('+JSON.stringify(path)+');try{await g.run("topon",async()=>{}, {waitMs:0});process.stdout.write("UNSAFE");}catch(e){process.stdout.write(e.code==="REQUEST_QUEUE_BUSY"?"BLOCKED":"ERROR");}finally{g.close();}';
  const child=spawn(process.execPath,['--no-warnings','--input-type=module','-e',code],{windowsHide:true,stdio:['ignore','pipe','ignore']});let out='';child.stdout.on('data',d=>out+=d);child.on('error',reject);child.on('close',()=>resolve(out));
 }),{gapMs:0});assert.equal(output,'BLOCKED');gate.close();assert.ok(resolve(dir).startsWith(resolve(root)+sep));await rm(dir,{recursive:true});
});
