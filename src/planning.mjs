import { createHash } from 'node:crypto';

export class PlanError extends Error {
  constructor(code) { super(code); this.code = code; }
}
const fail = code => { throw new PlanError(code); };
const text = (v, code) => typeof v === 'string' && v.trim() ? v.trim() : fail(code);
export const DEFAULT_TRADPLUS = Object.freeze([
  Object.freeze({ name: 'testint1', format: 'interstitial' }),
  Object.freeze({ name: 'testint2', format: 'interstitial' }),
  Object.freeze({ name: 'testopen1', format: 'app_open' }),
  Object.freeze({ name: 'testopen2', format: 'app_open' }),
]);
const freezeUnits=units=>Object.freeze(units.map(unit=>Object.freeze({...unit})));
export const SYSTEM_UNIT_PRESETS=Object.freeze({
  topon:Object.freeze([
    Object.freeze({id:'topon_dual_inter',name:'系统预设：TEST_Inter、Inter（2 个）',units:freezeUnits([
      {name:'TEST_Inter',format:'interstitial'},{name:'Inter',format:'interstitial'},
    ])}),
    Object.freeze({id:'topon_basic_four',name:'系统预设：Native、Reward、Splash、Inter（4 个）',units:freezeUnits([
      {name:'Native',format:'native'},{name:'Reward',format:'rewarded'},{name:'Splash',format:'app_open'},{name:'Inter',format:'interstitial'},
    ])}),
    Object.freeze({id:'topon_test_and_live_eight',name:'系统预设：TEST_Native、TEST_Inter、TEST_Splash、TEST_Reward、Native、Inter、Splash、Reward（8 个）',units:freezeUnits([
      {name:'TEST_Native',format:'native'},{name:'TEST_Inter',format:'interstitial'},{name:'TEST_Splash',format:'app_open'},{name:'TEST_Reward',format:'rewarded'},
      {name:'Native',format:'native'},{name:'Inter',format:'interstitial'},{name:'Splash',format:'app_open'},{name:'Reward',format:'rewarded'},
    ])}),
  ]),
  tradplus:Object.freeze([
    Object.freeze({id:'tradplus_six',name:'系统预设：bidint-old、bidint-new、testopen2、testopen1、testint2、testint1（6 个）',units:freezeUnits([
      {name:'bidint-old',format:'interstitial'},{name:'bidint-new',format:'interstitial'},
      {name:'testopen2',format:'app_open'},{name:'testopen1',format:'app_open'},
      {name:'testint2',format:'interstitial'},{name:'testint1',format:'interstitial'},
    ])}),
  ]),
});
export function presetUnits(platform,id){
  const preset=SYSTEM_UNIT_PRESETS[platform]?.find(item=>item.id===id);
  return preset?preset.units.map(unit=>({...unit})):null;
}
export function projectKey(input) {
  const value = text(input, 'PROJECT_REQUIRED').normalize('NFKC').toUpperCase();
  // Worksheet families include two letters, mixed alphanumerics and hyphenated
  // prefixes (for example R3 and PT-RJ). A submission is still one project.
  if (!/^[A-Z][A-Z0-9-]{0,24}\d+[A-Z]?$/.test(value)) fail('PROJECT_INVALID');
  return value;
}
export function projectKeys(input,{limit=10}={}){
  const value=text(input,'PROJECT_REQUIRED').normalize('NFKC')
    .replace(/(\d[A-Z]?)AND(?=[A-Z][A-Z0-9-]*\d|\d+[A-Z]?(?:$|[,、;\/|\\＼·•&\s]))/giu,'$1,');
  // A valid single code takes precedence over word-like separators inside its
  // prefix (for example BAND900 contains AND but is one project).
  try{return [projectKey(value)];}catch{}
  const tokens=value.split(/(?:以及|和|且|与|及|[,、;\/|\\＼·•&\s])+/iu).filter(Boolean);
  if(tokens.length>limit)fail('PROJECT_BATCH_TOO_LARGE');
  const result=[];
  for(let token of tokens){
    if(/^\d+[A-Z]?$/i.test(token)&&result.length){
      const previous=result.at(-1);
      const known=['PT-RL','PT-RJ','RMI','R3','RM','FR','VD','RQ'].find(prefix=>previous.startsWith(prefix));
      const inferred=known||previous.match(/^(.*?)(\d+)([A-Z]?)$/)?.[1];
      if(inferred)token=inferred+token;
    }
    const code=projectKey(token);
    if(result.includes(code))fail('PROJECT_DUPLICATE');
    result.push(code);
  }
  return result;
}
export function resolveProject(columns, requested) {
  const key = projectKey(requested);
  const found = columns.filter(c => matchesProjectTitle(c.title,key));
  if (found.length !== 1) fail(found.length ? 'PROJECT_AMBIGUOUS' : 'PROJECT_NOT_FOUND');
  const fields = found[0].fields;
  if (!fields || !fields['正式包名'] || !fields['商店url']) fail('PROJECT_FIELDS_MISSING');
  return { name: key, package: text(fields['正式包名'], 'PACKAGE_REQUIRED'), store_url: text(fields['商店url'], 'STORE_URL_REQUIRED') };
}
export function matchesProjectTitle(title, requested) {
  const key=projectKey(requested);
  const normalized=String(title??'').trim().toUpperCase().replaceAll('（','(').replaceAll('）',')');
  if(!normalized.startsWith(key))return false;
  const rest=normalized.slice(key.length).trim();
  return rest===''||/^\([^()]*\)$/.test(rest);
}
export function rankSourceApps(apps, requested) {
  const key = projectKey(requested), keyParts=key.match(/^(.*?)(\d+)([A-Z]?)$/),prefix=keyParts[1],number=Number(keyParts[2]);
  return apps.map(app => {
    const name = text(app.name, 'SOURCE_NAME_REQUIRED').toUpperCase();
    const match = name.match(/^([A-Z][A-Z0-9-]*?)(\d+)([A-Z]?)(?:$|\s|[（(])/);
    return { app, same: match?.[1] === prefix ? 0 : 1, distance: match?.[1] === prefix ? Math.abs(Number(match[2]) - number) : Infinity };
  }).sort((a, b) => a.same - b.same || a.distance - b.distance || a.app.name.localeCompare(b.app.name)).map(v => v.app);
}

// Operates only on normalized adapter DTOs, never raw remote group objects.
// Deliberately copies only group rules; no source IDs, networks, or waterfall payloads.
export function copyPlacementRules(placements) {
  const names = new Set();
  const supported = new Set(['interstitial', 'app_open', 'banner', 'native', 'rewarded']);
  return placements.map(p => {
    const name = text(p.name, 'PLACEMENT_NAME_REQUIRED');
    if (names.has(name)) fail('PLACEMENT_NAME_DUPLICATE');
    names.add(name);
    if (!supported.has(p.format)) fail('FORMAT_UNSUPPORTED');
    if (!Array.isArray(p.trafficGroups)) fail('GROUP_RULES_NOT_VERIFIED');
    let defaults = 0;
    const groups = p.trafficGroups.map(g => {
      if (g.isDefault === true) defaults++;
      if (typeof g.isDefault !== 'boolean' || !Array.isArray(g.conditions)) fail('GROUP_RULES_NOT_VERIFIED');
      if (g.isDefault && g.conditions.length) fail('DEFAULT_GROUP_INVALID');
      const conditions = g.conditions.map(c => {
        // Unrecognized platform filter semantics must be resolved by an official adapter.
        if (!['country', 'app_version', 'os_version', 'channel'].includes(c.field)) fail('GROUP_FILTER_UNSUPPORTED');
        if (!['in', 'not_in', 'eq', 'gte', 'lte'].includes(c.operator)) fail('GROUP_FILTER_UNSUPPORTED');
        if (!Array.isArray(c.values) || !c.values.length || c.values.some(v => typeof v !== 'string')) fail('GROUP_FILTER_UNSUPPORTED');
        return { field: c.field, operator: c.operator, values: [...c.values] };
      });
      if (!Number.isInteger(g.priority) || g.priority < 0) fail('GROUP_PRIORITY_INVALID');
      return { name: text(g.name, 'GROUP_NAME_REQUIRED'), isDefault: g.isDefault, priority: g.priority, conditions };
    });
    if (defaults !== 1) fail('DEFAULT_GROUP_NOT_UNIQUE');
    return { name, format: p.format, trafficGroups: groups };
  });
}
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(k => [k, canonical(value[k])]));
  return value;
}
export function planHash(plan) { return createHash('sha256').update(JSON.stringify(canonical(plan))).digest('hex'); }

