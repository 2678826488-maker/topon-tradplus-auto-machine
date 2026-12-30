import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { lstat, readFile } from 'node:fs/promises';

// This file holds the key, not credentials. Provision it separately from the
// SQLite database and never write its contents to stdout, argv, or logs.
export async function loadVaultKey(path = process.env.CREATE_ASSISTANT_VAULT_KEY_FILE) {
  if (!path) throw new Error('VAULT_UNAVAILABLE');
  try {
    const info = await lstat(path);
    if (!info.isFile() || info.isSymbolicLink() || (info.mode & 0o077) !== 0 ||
        (typeof process.getuid === 'function' && info.uid !== process.getuid())) throw new Error();
    const key = await readFile(path);
    if (key.length !== 32) throw new Error();
    return key;
  } catch { throw new Error('VAULT_UNAVAILABLE'); }
}

export function sealWithKey(value, key) {
  if (!Buffer.isBuffer(key) || key.length !== 32) throw new Error('VAULT_UNAVAILABLE');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return `v1:${iv.toString('base64')}:${cipher.getAuthTag().toString('base64')}:${ciphertext.toString('base64')}`;
}

export function openWithKey(value, key) {
  try {
    const [version, iv64, tag64, ciphertext64, extra] = String(value).split(':');
    if (version !== 'v1' || extra !== undefined) throw new Error();
    const iv = Buffer.from(iv64, 'base64'), tag = Buffer.from(tag64, 'base64');
    if (iv.length !== 12 || tag.length !== 16 || !Buffer.isBuffer(key) || key.length !== 32) throw new Error();
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return JSON.parse(Buffer.concat([decipher.update(Buffer.from(ciphertext64, 'base64')), decipher.final()]).toString('utf8'));
  } catch { throw new Error('VAULT_INVALID'); }
}
