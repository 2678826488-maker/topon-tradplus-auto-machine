import test from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../src/storage.mjs';
import {routeEntry} from '../src/message-entry.mjs';

function fixture(){
 const store=new Store(':memory:'),seen=new Set(),sent=[],states=[];
 const now=Date.now();
 const event={type:'im.message.receive_v1',sender_type:'user',message_type:'text',chat_type:'group',chat_id:'oc_SYNTHETIC',sender_id:'ou_SYNTHETIC_USER',message_id:'om_SYNTHETIC',create_time:String(now),content:'@_user_1 创建',mentions:[{id:'ou_SYNTHETIC_BOT',key:'@_user_1',name:'合成机器人'}]};
 const base={event,botId:'ou_SYNTHETIC_BOT',group:'oc_SYNTHETIC',started:now,seen,store,status:async(...v)=>states.push(v),sendPublic:async(chat,card,key)=>{sent.push({chat,card,key});return {messageId:'om_PUBLIC_SYNTHETIC'};}};
 return {base,store,sent,states};
}

test('entry only creates a private card after callback listener is ready',async()=>{
 const h=fixture();let cards=0;
 await routeEntry({...h.base,ensureCallbacks:async()=>true,cards:{start:async()=>{cards++;return 'SYNTHETIC_SESSION';}}});
 assert.equal(cards,1);assert.equal(h.sent.length,0);
 await routeEntry({...h.base,ensureCallbacks:async()=>true,cards:{start:async()=>{cards++;}}});
 assert.equal(cards,1);
});

test('callback listener outage is visible to the group and leaves event unclaimed',async()=>{
 const h=fixture();let cards=0;
 await routeEntry({...h.base,ensureCallbacks:async()=>false,cards:{start:async()=>{cards++;}}});
 assert.equal(cards,0);assert.equal(h.sent.length,1);
 assert.equal(h.store.markMessage(h.base.event.message_id),true);
 assert.match(JSON.stringify(h.sent[0].card),/表单处理异常/);
});

test('private card send failure produces one public alert without user data',async()=>{
 const h=fixture();let cards=0;
 const options={...h.base,ensureCallbacks:async()=>true,cards:{start:async()=>{cards++;throw new Error('SYNTHETIC_SEND_FAILED');}}};
 await routeEntry(options);await routeEntry(options);
 assert.equal(cards,1);assert.equal(h.sent.length,1);
 assert.doesNotMatch(JSON.stringify(h.sent[0].card),/SYNTHETIC_USER|SYNTHETIC_SEND_FAILED/);
 assert.ok(h.states.some(x=>x[0]==='GROUP_ENTRY'&&x[2]==='CARD_SEND_FAILED'));
});

test('invalid trigger reports a safe route failure without sending cards',async()=>{
 const h=fixture();h.base.event.mentions=[];
 await routeEntry({...h.base,ensureCallbacks:async()=>true,cards:{start:async()=>{throw new Error('MUST_NOT_START');}}});
 assert.equal(h.sent.length,0);assert.deepEqual(h.states[0],['GROUP_ENTRY_EVENT','FAILED','ENTRY_FORMAT_REJECTED']);
});
