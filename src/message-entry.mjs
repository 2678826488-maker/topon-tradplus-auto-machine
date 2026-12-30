import {randomBytes} from 'node:crypto';
import {shouldRespond} from './cards.mjs';
import {publishPublicAlert} from './public-results.mjs';

export async function routeEntry({event,botId,group,started,seen,store,ensureCallbacks,cards,sendPublic,status}){
 const candidate=event?.type==='im.message.receive_v1'&&event.chat_id===group&&event.message_type==='text'&&String(event.content??'').includes('创建');
 const valid=shouldRespond(event,botId,group,started);
 if(candidate)await status('GROUP_ENTRY_EVENT',valid?'SUCCESS':'FAILED',valid?null:'ENTRY_FORMAT_REJECTED');
 if(!valid||seen.has(event.message_id))return;
 const alert=async(code)=>{
  await status('GROUP_ENTRY','FAILED',code);
  await publishPublicAlert({store,session:{id:randomBytes(8).toString('hex'),chat:group},kind:'CARD_SYSTEM_FAILURE',signature:`alert:entry:${event.message_id}`,send:sendPublic,status});
 };
 if(!await ensureCallbacks()){await alert('CARD_CALLBACK_NOT_READY');return;}
 if(!store.markMessage(event.message_id))return;
 seen.add(event.message_id);if(seen.size>2048)seen.delete(seen.values().next().value);
 try{
  const session=await cards.start(event.sender_id,group);
  if(session)await status('GROUP_ENTRY','SUCCESS');
 }catch{await alert('CARD_SEND_FAILED');}
}
