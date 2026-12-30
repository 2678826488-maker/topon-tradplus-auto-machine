import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyLarkError,Sheets} from '../src/lark-local.mjs';
import {LocalError} from '../src/storage.mjs';

test('plain CLI network timeouts are classified without exposing diagnostic text',()=>{
 for(const message of ['request timed out','ETIMEDOUT','connection reset by peer'])
  assert.equal(classifyLarkError(message,''),'LARK_NETWORK_FAILED');
 assert.equal(classifyLarkError('unrelated diagnostic',''),'LARK_REQUEST_FAILED');
 assert.equal(classifyLarkError(JSON.stringify({error:{type:'authorization',message:'token expired'}}),''),'LARK_USER_REAUTHORIZE');
 assert.equal(classifyLarkError(JSON.stringify({error:{type:'validation',message:'invalid'}}),''),'LARK_ARGUMENT_INVALID');
});

test('only read commands retry transient errors, and remain bounded',async()=>{
 let calls=0;
 const sheets=new Sheets({readAttempts:2,retryDelayMs:0,command:async()=>{calls++;throw new LocalError('LARK_NETWORK_FAILED');}});
 await assert.rejects(()=>sheets.metadata(),{code:'LARK_NETWORK_FAILED'});
 assert.equal(calls,2);
});

test('default read retries recover from two transient network failures',async()=>{
 let calls=0;const delays=[];
 const sheets=new Sheets({sleep:async ms=>delays.push(ms),command:async()=>{if(++calls<3)throw new LocalError('LARK_NETWORK_FAILED');return {data:{sheets:[{sheet_id:'fixture',title:'fixture'}]}};}});
 await sheets.metadata();assert.equal(calls,3);assert.deepEqual(delays,[1000,3000]);
});

test('default reads tolerate five transient failures before succeeding',async()=>{
 let calls=0;const delays=[];
 const sheets=new Sheets({sleep:async ms=>delays.push(ms),command:async()=>{if(++calls<6)throw new LocalError('LARK_NETWORK_FAILED');return {data:{sheets:[{sheet_id:'fixture',title:'fixture'}]}};}});
 await sheets.metadata();assert.equal(calls,6);assert.deepEqual(delays,[1000,3000,9000,20000,20000]);
});

test('persistent read network failure eventually stops',async()=>{
 let calls=0;const delays=[];
 const sheets=new Sheets({sleep:async ms=>delays.push(ms),command:async()=>{calls++;throw new LocalError('LARK_NETWORK_FAILED');}});
 await assert.rejects(()=>sheets.metadata(),{code:'LARK_NETWORK_FAILED'});
 assert.equal(calls,6);assert.deepEqual(delays,[1000,3000,9000,20000,20000]);
});

test('an unknown local timeout is not automatically replayed',async()=>{
 let calls=0;const sheets=new Sheets({sleep:async()=>{},command:async()=>{calls++;throw new LocalError('LARK_RESULT_UNKNOWN');}});
 await assert.rejects(()=>sheets.metadata(),{code:'LARK_RESULT_UNKNOWN'});assert.equal(calls,1);
});

test('permission and validation errors are never retried',async()=>{
 for(const code of ['LARK_SCOPE_REQUIRED','LARK_ARGUMENT_INVALID']){
  let calls=0;const sheets=new Sheets({sleep:async()=>{},command:async()=>{calls++;throw new LocalError(code);}});
  await assert.rejects(()=>sheets.metadata(),{code});assert.equal(calls,1);
 }
});


test('missing user token is not misclassified by a scope mentioned in the login hint',()=>{
 const missing=JSON.stringify({error:{type:'authentication',subtype:'token_missing',message:'need_user_authorization',hint:'auth login --scope synthetic'}});
 const denied=JSON.stringify({error:{type:'authorization',subtype:'app_scope_not_applied',missing_scopes:['sheets:spreadsheet:read']}});
 assert.equal(classifyLarkError('',missing),'LARK_LOGIN_REQUIRED');
 assert.equal(classifyLarkError('',denied),'LARK_SCOPE_REQUIRED');
});
