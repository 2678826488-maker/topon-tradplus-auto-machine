import test from 'node:test';
import assert from 'node:assert/strict';
import { runtimePath, runtimeUrl } from '../src/runtime-path.mjs';
test('runtime state can be placed outside the release directory',()=>{
 assert.equal(runtimePath('state.sqlite').endsWith('runtime\\state.sqlite') || runtimePath('state.sqlite').endsWith('runtime/state.sqlite'),true);
});
test('runtime directory URL resolves child files inside the runtime folder',()=>{
 assert.equal(new URL('status.json',runtimeUrl()).pathname.endsWith('/runtime/status.json'),true);
});
