import test from 'node:test';
import assert from 'node:assert/strict';
import { AdmissionFence } from '../src/admission-fence.mjs';

test('pause blocks new admissions and drains all already admitted work', async () => {
  const gate = new AdmissionFence();
  const a = gate.enter(), b = gate.enter();
  gate.pause();
  assert.equal(gate.enter(), null);
  const done = gate.drain(1000);
  assert.throws(() => gate.resume(), /DRAIN_IN_PROGRESS/);
  a(); a();
  assert.equal(gate.active, 1);
  b();
  assert.equal(await done, true);
  assert.equal(gate.active, 0);
  gate.resume();
  const c = gate.enter(); assert.equal(typeof c, 'function'); c();
});

test('timeout never reopens admissions or claims a drain', async () => {
  const gate = new AdmissionFence(); const leave = gate.enter(); gate.pause();
  assert.equal(await gate.drain(5), false);
  assert.equal(gate.enter(), null);
  leave(); assert.equal(await gate.drain(100), true);
});

test('drain refuses to run before admission is paused', async () => {
  const gate = new AdmissionFence();
  await assert.rejects(gate.drain(1), /DRAIN_INVALID/);
});
