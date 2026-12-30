import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Store } from '../src/storage.mjs';
import { migrateCredentials } from '../src/migrate-credentials.mjs';

const digest=value=>createHash('sha256').update(value).digest('hex');
test('synthetic migration preserves a credential tag only for the matching sealed value',()=>{
 const s=new Store(':memory:');
 try {
  const old='old-synthetic-sealed', next='new-synthetic-sealed';
  s.db.prepare('INSERT INTO credentials VALUES(?,?,?)').run('test-owner','topon',next);
  s.db.prepare('INSERT INTO credential_tags VALUES(?,?,?,?)').run('test-owner','topon',digest(next),digest(old));
  assert.equal(s.credentialTag('test-owner','topon'),digest(old));
  s.db.prepare('UPDATE credentials SET sealed=? WHERE owner=? AND platform=?').run('changed-synthetic-sealed','test-owner','topon');
  assert.equal(s.credentialTag('test-owner','topon'),digest('changed-synthetic-sealed'));
 } finally { s.db.close(); }
});

test('credential migration preserves tags and rolls back fully when conversion fails',async()=>{
 const s=new Store(':memory:');
 try {
  s.db.prepare('INSERT INTO credentials VALUES(?,?,?)').run('a','topon','old-a');
  s.db.prepare('INSERT INTO credentials VALUES(?,?,?)').run('b','topon','old-b');
  await assert.rejects(()=>migrateCredentials(s.db,{decrypt:async x=>x,encrypt:async x=>{if(x==='old-b')throw new Error();return 'new-a';}}),/MIGRATION_CREDENTIAL_FAILED/);
  assert.equal(s.credentialTag('a','topon'),digest('old-a'));
  await migrateCredentials(s.db,{decrypt:async x=>x,encrypt:async x=>'new-'+x});
  assert.equal(s.credentialTag('a','topon'),digest('old-a'));
  assert.equal(s.credentialTag('b','topon'),digest('old-b'));
 } finally { s.db.close(); }
});

test('saving a synthetic replacement invalidates the migrated tag',async()=>{
 const s=new Store(':memory:');
 try {
  const next='synthetic-sealed';s.db.prepare('INSERT INTO credentials VALUES(?,?,?)').run('test-owner','topon',next);
  s.db.prepare('INSERT INTO credential_tags VALUES(?,?,?,?)').run('test-owner','topon',digest(next),'old-synthetic-tag');
  await s.saveCredentials('test-owner','topon',{token:'synthetic'});
  assert.notEqual(s.credentialTag('test-owner','topon'),'old-synthetic-tag');
 } finally { s.db.close(); }
});
