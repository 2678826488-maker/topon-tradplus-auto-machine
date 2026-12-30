import test from 'node:test';
import assert from 'node:assert/strict';
import { makeService } from '../src/service.mjs';

test('one-time scoped session, CSRF and full synthetic form with no remote writes',async()=>{
  const port=18787, app=makeService({port});
  await new Promise(r=>app.server.listen(port,'127.0.0.1',r));
  const base=`http://127.0.0.1:${port}`;
  const post=(path,data,headers={})=>fetch(base+path,{method:'POST',headers:{Origin:base,'Content-Type':'application/json',...headers},body:JSON.stringify(data)});
  try{
    const url=app.issue('SYNTHETIC_OWNER');const ticket=new URL(url).hash.slice(1);
    const s=await post('/api/session',{ticket});assert.equal(s.status,200);
    const cookie=s.headers.get('set-cookie').split(';')[0], session=await s.json();
    assert.equal((await post('/api/session',{ticket})).status,403);
    assert.equal((await post('/api/prepare',{project:'FR900',platforms:['topon']},{Cookie:cookie})).status,403);
    const headers={Cookie:cookie,'X-CSRF-Token':session.csrf};
    assert.equal((await post('/api/prepare',{project:'FR900',platforms:['topon','tradplus']},headers)).status,200);
    const planned=await (await post('/api/rules',{sourceId:'SYNTHETIC_SOURCE_A'},headers)).json();
    assert.equal((await post('/api/execute',{hash:'tampered',confirmed:true},headers)).status,400);
    const out=await post('/api/execute',{hash:planned.hash,confirmed:true},headers);assert.equal(out.status,200);
    assert.equal((await out.json()).rows[0][1],'FR900');
    assert.equal((await post('/api/execute',{hash:planned.hash,confirmed:true},headers)).status,400);
    assert.equal((await post('/api/prepare',{},{...headers,Origin:'https://example.invalid'})).status,403);
  }finally{await new Promise(r=>app.server.close(r));}
});
