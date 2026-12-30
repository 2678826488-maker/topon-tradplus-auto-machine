import test from 'node:test';
import assert from 'node:assert/strict';
import { entryCard, shouldRespond } from '../src/cards.mjs';
test('entry card clearly marks synthetic mode and uses one local capability link',()=>{
  const c=entryCard('http://127.0.0.1:8787/#'+'a'.repeat(43));
  assert.equal(c.schema,'2.0');assert.equal(c.config.enable_forward,false);
  assert.equal(c.body.elements.filter(e=>e.tag==='button').length,1);
  assert.match(JSON.stringify(c),/合成自测/);
  assert.throws(()=>entryCard('https://example.invalid/'));
});
test('only fresh explicit mentions in the authorized group trigger entry',()=>{
  const now=Date.now(), e={type:'im.message.receive_v1',sender_type:'user',message_type:'text',chat_type:'group',chat_id:'oc_SYNTHETIC',sender_id:'ou_SYNTHETIC_USER',message_id:'om_SYNTHETIC',create_time:String(now),content:'@_user_1 创建',mentions:[{id:'ou_SYNTHETIC_BOT',key:'@_user_1',name:'合成机器人'}]};
  const check=v=>shouldRespond(v,'ou_SYNTHETIC_BOT','oc_SYNTHETIC',now);
  assert.equal(check(e),true);
  for(const change of [{chat_id:'oc_OTHER'},{mentions:[]},{sender_type:'bot'},{content:'创建更多'},{create_time:'1'}])assert.equal(check({...e,...change}),false);
});
