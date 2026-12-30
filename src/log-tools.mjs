import { copyFile,lstat,mkdir,readFile,writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { join,resolve } from 'node:path';

const names=['errorlg.txt','errorlg.txt.1','errorlg.txt.2'];
export async function exportLogs(source,destination) {
 const src=resolve(source),dst=resolve(destination);
 if (src===dst || dst.startsWith(src+'\\') || dst.startsWith(src+'/')) throw Error('DESTINATION_INVALID');
 await mkdir(dst,{mode:0o700});
 let copied=false;
 for (const name of names) {
  const file=join(src,name);let info;
  try { info=await lstat(file); } catch(e) { if(e.code==='ENOENT')continue;throw e; }
  if (!info.isFile()||info.isSymbolicLink()||info.size>2*1024*1024) throw Error('LOG_INVALID');
  await copyFile(file,join(dst,name),constants.COPYFILE_EXCL);copied=true;
 }
 if (!copied) throw Error('LOG_MISSING');
}

// Only a fixed result is written; original lines never enter the report.
export async function diagnoseLogs(folder,output) {
 let seen=false,complete=false,failed=false;
 for (const name of [...names].reverse()) {
  const file=join(resolve(folder),name);let info;
  try { info=await lstat(file); } catch(e) { if(e.code==='ENOENT')continue;throw e; }
  if (!info.isFile()||info.isSymbolicLink()||info.size>2*1024*1024) throw Error('LOG_INVALID');
  seen=true;
  for(const line of (await readFile(file,'utf8')).split('\n')) {
   if (!line || Buffer.byteLength(line)>16384) continue;
   let event;try{event=JSON.parse(line)}catch{continue}
   if(event.step==='SUPERVISOR_START'&&event.status==='RUNNING'){complete=false;failed=false;}
   if(event.step==='SUPERVISOR_EXIT'&&['SUCCESS','FAILED'].includes(event.status)){complete=true;failed=event.status==='FAILED';}
  }
 }
 const result=!seen?'LOG_MISSING':!complete?'NO_COMPLETE_MARKER':failed?'SERVICE_FAILED':'SERVICE_EXITED';
 await writeFile(resolve(output),result+'\n',{encoding:'utf8',flag:'wx',mode:0o600});
}
