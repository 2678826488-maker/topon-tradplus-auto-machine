export const EVENT_ERRORS = Object.freeze(['CARD_CALLBACK_NOT_SUBSCRIBED','EVENT_NOT_SUBSCRIBED','REMOTE_EVENT_CONNECTION_ACTIVE','CALLBACK_CONSUMER_CONFLICT','CALLBACK_SCOPE_REQUIRED','CALLBACK_PERMISSION_DENIED','CALLBACK_PRECONDITION_FAILED','EVENT_PROCESS_FAILED','EVENT_PROCESS_EXITED','EVENT_INTEGRITY_NOT_VERIFIED']);
export function listenerRetryDelay(failures){
 if(!Number.isInteger(failures)||failures<0)throw new Error('LISTENER_RETRY_INVALID');
 return Math.min(300000,30000*2**Math.min(failures,4));
}
export function classifyEventFailure(text) {
 const s=String(text).toLowerCase();
 if(s.includes('requires callbacks not subscribed in console'))return 'CARD_CALLBACK_NOT_SUBSCRIBED';
 if(s.includes('requires events not subscribed in console'))return 'EVENT_NOT_SUBSCRIBED';
 if(s.includes('another event bus is already connected to this app')||s.includes('remote event connection(s) detected via api'))return 'REMOTE_EVENT_CONNECTION_ACTIVE';
 if(s.includes('only one consumer')||s.includes('consumer already')||s.includes('another consumer'))return 'CALLBACK_CONSUMER_CONFLICT';
 if(s.includes('missing_scope')||s.includes('missing scopes'))return 'CALLBACK_SCOPE_REQUIRED';
 if(s.includes('permission denied'))return 'CALLBACK_PERMISSION_DENIED';
 if(s.includes('failed_precondition'))return 'CALLBACK_PRECONDITION_FAILED';
 return 'EVENT_PROCESS_EXITED';
}
export function eventMonitor({key,status}) {
 let buffer='',ready=false,failure=null;
 return {
  line(line){buffer=(buffer+'\n'+line).slice(-100000);if(line==='[event] ready event_key='+key){ready=true;failure=null;void status('RUNNING',null);}else {const code=classifyEventFailure(buffer);if(code!=='EVENT_PROCESS_EXITED'&&code!==failure){failure=code;void status('FAILED',code);}}},
  close(){void status('FAILED',failure||classifyEventFailure(buffer));},
  error(){failure='EVENT_PROCESS_FAILED';void status('FAILED',failure);},
  get ready(){return ready;}
 };
}
