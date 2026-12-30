import { DatabaseSync, backup } from 'node:sqlite';
import { open, lstat } from 'node:fs/promises';
import { resolve } from 'node:path';

// This is an offline-only copy. An idle gate does not fence new requests;
// callers must first stop all writers and maintain that fence throughout.
export async function copyRequestGate(sourceArg, targetArg) {
  const source = resolve(sourceArg), target = resolve(targetArg);
  if (source.toLowerCase() === target.toLowerCase()) throw Error('TARGET_INVALID');
  const info = await lstat(source);
  if (!info.isFile() || info.isSymbolicLink()) throw Error('SOURCE_INVALID');
  const db = new DatabaseSync(source, { readOnly: true });
  let copy;
  try {
    const check = instance => {
      if (Object.values(instance.prepare('PRAGMA integrity_check').get())[0] !== 'ok') throw Error('GATE_INVALID');
      const row = instance.prepare('SELECT 1 AS occupied FROM request_lanes WHERE owner IS NOT NULL LIMIT 1').get();
      if (row) throw Error('GATE_BUSY');
    };
    check(db);
    // Exclusive reservation avoids replacing an existing state file.
    const file = await open(target, 'wx', 0o600);
    await file.close();
    await backup(db, target);
    copy = new DatabaseSync(target, { readOnly: true });
    check(copy);
  } finally {
    try { copy?.close(); } finally { db.close(); }
  }
}
