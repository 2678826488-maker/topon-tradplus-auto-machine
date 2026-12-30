import {updatePrivateCard} from '../src/card-replies.mjs';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { mkdir, writeFile, readFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { makeService } from '../src/service.mjs';
import { captureCli, assessIdentity, assessBot, findTargetGroup, sendPrivateCardReceipt,removePrivateCard, cliEntry, safeState } from '../src/safe-cli.mjs';
import {routeEntry} from '../src/message-entry.mjs';
import { Live } from '../src/live.mjs';
import {eventMonitor,listenerRetryDelay} from '../src/event-diagnostics.mjs';
import {watchFile,unwatchFile} from 'node:fs';
import { CardController } from '../src/card-controller.mjs';
import {sendPublicResult} from '../src/public-results.mjs';
import {cli} from '../src/lark-local.mjs';
import {makeRobotRunner} from '../src/robot-runner.mjs';
import {linuxPrerequisites} from '../src/linux-prerequisites.mjs';
import { runtimeUrl } from '../src/runtime-path.mjs';
import { makeSafeLogger } from '../src/safe-log.mjs';
import { fileURLToPath } from 'node:url';

const root = runtimeUrl();
await mkdir(root,{recursive:true});
const statusPath = new URL('status.json',root);
const log = makeSafeLogger(fileURLToPath(root));
async function status(step,state,error=null){
  const value=safeState(step,state,error);
  try{await writeFile(statusPath,JSON.stringify(value));await log.write(value.step,value.status,value.error_code);return true;}
  catch{process.stderr.write('{"step":"STATUS_LOG","status":"FAILED","error_code":"LOG_WRITE_FAILED"}\n');return false;}
}
let app, consumer,callbackConsumer,progressTimer,messageRetryTimer,callbackRetryTimer;
let closing=false;
try {
  await linuxPrerequisites();
  const binding=assessIdentity(await captureCli('identity'),'cli_aa78287b89f8dd1c');
  if(binding.status!=='SUCCESS')throw new Error('APP_NOT_VERIFIED');
  const raw=await captureCli('bot');
  if(assessBot(raw).status!=='SUCCESS')throw new Error('BOT_NOT_VERIFIED');
  const bot=raw.data?.bot??raw.data?.data?.bot??raw.bot??raw.data;
  const group=findTargetGroup(await captureCli('groups'),'topon/tradplus自动创建');
  if(!group)throw new Error('TARGET_GROUP_NOT_UNIQUE');
  const live=new Live({recover:false});
  app=makeService({live});
  await new Promise((resolve,reject)=>{app.server.once('error',reject);app.server.listen(8787,'127.0.0.1',resolve);});
  // Recover interrupted jobs only after this process owns the assistant port.
  // A second process must never mark the active process's jobs as interrupted.
  live.store.recover();
  const started=Date.now(), seen=new Set();
  const cards=new CardController({live,issue:app.issue,send:sendPrivateCardReceipt,sendPublic:sendPublicResult,remove:removePrivateCard,update:updatePrivateCard,status});
  // The data-worker integration is an additive route. Manual creation keeps
  // using routeEntry below and is never routed through the robot runner.
  const robotRunner=makeRobotRunner({live,sendPublic:sendPublicResult,status});
  let queue=Promise.resolve(),pendingMessages=0;
  let messageFailures=0;
  function startMessageListener(){
   if(closing)return;
   const child=spawn(process.execPath,[cliEntry,'event','consume','im.message.receive_v1','--as','bot'],{
    windowsHide:true,stdio:['pipe','pipe','pipe'],env:{...process.env,LARKSUITE_CLI_NO_UPDATE_NOTIFIER:'1',LARKSUITE_CLI_NO_SKILLS_NOTIFIER:'1'},
   });
   consumer=child;
   const monitor=eventMonitor({key:'im.message.receive_v1',status:(state,error)=>{
    if(state==='RUNNING')messageFailures=0;
    return status('BOT_LISTENER',state,error);
   }});
   createInterface({input:child.stderr}).on('line',line=>monitor.line(line));
   createInterface({input:child.stdout}).on('line',line=>{
    if(line.length>262144||pendingMessages>=20){void status('BOT_HANDLER','FAILED','REQUEST_QUEUE_BUSY');return;}
    pendingMessages++;
    queue=queue.then(async()=>{
      let event;try{event=JSON.parse(line);}catch{return;}
      if(event?.chat_id===robotRunner.group)
        await robotRunner.run(event,{selfId:bot.open_id,startedAt:started});
      else
        await routeEntry({event,botId:bot.open_id,group,started,seen,store:live.store,ensureCallbacks,cards,sendPublic:sendPublicResult,status});
    }).catch(()=>status('BOT_HANDLER','FAILED','HANDLER_FAILED')).finally(()=>{pendingMessages--;});
   });
   let failed=false;
   const scheduleRetry=()=>{
    if(failed||closing)return;failed=true;
    if(consumer===child)consumer=undefined;
    const delay=listenerRetryDelay(messageFailures++);
    messageRetryTimer=setTimeout(startMessageListener,delay);
   };
   child.on('error',()=>{monitor.error();scheduleRetry();});
   child.on('close',()=>{monitor.close();scheduleRetry();});
  }
  startMessageListener();
  let callbackAttempt=0,callbackAlive=false,callbackPending=null;
  async function ensureCallbacks(){
   if(callbackAlive)return true;if(callbackPending)return callbackPending;
   if(Date.now()-callbackAttempt<60000)return false;callbackAttempt=Date.now();
   callbackPending=new Promise(resolve=>{
   let settled=false;const finish=ok=>{if(settled)return;settled=true;resolve(ok);};
   callbackConsumer=spawn(process.execPath,[cliEntry,'event','consume','card.action.trigger','--as','bot'],{
    windowsHide:true,stdio:['pipe','pipe','pipe'],env:{...process.env,LARKSUITE_CLI_NO_UPDATE_NOTIFIER:'1',LARKSUITE_CLI_NO_SKILLS_NOTIFIER:'1'},
  });
  const callbackReady=createInterface({input:callbackConsumer.stderr});
  const callbackMonitor=eventMonitor({key:'card.action.trigger',status:(state,error)=>status('CARD_CALLBACK_LISTENER',state,error)});
  callbackReady.on('line',line=>{callbackMonitor.line(line);if(callbackMonitor.ready){callbackAlive=true;finish(true);}});
  const callbacks=createInterface({input:callbackConsumer.stdout});
  callbacks.on('line',line=>{
    let event;try{event=JSON.parse(line);}catch{return;}
    // Process independently of message inventory reads; controller serializes each session.
    void cards.callback(event).catch(()=>status('BOT_HANDLER','FAILED','HANDLER_FAILED'));
  });
  callbackConsumer.on('error',()=>{callbackMonitor.error();callbackAlive=false;finish(false);});
  callbackConsumer.on('close',()=>{callbackMonitor.close();callbackAlive=false;finish(false);});
   }).finally(()=>{callbackPending=null;});return callbackPending;
  }
  if(await ensureCallbacks()){
   try{const request=JSON.parse(await readFile(new URL('refresh-card-request',root),'utf8'));await unlink(new URL('refresh-card-request',root));
    const row=live.store.db.prepare('SELECT body FROM card_sessions WHERE id=? AND owner=? AND chat=?').get(request.sessionId,request.owner,group);
    const latest=row?JSON.parse(row.body):null;
    if(!latest||request.chat!==group||latest.messageId!==request.messageId||latest.rev!==request.rev||latest.stage!=='source'||latest.jobId||latest.processing||latest.superseded)throw new Error('CARD_REFRESH_TARGET_CHANGED');
    const active=live.store.db.prepare('SELECT body FROM jobs').all().some(({body})=>['RUNNING','QUEUED'].includes(JSON.parse(body).status));
    if(active||live.store.processingCards().length)throw new Error('CARD_REFRESH_ASSISTANT_BUSY');
    const fresh=await cards.start(latest.owner,group);if(!fresh)throw new Error('CARD_REFRESH_NOT_SENT');
    await status('CARD_REFRESH','SUCCESS');
   }catch(e){if(e.code!=='ENOENT')await status('CARD_REFRESH','FAILED','CARD_REFRESH_FAILED');}
  }
  try{
   const request=JSON.parse(await readFile(new URL('skip-recovery-request',root),'utf8'));
   const card=live.store.card(request.sessionId);
   if(!card||card.owner!==request.owner||card.chat!==request.chat||
      card.jobId!==request.jobId||card.publicResult?.messageId!==request.failedMessageId||
      !/^om_[\w-]+$/.test(request.failedMessageId||''))throw new Error('SKIP_RECOVERY_TARGET_CHANGED');
   await live.recoverFailedSkip(request.owner,request.jobId,request.sessionId,request.chat);
   card.priorFailureMessageId=request.failedMessageId;
   live.store.saveCard(card);
   await unlink(new URL('skip-recovery-request',root));
   await status('SKIP_RECOVERY','RUNNING');
   void live.writeQueue.then(async()=>{
    const final=live.store.get(request.owner,request.jobId);
    await status('SKIP_RECOVERY',final.status==='SUCCESS'?'SUCCESS':'FAILED',final.status==='SUCCESS'?null:'SKIP_RECOVERY_STOPPED');
    if(!['SUCCESS','FAILED','REVIEW_REQUIRED'].includes(final.status))return;
    const latest=live.store.card(request.sessionId);
    if(latest&&!latest.priorFailureRecalled&&latest.priorFailureMessageId===request.failedMessageId){
     try{
      await cli(['im','messages','delete','--as','bot','--message-id',request.failedMessageId,'--yes','--format','json'],undefined,30000);
      const updated=live.store.card(request.sessionId);
      if(updated?.priorFailureMessageId===request.failedMessageId){updated.priorFailureRecalled=true;live.store.saveCard(updated);}
      await status('FAILED_PUBLIC_CARD_RECALL','SUCCESS');
     }catch{await status('FAILED_PUBLIC_CARD_RECALL','FAILED','CARD_REMOVE_FAILED');}
    }
    // The regular poll owns terminal publication and private-card cleanup.
    // A second direct progress call can race with that poll on the same card.
   }).catch(()=>status('SKIP_RECOVERY','FAILED','SKIP_RECOVERY_STOPPED'));
  }catch(e){if(e.code!=='ENOENT')await status('SKIP_RECOVERY','FAILED','SKIP_RECOVERY_TARGET_CHANGED');}
  progressTimer=setInterval(()=>{void cards.poll().catch(()=>status('BOT_HANDLER','FAILED','HANDLER_FAILED'));},4000);progressTimer.unref();
  callbackRetryTimer=setInterval(()=>{if(!closing&&!callbackAlive)void ensureCallbacks().catch(()=>status('CARD_CALLBACK_LISTENER','FAILED','EVENT_PROCESS_FAILED'));},60000);
  const reloadPath=new URL('reload-request',root);
  const close=()=>{if(closing)return;closing=true;unwatchFile(reloadPath);clearInterval(progressTimer);clearInterval(callbackRetryTimer);clearTimeout(messageRetryTimer);consumer?.stdin.end();callbackConsumer?.stdin.end();app.server.close();};
  watchFile(reloadPath,{interval:500,persistent:false},(curr,prev)=>{if(curr.mtimeMs>prev.mtimeMs&&curr.mtimeMs>started)close();});
  process.once('SIGINT',close);process.once('SIGTERM',close);
}catch(e){
  const allowed=new Set(['APP_NOT_VERIFIED','BOT_NOT_VERIFIED','TARGET_GROUP_NOT_UNIQUE','UNSUPPORTED_PLATFORM','CLI_PATH_NOT_CONFIGURED','REQUEST_GATE_NOT_CONFIGURED','VAULT_UNAVAILABLE']);
  await status('BOT_START','FAILED',allowed.has(e.message)?e.message:'LOCAL_START_FAILED');
  app?.server.close();process.exitCode=1;
}
