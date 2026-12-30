import { appendFile, mkdir, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

const LIMIT=2*1024*1024;
const token=value=>typeof value==='string'&&/^[A-Z0-9_]{1,100}$/.test(value);

// Serial writes prevent competing status callbacks from corrupting rotation.
export function makeSafeLogger(folder,{limit=LIMIT,runId=randomUUID()}={}){
 if(!Number.isSafeInteger(limit)||limit<512)throw Error('LOG_CONFIGURATION_INVALID');
 const file=join(folder,'errorlg.txt');let queue=Promise.resolve();
 async function write(step,status,error_code=null){
  const payload={time:new Date().toISOString(),run_id:runId,version:'linux-candidate',
   step:token(step)?step:'STATUS_INVALID',status:token(status)?status:'FAILED',
   error_code:error_code===null?null:(token(error_code)?error_code:'STATUS_INVALID')};
  const line=JSON.stringify(payload)+'\n';
  const operation=queue.then(async()=>{
   await mkdir(folder,{recursive:true,mode:0o700});
   let size=0;try{size=(await stat(file)).size;}catch(e){if(e.code!=='ENOENT')throw e;}
   if(size+Buffer.byteLength(line)>limit){
    await rm(file+'.2',{force:true});
    try{await rename(file+'.1',file+'.2');}catch(e){if(e.code!=='ENOENT')throw e;}
    try{await rename(file,file+'.1');}catch(e){if(e.code!=='ENOENT')throw e;}
   }
   await appendFile(file,line,{encoding:'utf8',mode:0o600});
  });
  // Subsequent writes may try again, but this write still rejects to its caller.
  queue=operation.catch(()=>{});return operation;
 }
 return {write};
}
