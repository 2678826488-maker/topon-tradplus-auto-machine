import test from 'node:test';
import assert from 'node:assert/strict';
import { linuxPrerequisites } from '../src/linux-prerequisites.mjs';

test('Linux configuration fails closed on missing executable, gate, or vault',async()=>{
 const platform='linux',checkAccess=async()=>{};
 await assert.rejects(()=>linuxPrerequisites({platform,env:{},checkAccess}),/CLI_PATH_NOT_CONFIGURED/);
 await assert.rejects(()=>linuxPrerequisites({platform,env:{CREATE_ASSISTANT_LARK_CLI_ENTRY:'/opt/tool.js'},checkAccess}),/REQUEST_GATE_NOT_CONFIGURED/);
 const env={CREATE_ASSISTANT_LARK_CLI_ENTRY:'/opt/tool.js',CREATE_ASSISTANT_REQUEST_DB:'/var/lib/test.sqlite'};
 await assert.rejects(()=>linuxPrerequisites({platform,env,checkAccess,loadKey:async()=>{throw Error();}}),/VAULT_UNAVAILABLE/);
 const key=Buffer.alloc(32,1);await linuxPrerequisites({platform,env,checkAccess,loadKey:async()=>key});assert.ok(key.every(byte=>byte===0));
});
test('Windows existing startup does not require Linux configuration',async()=>{
 await linuxPrerequisites({platform:'win32',env:{}});
});
