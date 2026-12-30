import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { fileURLToPath } from 'node:url';
export function runtimePath(relative='') {
  const root=process.env.CREATE_ASSISTANT_RUNTIME_DIR || fileURLToPath(new URL('../runtime/', import.meta.url));
  return resolve(root, relative);
}
export function runtimeUrl(relative='') { const url=pathToFileURL(runtimePath(relative)); if(!relative && !url.pathname.endsWith('/'))url.pathname+='/'; return url; }
