import test from 'node:test';
import assert from 'node:assert/strict';
import { requiredUserScopes, authorizationScope } from '../src/permission-plan.mjs';
test('one consent covers exact read write wiki-node and token renewal needs',()=>{
 assert.deepEqual(authorizationScope.split(' '),['sheets:spreadsheet:read','sheets:spreadsheet:write_only','wiki:node:read','offline_access']);
 assert.equal(new Set(requiredUserScopes).size,4);
 assert.ok(!requiredUserScopes.includes('wiki:wiki:readonly'));
 assert.ok(!requiredUserScopes.some(s=>s.startsWith('drive:')||s.includes('create')||s.includes('member')));
});
