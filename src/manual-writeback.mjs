import {sourceWorkbook} from './lark-local.mjs';
import {requireValue} from './storage.mjs';
import {matchesProjectTitle} from './planning.mjs';
import {classifyMaterialPlacementField,planProjectWriteback} from './iteration-writeback.mjs';

const text=v=>v===null||v===undefined?'':typeof v==='string'?v:String(v);
const norm=v=>text(v).normalize('NFKC').toUpperCase().replace(/[\s_-]/g,'');
function col(n){let s='';for(;n>0;n=Math.floor((n-1)/26))s=String.fromCharCode(65+(n-1)%26)+s;return s;}
function rowLimit(sheet){const n=sheet.row_count??sheet.grid_properties?.row_count??1000;requireValue(Number.isInteger(n)&&n>0&&n<=20000,'WORKBOOK_METADATA_INVALID');return n;}

// Resolve only the selected project, its schema labels, and destination cells.
// Never read an entire project column or unrelated account credentials.
export async function locateManualWriteback(sheets,project,platforms){
 const metadata=await sheets.metadata(sourceWorkbook),material=metadata.find(s=>s.sheet_id===project.sourceSheet);
 requireValue(material&&typeof project.sourceRef==='string','PROJECT_NOT_FOUND');
 const index=Number(project.sourceRef.split(':').at(-1));requireValue(Number.isInteger(index)&&index>=1,'PROJECT_SELECTION_CHANGED');
 const actual=text((await sheets.read(material.sheet_id,`${col(index+1)}1`,sourceWorkbook))[0]?.[0]).trim();
 requireValue(actual===text(project.sourceTitle).trim()&&matchesProjectTitle(actual,project.name),'PROJECT_SELECTION_CHANGED');
 const title=text(material.title).replace(/\s+/g,'');requireValue(title.endsWith('物料信息'),'MATERIAL_SHEET_TITLE_INVALID');
 const materialLabels=await sheets.read(material.sheet_id,`A1:A${rowLimit(material)}`,sourceWorkbook),materialCells=[];
 const keys=new Set(platforms.flatMap(p=>p==='topon'?['TOPONAPPID','TOPONAPPKEY']:['TRADPLUSAPPID']));
 for(let i=0;i<materialLabels.length;i++){
  const label=text(materialLabels[i]?.[0]);if(!keys.has(norm(label))&&!classifyMaterialPlacementField(label))continue;
  materialCells.push({label,address:`${col(index+1)}${i+1}`});
 }
 for(const k of keys)requireValue(materialCells.filter(c=>norm(c.label)===k).length===1,'BACKFILL_FIELD_NOT_UNIQUE');
 return {kind:'manual-material-v1',materialSheet:material.sheet_id,materialTitle:actual,materialColumn:index,materialCells};
}

export async function requireBlankManualApps(sheets,location,platforms){
 const keys=new Set(platforms.flatMap(p=>p==='topon'?['TOPONAPPID','TOPONAPPKEY']:['TRADPLUSAPPID']));
 for(const cell of location.materialCells)if(keys.has(norm(cell.label)))requireValue(!text((await sheets.read(location.materialSheet,cell.address,sourceWorkbook))[0]?.[0]).trim(),'BACKFILL_CONFLICT');
}

export async function writeManualResult(sheets,location,project,results){
 const platforms=Object.keys(results).filter(p=>['topon','tradplus'].includes(p));
 requireValue(platforms.length>0,'RESULT_COUNT_MISMATCH');
 const fresh=await locateManualWriteback(sheets,project,platforms);
 requireValue(JSON.stringify(fresh)===JSON.stringify(location),'DESTINATION_CHANGED');
 async function hydrate(sheet,cells){const out=[];for(const c of cells)out.push({...c,value:text((await sheets.read(sheet,c.address,sourceWorkbook))[0]?.[0])});return out;}
 const materialCells=await hydrate(location.materialSheet,location.materialCells);
 const pending=[],unmapped=[];
 for(const platform of platforms){
  const result=results[platform],plan=planProjectWriteback({platform,result,materialCells});
  pending.push(...plan.materialWrites.map(w=>({...w,sheet:location.materialSheet,platform})));
  unmapped.push(...plan.unmapped.map(item=>({...item,platform})));
 }
 const grouped=new Map();for(const w of pending){const key=`${w.sheet}:${w.address}`;if(!grouped.has(key))grouped.set(key,[]);grouped.get(key).push(w);}
 const writes=[];
 for(const items of grouped.values()){
  if(items.length===1){writes.push(items[0]);continue;}
  for(const item of items){const units=(results[item.platform]?.units??[]).filter(u=>item.value===u.id||item.value.includes(u.id));unmapped.push({location:'material',reason:'PLACEMENT_FIELD_AMBIGUOUS',platform:item.platform,units});}
 }
 for(const w of writes)requireValue(!text((await sheets.read(w.sheet,w.address,sourceWorkbook))[0]?.[0]).trim(),'DESTINATION_CHANGED');
 if(writes.length){
  requireValue(writes.length<=100,'WRITE_LIMIT_EXCEEDED');
  const payload=writes.map(w=>({sheet_id:w.sheet,range:w.address,cells:[[{value:w.value,cell_styles:{number_format:'@',word_wrap:'auto-wrap'}}]]}));
  await sheets.command(['sheets','+cells-set','--url',sourceWorkbook,'--sheet-id',location.materialSheet,'--writes','-','--allow-overwrite=false','--as','user'],payload);
  for(const w of writes)requireValue(text((await sheets.read(w.sheet,w.address,sourceWorkbook))[0]?.[0])===w.value,'SHEET_READBACK_FAILED');
 }
 return {url:sourceWorkbook+'?sheet='+location.materialSheet,unmapped};
}
