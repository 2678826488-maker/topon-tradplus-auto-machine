import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { AdmissionFence } from '../src/admission-fence.mjs';
import { makeService } from '../src/service.mjs';

test('a paused synthetic HTTP service rejects new requests and drains an existing request', async () => {
  const fence = new AdmissionFence();
  const app = makeService({port: 0, fence});
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const actualPort = app.server.address().port;
  try {
    const completed = new Promise((resolve, reject) => {
      const req = http.request({host:'127.0.0.1', port:actualPort, path:'/api/session', method:'POST',
        headers:{host:'127.0.0.1:0', origin:'http://127.0.0.1:0', 'content-type':'application/json', 'content-length':'2'}},
        res => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
      req.on('error', reject);
      req.write('{');
      const wait = setInterval(() => {
        if (!fence.active) return;
        clearInterval(wait);
        fence.pause();
        http.get({host:'127.0.0.1', port:actualPort, path:'/', headers:{host:'127.0.0.1:0'}}, res => {
          res.resume();
          res.on('end', () => {
            try { assert.equal(res.statusCode, 503); assert.equal(fence.active, 1); req.end('}'); }
            catch (e) { req.destroy(); reject(e); }
          });
        }).on('error', reject);
      }, 5);
    });
    assert.equal(await completed, 403);
    assert.equal(await fence.drain(1000), true);
    fence.resume();
  } finally {
    await new Promise(resolve => app.server.close(resolve));
  }
});
