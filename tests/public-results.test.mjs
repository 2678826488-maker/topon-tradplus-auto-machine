import test from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../src/storage.mjs';
import {publishTerminalResult,publishPublicAlert} from '../src/public-results.mjs';

function fixture(status='SUCCESS'){
 const store=new Store(':memory:');
 const session={id:'0123456789abcdef',owner:'ou_SYNTHETIC',chat:'oc_SYNTHETIC',jobId:'SYNTHETIC_JOB',messageId:'om_SYNTHETIC',rev:1,stage:'submitted'};
 const job={id:'SYNTHETIC_JOB',status,step:status==='SUCCESS'?'COMPLETE':'TRADPLUS_CREATE_PLACEMENT',error_code:status==='SUCCESS'?null:'SYNTHETIC_FAILURE',project:'FR900',results:{},sheet:null,synced:false,workbenchRequested:false};
 store.saveCard(session);return {store,session,job};
}

test('terminal result is sent to group once and excludes private-only actions',async()=>{
 const {store,session,job}=fixture();job.results.topon={appId:'SYNTHETIC_APP',appKey:'SYNTHETIC_TOPON_APP_KEY',units:[{name:'TEST_Reward',format:'rewarded',id:'SYNTHETIC_UNIT'}]};const sent=[];
 const send=async(chat,card,key)=>{sent.push({chat,card,key});return {messageId:'om_PUBLIC_SYNTHETIC'};};
 await Promise.all([publishTerminalResult({store,session,job,signature:'done',send}),publishTerminalResult({store,session,job,signature:'done',send})]);
 assert.equal(sent.length,1);assert.equal(sent[0].chat,'oc_SYNTHETIC');
 assert.match(JSON.stringify(sent[0].card),/创建完成/);
 assert.match(JSON.stringify(sent[0].card),/TopOn App Key.*SYNTHETIC&#95;TOPON&#95;APP&#95;KEY/);
 assert.match(JSON.stringify(sent[0].card),/TEST&#95;Reward.*激励视频.*SYNTHETIC&#95;UNIT/);
 assert.doesNotMatch(JSON.stringify(sent[0].card),/Publisher Key|API Key|Secret/);
 assert.doesNotMatch(JSON.stringify(sent[0].card),/刷新任务状态|仅补做回填/);
 assert.equal(store.card(session.id).publicResult.state,'SENT');
 await publishTerminalResult({store,session,job,signature:'done',send});assert.equal(sent.length,1);
});

test('a stale private-card save cannot erase a completed public send receipt',async()=>{
 const {store,session,job}=fixture();
 const stale=structuredClone(store.card(session.id));
 let sends=0;
 const send=async()=>{sends++;return {messageId:'om_PUBLIC_SYNTHETIC'};};
 await publishTerminalResult({store,session,job,signature:'done',send});
 stale.rev++;stale.progressSignature='done';store.saveCard(stale);
 assert.equal(store.card(session.id).publicResult.state,'SENT');
 assert.equal(store.card(session.id).publicResult.messageId,'om_PUBLIC_SYNTHETIC');
 await publishTerminalResult({store,session:store.card(session.id),job,signature:'done',send});
 assert.equal(sends,1);
});

test('failed result is public, and later success is a distinct public result',async()=>{
 const {store,session,job}=fixture('FAILED');const sent=[];
 const send=async(_chat,card,key)=>{sent.push({card,key});return {messageId:'om_PUBLIC_SYNTHETIC_'+sent.length};};
 await publishTerminalResult({store,session,job,signature:'failed',send});
 assert.match(JSON.stringify(sent[0].card),/任务已停止/);
 assert.equal(sent[0].card.header.template,'red');
 job.status='SUCCESS';job.step='COMPLETE';job.error_code=null;
 await publishTerminalResult({store,session,job,signature:'done',send});
 assert.equal(sent.length,2);assert.notEqual(sent[0].key,sent[1].key);
});

test('unknown group send outcome is held for review without automatic resend',async()=>{
 const {store,session,job}=fixture();let calls=0;
 const send=async()=>{calls++;throw new Error('SYNTHETIC_TIMEOUT');};
 assert.equal(await publishTerminalResult({store,session,job,signature:'done',send}),false);
 assert.equal(await publishTerminalResult({store,session,job,signature:'done',send}),false);
 assert.equal(calls,1);assert.equal(store.card(session.id).publicResult.state,'SENDING');
});

test('stalled alert is public once, while final result still publishes independently',async()=>{
 const {store,session,job}=fixture();const sent=[];
 const send=async(_chat,card)=>{sent.push(card);return {messageId:'om_PUBLIC_SYNTHETIC_'+sent.length};};
 const options={store,session,kind:'JOB_STALLED',signature:'alert:job-stalled:SYNTHETIC_JOB:123',send};
 await publishPublicAlert(options);await publishPublicAlert(options);
 assert.equal(sent.length,1);assert.equal(store.publicAlertState(options.signature),'SENT');
 assert.doesNotMatch(JSON.stringify(sent[0]),/FR900|SYNTHETIC_USER/);
 await publishTerminalResult({store,session,job,signature:'done',send});
 assert.equal(sent.length,2);assert.match(JSON.stringify(sent[1]),/创建完成/);
});

test('uncertain public alert send is never automatically repeated',async()=>{
 const {store,session}=fixture();let sends=0;
  const options={store,session,kind:'CONFIRM_STALLED',signature:'alert:card-stalled:SYNTHETIC_SESSION:123',send:async()=>{sends++;throw new Error('SYNTHETIC_TIMEOUT');}};
 assert.equal(await publishPublicAlert(options),false);
 assert.equal(await publishPublicAlert(options),false);
 assert.equal(sends,1);assert.equal(store.publicAlertState(options.signature),'SENDING');
});
