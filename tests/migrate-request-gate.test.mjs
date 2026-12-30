import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, rm, access } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { copyRequestGate } from '../src/migrate-request-gate.mjs';

test('offline gate copy preserves cooldown and refuses an existing target', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gate-copy-synthetic-'));
  try {
    const src = join(dir, 'src.sqlite'), dst = join(dir, 'dst.sqlite');
    const db = new DatabaseSync(src);
    db.exec('CREATE TABLE request_lanes(lane TEXT PRIMARY KEY, owner TEXT, expires INTEGER, next_at INTEGER); INSERT INTO request_lanes VALUES (\'synthetic\', NULL, 0, 9999999999999)');
    await copyRequestGate(src, dst);
    const copied = new DatabaseSync(dst, { readOnly: true });
    assert.equal(copied.prepare('SELECT next_at FROM request_lanes').get().next_at, 9999999999999);
    copied.close();
    await assert.rejects(copyRequestGate(src, dst));
    db.close();
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('command errors return only fixed safe status fields', async () => {
  const script = fileURLToPath(new URL('../scripts/migrate-request-gate.mjs', import.meta.url));
  await assert.rejects(promisify(execFile)(process.execPath, [script]), error => {
    assert.equal(error.code, 1);
    assert.deepEqual(JSON.parse(error.stdout), {
      step: 'REQUEST_GATE_SNAPSHOT', status: 'FAILED', error_code: 'ARGUMENTS_INVALID',
    });
    assert.equal(error.stderr, '');
    return true;
  });
});

test('an occupied gate is rejected before the destination exists', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gate-busy-synthetic-'));
  try {
    const src = join(dir, 'src.sqlite'), dst = join(dir, 'dst.sqlite');
    const db = new DatabaseSync(src);
    db.exec("CREATE TABLE request_lanes(lane TEXT PRIMARY KEY, owner TEXT, expires INTEGER, next_at INTEGER); INSERT INTO request_lanes VALUES ('synthetic', 'owner', 0, 0)");
    db.close();
    await assert.rejects(copyRequestGate(src, dst), /GATE_BUSY/);
    await assert.rejects(access(dst));
  } finally { await rm(dir, { recursive: true, force: true }); }
});
