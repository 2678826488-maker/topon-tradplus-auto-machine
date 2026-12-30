import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { supervise } from '../src/service-supervisor.mjs';

const runtime=process.env.CREATE_ASSISTANT_RUNTIME_DIR;
if (!runtime) {
  process.stderr.write('{"step":"SUPERVISOR_START","status":"FAILED","error_code":"RUNTIME_NOT_CONFIGURED"}\n');
  process.exit(1);
}
const child=fileURLToPath(new URL('./run-bot.mjs',import.meta.url));
process.exitCode=await supervise({executable:process.execPath,args:[child],logFolder:join(runtime,'supervisor')});
