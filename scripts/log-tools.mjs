import { exportLogs,diagnoseLogs } from '../src/log-tools.mjs';
const [action,source,destination,...extra]=process.argv.slice(2);
try {
 if(extra.length||!source||!destination||!['export','diagnose'].includes(action))throw Error();
 if(action==='export')await exportLogs(source,destination);else await diagnoseLogs(source,destination);
 process.stdout.write('{"step":"LOG_TOOL","status":"SUCCESS","error_code":null}\n');
} catch {process.stdout.write('{"step":"LOG_TOOL","status":"FAILED","error_code":"LOG_TOOL_FAILED"}\n');process.exitCode=1;}
