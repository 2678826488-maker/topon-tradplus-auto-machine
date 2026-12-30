// A read-only state check is necessary but not a listener or admission fence.
// Never use this result alone to stop a live process or start another instance.
export function snapshotReadiness(db){
 const terminal=new Set(['SUCCESS','FAILED','REVIEW_REQUIRED','WAITING_USER']);
 try{
  db.exec('BEGIN');
  for(const {body} of db.prepare('SELECT body FROM jobs').iterate()){
   const job=JSON.parse(body);
   if(!job||typeof job!=='object'||typeof job.status!=='string')throw Error();
   if(['RUNNING','QUEUED'].includes(job.status))return 'TASKS_ACTIVE';
   if(!terminal.has(job.status))return 'STATE_UNVERIFIED';
  }
  for(const {body} of db.prepare('SELECT body FROM card_sessions').iterate()){
   const card=JSON.parse(body);
   if(!card||typeof card!=='object')throw Error();
   // A submitted or superseded card can still have a callback writing state.
   // Never treat any processing card as an idle migration snapshot.
   if(card.processing)return 'CARDS_PROCESSING';
  }
  return 'STATE_IDLE';
 }catch{return 'STATE_UNVERIFIED';}
 finally{try{db.exec('ROLLBACK');}catch{}}
}
