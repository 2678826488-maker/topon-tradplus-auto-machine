import {sharedRequest} from './request-gate.mjs';
import { execFile, spawn } from 'node:child_process';
import {writeFile} from 'node:fs/promises';
import { promisify } from 'node:util';
import {LocalError} from './storage.mjs';
import {runtimePath} from './runtime-path.mjs';
import {validateInteractiveCard} from './interaction-cards.mjs';

const run = promisify(execFile);
// Same official launcher as the installed lark-cli.ps1, avoiding nested-shell quoting.
export const cliEntry = process.env.CREATE_ASSISTANT_LARK_CLI_ENTRY || (process.platform === 'win32' ? 'C:/Users/Administrator/.local/node_modules/@larksuite/cli/scripts/run.js' : '');
const commands = Object.freeze({
  identity: ['whoami', '--as', 'bot'],
  whoamiUser: ['whoami', '--as', 'user'],
  bot: ['api', 'GET', '/open-apis/bot/v3/info', '--as', 'bot', '--format', 'json'],
  groups: ['im', '+chat-list', '--as', 'bot', '--page-all', '--format', 'json'],
  auth: ['auth','status','--json','--verify'],
});
export async function probeMessageEvents() {
  try {
    const { stderr } = await run(process.execPath, [cliEntry, 'event', 'consume', 'im.message.receive_v1', '--as', 'bot', '--timeout', '3s'], {
      windowsHide: true, timeout: 25000, maxBuffer: 2_000_000,
      env: { ...process.env, LARKSUITE_CLI_NO_UPDATE_NOTIFIER: '1', LARKSUITE_CLI_NO_SKILLS_NOTIFIER: '1' },
    });
    const ready = stderr.includes('[event] ready event_key=im.message.receive_v1');
    return safeState('MESSAGE_EVENT_CHANNEL', ready ? 'SUCCESS' : 'FAILED', ready ? null : 'EVENT_READY_NOT_VERIFIED');
  } catch { return safeState('MESSAGE_EVENT_CHANNEL', 'FAILED', 'EVENT_CHANNEL_NOT_AVAILABLE'); }
}
export async function sendPrivateCard(chatId, openId, card) {
  return (await sendPrivateCardReceipt(chatId,openId,card))!==null;
}
export async function sendPrivateCardReceipt(chatId, openId, card) {
 validateInteractiveCard(card);
 let lastError;
 // Card delivery is a reversible read/feedback operation. A temporarily
 // saturated shared lane must wait for the existing request instead of being
 // converted immediately into CARD_SYSTEM_FAILURE. Retry only queue-control
 // errors; never replay an API call whose outcome is unknown.
 for(let attempt=0;attempt<2;attempt++){
  try{return await sharedRequest('feishu-api',()=>sendPrivateUngated(chatId,openId,card),{gapMs:400,waitMs:60000,maxPending:12});}
  catch(error){
   lastError=error;
   if(!(error instanceof LocalError)||!['REQUEST_QUEUE_BUSY','REQUEST_GATE_UNAVAILABLE'].includes(error.code)||attempt===1)throw error;
   await new Promise(resolve=>setTimeout(resolve,750));
  }
 }
 throw lastError;
}
export function classifyCardSendFailure(value,{timedOut=false,processFailed=false,oversized=false}={}){
 if(timedOut)return 'CARD_SEND_TIMEOUT';
 if(processFailed)return 'CARD_SEND_PROCESS_FAILED';
 if(oversized)return 'CARD_SEND_RESPONSE_TOO_LARGE';
 const text=JSON.stringify(value??{}).toLowerCase();
 if(/network|fetch failed|socket|econn|enotfound|etimedout|connection/.test(text))return 'CARD_SEND_NETWORK_FAILED';
 if(/rate.?limit|too many requests|throttl/.test(text))return 'CARD_RATE_LIMITED';
 if(/too large|payload|size limit|length limit|exceed.*limit/.test(text))return 'CARD_TOO_LARGE';
 if(/card|interactive|schema|component|element|initial_option|selected_values|option|form/.test(text))return 'CARD_SCHEMA_REJECTED';
 return 'CARD_API_REJECTED';
}
async function recordCardSendFailure(error_code){
 await writeFile(runtimePath('card-send-failure.json'),JSON.stringify({step:'PRIVATE_ENTRY_CARD',status:'FAILED',error_code})).catch(()=>{});
}
async function sendPrivateUngated(chatId, openId, card) {
  if (!/^oc_[\w-]+$/.test(chatId) || !/^ou_[\w-]+$/.test(openId)) throw new LocalError('CARD_ROUTE_NOT_MATCHED');
  return new Promise((resolve,reject) => {
    const child = spawn(process.execPath, [cliEntry, 'api', 'POST', '/open-apis/ephemeral/v1/send', '--as', 'bot', '--format', 'json', '--data', '-'], {
      windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, LARKSUITE_CLI_NO_UPDATE_NOTIFIER: '1', LARKSUITE_CLI_NO_SKILLS_NOTIFIER: '1' },
    });
    let output = '',errorOutput=''; let oversized = false;
    child.stdout.on('data', d => { if (output.length < 2_000_000) output += d; else oversized = true; });
    child.stderr.on('data', d => {if(errorOutput.length<200000)errorOutput+=d;}); child.stdin.on('error', () => {});
    let settled=false;
    const fail=async code=>{if(settled)return;settled=true;await recordCardSendFailure(code);reject(new LocalError(code));};
    child.on('error', () => {void fail('CARD_SEND_PROCESS_FAILED');});
    const timer = setTimeout(() => {try{child.kill();}catch{}void fail('CARD_SEND_TIMEOUT');}, 60000); timer.unref();
    child.on('close', code => { clearTimeout(timer);if(settled)return;let value=null;try{value=JSON.parse(output);}catch{try{value=JSON.parse(errorOutput);}catch{value=errorOutput||output||null;}}
      const ok=code===0&&!oversized&&(value?.ok===true||value?.code===0);const id=value?.data?.message_id??value?.data?.data?.message_id??value?.message_id;
      if(ok&&typeof id==='string'){settled=true;return resolve({messageId:id});}
      void fail(classifyCardSendFailure(value,{processFailed:code!==0&&!value,oversized}));
    });
    child.stdin.end(JSON.stringify({ chat_id: chatId, open_id: openId, msg_type: 'interactive', card }));
  });
}
export async function removePrivateCard(messageId){return sharedRequest('feishu-api',()=>removePrivateUngated(messageId),{gapMs:400});}
async function removePrivateUngated(messageId){
 if(!/^om_[\w-]+$/.test(messageId))return false;
 try{const {stdout}=await run(process.execPath,[cliEntry,'api','POST','/open-apis/ephemeral/v1/delete','--as','bot','--data',JSON.stringify({message_id:messageId})],{windowsHide:true,timeout:15000,maxBuffer:500000,env:{...process.env,LARKSUITE_CLI_NO_UPDATE_NOTIFIER:'1',LARKSUITE_CLI_NO_SKILLS_NOTIFIER:'1'}});const v=JSON.parse(stdout);return v.ok===true||v.code===0;}catch{return false;}
}
export function findTargetGroup(value, name) {
  if (value?.ok !== true || value?.meta?.pagination?.complete === false) return null;
  const matches = objects(value.data).filter(x => x.name === name && typeof x.chat_id === 'string');
  const ids = [...new Set(matches.map(x => x.chat_id))];
  return ids.length === 1 ? ids[0] : null;
}
export async function captureCli(command) {return sharedRequest('feishu-api',()=>captureUngated(command),{gapMs:400});}
async function captureUngated(command) {
  if (!Object.hasOwn(commands, command)) return null;
  try {
    const { stdout } = await run(process.execPath, [cliEntry, ...commands[command]], {
      windowsHide: true, timeout: 25000, maxBuffer: 2_000_000,
      env: { ...process.env, LARKSUITE_CLI_NO_UPDATE_NOTIFIER: '1', LARKSUITE_CLI_NO_SKILLS_NOTIFIER: '1' },
    });
    return JSON.parse(stdout);
  } catch { return null; }
}
export function safeState(step, status, error_code = null) { return { step, status, error_code }; }
function objects(value) {
  if (!value || typeof value !== 'object') return [];
  return [value, ...Object.values(value).flatMap(objects)];
}
export function assessIdentity(value, expectedAppId) {
  const matched = objects(value).some(v => [v.app_id, v.appId, v.appID, v.id].includes(expectedAppId));
  return safeState('CLI_APP_BINDING', matched ? 'SUCCESS' : 'FAILED', matched ? null : value === null ? 'CLI_IDENTITY_UNAVAILABLE' : 'APP_BINDING_NOT_VERIFIED');
}
export function assessBot(value) {
  // The raw API escape hatch may emit the original upstream JSON instead of
  // the typed-command envelope. Accept the explicit bot-info schema only.
  const bot = value?.data?.bot ?? value?.data?.data?.bot ?? value?.bot ?? (Object.hasOwn(value?.data ?? {}, 'activate_status') ? value.data : null);
  const envelopeOk = value?.ok === true || (value?.code === 0 && value?.bot === bot);
  const ready = envelopeOk && bot?.activate_status === 2 && typeof bot.open_id === 'string' && bot.open_id.startsWith('ou_');
  const error = !value ? 'BOT_API_UNAVAILABLE' : !bot || !envelopeOk ? 'BOT_RESPONSE_NOT_VERIFIED' : bot.activate_status !== 2 ? 'BOT_NOT_ACTIVE' : 'BOT_ID_NOT_VERIFIED';
  return safeState('BOT_CAPABILITY', ready ? 'SUCCESS' : 'FAILED', ready ? null : error);
}
