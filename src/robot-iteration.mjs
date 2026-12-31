import { createHash } from 'node:crypto';
import { projectKey, projectKeys, matchesProjectTitle, planHash } from './planning.mjs';
import { requireValue } from './storage.mjs';
import { normalizeTradplusPlacement } from './tradplus-groups.mjs';

export const ROBOT_GROUP_ID = 'oc_be1c7fce18f28fca60cca4dc32cb00d7';

export function parseRobotSyncMessage(content, { perLineLimit = 2 } = {}) {
  requireValue(typeof content === 'string' && content.trim(), 'ROBOT_COMMAND_EMPTY');
  const entries = [];
  const lines = content.normalize('NFKC').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  for (const line of lines) {
    const match = line.match(/^(?:已创建|已建立|创建完成)\s*[:：]?\s*(.+?)\s*(?:项目|应用)?\s*[,，;；、\s]*(?:复制来源(?:项目|应用)?|参考(?:来源|项目|应用)|来源(?:项目|应用)?)\s*(?:为|是)?\s*[:：]?\s*(.+?)\s*[。.!！]?\s*$/u);
    requireValue(match, 'ROBOT_COMMAND_INVALID');
    const projects = projectKeys(match[1], { limit: perLineLimit });
    const sourceText = match[2].trim();
    const source = /^(?:无|无来源|none|no)$/iu.test(sourceText) ? null : projectKey(sourceText);
    for (const project of projects) {
      requireValue(!entries.some(item => item.project === project), 'PROJECT_DUPLICATE');
      entries.push({ project, source });
    }
  }
  requireValue(entries.length > 0, 'PROJECT_BATCH_EMPTY');
  return entries;
}

export function parseRobotSyncEvent(event, { selfId, startedAt, now = Date.now() } = {}) {
  if (event?.type !== 'im.message.receive_v1' || event.sender_type !== 'bot' || event.message_type !== 'text' || event.chat_type !== 'group' || event.chat_id !== ROBOT_GROUP_ID) return null;
  if (!/^ou_[\w-]+$/.test(event.sender_id ?? '') || !/^om_[\w-]+$/.test(event.message_id ?? '')) return null;
  if (!Array.isArray(event.mentions) || !event.mentions.some(m => m.id === selfId)) return null;
  const timestamp = Number(event.create_time);
  if (!Number.isFinite(timestamp) || timestamp < Number(startedAt ?? 0) - 10_000 || timestamp > now + 60_000) return null;
  if (typeof event.content !== 'string') return null;
  let content = event.content;
  for (const mention of event.mentions) {
    if (typeof mention.key === 'string') content = content.replaceAll(mention.key, '');
    if (typeof mention.name === 'string') content = content.replaceAll(`@${mention.name}`, '');
  }
  try { return { messageId: event.message_id, entries: parseRobotSyncMessage(content) }; } catch { return null; }
}

export function chooseRobotCategory(platform, project, categories) {
  if (platform === 'topon') return { category: 'App', sub_category: 'Tools' };
  requireValue(platform === 'tradplus', 'PLATFORM_INVALID');
  const rows = categories?.sub_category ?? [];
  const matches = rows.filter(row => [row.name_cn, row.name_en].some(value => /^(?:工具|工具类|实用工具|tools|utilities)$/iu.test(String(value ?? '').trim())));
  requireValue(matches.length === 1, matches.length ? 'TRADPLUS_CATEGORY_AMBIGUOUS' : 'TRADPLUS_TOOL_CATEGORY_NOT_FOUND');
  return { category_id: String(matches[0].id), parent: String(matches[0].pid) };
}

export function robotOwnerFromRows(rows) {
  const byOwner = new Map();
  for (const row of rows ?? []) { if (!byOwner.has(row.owner)) byOwner.set(row.owner, new Set()); byOwner.get(row.owner).add(row.platform); }
  const candidates = [...byOwner.entries()].filter(([, platforms]) => platforms.has('topon') && platforms.has('tradplus')).map(([owner]) => owner);
  requireValue(candidates.length === 1, candidates.length ? 'ROBOT_CREDENTIAL_OWNER_AMBIGUOUS' : 'ROBOT_CREDENTIALS_NOT_CONFIGURED');
  return candidates[0];
}

