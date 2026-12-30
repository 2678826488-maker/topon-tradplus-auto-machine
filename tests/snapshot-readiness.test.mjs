import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {snapshotReadiness} from '../src/snapshot-readiness.mjs';

function database(){const db=new DatabaseSync(':memory:');db.exec('CREATE TABLE jobs(body TEXT); CREATE TABLE card_sessions(body TEXT)');return db;}
function add(db,table,value){db.prepare(`INSERT INTO ${table}(body) VALUES(?)`).run(JSON.stringify(value));}

test('idle snapshot preserves pending forms and paused jobs without marking them active',()=>{
 const db=database();try{
  add(db,'jobs',{status:'WAITING_USER'});add(db,'jobs',{status:'SUCCESS'});
  add(db,'card_sessions',{processing:false});
  assert.equal(snapshotReadiness(db),'STATE_IDLE');
 }finally{db.close();}
});
test('active jobs, processing cards and unknown state fail closed',()=>{
 for(const [table,value,want] of [
  ['jobs',{status:'RUNNING'},'TASKS_ACTIVE'],['jobs',{status:'QUEUED'},'TASKS_ACTIVE'],
  ['jobs',{status:'OTHER'},'STATE_UNVERIFIED'],['card_sessions',{processing:true},'CARDS_PROCESSING'],
  ['card_sessions',{processing:true,jobId:'SYNTHETIC_JOB'},'CARDS_PROCESSING'],
  ['card_sessions',{processing:true,superseded:true},'CARDS_PROCESSING']]){
   const db=database();try{add(db,table,value);assert.equal(snapshotReadiness(db),want);}finally{db.close();}
 }
 const db=database();try{db.prepare('INSERT INTO jobs VALUES(?)').run('{bad');assert.equal(snapshotReadiness(db),'STATE_UNVERIFIED');}finally{db.close();}
});
