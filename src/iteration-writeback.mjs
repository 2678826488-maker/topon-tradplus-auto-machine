import { requireValue } from './storage.mjs';
import { planBlankFieldWrites } from './iteration-matching.mjs';

const normalized=x=>String(x??'').normalize('NFKC').toUpperCase().replace(/[\s_\-]/g,'');
const testName=name=>/^\s*(?:test|测试)/i.test(String(name??'').normalize('NFKC'));
const testLabel=label=>/测试|test/i.test(String(label??'').normalize('NFKC'));
export function classifyMaterialPlacementField(label) {
  const value=String(label??'').normalize('NFKC');
  if(!/广告位/i.test(value)||!/正式|测试|test/i.test(value))return null;
  const candidates=Object.entries({interstitial:/插屏|interstitial|inter/i,app_open:/开屏|splash|app\s*open/i,native:/原生|native/i,banner:/横幅|banner/i,rewarded:/激励|reward/i}).filter(([,pattern])=>pattern.test(value));
  return candidates.length===1?{format:candidates[0][0],isTest:testLabel(value)}:null;
}

function planPlacementCells(cells,units,location) {
  const groups=new Map(),writes=[],unmapped=[];
  for(const unit of units){
    requireValue(typeof unit?.id==='string'&&unit.id&&typeof unit.name==='string'&&unit.name.trim()&&typeof unit.format==='string','PLACEMENT_RESULT_INVALID');
    const key=`${unit.format}:${testName(unit.name)}`;
    if(!groups.has(key))groups.set(key,[]);groups.get(key).push(unit);
  }
  for(const [key,items] of groups){
    const matches=cells.filter(cell=>`${cell.format}:${cell.isTest}`===key);
    if(matches.length!==1){unmapped.push({location,reason:matches.length?'PLACEMENT_FIELD_AMBIGUOUS':'PLACEMENT_FIELD_NOT_FOUND',units:items});continue;}
    const value=items.length===1?items[0].id:items.map(unit=>`${unit.name}：${unit.id}`).join('\n');
    const current=String(matches[0].value??'').trim();
    if(current&&current!==value){unmapped.push({location,reason:'PLACEMENT_FIELD_CONFLICT',units:items});continue;}
    if(!current)writes.push({address:matches[0].address,value});
  }
  return {writes,unmapped};
}

export function planProjectWriteback({platform,result,materialCells}) {
  requireValue(['topon','tradplus'].includes(platform),'PLATFORM_INVALID');
  requireValue(typeof result?.appId==='string'&&result.appId,'APP_ID_REQUIRED');
  const fieldNames=platform==='topon'?{appId:'TOPONAPPID',appKey:'TOPONAPPKEY'}:{appId:'TRADPLUSAPPID'};
  const values=platform==='topon'?{appId:result.appId,appKey:result.appKey}:{appId:result.appId};
  const material=Object.entries(fieldNames).map(([field,label])=>{
    const found=materialCells.filter(cell=>normalized(cell.label)===label);
    requireValue(found.length===1,'BACKFILL_FIELD_NOT_UNIQUE');
    return {...found[0],field};
  });
  const materialWrites=planBlankFieldWrites(material,values),units=result.units??[];
  const materialFields=materialCells.flatMap(cell=>{const match=classifyMaterialPlacementField(cell.label);return match?[{...cell,...match}]:[];});
  const materialPlacements=planPlacementCells(materialFields,units,'material');
  return {materialWrites:[...materialWrites,...materialPlacements.writes],unmapped:materialPlacements.unmapped};
}
