import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname,join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeSafeLogger } from '../src/safe-log.mjs';
const root=dirname(dirname(fileURLToPath(import.meta.url)));
const log=makeSafeLogger(root);
const tests=['linux-vault','linux-prerequisites','safe-log','snapshot-readiness','admission-fence','service-migration-fence','service-supervisor','log-tools'];
let failed=false;
for(const name of tests){
 const result=spawnSync(process.execPath,['--test',join(root,'tests',name+'.test.mjs')],{cwd:root,env:{PATH:process.env.PATH,HOME:tmpdir(),TMPDIR:tmpdir(),TEMP:tmpdir(),TMP:tmpdir(),SYSTEMROOT:process.env.SYSTEMROOT||''},stdio:'ignore',timeout:45000});
 const step='SYNTHETIC_'+name.toUpperCase().replaceAll('-','_'), status=result.status===0?'SUCCESS':'FAILED',error=status==='SUCCESS'?null:'TEST_FAILED';
 try {await log.write(step,status,error)}catch{process.stdout.write('{"step":"SMOKE_LOG","status":"FAILED","error_code":"LOG_WRITE_FAILED"}\n');process.exit(1)}
 process.stdout.write(JSON.stringify({step,status,error_code:error})+'\n');if(error)failed=true;
}
try{await log.write('SYNTHETIC_SMOKE_COMPLETE',failed?'FAILED':'SUCCESS',failed?'TEST_FAILED':null)}catch{process.stdout.write('{"step":"SMOKE_LOG","status":"FAILED","error_code":"LOG_WRITE_FAILED"}\n');process.exit(1)}
process.stdout.write(JSON.stringify({step:'SYNTHETIC_SMOKE_COMPLETE',status:failed?'FAILED':'SUCCESS',error_code:failed?'TEST_FAILED':null})+'\n');process.exit(failed?1:0);