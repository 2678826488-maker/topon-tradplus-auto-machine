import { IterationSheets } from './iteration-sheets.mjs';
import { robotOwnerFromRows, parseRobotSyncEvent, prepareRobotProject, robotIdempotencyKey, robotPlanHash, ROBOT_GROUP_ID } from './robot-iteration.mjs';
import { robotProgressCard, robotTerminalCard, robotErrorDetail } from './robot-cards.mjs';
import { LocalError } from './storage.mjs';
const terminal=new Set(['SUCCESS','FAILED','REVIEW_REQUIRED','WAITING_USER']);
export function makeRobotRunner({live,sendPublic,status=async()=>{}}){
 const sheets=new IterationSheets({command:live.sheets.command}),seen=new Set();
 async function send(card,key){try{await sendPublic(ROBOT_GROUP_ID,card,key);return true;}catch{await status('ROBOT_PUBLIC_CARD','FAILED','PUBLIC_ALERT_UNVERIFIED');return false;}}
 async function waitJob(owner,id){for(;;){const job=live.store.get(owner,id);if(terminal.has(job.status))return live.view(job);await new Promise(resolve=>setTimeout(resolve,500));}}
 async function run(event,{selfId,startedAt}={}){
  const candidate=event?.type==='im.message.receive_v1'&&event.sender_type==='bot'&&event.message_type==='text'&&event.chat_type==='group'&&event.chat_id===ROBOT_GROUP_ID&&Array.isArray(event.mentions)&&event.mentions.some(m=>m.id===selfId)&&/(?:已创建|已建立|创建完成)/u.test(String(event.content??''));
  if(!candidate)return false;
  const parsed=parseRobotSyncEvent(event,{selfId,startedAt});
  if(!parsed){const messageId=event.message_id;if(/^om_[\w-]+$/.test(messageId)&&live.store.markMessage(`robot:${messageId}`))await send(robotProgressCard({title:'机器人同步失败',status:'失败',detail:'ROBOT_COMMAND_INVALID'}),robotIdempotencyKey(messageId,'invalid'));await status('ROBOT_HANDLER','FAILED','ROBOT_COMMAND_INVALID');return true;}
  if(seen.has(parsed.messageId))return false;
  if(!live.store.markMessage(`robot:${parsed.messageId}`))return false;seen.add(parsed.messageId);if(seen.size>2048)seen.delete(seen.values().next().value);
  let owner;try{owner=robotOwnerFromRows(live.store.db.prepare('SELECT owner,platform FROM credentials').all());}catch(e){await send(robotProgressCard({title:'机器人同步失败',status:'失败',detail:e.code||'ROBOT_CREDENTIALS_NOT_CONFIGURED'}),robotIdempotencyKey(parsed.messageId,'credentials'));await status('ROBOT_HANDLER','FAILED',e.code||'ROBOT_CREDENTIALS_NOT_CONFIGURED');return true;}
  await send(robotProgressCard({title:'机器人同步已接收',status:'处理中',detail:`共 ${parsed.entries.length} 个项目，按消息中的复制来源执行。`}),robotIdempotencyKey(parsed.messageId,'accepted'));
  for(const entry of parsed.entries){try{await send(robotProgressCard({status:'读取资料',project:entry.project,source:entry.source}),robotIdempotencyKey(parsed.messageId,`${entry.project}:read`));const prepared=await prepareRobotProject({owner,entry,sheets,apiFor:(o,p)=>live.api(o,p),live});const submitted=await live.execute(owner,prepared.plan,robotPlanHash(prepared.plan),null);const view=await waitJob(owner,submitted.id);await send(robotTerminalCard({entry,view,errorCode:view.error_code}),robotIdempotencyKey(parsed.messageId,`${entry.project}:result`));await status('ROBOT_PROJECT','SUCCESS',null);}catch(e){const code=e instanceof LocalError?e.code:'ROBOT_PROJECT_FAILED';await send(robotProgressCard({title:'机器人同步失败',status:'失败',project:entry.project,source:entry.source,detail:robotErrorDetail(code)}),robotIdempotencyKey(parsed.messageId,`${entry.project}:error`));await status('ROBOT_PROJECT','FAILED',code);}}
  await status('ROBOT_HANDLER','SUCCESS',null);return true;
 }
 return {run,group:ROBOT_GROUP_ID};
}
