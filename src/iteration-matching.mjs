import { projectKey, matchesProjectTitle } from './planning.mjs';
import { LocalError, requireValue } from './storage.mjs';

// These functions operate on local normalized data and do not perform I/O.
export function platformFromField(value) {
  const v=String(value??'').normalize('NFKC').trim().toLowerCase().replace(/[\s_-]/g,'');
  if(!v)throw new LocalError('AGGREGATION_TYPE_MISSING');
  if(v==='topon')return 'topon';
  if(v==='tradplus')return 'tradplus';
  throw new LocalError('AGGREGATION_TYPE_INVALID');
}

export function projectRegion(title) {
  const match=String(title??'').normalize('NFKC').trim().match(/\(([^()]+)\)\s*$/u);
  return match?.[1]?.trim() || null;
}
export function chooseProjectVersion(candidates, project, region) {
  const matches=candidates.filter(c=>matchesProjectTitle(c.title,projectKey(project)) && (!region || projectRegion(c.title)===region));
  requireValue(matches.length===1,matches.length?'PROJECT_VERSION_AMBIGUOUS':'PROJECT_VERSION_NOT_FOUND');
  return matches[0];
}

function parts(name) {
  const m=String(name??'').normalize('NFKC').toUpperCase().match(/^([A-Z][A-Z0-9-]*?)(\d+)([A-Z]?)(?=$|\s|[（(])/);
  return m?{prefix:m[1],number:Number(m[2]),suffix:m[3]}:null;
}
export function recommendSource(apps, project) {
  const target=parts(projectKey(project));
  const candidates=apps.map(app=>({app,parsed:parts(app.name)})).filter(x=>x.parsed&&x.parsed.prefix===target.prefix);
  if(!candidates.length)return {source:null,reason:'SOURCE_NOT_FOUND'};
  candidates.sort((a,b)=>Math.abs(a.parsed.number-target.number)-Math.abs(b.parsed.number-target.number));
  const distance=Math.abs(candidates[0].parsed.number-target.number);
  if(candidates.filter(x=>Math.abs(x.parsed.number-target.number)===distance).length>1)return {source:null,reason:'SOURCE_AMBIGUOUS'};
  return {source:candidates[0].app,reason:null};
}

export function chooseProductionPlacement(units,format) {
  const matching=units.filter(u=>u.format===format);
  const production=matching.filter(u=>!/^\s*(?:test|测试)/i.test(String(u.name??'').normalize('NFKC')));
  if(production.length===1)return {unit:production[0],reason:null};
  return {unit:null,reason:production.length?'PLACEMENT_AMBIGUOUS':matching.length?'TEST_ONLY':'PLACEMENT_NOT_FOUND',candidates:matching};
}

// Caller supplies field-labeled cells for the matched project only; credentials
// and unrelated columns are never needed by this pure planning function.
export function planBlankFieldWrites(cells,values) {
  const writes=[];
  for(const [field,value] of Object.entries(values)) {
    requireValue(typeof value==='string'&&value.trim(),'BACKFILL_VALUE_MISSING');
    const matches=cells.filter(c=>c.field===field);
    requireValue(matches.length===1,'BACKFILL_FIELD_NOT_UNIQUE');
    const cell=matches[0],current=String(cell.value??'').trim();
    requireValue(!current||current===value,'BACKFILL_CONFLICT');
    if(!current)writes.push({address:cell.address,value});
  }
  return writes;
}

export function planEventPlacements(fields,units) {
  const writes=[],unmapped=[];
  const formats=new Set();
  for(const field of fields) {
    requireValue(!formats.has(field.format),'EVENT_FIELD_AMBIGUOUS');
    formats.add(field.format);
    const chosen=chooseProductionPlacement(units,field.format);
    if(!chosen.unit) { if(chosen.reason!=='PLACEMENT_NOT_FOUND')unmapped.push({format:field.format,reason:chosen.reason,units:chosen.candidates}); continue; }
    const current=String(field.value??'').trim();
    requireValue(!current||current===chosen.unit.id,'BACKFILL_CONFLICT');
    if(!current)writes.push({address:field.address,value:chosen.unit.id});
  }
  for(const format of new Set(units.map(u=>u.format)))if(!formats.has(format))unmapped.push({format,reason:'EVENT_FIELD_NOT_FOUND',units:units.filter(u=>u.format===format)});
  return {writes,unmapped};
}

export function chooseEventSheet(metadata,materialTitle,region) {
  requireValue(typeof region==='string' && region.trim().length>0,'PROJECT_REGION_REQUIRED');
  const material=String(materialTitle??'').normalize('NFKC').replace(/\s+/g,'');
  requireValue(material.endsWith('物料信息'),'MATERIAL_SHEET_TITLE_INVALID');
  const family=material.slice(0,-'物料信息'.length).toUpperCase();
  requireValue(/^[A-Z0-9-]+$/.test(family),'MATERIAL_SHEET_TITLE_INVALID');
  const escaped=family.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const marker=new RegExp(`(^|[^A-Z0-9])${escaped}($|[^A-Z0-9])`,'i');
  const found=metadata.filter(s=>{const title=String(s.title??'').normalize('NFKC').replace(/\s+/g,'');return title.includes('事件参数')&&title.includes(region.normalize('NFKC').replace(/\s+/g,''))&&marker.test(title);});
  requireValue(found.length===1,found.length?'EVENT_SHEET_NOT_UNIQUE':'EVENT_SHEET_NOT_FOUND');
  return found[0];
}

export function classifyEventField(label,platform) {
  requireValue(['topon','tradplus'].includes(platform),'PLATFORM_INVALID');
  const value=String(label??'').normalize('NFKC').toLowerCase().replace(/[\s_\-]/g,'');
  if(!value.includes(platform))return null;
  const patterns={interstitial:/插屏|interstitial|inter/,app_open:/开屏|splash|appopen/,native:/原生|native/,banner:/横幅|banner/,rewarded:/激励|reward/};
  const matched=Object.entries(patterns).filter(([,p])=>p.test(value));
  requireValue(matched.length<=1,'EVENT_FIELD_AMBIGUOUS');
  return matched[0]?.[0]??null;
}
