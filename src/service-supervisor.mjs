import { spawn } from 'node:child_process';
import { makeSafeLogger } from './safe-log.mjs';

// Child output is deliberately discarded: third-party CLI errors may contain
// credentials or business data. The child keeps its own fixed-status log.
export async function supervise({ executable, args, logFolder, spawnProcess=spawn }) {
  const log = makeSafeLogger(logFolder);
  const write = async (step,status,error=null) => {
    try { await log.write(step,status,error); return true; }
    catch { process.stderr.write('{"step":"SUPERVISOR_LOG","status":"FAILED","error_code":"LOG_WRITE_FAILED"}\n'); return false; }
  };
  if (!(await write('SUPERVISOR_START','RUNNING'))) return 1;
  return await new Promise(resolve => {
    let child, done=false, stopping=false, childLogFailed=false, forceTimer;
    const finish = async (code, error) => {
      if (done) return; done=true; clearTimeout(forceTimer);
      process.off('SIGTERM',stop); process.off('SIGINT',stop);
      const ok=await write('SUPERVISOR_EXIT',code===0?'SUCCESS':'FAILED',error);
      resolve(ok?code:1);
    };
    function stop() {
      if (stopping) return; stopping=true;
      child?.kill('SIGTERM');
      forceTimer=setTimeout(()=>child?.kill('SIGKILL'),10000); forceTimer.unref();
    }
    try { child=spawnProcess(executable,args,{stdio:['ignore','ignore','pipe'],windowsHide:true}); }
    catch { void finish(1,'CHILD_START_FAILED'); return; }
    let buffer='';
    child.stderr?.on('data',chunk=>{
      buffer += chunk.toString('utf8');
      if (buffer.length>4096) buffer=buffer.slice(-4096);
      let newline;
      while ((newline=buffer.indexOf('\n'))>=0) {
        const line=buffer.slice(0,newline); buffer=buffer.slice(newline+1);
        try {
          const status=JSON.parse(line);
          if (status.step==='STATUS_LOG' && status.status==='FAILED' && status.error_code==='LOG_WRITE_FAILED') {
            childLogFailed=true;
            process.stderr.write('{"step":"STATUS_LOG","status":"FAILED","error_code":"LOG_WRITE_FAILED"}\n');
            child.kill('SIGTERM');
          }
        } catch { /* Never echo third-party output. */ }
      }
    });
    process.on('SIGTERM',stop); process.on('SIGINT',stop);
    child.once('error',()=>void finish(1,'CHILD_START_FAILED'));
    child.once('exit',(code,signal)=>void finish(childLogFailed?1:(stopping?0:1),childLogFailed?'LOG_WRITE_FAILED':(stopping?null:(code===0?'CHILD_EXIT_UNEXPECTED':'CHILD_EXIT_FAILED'))));
  });
}
