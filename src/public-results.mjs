import {createHash} from 'node:crypto';
import {cli} from './lark-local.mjs';
import {progressCard,publicAlertCard} from './interaction-cards.mjs';
import {requireValue} from './storage.mjs';

const terminal=status=>['SUCCESS','FAILED','REVIEW_REQUIRED'].includes(status);
const idempotencyKey=(jobId,signature)=>'create-result-'+createHash('sha256').update(jobId+':'+signature).digest('hex').slice(0,36);

export async function sendPublicResult(chat,card,key){
 requireValue(/^oc_[\w-]+$/.test(chat),'PUBLIC_RESULT_CHAT_INVALID');
 requireValue(/^create-result-[a-f0-9]{36}$/.test(key),'PUBLIC_RESULT_KEY_INVALID');
 requireValue(Buffer.byteLength(JSON.stringify(card),'utf8')<30000,'PUBLIC_RESULT_TOO_LARGE');
 const result=await cli(['im','+messages-send','--as','bot','--chat-id',chat,'--msg-type','interactive','--content','-','--idempotency-key',key],card,30000);
 const messageId=result.data?.message_id??result.data?.data?.message_id;
 requireValue(typeof messageId==='string'&&/^om_[\w-]+$/.test(messageId),'PUBLIC_RESULT_SEND_UNVERIFIED');
 return {messageId};
}

export async function publishTerminalResult({store,session,job,signature,send=sendPublicResult,status=async()=>{}}){
 requireValue(terminal(job.status)&&session.jobId===job.id,'PUBLIC_RESULT_TARGET_INVALID');
 if(session.publicResult?.signature===signature)return session.publicResult.state==='SENT';
 if(!store.claimPublicResult(session,signature))return false;
 try{
  const card=progressCard(session,job,{publicResult:true});
  const receipt=await send(session.chat,card,idempotencyKey(job.id,signature));
  requireValue(receipt?.messageId,'PUBLIC_RESULT_SEND_UNVERIFIED');
  store.finishPublicResult(session,signature,receipt.messageId);
  await status('PUBLIC_RESULT','SUCCESS');
  return true;
 }catch{
  // A lost response may mean the message was delivered. Keep SENDING and require local review.
  await status('PUBLIC_RESULT','FAILED','PUBLIC_RESULT_UNVERIFIED');
  return false;
 }
}

export async function publishPublicAlert({store,session,kind,signature,send=sendPublicResult,status=async()=>{}}){
 requireValue(session?.id&&session?.chat&&['CONFIRM_STALLED','JOB_STALLED','CARD_SYSTEM_FAILURE','FEISHU_AUTH_REQUIRED'].includes(kind),'PUBLIC_ALERT_TARGET_INVALID');
 requireValue(typeof signature==='string'&&signature.startsWith('alert:'),'PUBLIC_ALERT_SIGNATURE_INVALID');
 if(store.publicAlertState(signature))return store.publicAlertState(signature)==='SENT';
 if(!store.claimPublicAlert(signature))return false;
 try{
  const card=publicAlertCard(kind,session.jobId||session.id);
  const receipt=await send(session.chat,card,idempotencyKey(session.id,signature));
  requireValue(receipt?.messageId,'PUBLIC_ALERT_SEND_UNVERIFIED');
  store.finishPublicAlert(signature,receipt.messageId);
  await status('PUBLIC_ALERT','SUCCESS');
  return true;
 }catch{
  // The outcome of an external send can be unknown. Do not resend automatically.
  await status('PUBLIC_ALERT','FAILED','PUBLIC_ALERT_UNVERIFIED');
  return false;
 }
}

