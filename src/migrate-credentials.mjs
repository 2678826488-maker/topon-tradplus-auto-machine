import { createHash } from 'node:crypto';

// This function only operates on an explicitly supplied offline database copy.
// Conversion and tag updates are committed together; no values are logged.
export async function migrateCredentials(db, { decrypt, encrypt }) {
  const hash = value => createHash('sha256').update(value).digest('hex');
  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec('CREATE TABLE IF NOT EXISTS credential_tags(owner TEXT, platform TEXT, sealed_hash TEXT NOT NULL, stable_tag TEXT NOT NULL, PRIMARY KEY(owner,platform))');
    const rows=db.prepare('SELECT owner,platform,sealed FROM credentials').all();
    const prior=db.prepare('SELECT sealed_hash,stable_tag FROM credential_tags WHERE owner=? AND platform=?');
    const change=db.prepare('UPDATE credentials SET sealed=? WHERE owner=? AND platform=? AND sealed=?');
    const save=db.prepare('INSERT OR REPLACE INTO credential_tags VALUES(?,?,?,?)');
    for(const row of rows){
      const oldHash=hash(row.sealed), old=prior.get(row.owner,row.platform);
      const stable=old?.sealed_hash===oldHash?old.stable_tag:oldHash;
      const value=await decrypt(row.sealed);
      const sealed=await encrypt(value);
      if(typeof sealed!=='string'||!sealed||change.run(sealed,row.owner,row.platform,row.sealed).changes!==1)throw new Error();
      save.run(row.owner,row.platform,hash(sealed),stable);
    }
    db.exec('COMMIT');
  } catch { try { db.exec('ROLLBACK'); } catch {} throw new Error('MIGRATION_CREDENTIAL_FAILED'); }
}