// Creates an entirely new block. The caller must reserve the range, check conflicts,
// inherit template styles/merges, write and read back using the real Sheets adapter.
export function resultBlock(project, results) {
  const key = projectKey(project);
  const rows = [['项目名称', key, '', ''], ['', '', '', ''], ['adjust识别号', '', '广告单元名称', '广告id']];
  for (const platform of ['topon', 'tradplus']) {
    const r = results[platform];
    if (!r) continue;
    const id = text(r.appId, 'APP_ID_REQUIRED');
    if (!Array.isArray(r.units) || !r.units.length) fail('UNITS_REQUIRED');
    const unitNames = new Set();
    const count=platform==='topon'?Math.max(2,r.units.length):r.units.length;
    if(platform==='topon')text(r.appKey,'TOPON_APP_KEY_REQUIRED');
    for(let i=0;i<count;i++){
      const u=r.units[i];
      if(!u){rows.push([i===1?'TopOn App Key':'',i===1?r.appKey:'','','']);continue;}
      const name = text(u.name, 'PLACEMENT_NAME_REQUIRED');
      if (unitNames.has(name)) fail('PLACEMENT_NAME_DUPLICATE');
      unitNames.add(name);
      rows.push([i===0?`${platform}应用Id`:platform==='topon'&&i===1?'TopOn App Key':'',i===0?id:platform==='topon'&&i===1?r.appKey:'',name,text(u.id,'UNIT_ID_REQUIRED')]);
    }
  }
  if (rows.length === 3) fail('RESULTS_REQUIRED');
  return rows;
}
