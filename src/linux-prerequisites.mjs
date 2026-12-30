import { access } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { loadVaultKey } from './linux-vault.mjs';

export async function linuxPrerequisites({ platform=process.platform, env=process.env, checkAccess=access, loadKey=loadVaultKey }={}) {
  if(platform==='win32') return;
  if(platform!=='linux') throw new Error('UNSUPPORTED_PLATFORM');
  if(!env.CREATE_ASSISTANT_LARK_CLI_ENTRY || !isAbsolute(env.CREATE_ASSISTANT_LARK_CLI_ENTRY))throw new Error('CLI_PATH_NOT_CONFIGURED');
  if(!env.CREATE_ASSISTANT_REQUEST_DB || !isAbsolute(env.CREATE_ASSISTANT_REQUEST_DB))throw new Error('REQUEST_GATE_NOT_CONFIGURED');
  try { await checkAccess(env.CREATE_ASSISTANT_LARK_CLI_ENTRY); } catch { throw new Error('CLI_PATH_NOT_CONFIGURED'); }
  let key; try { key=await loadKey(env.CREATE_ASSISTANT_VAULT_KEY_FILE); }
  catch { throw new Error('VAULT_UNAVAILABLE'); }
  finally { key?.fill(0); }
}
