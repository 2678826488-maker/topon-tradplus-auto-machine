import test from 'node:test';
import assert from 'node:assert/strict';
import { Store, protect, LocalError } from '../src/storage.mjs';
import { Live } from '../src/live.mjs';
import { normalizeGroups, copyGroups, signedRequest, Platform } from '../src/platforms.mjs';
import { Sheets, adTypeLabel, planExistingTypeBackfill, tableRows, workbookMetadata,projectFields } from '../src/lark-local.mjs';
import { Workbench } from '../src/workbench.mjs';
import { planHash } from '../src/planning.mjs';
const project={name:'FR900',package:'invalid.synthetic.fixture',store_url:'https://example.invalid/store',domain:'example.invalid'};
test('TopOn list reads every API page and reports page progress without dropping later applications',async()=>{
 const p=new Platform('topon',{publisher_key:'SYNTHETIC_KEY'}),all=Array.from({length:201},(_,i)=>({app_id:`SYNTHETIC_${i}`,app_name:i===200?'SYNTHETIC_TARGET':`SYNTHETIC_APP_${i}`}));
 const starts=[],heartbeats=[];
 p.call=async(_method,_path,body)=>{starts.push(body.start);return all.slice(body.start,body.start+body.limit);};
 const result=await p.apps({onPage:async()=>heartbeats.push('PAGE')});
 assert.deepEqual(starts,[0,100,200]);assert.equal(result.length,201);assert.equal(result.at(-1).name,'SYNTHETIC_TARGET');assert.equal(heartbeats.length,3);
});
test('source search uses the requesting owner credential and preserves full list for pagination',async()=>{
 const store=new Store(':memory:');store.credentials=async(owner,platform)=>({publisher_key:`SYNTHETIC_${owner}_${platform}`});store.credentialTag=()=> 'SYNTHETIC_TAG';
 const seen=[];
 const live=new Live({store,platform:(platform,credential,owner)=>({apps:async({onPage})=>{
  seen.push([platform,credential.publisher_key,owner]);await onPage();
  return [{id:`SYNTHETIC_${owner}`,name:'FR899',package:'invalid.synthetic.source'}];
 }})});
 let pages=0;const apps=await live.sourceApps('SYNTHETIC_OWNER_A','FR900',{heartbeat:async()=>{pages++;}});
 assert.deepEqual(seen,[['topon','SYNTHETIC_SYNTHETIC_OWNER_A_topon','SYNTHETIC_OWNER_A']]);
 assert.deepEqual(apps,[{id:'SYNTHETIC_SYNTHETIC_OWNER_A',name:'FR899'}]);assert.equal(pages,1);
});
function syntheticRange(grid,range){
 if(!range)return structuredClone(grid);
 const m=range.match(/^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/);
 assert.ok(m);
 const number=value=>[...value].reduce((n,ch)=>n*26+ch.charCodeAt(0)-64,0);
 const startCol=number(m[1])-1,endCol=number(m[3]||m[1])-1;
 const startRow=Number(m[2])-1,endRow=Number(m[4]||m[2])-1;
 return Array.from({length:endRow-startRow+1},(_,r)=>Array.from({length:endCol-startCol+1},(_,c)=>grid[startRow+r]?.[startCol+c]??''));
}
test('sheet reads retry one transient network failure but do not retry non-network errors',async()=>{
 let calls=0;
 const sheets=new Sheets({retryDelayMs:0,command:async()=>{
  calls++;
  if(calls===1)throw new LocalError('LARK_NETWORK_FAILED');
  return {data:{columns:['col1'],data:[['synthetic']]}};
 }});
 assert.deepEqual(await sheets.read('SYNTHETIC_SHEET','A1'),[['synthetic']]);
 assert.equal(calls,2);

 calls=0;
 const rejected=new Sheets({retryDelayMs:0,command:async()=>{calls++;throw new LocalError('LARK_SCOPE_REQUIRED');}});
 await assert.rejects(()=>rejected.read('SYNTHETIC_SHEET','A1'),/LARK_SCOPE_REQUIRED/);
 assert.equal(calls,1);
});
function harness({unknown=false,syncFailure=false,noWorkbench=false}={}){
  const store=new Store(':memory:');let appCreated=0,unitCreated=0,writes=0,syncs=0;
  const units=[];
  const api={apps:async()=>appCreated?[{id:'SYNTHETIC_APP',package:project.package}]:[],createApp:async()=>{appCreated++;if(unknown)throw new LocalError('WRITE_RESULT_UNKNOWN');return {appId:'SYNTHETIC_APP',units:[]};},createPlacement:async(_id,u)=>{unitCreated++;const unit={id:'SYNTHETIC_UNIT',...u};units.push(unit);return unit;},placements:async()=>units};
  const location={range:'A1:D4',column:1,rows:4,baseline:[],template:false};
  const sheets={project:async()=>project,planLocation:async()=>location,writeResult:async()=>{writes++;return 'https://example.invalid/sheet';}};
  const workbench={sync:async()=>{syncs++;if(syncFailure&&syncs===1)throw new LocalError('WORKBENCH_UNAVAILABLE');}};
  const live=new Live({store,sheets,workbench,platform:()=>api});live.api=async()=>api;
  const plan={project,platforms:['tradplus'],rules:{tradplus:[{name:'testint1',format:'interstitial'}]},extra:{tradplus:{}},workbenchAccounts:{tradplus:noWorkbench?null:'SYNTHETIC_ACCOUNT'},location,createdAt:Date.now()};
  return{store,live,plan,counts:()=>({appCreated,unitCreated,writes,syncs})};
}
test('real coordinator creates then reads back, fills sheet and syncs; blocks duplicate jobs',async()=>{
  const h=harness(),first=await h.live.execute('SYNTHETIC_OWNER',h.plan,planHash(h.plan));await h.live.writeQueue;
  assert.equal(h.store.get('SYNTHETIC_OWNER',first.id).status,'SUCCESS');assert.deepEqual(h.counts(),{appCreated:1,unitCreated:1,writes:1,syncs:1});
  await assert.rejects(()=>h.live.execute('SYNTHETIC_OWNER',h.plan,planHash(h.plan)),/DUPLICATE_JOB/);
  assert.throws(()=>h.store.get('OTHER_OWNER',first.id),/JOB_NOT_FOUND/);
});
test('an old final preview is revalidated at execution instead of expiring while idle',async()=>{
  const h=harness();h.plan.createdAt=Date.now()-24*60*60_000;
  const job=await h.live.execute('SYNTHETIC_OWNER',h.plan,planHash(h.plan));await h.live.writeQueue;
  assert.equal(h.store.get('SYNTHETIC_OWNER',job.id).status,'SUCCESS');
});
test('final confirmation stores the job and card link in one local transaction',()=>{
 const store=new Store(':memory:');
 const session={id:'0123456789abcdef',owner:'SYNTHETIC_OWNER',chat:'oc_SYNTHETIC_CHAT',messageId:'om_SYNTHETIC_MESSAGE',rev:2,stage:'confirm',processing:true,plan:{project}};
 store.saveCard(session);
 const job=store.createJob(session.owner,{project,platforms:['tradplus']},session);
 assert.equal(store.card(session.id).jobId,job.id);
 assert.equal(store.card(session.id).stage,'submitted');
 assert.equal(store.cardJobs().length,1);
 store.recover();
 assert.equal(store.get(session.owner,job.id).status,'REVIEW_REQUIRED');
 assert.equal(store.cardJobs()[0].jobId,job.id);
 const stale={...session,id:'fedcba9876543210',rev:3};
 assert.throws(()=>store.createJob('OTHER_OWNER',{project:{...project,package:'invalid.synthetic.other'},platforms:['tradplus']},stale),/CARD_CONFIRM_CHECKPOINT_INVALID/);
 assert.equal(store.list('OTHER_OWNER').length,0);
});
test('a second local Live instance cannot mark another process active job as interrupted',()=>{
 const store=new Store(':memory:');
 const job=store.createJob('SYNTHETIC_OWNER',{project,platforms:['tradplus']});
 job.status='RUNNING';store.save(job);
 new Live({store});
 assert.equal(store.get('SYNTHETIC_OWNER',job.id).status,'RUNNING');
 store.recover();
 assert.equal(store.get('SYNTHETIC_OWNER',job.id).status,'REVIEW_REQUIRED');
});
test('unknown platform write stays stopped and never falls through to delivery',async()=>{
  const h=harness({unknown:true}),j=await h.live.execute('SYNTHETIC_OWNER',h.plan,planHash(h.plan));await h.live.writeQueue;
  assert.equal(h.store.get('SYNTHETIC_OWNER',j.id).status,'REVIEW_REQUIRED');assert.deepEqual(h.counts(),{appCreated:1,unitCreated:0,writes:0,syncs:0});
  await assert.rejects(()=>h.live.retryDelivery('SYNTHETIC_OWNER',j.id),/DELIVERY_RETRY_NOT_ALLOWED/);
});
test('a queue-busy preflight with no write checkpoint resumes the same job exactly once',async()=>{
 const h=harness();
 const job=h.store.createJob('SYNTHETIC_OWNER',h.plan);job.status='FAILED';job.step='PREFLIGHT';job.error_code='REQUEST_QUEUE_BUSY';h.store.save(job);
 await h.live.resumePreflight(job.owner,job.id);await h.live.writeQueue;
 assert.equal(h.store.get(job.owner,job.id).status,'SUCCESS');
 assert.deepEqual(h.counts(),{appCreated:1,unitCreated:1,writes:1,syncs:1});
 await assert.rejects(()=>h.live.resumePreflight(job.owner,job.id),/PREFLIGHT_RESUME_NOT_ALLOWED/);

 const unsafe=h.store.createJob('SYNTHETIC_OTHER',{...h.plan,project:{...h.plan.project,package:'invalid.synthetic.other'}});
 unsafe.status='FAILED';unsafe.step='PREFLIGHT';unsafe.error_code='REQUEST_QUEUE_BUSY';unsafe.journal.tradplus_app={status:'SENDING'};h.store.save(unsafe);
 await assert.rejects(()=>h.live.resumePreflight(unsafe.owner,unsafe.id),/PREFLIGHT_RESUME_NOT_ALLOWED/);
});
test('sync retry does not repeat sheet write or platform creation',async()=>{
  const h=harness({syncFailure:true}),j=await h.live.execute('SYNTHETIC_OWNER',h.plan,planHash(h.plan));await h.live.writeQueue;
  await h.live.retryDelivery('SYNTHETIC_OWNER',j.id);await h.live.writeQueue;
  assert.equal(h.store.get('SYNTHETIC_OWNER',j.id).status,'SUCCESS');assert.deepEqual(h.counts(),{appCreated:1,unitCreated:1,writes:1,syncs:2});
});
test('default no-workbench path creates and fills sheet without calling workbench',async()=>{
  const h=harness({noWorkbench:true}),j=await h.live.execute('SYNTHETIC_OWNER',h.plan,planHash(h.plan));await h.live.writeQueue;
  assert.equal(h.store.get('SYNTHETIC_OWNER',j.id).status,'SUCCESS');
  assert.deepEqual(h.counts(),{appCreated:1,unitCreated:1,writes:1,syncs:0});
  assert.equal(h.live.view(h.store.get('SYNTHETIC_OWNER',j.id)).workbenchRequested,false);
});
test('manual TopOn plan creates a placement with platform default groups and no source reads',async()=>{
 const store=new Store(':memory:');store.credentialTag=()=> 'SYNTHETIC_TAG';
 const location={range:'SYNTHETIC_RANGE'};let apps=0,placements=0,sourceReads=0,groups=0,writes=0;
 const units=[];
 const api={apps:async()=>apps?[{id:'SYNTHETIC_APP',package:project.package,appKey:'SYNTHETIC_APP_KEY'}]:[],createApp:async()=>{apps++;return {appId:'SYNTHETIC_APP',appKey:'SYNTHETIC_APP_KEY',units:[]};},
  createPlacement:async(_app,rule)=>{placements++;const unit={id:'SYNTHETIC_UNIT',name:rule.name,format:rule.format};units.push(unit);return unit;},
  placements:async app=>{if(app!=='SYNTHETIC_APP')sourceReads++;return units;},groups:async()=>{groups++;throw new Error('GROUP_READ_NOT_EXPECTED');}};
 const sheets={project:async()=>project,planLocation:async()=>location,writeResult:async()=>{writes++;return 'https://example.invalid/sheet';}};
 const live=new Live({store,sheets,workbench:{sync:async()=>{throw new Error('WORKBENCH_NOT_EXPECTED');}},platform:()=>api});live.api=async()=>api;
 const prepared={project,platforms:['topon'],apps:{topon:[]},categories:{},workbenchAccounts:[]};
 const config={sourceId:null,toponUnits:[{name:'SYNTHETIC_MANUAL',format:'interstitial'}],extra:{topon:{category:'App',sub_category:'Tools',direction:'1',coppa:'1',ccpa:'1'}},workbenchAccounts:{topon:'none'}};
 const plan=await live.plan('SYNTHETIC_OWNER',prepared,config);
 assert.deepEqual(plan.rules.topon,[{name:'SYNTHETIC_MANUAL',format:'interstitial'}]);assert.equal(apps,0);assert.equal(placements,0);
 const job=await live.execute('SYNTHETIC_OWNER',plan,planHash(plan));await live.writeQueue;
 assert.equal(store.get('SYNTHETIC_OWNER',job.id).status,'SUCCESS');
 assert.deepEqual({apps,placements,sourceReads,groups,writes},{apps:1,placements:1,sourceReads:0,groups:0,writes:1});
});
test('only an owner with a previously synced workbench account sees that account',async()=>{
  const store=new Store(':memory:');const prior=store.createJob('SYNTHETIC_OWNER',{project,platforms:['tradplus'],workbenchAccounts:{tradplus:'SYNTHETIC_ACCOUNT'}});
  prior.status='SUCCESS';prior.synced=true;store.save(prior);
  let lookups=0;const live=new Live({store,workbench:{accounts:async()=>{lookups++;return [{id:'SYNTHETIC_ACCOUNT',platform:'tradplus'},{id:'OTHER_ACCOUNT',platform:'topon'}];}}});
  assert.deepEqual(await live.availableWorkbenchAccounts('OTHER_OWNER'),[]);assert.equal(lookups,0);
  assert.deepEqual(await live.availableWorkbenchAccounts('SYNTHETIC_OWNER'),[{id:'SYNTHETIC_ACCOUNT',platform:'tradplus'}]);assert.equal(lookups,1);
});
test('optional workbench outage does not block project preparation',async()=>{
  const store=new Store(':memory:');const prior=store.createJob('SYNTHETIC_OWNER',{project,platforms:['tradplus'],workbenchAccounts:{tradplus:'SYNTHETIC_ACCOUNT'}});
  store.credentialTag=()=> 'SYNTHETIC_TAG';
  prior.status='SUCCESS';prior.synced=true;store.save(prior);
  const api={apps:async()=>[],categories:async()=>({first_category:[],sub_category:[]})};
  const live=new Live({store,sheets:{project:async()=>project},workbench:{accounts:async()=>{throw new LocalError('WORKBENCH_UNAVAILABLE');}}});
  live.api=async()=>api;
  const prepared=await live.prepare('SYNTHETIC_OWNER',{project:'FR900',platforms:['tradplus']});
  assert.deepEqual(prepared.workbenchAccounts,[]);
});
function stoppedTradplus({scopeDenied=false,ambiguous=false,adopt=false,unknown=false}={}){
  const store=new Store(':memory:'),rules=[{name:'SYNTHETIC_FIRST',format:'interstitial'},{name:'SYNTHETIC_SECOND',format:'app_open'}];
  const plan={project,platforms:['tradplus'],rules:{tradplus:rules},extra:{tradplus:{}},location:{rows:5},workbenchAccounts:{tradplus:'SYNTHETIC_ACCOUNT'}};
  const job=store.createJob('SYNTHETIC_OWNER',plan);job.status='FAILED';job.step='TRADPLUS_CREATE_PLACEMENT';job.error_code='PLATFORM_WRITE_REJECTED';
  job.results.tradplus={appId:'SYNTHETIC_APP',units:[{id:'SYNTHETIC_FIRST_ID',...rules[0]}]};
  job.journal.tradplus_app={status:'RECEIVED',result:{appId:'SYNTHETIC_APP',units:[]}};
  job.journal.tradplus_unit_0={status:'RECEIVED',result:job.results.tradplus.units[0]};
  job.journal.tradplus_unit_1={status:'SENDING'};store.save(job);
  let remote=[{id:'SYNTHETIC_FIRST_ID',...rules[0]}],created=0,writes=0,syncs=0;
  if(adopt)remote.push({id:'SYNTHETIC_SECOND_ID',...rules[1]});
  if(ambiguous)remote.push({id:'SYNTHETIC_OTHER_ID',...rules[1]},{id:'SYNTHETIC_SECOND_ID',...rules[1]});
  const api={apps:async()=>[{id:'SYNTHETIC_APP',package:project.package}],placements:async()=>{if(scopeDenied)throw new LocalError('TRADPLUS_APP_SCOPE_DENIED');return structuredClone(remote);},createPlacement:async(_id,unit)=>{created++;if(unknown)throw new LocalError('WRITE_RESULT_UNKNOWN');const value={id:'SYNTHETIC_SECOND_ID',...unit};remote.push(value);return value;}};
  const live=new Live({store,recover:false,sheets:{writeResult:async()=>{writes++;return 'SYNTHETIC_SHEET';}},workbench:{sync:async()=>{syncs++;}}});live.api=async()=>api;
  return {store,job,live,counts:()=>({created,writes,syncs})};
}
test('partial job resumes only missing TradPlus placement, then delivers once',async()=>{
  const h=stoppedTradplus();
  assert.equal((await h.live.resumeTradplusPlacements(h.job.owner,h.job.id,{readOnly:true})).status,'SUCCESS');
  assert.deepEqual(h.counts(),{created:0,writes:0,syncs:0});
  assert.equal((await h.live.resumeTradplusPlacements(h.job.owner,h.job.id,{settleMs:0})).status,'SUCCESS');
  assert.deepEqual(h.counts(),{created:1,writes:1,syncs:1});
  assert.equal(h.store.get(h.job.owner,h.job.id).results.tradplus.units.length,2);
  await assert.rejects(()=>h.live.resumeTradplusPlacements(h.job.owner,h.job.id,{settleMs:0}),/RESUME_NOT_ALLOWED/);
});
test('partial job adopts a uniquely verified placement without another platform write',async()=>{
  const h=stoppedTradplus({adopt:true});
  assert.equal((await h.live.resumeTradplusPlacements(h.job.owner,h.job.id,{settleMs:0})).status,'SUCCESS');
  assert.deepEqual(h.counts(),{created:0,writes:1,syncs:1});
});
test('scope denial and ambiguous remote results preserve stopped job with no writes',async()=>{
  for(const options of [{scopeDenied:true},{ambiguous:true}]){
    const h=stoppedTradplus(options);
    await assert.rejects(()=>h.live.resumeTradplusPlacements(h.job.owner,h.job.id,{settleMs:0}),/TRADPLUS_APP_SCOPE_DENIED|RESUME_REMOTE_AMBIGUOUS/);
    assert.equal(h.store.get(h.job.owner,h.job.id).status,'FAILED');
    assert.deepEqual(h.counts(),{created:0,writes:0,syncs:0});
  }
});
function scopeChoiceFixture({batch=false,hideCreatedTradplus=false}={}){
 const store=new Store(':memory:');store.credentialTag=()=> 'SYNTHETIC_TAG';
 const projects=['RM900','RM901'].slice(0,batch?2:1).map(name=>({name,package:`invalid.synthetic.${name.toLowerCase()}`,store_url:''}));
 const apps={topon:[],tradplus:[]},units={topon:[],tradplus:[]},calls={apps:[],units:[],sheets:[]};
 let authorized=false;
 const apis=Object.fromEntries(['topon','tradplus'].map(platform=>[platform,{
  apps:async()=>platform==='tradplus'&&hideCreatedTradplus&&!authorized?[]:apps[platform],
  createApp:async project=>{const appId=`SYNTHETIC_${platform}_${project.name}`,appKey=platform==='topon'?`SYNTHETIC_KEY_${project.name}`:'';apps[platform].push({id:appId,package:project.package,...(appKey?{appKey}:{} )});calls.apps.push(appId);return {appId,...(appKey?{appKey}:{}),units:[]};},
  placements:async appId=>{if(platform==='tradplus'&&!authorized)throw new LocalError('TRADPLUS_APP_SCOPE_DENIED');return units[platform].filter(u=>u.appId===appId);},
  createPlacement:async(appId,rule)=>{if(platform==='tradplus'&&!authorized)throw new LocalError('TRADPLUS_APP_SCOPE_DENIED');const unit={id:`SYNTHETIC_${platform}_${calls.units.length}`,appId,name:rule.name,format:rule.format};units[platform].push(unit);calls.units.push(unit);return unit;},
 }]));
 const sheets={project:async name=>projects.find(p=>p.name===name),planLocation:async()=>({slot:0}),writeResult:async(_location,project,results)=>{calls.sheets.push({name:project.name,topon:results.topon?.units.length,tradplus:results.tradplus?.units.length,skipped:!!results.tradplus?.skipped});return 'https://example.invalid/sheet';}};
 const live=new Live({store,sheets,workbench:{sync:async()=>{throw Error('WORKBENCH_NOT_EXPECTED');}}});live.api=async(_owner,platform)=>apis[platform];
 const plan={project:projects[0],...(batch?{projects}:{}),platforms:['topon','tradplus'],rules:{topon:[{name:'SYNTHETIC_INTER',format:'interstitial'}],tradplus:[{name:'SYNTHETIC_OPEN',format:'app_open'}]},extra:{topon:{},tradplus:{}},workbenchAccounts:{topon:null,tradplus:null},credentialTags:{topon:'SYNTHETIC_TAG',tradplus:'SYNTHETIC_TAG'},location:{slot:0},createdAt:Date.now()};
 return {live,store,plan,calls,authorize:()=>{authorized=true;}};
}
test('scope choice resumes the original single-project job after authorization without recreating apps',async()=>{
 const h=scopeChoiceFixture(),started=await h.live.execute('SYNTHETIC_OWNER',h.plan,planHash(h.plan));await h.live.writeQueue;
 let job=h.store.get('SYNTHETIC_OWNER',started.id);
 assert.equal(job.status,'WAITING_USER');assert.equal(job.error_code,'TRADPLUS_APP_SCOPE_DENIED');
 assert.deepEqual(h.calls.apps,['SYNTHETIC_topon_RM900','SYNTHETIC_tradplus_RM900']);
 await h.live.decideTradplusScope('SYNTHETIC_OWNER',job.id,'retry');await h.live.writeQueue;
 assert.equal(h.store.get('SYNTHETIC_OWNER',job.id).status,'WAITING_USER');assert.equal(h.calls.sheets.length,0);
 h.authorize();await h.live.decideTradplusScope('SYNTHETIC_OWNER',job.id,'retry');await h.live.writeQueue;
 job=h.store.get('SYNTHETIC_OWNER',job.id);
 assert.equal(job.status,'SUCCESS');assert.equal(h.calls.apps.length,2);assert.equal(h.calls.units.length,2);
 assert.deepEqual(h.calls.sheets,[{name:'RM900',topon:1,tradplus:1,skipped:false}]);
 await assert.rejects(()=>h.live.decideTradplusScope('SYNTHETIC_OWNER',job.id,'retry'),/SCOPE_DECISION_NOT_ALLOWED/);
});
test('batch scope skip fills each project, preserves apps, and creates no TradPlus units',async()=>{
 const h=scopeChoiceFixture({batch:true}),started=await h.live.execute('SYNTHETIC_OWNER',h.plan,planHash(h.plan));await h.live.writeQueue;
 let job=h.store.get('SYNTHETIC_OWNER',started.id);assert.equal(job.status,'WAITING_USER');assert.equal(job.batchIndex,0);
 await h.live.decideTradplusScope('SYNTHETIC_OWNER',job.id,'skip');await h.live.writeQueue;
 job=h.store.get('SYNTHETIC_OWNER',job.id);
 assert.equal(job.status,'SUCCESS',job.error_code);assert.equal(job.skipTradplusUnits,true);assert.equal(h.calls.apps.length,4);
 assert.equal(h.calls.units.filter(u=>u.appId.includes('tradplus')).length,0);
 assert.deepEqual(h.calls.sheets,[{name:'RM900',topon:1,tradplus:0,skipped:true},{name:'RM901',topon:1,tradplus:0,skipped:true}]);
});
test('batch scope skip succeeds when the new TradPlus apps remain hidden from this Key',async()=>{
 const h=scopeChoiceFixture({batch:true,hideCreatedTradplus:true});
 const started=await h.live.execute('SYNTHETIC_OWNER',h.plan,planHash(h.plan));await h.live.writeQueue;
 let job=h.store.get('SYNTHETIC_OWNER',started.id);
 assert.equal(job.status,'WAITING_USER');assert.equal(job.error_code,'TRADPLUS_APP_SCOPE_DENIED');
 await h.live.decideTradplusScope('SYNTHETIC_OWNER',job.id,'skip');await h.live.writeQueue;
 job=h.store.get('SYNTHETIC_OWNER',job.id);
 assert.equal(job.status,'SUCCESS',job.error_code);assert.equal(job.step,'COMPLETE');
 assert.equal(h.calls.apps.length,4);assert.equal(h.calls.units.filter(u=>u.appId.includes('tradplus')).length,0);
 assert.deepEqual(h.calls.sheets,[{name:'RM900',topon:1,tradplus:0,skipped:true},{name:'RM901',topon:1,tradplus:0,skipped:true}]);
});
test('failed skip callback resumes only its saved batch and creates the second TradPlus app without units',async()=>{
 const h=scopeChoiceFixture({batch:true,hideCreatedTradplus:true});
 h.plan.projects[1].name='RL06B';
 h.plan.projects[1].package='invalid.synthetic.rl06b';
 const started=await h.live.execute('SYNTHETIC_OWNER',h.plan,planHash(h.plan));await h.live.writeQueue;
 const failed=h.store.get('SYNTHETIC_OWNER',started.id);
 assert.equal(failed.status,'WAITING_USER');
 failed.status='FAILED';failed.error_code='APP_READBACK_FAILED';h.store.save(failed);
 h.store.saveCard({id:'0123456789abcdef',owner:'SYNTHETIC_OWNER',chat:'oc_SYNTHETIC_CHAT',jobId:started.id,stage:'submitted',lastAction:'scope_skip',rev:1});
 await h.live.recoverFailedSkip('SYNTHETIC_OWNER',started.id,'0123456789abcdef','oc_SYNTHETIC_CHAT');
 await h.live.writeQueue;
 const job=h.store.get('SYNTHETIC_OWNER',started.id);
 assert.equal(job.status,'SUCCESS',job.error_code);
 assert.equal(job.results.RL06B.tradplus.skipped,true);
 assert.equal(job.results.RL06B.tradplus.units.length,0);
 assert.deepEqual(h.calls.apps,['SYNTHETIC_topon_RM900','SYNTHETIC_tradplus_RM900','SYNTHETIC_topon_RL06B','SYNTHETIC_tradplus_RL06B']);
 assert.equal(h.calls.units.length,2);
 assert.deepEqual(h.calls.sheets.map(x=>[x.name,x.topon,x.tradplus]),[['RM900',1,0],['RL06B',1,0]]);
 await assert.rejects(()=>h.live.recoverFailedSkip('SYNTHETIC_OWNER',started.id,'0123456789abcdef','oc_SYNTHETIC_CHAT'),/SKIP_RECOVERY_CHECKPOINT_CHANGED/);
});
test('batch scope retry resumes the current project then creates only untouched later projects',async()=>{
 const h=scopeChoiceFixture({batch:true}),started=await h.live.execute('SYNTHETIC_OWNER',h.plan,planHash(h.plan));await h.live.writeQueue;
 h.authorize();await h.live.decideTradplusScope('SYNTHETIC_OWNER',started.id,'retry');await h.live.writeQueue;
 const job=h.store.get('SYNTHETIC_OWNER',started.id);
 assert.equal(job.status,'SUCCESS',job.error_code);assert.equal(h.calls.apps.length,4);
 assert.equal(h.calls.units.length,4);
 assert.deepEqual(h.calls.sheets.map(r=>[r.name,r.tradplus]),[['RM900',1],['RM901',1]]);
});
test('uncertain resumed write stops for review and never reaches delivery',async()=>{
  const h=stoppedTradplus({unknown:true});
  const result=await h.live.resumeTradplusPlacements(h.job.owner,h.job.id,{settleMs:0});
  assert.equal(result.status,'REVIEW_REQUIRED');
  assert.deepEqual(h.counts(),{created:1,writes:0,syncs:0});
});
test('sheet writeback pairs verified types, names and IDs, preserves adjust, and is idempotent',async()=>{
  const grid=Array.from({length:7},()=>Array(5).fill(''));grid[2][1]='SYNTHETIC_ADJUST';
  let writes=0;
  const sheets=new Sheets({command:async(args,body)=>{
    if(args[1]==='+cells-set'){
      writes++;
      for(const item of body){const m=item.range.match(/^([A-Z]+)(\d+)$/);const col=m[1].charCodeAt(0)-65;grid[Number(m[2])-1][col]=item.cells[0][0].value;}
    }
    return {ok:true};
  }});
  sheets.read=async()=>structuredClone(grid);
  const location={column:1,rows:7,toponCount:2,tpCount:2,baseline:structuredClone(grid),template:true};
  const results={topon:{appId:'SYNTHETIC_TOP_APP',appKey:'SYNTHETIC_TOP_KEY',units:[{id:'SYNTHETIC_TOP_UNIT',name:'SYNTHETIC_TOP_NAME',format:'app_open'}]},tradplus:{appId:'SYNTHETIC_TP_APP',units:[{id:'SYNTHETIC_TP_ONE',name:'SYNTHETIC_TP_FIRST',format:'interstitial'},{id:'SYNTHETIC_TP_TWO',name:'SYNTHETIC_TP_SECOND',format:'app_open'}]}};
  await sheets.writeResult(location,project,results);
  assert.equal(grid[2][1],'SYNTHETIC_ADJUST');
  assert.deepEqual(grid.slice(3).map(row=>row.slice(1)),[['SYNTHETIC_TOP_APP','splash','SYNTHETIC_TOP_NAME','SYNTHETIC_TOP_UNIT'],['SYNTHETIC_TOP_KEY','','',''],['SYNTHETIC_TP_APP','插屏','SYNTHETIC_TP_FIRST','SYNTHETIC_TP_ONE'],['','开屏','SYNTHETIC_TP_SECOND','SYNTHETIC_TP_TWO']]);
  await sheets.writeResult(location,project,results);assert.equal(writes,1);
  await assert.rejects(()=>sheets.writeResult({...location,baseline:location.baseline.map(row=>row.slice(0,4))},project,results),/SHEET_LAYOUT_CHANGED/);
});
test('scope skip writes TradPlus app ID and clears only its reserved unit cells',async()=>{
 const grid=Array.from({length:7},()=>Array(5).fill(''));
 grid[2][1]='SYNTHETIC_ADJUST';grid[5][2]='SYNTHETIC_TEMPLATE_TYPE';grid[5][3]='SYNTHETIC_TEMPLATE_NAME';
 let calls=0;
 const sheets=new Sheets({command:async(args,body)=>{
  if(args[1]==='+cells-set'){calls++;for(const item of body){const m=item.range.match(/^([A-Z]+)(\d+)$/);grid[Number(m[2])-1][m[1].charCodeAt(0)-65]=item.cells[0][0].value;}}
  return {ok:true};
 }});
 sheets.read=async()=>structuredClone(grid);
 const location={column:1,rows:7,toponCount:2,tpCount:2,baseline:structuredClone(grid),template:true};
 const result={topon:{appId:'SYNTHETIC_TOP_APP',appKey:'SYNTHETIC_TOP_KEY',units:[{id:'SYNTHETIC_TOP_UNIT',name:'SYNTHETIC_TOP_NAME',format:'interstitial'}]},tradplus:{appId:'SYNTHETIC_TP_APP',units:[],skipped:true}};
 await sheets.writeResult(location,project,result);
 assert.deepEqual(grid.slice(5).map(row=>row.slice(1)),[['SYNTHETIC_TP_APP','','',''],['','','','']]);
 assert.equal(grid[2][1],'SYNTHETIC_ADJUST');
 await sheets.writeResult(location,project,result);assert.equal(calls,1);
});
test('new sheet placement appends vertical blocks with two empty rows between projects',async()=>{
  const grid=Array.from({length:27},()=>Array(5).fill(''));
  grid[0][0]='项目名称';grid[8][0]='SYNTHETIC_LAST_CELL';
  grid[11][0]='项目名称';grid[24][0]='SYNTHETIC_LAST_CELL';
  const sheets=new Sheets();sheets.metadata=async()=>[{sheet_id:'xtnsG6',column_count:26}];sheets.read=async()=>structuredClone(grid);
  const location=await sheets.planLocation(2,4);
  assert.equal(location.range,'A28:E36');assert.equal(location.startRow,28);assert.equal(location.column,1);
  assert.equal(location.baseline[0].length,5);
  assert.equal(grid[25].every(value=>value===''),true);
  assert.equal(grid[26].every(value=>value===''),true);
  assert.equal(adTypeLabel('topon','app_open'),'splash');
  assert.equal(adTypeLabel('tradplus','app_open'),'开屏');
  assert.throws(()=>adTypeLabel('topon','synthetic_unknown'),/AD_TYPE_UNSUPPORTED/);
});
test('vertical writeback leaves earlier blocks and both spacer rows untouched',async()=>{
 const grid=Array.from({length:25},()=>Array(5).fill(''));
 grid[0][0]='项目名称';grid[8][4]='SYNTHETIC_OLDER_RESULT';
 const previous=structuredClone(grid.slice(0,11));
 const sheets=new Sheets({command:async(args,writes)=>{
  if(args[1]==='+cells-set')for(const item of writes){
   const match=item.range.match(/^([A-E])(\d+)$/);assert.ok(match);
   grid[Number(match[2])-1][match[1].charCodeAt(0)-65]=item.cells[0][0].value;
  }
  return {ok:true};
 }});
 sheets.metadata=async()=>[{sheet_id:'xtnsG6',column_count:26,row_count:100}];
 sheets.read=async()=>structuredClone(grid);
 const location=await sheets.planLocation(1,1);
 assert.equal(location.range,'A12:E17');
 const results={topon:{appId:'SYNTHETIC_TOP_APP',appKey:'SYNTHETIC_TOP_KEY',units:[{id:'SYNTHETIC_TOP_UNIT',name:'SYNTHETIC_TOP_NAME',format:'interstitial'}]},tradplus:{appId:'SYNTHETIC_TP_APP',units:[{id:'SYNTHETIC_TP_UNIT',name:'SYNTHETIC_TP_NAME',format:'app_open'}]}};
 await sheets.writeResult(location,{...project,name:'FR901'},results);
 assert.deepEqual(grid.slice(0,11),previous);
 assert.equal(grid[11][1],'FR901');
 assert.equal(grid[14][1],'SYNTHETIC_TOP_APP');
 assert.equal(grid[15][1],'SYNTHETIC_TOP_KEY');
 assert.equal(grid[16][1],'SYNTHETIC_TP_APP');
});
test('project lookup uses the longest matching material worksheet prefix',async()=>{
 const families=['RM','FR','PT-RL','R3','RMI','VD','RQ'];
 const codes=['RM900','FR900','PT-RL900','R3900','RMI900','VD900','RQ900'];
 const sheets=new Sheets();
 sheets.metadata=async()=>families.map((prefix,index)=>({sheet_id:'SYNTHETIC_SHEET_'+index,title:prefix+'物料信息'}));
 const opened=[];
 sheets.read=async(sheetId,range)=>{
  if(/^A1:[A-Z]+1$/.test(range))opened.push(sheetId);
  const prefix=families[Number(sheetId.split('_').at(-1))];
  const code=codes[families.indexOf(prefix)];
  return syntheticRange([
   ['',code+'（合成备注）'],
   ['正式包名','invalid.synthetic.fixture'],
   ['商店url','https://play.google.com/store/apps/details?id=invalid.synthetic.fixture'],
   ['域名','synthetic.invalid'],
  ],range);
 };
 for(let index=0;index<codes.length;index++){
  const result=await sheets.project(codes[index]);
  assert.equal(result.name,codes[index]);
  assert.equal(opened.at(-1),'SYNTHETIC_SHEET_'+index);
 }
 assert.equal(opened.length,codes.length);
});
test('project lookup finds RL codes under a PT-RL tab and falls back to other tab names',async()=>{
  const sheets=new Sheets();
  sheets.metadata=async()=>[
    {sheet_id:'SYNTHETIC_PT_RL',title:'PT-RL物料信息',column_count:3,row_count:3},
    {sheet_id:'SYNTHETIC_OTHER',title:'合成资料',column_count:3,row_count:3},
  ];
  const grids={SYNTHETIC_PT_RL:[['字段','RL900'],['正式包名','invalid.synthetic.rl900'],['商店url','']],SYNTHETIC_OTHER:[['字段','X900'],['正式包名','invalid.synthetic.x900'],['商店url','']]};
  const opened=[];
  sheets.read=async(id,range)=>{if(/^A1:[A-Z]+1$/.test(range))opened.push(id);return syntheticRange(grids[id],range);};
  assert.equal((await sheets.project('RL900')).package,'invalid.synthetic.rl900');
  assert.deepEqual(opened,['SYNTHETIC_PT_RL']);
  assert.equal((await sheets.project('X900')).package,'invalid.synthetic.x900');
  assert.ok(opened.includes('SYNTHETIC_OTHER'));
});
test('unlisted source projects need only a formal package and keep store fields blank',async()=>{
 const sheets=new Sheets();
 sheets.metadata=async()=>[{sheet_id:'SYNTHETIC_RM',title:'RM物料信息'}];
 sheets.read=async(_sheetId,range)=>syntheticRange([
  ['字段','RM900','RM900B'],
  ['正式包名','invalid.synthetic.rm900','invalid.synthetic.rm900b'],
  ['商店url','',''],['域名','',''],
 ],range);
 for(const code of ['RM900','RM900B']){
  const found=await sheets.project(code);
  assert.equal(found.name,code);
  assert.equal(found.store_url,'');assert.equal(found.domain,'');
 }
});
test('project lookup requests only safe ranges and never reads an unknown key row',async()=>{
 const sheets=new Sheets(),grid=[['字段','RM900'],['正式包名','invalid.synthetic.rm900'],['平台密钥','SYNTHETIC_SECRET_VALUE'],['商店url',''],['域名','']];
 sheets.metadata=async()=>[{sheet_id:'SYNTHETIC_RM',title:'RM物料信息',column_count:5,row_count:grid.length}];
 const ranges=[];
 sheets.read=async(_id,range)=>{ranges.push(range);return syntheticRange(grid,range);};
 assert.equal((await sheets.project('RM900')).package,'invalid.synthetic.rm900');
 assert.deepEqual(ranges,['A1:E1','A1:A5','B2','B4','B5']);
});
test('unlisted TopOn apps omit store fields and published TradPlus apps require source details before confirmation',async()=>{
 let posted;
 const topon=new Platform('topon',{publisher_key:'SYNTHETIC_KEY'},{fetcher:async(_url,request)=>{
  posted=JSON.parse(request.body);
  return {ok:true,status:200,text:async()=>JSON.stringify({items:[{uuid:'SYNTHETIC_APP'}]})};
 }});
 const unlisted={name:'RM900',package:'invalid.synthetic.rm900',store_url:'',domain:''};
 await topon.createApp(unlisted,{category:'App',sub_category:'Tools',direction:'1',coppa:'1',ccpa:'1'});
 assert.equal(posted.items[0].store_on_sale,1);
 assert.equal(Object.hasOwn(posted.items[0],'store_url'),false);
 assert.equal(Object.hasOwn(posted.items[0],'store_type'),false);
 const store=new Store(':memory:');store.credentialTag=()=> 'SYNTHETIC_TAG';
 const live=new Live({store,sheets:{planLocation:async()=>({range:'A1:E4'})}});
 const prepared={project:unlisted,platforms:['tradplus'],apps:{tradplus:[]},categories:{tradplus:{sub_category:[{id:2}]}},workbenchAccounts:[]};
 const config={tradplusUnits:[{name:'SYNTHETIC_INTER',format:'interstitial'}],extra:{tradplus:{category_id:'2',direction:'1',is_release:'2',skip_time:'3',countdown_time:'5',is_skip:'1'}},workbenchAccounts:{tradplus:'none'}};
 await assert.rejects(()=>live.plan('SYNTHETIC_OWNER',prepared,config),/PUBLISHED_STORE_DETAILS_REQUIRED/);
 config.extra.tradplus.is_release='1';
 assert.equal((await live.plan('SYNTHETIC_OWNER',prepared,config)).project.name,'RM900');
});
test('complete unlisted form values produce both platforms minimum app and placement payloads',async()=>{
 const requests=[];
 const fetcher=async(url,request)=>{
  const path=new URL(url).pathname,body=JSON.parse(request.body);requests.push({path,body});
  const result=path==='/v3/apps'?{items:[{uuid:'SYNTHETIC_TOPON_APP'}]}:
   path==='/v1/deal_placement'?{data:[{placement_id:'SYNTHETIC_TOPON_UNIT'}]}:
   path==='/api/app/store'?{code:200,status:0,data:{list:[{app_uuid:'SYNTHETIC_TP_APP',error_message:''}]}}:
   {code:200,status:0,data:{list:[{adseat_uuid:'SYNTHETIC_TP_UNIT',error_message:''}]}};
  return new Response(JSON.stringify(result),{status:200});
 };
 const input={name:'FR900',package:'invalid.synthetic.fixture',store_url:'',domain:''};
 const top=new Platform('topon',{publisher_key:'SYNTHETIC_KEY'},{scope:'MINIMUM_TOPON',fetcher});
 const tp=new Platform('tradplus',{bear:'SYNTHETIC_BEAR',secret:'SYNTHETIC_SECRET'},{scope:'MINIMUM_TRADPLUS',fetcher});
 const topApp=await top.createApp(input,{category:'App',sub_category:'Tools',direction:'1',coppa:'1',ccpa:'1'});
 await top.createPlacement(topApp.appId,{name:'SYNTHETIC_INTER',format:'interstitial'},{});
 const tpExtra={category_id:'2',direction:'1',is_release:'1',skip_time:'3',countdown_time:'5',is_skip:'1'};
 const tpApp=await tp.createApp(input,tpExtra);
 await tp.createPlacement(tpApp.appId,{name:'SYNTHETIC_OPEN',format:'app_open'},tpExtra);
 const [topCreate,topUnit,tpCreate,tpUnit]=requests.map(r=>r.body);
 assert.deepEqual(Object.keys(topCreate.items[0]).sort(),['category','ccpa','coppa','name','package_name','platform','screen_orientation','store_on_sale','sub_category'].sort());
 assert.equal(topCreate.items[0].store_on_sale,1);assert.equal(topUnit.placements[0].adformat,'interstitial');
 assert.equal(tpCreate.app_list[0].is_release,1);assert.equal(tpCreate.app_list[0].category_id,2);
 assert.equal(Object.hasOwn(tpCreate.app_list[0],'app_url'),false);
 assert.deepEqual([tpUnit.adseat_list[0].ad_type,tpUnit.adseat_list[0].skip_time,tpUnit.adseat_list[0].countdown_time,tpUnit.adseat_list[0].is_skip],[3,3,5,1]);
});
test('one confirmed batch applies shared TopOn and TradPlus unit rules to each project and writes each result separately',async()=>{
 const store=new Store(':memory:');store.credentialTag=()=> 'SYNTHETIC_TAG';
 const createdApps=[],createdUnits=[],written=[];
 const projects=new Map(['RM900','RM901'].map(code=>[code,{name:code,package:`invalid.synthetic.${code.toLowerCase()}`,store_url:`https://play.google.com/store/apps/details?id=invalid.synthetic.${code.toLowerCase()}`,domain:'synthetic.invalid'}]));
 const sheets={
  project:async code=>structuredClone(projects.get(code)),
  planLocation:async()=>({index:written.length}),
  writeResult:async(_location,project,results)=>{written.push({project:project.name,platforms:Object.keys(results)});return 'https://example.invalid/sheet';},
 };
 const apis=Object.fromEntries(['topon','tradplus'].map(platform=>[platform,{
  apps:async()=>createdApps.filter(a=>a.platform===platform),
  categories:async()=>({first_category:[{id:1,name_cn:'合成一级'}],sub_category:[{id:2,pid:1,name_cn:'合成二级'}]}),
  createApp:async project=>{const id=`SYNTHETIC_${platform}_${project.name}`,appKey=platform==='topon'?`SYNTHETIC_KEY_${project.name}`:'';createdApps.push({id,package:project.package,platform,...(appKey?{appKey}:{} )});return {appId:id,...(appKey?{appKey}:{}),units:[]};},
  createPlacement:async(appId,rule)=>{const unit={id:`SYNTHETIC_UNIT_${createdUnits.length}`,name:rule.name,format:rule.format,appId};createdUnits.push(unit);return unit;},
  placements:async appId=>createdUnits.filter(u=>u.appId===appId),
 }]));
 const live=new Live({store,sheets,workbench:{sync:async()=>{throw new Error('WORKBENCH_NOT_EXPECTED');}}});
 live.api=async(_owner,platform)=>apis[platform];
 const prepared=await live.prepare('SYNTHETIC_OWNER',{project:'RM900、901',platforms:['topon','tradplus']});
 assert.deepEqual(prepared.projects.map(p=>p.name),['RM900','RM901']);
 assert.equal(createdApps.length,0);assert.equal(createdUnits.length,0);assert.equal(written.length,0);
 const config={sourceId:null,toponUnits:[{name:'SYNTHETIC_INTER',format:'interstitial'},{name:'SYNTHETIC_TEST_INTER',format:'interstitial'}],tradplusUnits:[{name:'SYNTHETIC_OPEN',format:'app_open'}],extra:{topon:{category:'App',sub_category:'Tools',direction:'1',coppa:'1',ccpa:'1'},tradplus:{category_id:'2',direction:'1',is_release:'1',skip_time:'3',countdown_time:'5',is_skip:'1'}},workbenchAccounts:{topon:'none',tradplus:'none'}};
 const plan=await live.plan('SYNTHETIC_OWNER',prepared,config);
 assert.equal(createdApps.length,0);assert.equal(createdUnits.length,0);assert.equal(written.length,0);
 const queued=await live.execute('SYNTHETIC_OWNER',plan,planHash(plan));await live.writeQueue;
 const job=store.get('SYNTHETIC_OWNER',queued.id);
 assert.equal(job.status,'SUCCESS');
 assert.equal(createdApps.length,4);
 assert.equal(createdUnits.length,6);
 assert.deepEqual(written.map(w=>w.project),['RM900','RM901']);
 assert.deepEqual(Object.keys(live.view(job).results),['RM900 · topon','RM900 · tradplus','RM901 · topon','RM901 · tradplus']);
 await assert.rejects(()=>live.execute('SYNTHETIC_OWNER',plan,planHash(plan)),/DUPLICATE_JOB/);
 assert.equal(createdApps.length,4);
});
test('batch delivery retry can continue remaining projects without recreating completed resources',async()=>{
 const store=new Store(':memory:');store.credentialTag=()=> 'SYNTHETIC_TAG';
 const projects=['RM900','RM901'].map(name=>({name,package:`invalid.synthetic.${name.toLowerCase()}`,store_url:'',domain:''}));
 const apps=[],units=[],writes=[];let deliveryAttempts=0;
 const sheets={
  project:async name=>structuredClone(projects.find(p=>p.name===name)),
  planLocation:async()=>({slot:writes.length}),
  writeResult:async(_location,project)=>{
   deliveryAttempts++;
   if(deliveryAttempts===1)throw new LocalError('SHEET_WRITEBACK_FAILED');
   writes.push(project.name);return 'https://example.invalid/sheet';
  },
 };
 const api={
  apps:async()=>apps,
  createApp:async project=>{const appId=`SYNTHETIC_${project.name}`;apps.push({id:appId,package:project.package});return {appId,units:[]};},
  createPlacement:async(appId,rule)=>{const unit={id:`SYNTHETIC_UNIT_${appId}`,appId,name:rule.name,format:rule.format};units.push(unit);return unit;},
  placements:async appId=>units.filter(unit=>unit.appId===appId),
 };
 const live=new Live({store,sheets,workbench:{sync:async()=>{throw Error('WORKBENCH_NOT_EXPECTED');}}});live.api=async()=>api;
 const plan={project:projects[0],projects,platforms:['tradplus'],rules:{tradplus:[{name:'SYNTHETIC_INTER',format:'interstitial'}]},extra:{tradplus:{}},workbenchAccounts:{tradplus:null},credentialTags:{tradplus:'SYNTHETIC_TAG'},location:{slot:0},createdAt:Date.now()};
 const started=await live.execute('SYNTHETIC_OWNER',plan,planHash(plan));await live.writeQueue;
 let job=store.get('SYNTHETIC_OWNER',started.id);
 assert.equal(job.status,'FAILED');assert.equal(job.step,'SHEET_WRITEBACK');
 assert.equal(apps.length,1);assert.equal(units.length,1);assert.deepEqual(writes,[]);
 await live.retryDelivery('SYNTHETIC_OWNER',started.id);await live.writeQueue;
 job=store.get('SYNTHETIC_OWNER',started.id);
 assert.equal(job.step,'BATCH_PAUSED');assert.equal(job.batchIndex,1);
 assert.equal(apps.length,1);assert.deepEqual(writes,['RM900']);
 await live.retryDelivery('SYNTHETIC_OWNER',started.id);await live.writeQueue;
 job=store.get('SYNTHETIC_OWNER',started.id);
 assert.equal(job.status,'SUCCESS');assert.equal(apps.length,2);assert.equal(units.length,2);
 assert.deepEqual(writes,['RM900','RM901']);
 await assert.rejects(()=>live.retryDelivery('SYNTHETIC_OWNER',started.id),/DELIVERY_RETRY_NOT_ALLOWED/);
});
test('existing type backfill touches only blank type cells after exact row matching',()=>{
  const grid=Array.from({length:9},()=>Array(5).fill(''));
  grid[0]=['项目名称','RM21','','',''];
  grid[2]=['adjust识别号','','广告单元类型','广告单元名称','广告id'];
  const results={
    topon:{appId:'SYNTHETIC_TOP_APP',units:[{id:'SYNTHETIC_T1',name:'SYNTHETIC_N1',format:'interstitial'},{id:'SYNTHETIC_T2',name:'SYNTHETIC_N2',format:'app_open'}]},
    tradplus:{appId:'SYNTHETIC_TP_APP',units:[0,1,2,3].map((i)=>({id:`SYNTHETIC_P${i}`,name:`SYNTHETIC_PN${i}`,format:i<2?'interstitial':'app_open'}))},
  };
  let row=3;
  for(const platform of ['topon','tradplus'])results[platform].units.forEach((unit,index)=>{
    grid[row]=[index===0?`${platform}应用Id`:'',index===0?results[platform].appId:'','',unit.name,unit.id];row++;
  });
  const writes=planExistingTypeBackfill(grid,'RM21',results);
  assert.deepEqual(writes.map(w=>w.range),['C4','C5','C6','C7','C8','C9']);
  assert.deepEqual(writes.map(w=>w.cells[0][0].value),['interstitial','splash','插屏','插屏','开屏','开屏']);
  for(const write of writes)grid[Number(write.range.slice(1))-1][2]=write.cells[0][0].value;
  assert.deepEqual(planExistingTypeBackfill(grid,'RM21',results),[]);
  grid[4][2]='SYNTHETIC_CONFLICT';
  assert.throws(()=>planExistingTypeBackfill(grid,'RM21',results),/BACKFILL_TYPE_CONFLICT/);
  grid[4][2]='splash';grid[4][4]='SYNTHETIC_WRONG_ID';
  assert.throws(()=>planExistingTypeBackfill(grid,'RM21',results),/BACKFILL_ROW_MISMATCH/);
});
test('workbench synchronization can resume after partial bind without duplicating existing items',async()=>{
  const data={accounts:[{id:'SYNTHETIC_ACCOUNT',platform:'tradplus',archived:false}],projects:[],apps:[],units:[]};
  const calls=[];const workbench=new Workbench();
  workbench.state=async()=>structuredClone(data);
  workbench.post=async(path,body)=>{
    calls.push(path);
    if(path==='/api/accounts/apps')return {apps:[{app_id:'SYNTHETIC_APP'}]};
    let created;
    if(path==='/api/projects'){created={id:'SYNTHETIC_PROJECT',package:body.package,archived:false};data.projects.push(created);}
    if(path==='/api/apps/bind'){created={id:'SYNTHETIC_APP_BIND',account_id:body.account_id,project_id:body.project_id,app_id:body.app_id,archived:false};data.apps.push(created);}
    if(path==='/api/units/bind'){created={id:'SYNTHETIC_UNIT_BIND',account_id:'SYNTHETIC_ACCOUNT',app_id:body.app_id,pid:body.pid,format:body.format,archived:false};data.units.push(created);}
    return created;
  };
  const job={plan:{project,platforms:['tradplus'],workbenchAccounts:{tradplus:'SYNTHETIC_ACCOUNT'}},results:{tradplus:{appId:'SYNTHETIC_APP',units:[{id:'SYNTHETIC_UNIT',name:'SYNTHETIC_NAME',format:'interstitial'}]}}};
  await workbench.sync(job);await workbench.sync(job);
  assert.deepEqual(calls.filter(path=>path!=='/api/accounts/apps'),['/api/projects','/api/apps/bind','/api/units/bind']);
});
test('TopOn group DTO strips sources and preserves official rule content',()=>{
  const rows=[{segment_id:0,segment_name:'Default Segment',priority:2,rules:[],parallel_request_number:2,auto_load:0,hour_cap:-1,day_cap:-1,pacing:-1,network_key:'SYNTHETIC_SECRET'},
    {segment_id:9,segment_name:'SYNTHETIC_SEGMENT',priority:1,rules:[{type:9,rule:7,content:'SYNTHETIC_VERSION',secret:'SYNTHETIC_SECRET'}],parallel_request_number:2,auto_load:0,hour_cap:10,day_cap:20,pacing:3}];
  const dto=normalizeGroups(rows);assert.equal(dto[0].rules[0].content,'SYNTHETIC_VERSION');assert.doesNotMatch(JSON.stringify(dto),/SYNTHETIC_SECRET|segment_id|network_key/);
  assert.throws(()=>normalizeGroups(rows.map(r=>({...r,rules:[{type:999,rule:0,content:[]}]}))),/GROUP_RULE_UNSUPPORTED/);
});
test('current documented TopOn rules copy unchanged while context-bound rules fail before creation',()=>{
  const defaults={segment_id:0,segment_name:'SYNTHETIC_DEFAULT',priority:2,rules:[],parallel_request_number:2,auto_load:0,hour_cap:-1,day_cap:-1,pacing:-1};
  const current={...defaults,segment_id:9,segment_name:'SYNTHETIC_CURRENT',priority:1,rules:[
    {type:23,rule:11,content:['synthetic_channel']},
    {type:25,rule:9,content:'1'},
  ]};
  const parsed=normalizeGroups([current,defaults]);
  assert.deepEqual(parsed[0].rules,current.rules);
  assert.throws(()=>normalizeGroups([{...current,rules:[{type:43,rule:0,content:['synthetic_reference']}]},defaults]),/GROUP_RULE_CONTEXT_DEPENDENT/);
  assert.throws(()=>normalizeGroups([{...current,rules:[{type:23,rule:7,content:'synthetic_channel'}]},defaults]),/GROUP_RULE_UNSUPPORTED/);
});
test('official signature excludes query string; no implicit network write retry',async()=>{
  const a=signedRequest('topon',{publisher_key:'SYNTHETIC_KEY'},'GET','/v1/apps?a=1',undefined,'123','synthetic');const b=signedRequest('topon',{publisher_key:'SYNTHETIC_KEY'},'GET','/v1/apps?a=2',undefined,'123','synthetic');assert.equal(a.headers['X-Up-Signature'],b.headers['X-Up-Signature']);
  let calls=0;const p=new Platform('topon',{publisher_key:'SYNTHETIC_KEY'},{fetcher:async()=>{calls++;throw new Error('SYNTHETIC_NETWORK');},scope:'SYNTHETIC'});
  await assert.rejects(()=>p.call('POST','/v3/apps',{},true),/WRITE_RESULT_UNKNOWN/);assert.equal(calls,1);
});
test('TradPlus scoped seat read accepts complete response without pagination fields',async()=>{
  const value={code:200,status:0,data:{adseat_list:[]}};
  const p=new Platform('tradplus',{bear:'SYNTHETIC_BEAR',secret:'SYNTHETIC_SECRET'},{scope:'SYNTHETIC_SCOPED_SEATS',fetcher:async()=>new Response(JSON.stringify(value),{status:200})});
  assert.deepEqual(await p.placements('SYNTHETIC_APP'),[]);
  value.data.total=1;
  await assert.rejects(()=>p.placements('SYNTHETIC_APP'),/PLACEMENTS_PAGINATION_INVALID/);
});
test('TopOn source apps use app_name and reject missing names before a card is built',async()=>{
 const response={data:[{app_id:'SYNTHETIC_APP',app_key:'SYNTHETIC_APP_KEY',app_name:'FR899',package_name:'invalid.synthetic.source'}]};
 const api=new Platform('topon',{publisher_key:'SYNTHETIC_KEY'},{scope:'SYNTHETIC_NAMES',fetcher:async()=>new Response(JSON.stringify(response),{status:200})});
 assert.deepEqual((await api.apps()).map(({id,name,appKey})=>({id,name,appKey})),[{id:'SYNTHETIC_APP',name:'FR899',appKey:'SYNTHETIC_APP_KEY'}]);
 response.data[0].app_name=undefined;
 await assert.rejects(()=>api.apps(),/APPS_RESPONSE_INVALID/);
});
test('TopOn plan accepts one chosen placement without requiring named defaults',async()=>{
 const store=new Store(':memory:');store.credentialTag=()=> 'SYNTHETIC_TAG';
 const api={placements:async()=>[{id:'SYNTHETIC_PLACEMENT',name:'SYNTHETIC_ONLY',format:'interstitial',raw:{type:1}}],groups:async()=>({groups:[{name:'SYNTHETIC_DEFAULT',isDefault:true,priority:0,rules:[],attributes:{}}]})};
 const live=new Live({store,sheets:{planLocation:async()=>({range:'SYNTHETIC_RANGE'})},workbench:{},platform:()=>api});live.api=async()=>api;
 const prepared={project,platforms:['topon'],apps:{topon:[{id:'SYNTHETIC_SOURCE',name:'FR899'}]},workbenchAccounts:[{id:'SYNTHETIC_ACCOUNT',platform:'topon'}],categories:{}};
 const config={sourceId:'SYNTHETIC_SOURCE',placementIds:['SYNTHETIC_PLACEMENT'],workbenchAccounts:{topon:'SYNTHETIC_ACCOUNT'},extra:{topon:{category:'App',sub_category:'Tools',direction:'1',coppa:'1',ccpa:'1'}}};
 const plan=await live.plan('SYNTHETIC_OWNER',prepared,config);
 assert.deepEqual(plan.rules.topon.map(u=>u.name),['SYNTHETIC_ONLY']);
});
test('TopOn manual rules accept rewarded units used by the four and eight system presets',async()=>{
 const store=new Store(':memory:');store.credentialTag=()=> 'SYNTHETIC_TAG';
 const live=new Live({store,sheets:{planLocation:async()=>({range:'A1:E8'})}});
 const prepared={project:{name:'VD900',package:'invalid.synthetic.vd900'},platforms:['topon'],apps:{topon:[]},categories:{},workbenchAccounts:[]};
 const config={
  toponUnits:[{name:'TEST_Reward',format:'rewarded'},{name:'Reward',format:'rewarded'}],
  extra:{topon:{category:'App',sub_category:'Tools',direction:'1',coppa:'1',ccpa:'1'}},
  workbenchAccounts:{topon:'none'},
 };
 const plan=await live.plan('SYNTHETIC_OWNER',prepared,config);
 assert.deepEqual(plan.rules.topon.map(unit=>unit.format),['rewarded','rewarded']);
});
test('typed sheet parser fails closed on truncation and malformed payload',()=>{
  assert.deepEqual(tableRows({data:{sheets:[{columns:['x'],data:[['SYNTHETIC']]}]}}),[['SYNTHETIC']]);
  assert.throws(()=>tableRows({data:{sheets:[{truncated:true,columns:['x'],data:[]}]}}),/SHEET_TRUNCATED/);
});
test('metadata accepts documented sheet_name and rejects duplicate sheet identity',()=>{
 const v={ok:true,data:{sheets:[{sheet_id:'SYNTHETIC_SHEET',sheet_name:'SYNTHETIC_TITLE',row_count:10}]}};
 assert.equal(workbookMetadata(v)[0].title,'SYNTHETIC_TITLE');
 assert.throws(()=>workbookMetadata({data:{sheets:[v.data.sheets[0],v.data.sheets[0]]}}),/WORKBOOK_METADATA_AMBIGUOUS/);
});
test('project lookup ignores duplicate irrelevant labels but protects required field uniqueness',()=>{
 assert.deepEqual(projectFields([['备注','SYNTHETIC'],['备注','SYNTHETIC'],['正式包名','invalid.synthetic']],1),{'正式包名':'invalid.synthetic'});
 assert.throws(()=>projectFields([['正式包名','a'],['正式包名','b']],1),/PROJECT_FIELD_DUPLICATE/);
});
test('live lookup routes both prefixes and asks to select ambiguous columns without leaking records',async()=>{
 const sheets=new Sheets();
 sheets.metadata=async()=>[{sheet_id:'SYNTHETIC_RM',title:'RM物料信息'},{sheet_id:'SYNTHETIC_FR',title:'FR物料信息'}];
 sheets.read=async(id,range)=>syntheticRange(id==='SYNTHETIC_RM'?[['物料字段','RM900'],['正式包名','invalid.synthetic.rm'],['商店url','https://play.google.com/store/apps/details?id=invalid.synthetic.rm'],['域名','example.invalid']]:[
 ['物料字段','FR900（深圳）','FR900（北京）'],['正式包名','invalid.synthetic.sz','invalid.synthetic.bj'],['商店url','https://play.google.com/store/apps/details?id=invalid.synthetic.sz','https://play.google.com/store/apps/details?id=invalid.synthetic.bj'],['域名','example.invalid','example.invalid']],range);
 assert.equal((await sheets.project('RM900')).name,'RM900');
 const ambiguous=await sheets.project('FR900');assert.equal(ambiguous.selectionRequired,true);assert.equal(ambiguous.choices.length,2);assert.doesNotMatch(JSON.stringify(ambiguous),/invalid.synthetic.sz|invalid.synthetic.bj/);
 const selected=await sheets.project('FR900','SYNTHETIC_FR:1');assert.equal(selected.package,'invalid.synthetic.sz');assert.equal(selected.name,'FR900');
 await assert.rejects(()=>sheets.project('FR900','SYNTHETIC_FR:99'),/PROJECT_SELECTION_CHANGED/);
 await assert.rejects(()=>sheets.project('FR90'),/PROJECT_NOT_FOUND/);
});
test('successful TopOn app response may contain empty error arrays',async()=>{
 const p=new Platform('topon',{publisher_key:'SYNTHETIC_KEY'},{scope:'SYNTHETIC_EMPTY_ERRORS',fetcher:async()=>new Response(JSON.stringify({items:[{uuid:'SYNTHETIC_APP',app_key:'SYNTHETIC_APP_KEY'}],errs:[],errors:[]}),{status:200})});
 const r=await p.createApp(project,{category:'App',sub_category:'Tools',direction:1,coppa:1,ccpa:1});assert.equal(r.appId,'SYNTHETIC_APP');
});
test('Windows current-user encryption round trip and owner/platform separation',{skip:process.platform!=='win32'},async()=>{
  const v={publisher_key:'SYNTHETIC_SECRET'},sealed=await protect(v);assert.doesNotMatch(sealed,/SYNTHETIC_SECRET/);assert.deepEqual(await protect(sealed,true),v);
  const s=new Store(':memory:');await s.saveCredentials('SYNTHETIC_OWNER','topon',v);assert.deepEqual(await s.credentials('SYNTHETIC_OWNER','topon'),v);assert.equal(await s.credentials('OTHER_OWNER','topon'),null);
  await s.saveCredentialsBatch('SYNTHETIC_OWNER',[['topon',{publisher_key:'SYNTHETIC_NEW'}],['tradplus',{bear:'SYNTHETIC_BEAR',secret:'SYNTHETIC_SECRET'}]]);
  assert.deepEqual(await s.credentials('SYNTHETIC_OWNER','topon'),{publisher_key:'SYNTHETIC_NEW'});
  assert.deepEqual(await s.credentials('SYNTHETIC_OWNER','tradplus'),{bear:'SYNTHETIC_BEAR',secret:'SYNTHETIC_SECRET'});
});
test('one credential form validates both platforms before one atomic save and permits one-platform updates',async()=>{
 const store=new Store(':memory:'),reads=[],saved=[];
 store.saveCredentialsBatch=async(owner,entries)=>{saved.push({owner,entries});};
 const live=new Live({store,platform:(platform)=>({apps:async()=>{reads.push(platform+':apps');return [];},categories:async()=>{reads.push(platform+':categories');return {};}}),recover:false});
 await assert.rejects(()=>live.bindSelected('SYNTHETIC_OWNER',{topon:{publisher_key:'SYNTHETIC_KEY'},tradplus:{bear:'SYNTHETIC_BEAR',secret:''}}),/TRADPLUS_CREDENTIALS_INCOMPLETE/);
 await assert.rejects(()=>live.bindSelected('SYNTHETIC_OWNER',{topon:{publisher_key:''},tradplus:{bear:'',secret:''}}),/CREDENTIALS_EMPTY/);
 assert.equal(reads.length,0);assert.equal(saved.length,0);
 await live.bindSelected('SYNTHETIC_OWNER',{topon:{publisher_key:'SYNTHETIC_KEY'},tradplus:{bear:'SYNTHETIC_BEAR',secret:'SYNTHETIC_SECRET'}});
 assert.deepEqual(reads,['topon:apps','tradplus:apps','tradplus:categories']);assert.equal(saved.length,1);
 assert.deepEqual(saved[0].entries.map(([platform])=>platform),['topon','tradplus']);
 reads.length=0;
 await live.bindSelected('SYNTHETIC_OWNER',{topon:{publisher_key:''},tradplus:{bear:'SYNTHETIC_BEAR',secret:'SYNTHETIC_SECRET'}});
 assert.deepEqual(reads,['tradplus:apps','tradplus:categories']);assert.deepEqual(saved[1].entries.map(([platform])=>platform),['tradplus']);
});
test('failed second-platform verification leaves both stored credentials unchanged',async()=>{
 const store=new Store(':memory:');let writes=0;store.saveCredentialsBatch=async()=>{writes++;};
 const live=new Live({store,platform:platform=>({apps:async()=>{if(platform==='tradplus')throw new LocalError('PLATFORM_READ_FAILED');return [];},categories:async()=>({})}),recover:false});
 await assert.rejects(()=>live.bindSelected('SYNTHETIC_OWNER',{topon:{publisher_key:'SYNTHETIC_KEY'},tradplus:{bear:'SYNTHETIC_BEAR',secret:'SYNTHETIC_SECRET'}}),/PLATFORM_READ_FAILED/);
 assert.equal(writes,0);
});
test('traffic group creation uses new target IDs and copies order and attributes without sources',async()=>{
  const defaults={name:'Default Segment',isDefault:true,priority:2,rules:[],attributes:{parallel_request_number:2,auto_load:0,hour_cap:-1,day_cap:-1,pacing:-1}};
  const custom={name:'SYNTHETIC_GROUP',isDefault:false,priority:1,rules:[{type:0,rule:0,content:['SYNTHETIC_COUNTRY']}],attributes:{...defaults.attributes,day_cap:20}};
  let reads=0;const calls=[];
  const api={groups:async()=>({gid:123,groups:++reads===1?[defaults]:[custom,defaults]}),call:async(method,path,body)=>{calls.push({method,path,body});return path==='/v3/mediation_segment'?{id:456}:{};}};
  await copyGroups(api,'SYNTHETIC_NEW_APP','SYNTHETIC_NEW_PLACEMENT',[custom,defaults],async(_key,fn)=>fn());
  assert.equal(calls[0].body.app_id,'SYNTHETIC_NEW_APP');assert.equal(calls[0].body.mediation_group_id,123);
  assert.ok(calls.some(c=>c.path.endsWith('/segment_id/456/attributes')));
  assert.deepEqual(calls.at(-1).body.segment_ids,[456]);
  assert.ok(calls.every(c=>!c.path.includes('units')&&!c.path.includes('network')));
});

