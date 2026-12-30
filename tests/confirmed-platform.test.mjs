import test from 'node:test';
import assert from 'node:assert/strict';
import {confirmedPlatformProject} from '../scripts/confirmed-platform.mjs';
const loadProject=async()=>({name:'VD09',package:'synthetic.example'});
test('confirmed recovery platform is used only for an empty field',async()=>{
 const p=await confirmedPlatformProject({name:'VD09',platform:'topon',loadProject,readPlatform:async()=>''});assert.equal(p.platform,'topon');
 const matching=await confirmedPlatformProject({name:'VD09',platform:'topon',loadProject,readPlatform:async()=> 'TopOn'});assert.equal(matching.platform,'topon');
 await assert.rejects(()=>confirmedPlatformProject({name:'VD09',platform:'topon',loadProject,readPlatform:async()=> 'TradPlus'}),{code:'AGGREGATION_NOT_EMPTY_REVIEW_REQUIRED'});
});
test('confirmed recovery is restricted to the authorized projects and platform',async()=>{
 for(const [name,platform] of [['VD10','topon'],['VD09','tradplus']])await assert.rejects(()=>confirmedPlatformProject({name,platform,loadProject,readPlatform:async()=>''}),{code:'CONFIRMED_PLATFORM_TARGET_INVALID'});
});