export function robotIdempotencyKey(messageId, part) { return `create-result-${createHash('sha256').update(`robot:${messageId}:${part}`).digest('hex').slice(0, 36)}`; }
export function robotPlanHash(plan) { return planHash(plan); }

export async function prepareRobotProject({ owner, entry, sheets, apiFor, live }) {
  requireValue(entry.source, 'SOURCE_PROJECT_NONE');
  const project = await sheets.projectForIteration(entry.project);
  requireValue(!project.selectionRequired, 'PROJECT_VERSION_AMBIGUOUS');
  const api = await apiFor(owner, project.platform);
  const apps = await api.apps();
  requireValue(!apps.some(app => app.package === project.package), 'EXISTING_PACKAGE_REVIEW_REQUIRED');
  let sources = apps.filter(app => matchesProjectTitle(app.name, entry.source));
  // Platform app display names are not guaranteed to retain the project code.
  // If the name lookup misses, use the material table's exact package as a
  // bounded fallback. This avoids rejecting a valid source while refusing
  // fuzzy package or cross-platform guesses.
  if (!sources.length) {
    let sourceProject;
    try { sourceProject = await sheets.projectForIteration(entry.source); } catch { sourceProject = null; }
    if (sourceProject?.platform === project.platform && sourceProject.package) {
      sources = apps.filter(app => app.package === sourceProject.package);
    }
  }
  requireValue(sources.length === 1, sources.length ? 'SOURCE_PROJECT_AMBIGUOUS' : 'SOURCE_PROJECT_NOT_FOUND');
  const source = sources[0], placements = await api.placements(source.id);
  requireValue(placements.length > 0 && placements.length <= 16, 'SOURCE_PLACEMENTS_INVALID');
  const categories = project.platform === 'tradplus' ? await api.categories() : undefined;
  const rules = [];
  for (const placement of placements) {
    requireValue(typeof placement.name === 'string' && placement.name.trim() && placement.id && placement.format, 'PLACEMENTS_RESPONSE_INVALID');
    if (project.platform === 'topon') {
      requireValue(placement.raw?.type !== 2 && !placement.raw?.share_pl_id, 'PLACEMENT_NOT_REGULAR');
      const groups = await api.groups(placement.id);
      rules.push({ name: placement.name.trim(), sourcePlacement: placement.id, format: placement.format, trafficGroups: groups.groups });
    } else {
      const snapshot = normalizeTradplusPlacement(placement);
      rules.push({ name: snapshot.name, sourceName: snapshot.name, sourcePlacement: snapshot.id, format: snapshot.format, sourceParameters: snapshot.parameters });
    }
  }
  const category = chooseRobotCategory(project.platform, project, categories);
  const prepared = { project, projects: [project], platforms: [project.platform], apps: { [project.platform]: [{ id: source.id, name: source.name }] }, categories: { tradplus: categories }, workbenchAccounts: [], ...(project.platform === 'tradplus' ? { tradplusCredentialTag: live.store.credentialTag(owner, 'tradplus') } : {}) };
  const config = { extra: { [project.platform]: project.platform === 'topon' ? { ...category, direction: '1', coppa: '1', ccpa: '1' } : { ...category, direction: '1', is_release: '1', skip_time: '3', countdown_time: '5', is_skip: '1' } }, workbenchAccounts: { [project.platform]: 'none' }, ...(project.platform === 'topon' ? { sourceId: source.id, toponUnits: rules.map(rule => ({ name: rule.name, sourcePlacement: rule.sourcePlacement })) } : { tradplusSourceId: source.id, tradplusUnits: rules.map(rule => ({ name: rule.name, sourcePlacement: rule.sourcePlacement })) }) };
  const plan = await live.plan(owner, prepared, config, { writebackMode: 'manual-material' });
  return { entry, project, source: { id: source.id, name: source.name }, plan };
}
