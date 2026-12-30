import { spawn } from 'node:child_process';
import {sharedRequest} from './request-gate.mjs';
import { cliEntry } from './safe-cli.mjs';
import { LocalError, requireValue } from './storage.mjs';
import { projectKey,matchesProjectTitle } from './planning.mjs';

export const sourceWorkbook='https://mkg2yfdvwq.feishu.cn/wiki/IeM6wEgcTi323WkpbSGcs9kknie';
export const workbook='https://mkg2yfdvwq.feishu.cn/wiki/DuMNwQnOci3wTKkYsAMcc3LnnDa';
const destination='xtnsG6';
export function classifyLarkError(stderr,stdout){
 for(const text of [stderr,stdout]){
  try{
   const raw=JSON.parse(text);const t=raw.error?.type,sub=raw.error?.subtype;
   const summary=JSON.stringify(raw.error??{}).toLowerCase();
   // Structured subtype wins; login hints can contain the word scope.
   if(['missing_scope','app_scope_not_applied','insufficient_scope'].includes(sub)||Array.isArray(raw.error?.missing_scopes))return 'LARK_SCOPE_REQUIRED';
   if(sub==='token_missing'||sub==='user_authorization_required')return 'LARK_LOGIN_REQUIRED';
   if(summary.includes('expired')||summary.includes('refresh'))return 'LARK_USER_REAUTHORIZE';
   if(summary.includes('workspace')||summary.includes('bind'))return 'LARK_WORKSPACE_BINDING_REQUIRED';
   if(t==='authorization'&&summary.includes('scope'))return 'LARK_SCOPE_REQUIRED';
   if(t==='authorization'||t==='authentication')return 'LARK_LOGIN_REQUIRED';   if(t==='validation')return 'LARK_ARGUMENT_INVALID';
   if(t==='network')return 'LARK_NETWORK_FAILED';
   if(t==='api')return 'LARK_API_REJECTED';
  }catch{}
 }
 // Some CLI transport failures are emitted as plain text rather than JSON.
 // This classification does not retry writes; only Sheets.readCommand retries.
 if(/\b(?:ETIMEDOUT|ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN)\b|\btimed?\s*out\b|\btimeout\b|\bconnection reset\b/i.test(`${stderr}\n${stdout}`))return 'LARK_NETWORK_FAILED';
 return 'LARK_REQUEST_FAILED';
}
export async function cli(args,input,timeout=60000){
 // Reads and card operations share one local Feishu lane. Wait for the lane
 // instead of failing a submitted job during a short overlap with another
 // assistant session; this does not increase concurrency or replay writes.
 return sharedRequest('feishu-api',()=>cliUngated(args,input,timeout),{gapMs:400,waitMs:120000,leaseMs:timeout+30000});
}
async function cliUngated(args,input,timeout=60000){
  return new Promise((resolve,reject)=>{
    const p=spawn(process.execPath,[cliEntry,...args],{windowsHide:true,stdio:['pipe','pipe','pipe'],cwd:new URL('../',import.meta.url),env:{...process.env,LARKSUITE_CLI_NO_UPDATE_NOTIFIER:'1',LARKSUITE_CLI_NO_SKILLS_NOTIFIER:'1'}});
    let out='',oversize=false,err='';
    p.stdout.on('data',d=>{if(out.length<22_000_000)out+=d;else oversize=true;});p.stderr.on('data',d=>{if(err.length<100000)err+=d;});p.stdin.on('error',()=>{});
    p.on('error',()=>reject(new LocalError('LARK_CLI_UNAVAILABLE')));
    const timer=setTimeout(()=>reject(new LocalError('LARK_RESULT_UNKNOWN')),timeout);timer.unref();
    p.on('close',async code=>{
      clearTimeout(timer);
      try{
        requireValue(code===0&&!oversize,'LARK_REQUEST_FAILED');const v=JSON.parse(out);requireValue(v.ok===true,'LARK_REQUEST_FAILED');resolve(v);
      }catch(e){
        const classification=classifyLarkError(err,out);
        // CLI output may contain credentials or business content. Keep only the
        // fixed error classification and do not persist raw process output.
        reject(new LocalError(classification));
      }
    });p.stdin.end(input===undefined?'':JSON.stringify(input));
  });
}
function walk(v){return v&&typeof v==='object'?[v,...Object.values(v).flatMap(walk)]:[];}
export function workbookMetadata(value){
  const entries=walk(value.data).filter(o=>typeof o.sheet_id==='string'&&typeof(o.title??o.sheet_name??o.name)==='string');
  const byId=new Map();for(const o of entries){const item={...o,title:o.title??o.sheet_name??o.name};requireValue(!byId.has(item.sheet_id),'WORKBOOK_METADATA_AMBIGUOUS');byId.set(item.sheet_id,item);}
  requireValue(byId.size>0,'WORKBOOK_METADATA_INVALID');return [...byId.values()];
}
export function tableRows(v){
  requireValue(!walk(v).some(o=>o.truncated===true||o.complete===false||o.has_more===true),'SHEET_TRUNCATED');
  const candidates=walk(v.data).filter(o=>Array.isArray(o.columns)&&Array.isArray(o.data)&&o.data.every(Array.isArray));
  requireValue(candidates.length===1,'SHEET_SHAPE_UNSUPPORTED');return candidates[0].data;
}
function col(n){let s='';for(;n>0;n=Math.floor((n-1)/26))s=String.fromCharCode(65+(n-1)%26)+s;return s;}
function text(v){return v===null||v===undefined?'':typeof v==='string'?v:String(v);}
const adTypeLabels={
  topon:{native:'native',interstitial:'interstitial',app_open:'splash',banner:'banner',rewarded:'rewarded_video'},
  tradplus:{native:'原生',interstitial:'插屏',app_open:'开屏',banner:'横幅',rewarded:'激励视频'},
};
export function adTypeLabel(platform,format){
  const label=adTypeLabels[platform]?.[format];
  requireValue(typeof label==='string'&&label.length>0,'AD_TYPE_UNSUPPORTED');
  return label;
}
export function planExistingTypeBackfill(grid,projectName,results){
  requireValue(text(grid[0]?.[0]).trim()==='项目名称'&&text(grid[0]?.[1]).trim()===projectName&&
    text(grid[2]?.[2]).trim()==='广告单元类型'&&text(grid[2]?.[3]).trim()==='广告单元名称'&&
    text(grid[2]?.[4]).trim()==='广告id','BACKFILL_LAYOUT_MISMATCH');
  requireValue(results?.topon?.units?.length===2&&results?.tradplus?.units?.length===4,'BACKFILL_RESULT_MISMATCH');
  const writes=[];let rowNumber=4;
  for(const platform of ['topon','tradplus']){
    const result=results[platform];
    for(let index=0;index<result.units.length;index++,rowNumber++){
      const unit=result.units[index],row=grid[rowNumber-1]||[];
      requireValue(text(row[0]).trim()===(index===0?`${platform}应用Id`:'')&&
        text(row[1]).trim()===(index===0?result.appId:'')&&
        text(row[3]).trim()===unit.name&&text(row[4]).trim()===unit.id,'BACKFILL_ROW_MISMATCH');
      const label=adTypeLabel(platform,unit.format),current=text(row[2]).trim();
      requireValue(!current||current===label,'BACKFILL_TYPE_CONFLICT');
      if(!current)writes.push({sheet_id:destination,range:`C${rowNumber}`,cells:[[{value:label,cell_styles:{number_format:'@',word_wrap:'auto-wrap'}}]]});
    }
  }
  return writes;
}
export function projectFields(grid,index){
  const fields={},wanted=new Set(['正式包名','商店url','域名','官网地址','隐私政策地址']);
  for(const row of grid){const label=text(row[0]).trim();if(wanted.has(label)){requireValue(!Object.hasOwn(fields,label),'PROJECT_FIELD_DUPLICATE');fields[label]=text(row[index]).trim();}}
  return fields;
}
export class Sheets {
  constructor({command=cli,readAttempts=6,retryDelayMs=1000,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}){
    this.command=command;this.readAttempts=readAttempts;this.retryDelayMs=retryDelayMs;this.sleep=sleep;
  }
  async readCommand(args){
    for(let attempt=1;;attempt++){
      try{return await this.command(args);}
      catch(e){
        // A local timeout may leave the CLI process running. Do not replay an
        // unknown request while its outcome and lifecycle are unresolved.
        const retryable=e instanceof LocalError&&e.code==='LARK_NETWORK_FAILED';
        if(!retryable||attempt>=this.readAttempts)throw e;
        if(this.retryDelayMs>0)await this.sleep(Math.min(this.retryDelayMs*3**(attempt-1),20000));
      }
    }
  }
  async metadata(url=sourceWorkbook){const v=await this.readCommand(['sheets','+workbook-info','--url',url,'--as','user']);return workbookMetadata(v);}
  async read(sheetId,range,url=sheetId===destination?workbook:sourceWorkbook){const v=await this.readCommand(['sheets','+table-get','--url',url,'--sheet-id',sheetId,'--as','user','--no-header','--max-chars','20000000',...(range?['--range',range]:[])]);return tableRows(v);}
  async project(input,selection){
    const name=projectKey(input),meta=await this.metadata();
    // Prefer a matching worksheet family. A composite title such as PT-RL
    // also covers RL projects; when titles do not encode the project prefix,
    // search the remaining header rows before reporting a missing project.
    const families=meta.map(sheet=>{
      const title=text(sheet.title??sheet.name).replace(/\s+/g,'');
      const family=title.endsWith('物料信息')?title.slice(0,-'物料信息'.length).toUpperCase():'';
      const alias=family.includes('-')?family.split('-').at(-1):'';
      const rank=family&&name.startsWith(family)?family.length:alias&&name.startsWith(alias)?alias.length:0;
      return {sheet,rank};
    });
    const longest=Math.max(0,...families.map(x=>x.rank));
    const preferred=families.filter(x=>x.rank===longest&&x.rank>0).map(x=>x.sheet);
    const fallback=meta.filter(sheet=>!preferred.includes(sheet));
    const candidates=[];
    const scan=async sheets=>{for(const sheet of sheets){
      const columns=sheet.column_count??sheet.col_count??sheet.grid_properties?.column_count??702;
      requireValue(Number.isInteger(columns)&&columns>0&&columns<=5000,'WORKBOOK_METADATA_INVALID');
      const header=(await this.read(sheet.sheet_id,`A1:${col(columns)}1`))[0]??[];
      for(let index=1;index<header.length;index++)if(matchesProjectTitle(header[index],name))candidates.push({ref:`${sheet.sheet_id}:${index}`,title:text(header[index]),sheetTitle:sheet.title,sheetId:sheet.sheet_id,index,sheet});
    }};
    await scan(preferred);
    if(!candidates.length)await scan(fallback);
    requireValue(candidates.length>0,'PROJECT_NOT_FOUND');
    if(candidates.length>1&&!selection)return {selectionRequired:true,choices:candidates.map(({ref,title,sheetTitle})=>({id:ref,name:`${title} · ${sheetTitle} · ${ref}`}))};
    const chosen=selection?candidates.find(c=>c.ref===selection):candidates[0];requireValue(chosen,'PROJECT_SELECTION_CHANGED');
    // Read only the schema-label column and the named cells needed for app
    // creation. Never fetch an entire project column, which may contain keys.
    const rowLimit=chosen.sheet.row_count??chosen.sheet.grid_properties?.row_count??1000;
    requireValue(Number.isInteger(rowLimit)&&rowLimit>0&&rowLimit<=20000,'WORKBOOK_METADATA_INVALID');
    const labels=await this.read(chosen.sheetId,`A1:A${rowLimit}`);
    const wanted=new Set(['正式包名','商店url','域名']);const addresses=new Map();
    labels.forEach((row,i)=>{const label=text(row?.[0]).trim();if(wanted.has(label)){requireValue(!addresses.has(label),'PROJECT_FIELD_DUPLICATE');addresses.set(label,`${col(chosen.index+1)}${i+1}`);}});
    const fields={};
    for(const [label,address] of addresses)fields[label]=text((await this.read(chosen.sheetId,address))[0]?.[0]).trim();
    const pkg=fields['正式包名'],url=fields['商店url']||'';
    requireValue(pkg,'PROJECT_REQUIRED_FIELDS_MISSING');
    requireValue(/^[A-Za-z][\w]*(?:\.[\w]+)+$/.test(pkg),'PACKAGE_INVALID');
    return {name,package:pkg,store:'Google Play',store_url:url,domain:fields['域名']||'',website:'',privacy_url:'',sourceSheet:chosen.sheetId,sourceRef:chosen.ref,sourceTitle:chosen.title};
  }
  async planLocation(toponCount,tpCount){
    const meta=await this.metadata(workbook);requireValue(meta.some(s=>s.sheet_id===destination),'DESTINATION_NOT_FOUND');
    const grid=await this.read(destination);
    const column=1;
    const lastUsed=grid.reduce((last,row,index)=>row.slice(0,5).some(value=>text(value).trim())?index+1:last,0);
    const startRow=lastUsed===0?1:lastUsed+3;
    const allocatedTopon=toponCount>0?Math.max(toponCount,2):0;
    const rows=3+allocatedTopon+tpCount;
    const rect=`A${startRow}:E${startRow+rows-1}`;
    // Require available grid rather than silently insert into shared sheet.
    const m=meta.find(s=>s.sheet_id===destination);const maxCols=m.column_count??m.col_count??m.grid_properties?.column_count;
    if(typeof maxCols==='number')requireValue(column+4<=maxCols,'DESTINATION_COLUMNS_EXHAUSTED');
    const maxRows=m.row_count??m.grid_properties?.row_count;
    if(typeof maxRows==='number')requireValue(startRow+rows-1<=maxRows,'DESTINATION_ROWS_EXHAUSTED');
    return {column,startRow,rows,toponCount:allocatedTopon,tpCount,range:rect,
      baseline:Array.from({length:rows},(_,r)=>Array.from({length:5},(_,c)=>text(grid[startRow+r-1]?.[c]))),template:startRow===1};
  }
  async writeResult(location,project,results){
    requireValue(Array.isArray(location.baseline)&&location.baseline.length===location.rows&&location.baseline.every(row=>Array.isArray(row)&&row.length===5),'SHEET_LAYOUT_CHANGED');
    const startRow=location.startRow??1;
    const grid=await this.read(destination);
    const rows=[['项目名称',project.name,'','',''],['','','','',''],['adjust识别号','','广告单元类型','广告单元名称','广告id']];
    const topCount=location.toponCount??results.topon?.units?.length??0;
    const tpCount=location.tpCount??results.tradplus?.units?.length??0;
    for(const [p,count] of [['topon',topCount],['tradplus',tpCount]]){
      const result=results[p],units=result?.units??[];
      requireValue(units.length<=count,'RESULT_COUNT_MISMATCH');
      if(p==='topon'&&result)requireValue(typeof result.appKey==='string'&&result.appKey.trim(),'TOPON_APP_KEY_REQUIRED');
      for(let i=0;i<count;i++){
        const u=units[i];
        const label=i===0&&result?`${p}应用Id`:p==='topon'&&i===1&&result?'TopOn App Key':'';
        const value=i===0?result?.appId??'':p==='topon'&&i===1?result?.appKey??'':'';
        rows.push([label,value,u?adTypeLabel(p,u.format):'',u?.name??'',u?.id??'']);
      }
    }
    requireValue(rows.length===location.rows,'RESULT_COUNT_MISMATCH');
    const writes=[];
    rows.forEach((row,r)=>row.forEach((value,c)=>{
      if((r===0&&c>1)||(r===1)||(r===2&&c===1))return; // preserve merged title area and adjust cell
      if(!value&&!(results.tradplus?.skipped&&r>=3+topCount&&c>=2))return;
      writes.push({sheet_id:destination,range:`${col(location.column+c)}${startRow+r}`,cells:[[{value:String(value),cell_styles:{number_format:'@',word_wrap:'auto-wrap'}}]]});
    }));
    const expected=new Map(writes.map(w=>[w.range,w.cells[0][0].value]));let allApplied=true;
    for(let r=0;r<location.rows;r++)for(let c=0;c<5;c++){
      const address=`${col(location.column+c)}${startRow+r}`,current=text(grid[startRow+r-1]?.[location.column+c-1]),old=location.baseline[r][c],desired=expected.get(address);
      requireValue(current===old||(desired!==undefined&&current===desired),'DESTINATION_CHANGED');
      if(desired!==undefined&&current!==desired)allApplied=false;
    }
    // If the last response was lost after a successful write, readback settles it.
    if(allApplied)return workbook+'?sheet='+destination;
    if(!location.template)await this.command(['sheets','+range-copy','--url',workbook,'--sheet-id',destination,'--source-range','A1:E9','--target-range',`${col(location.column)}${startRow}`,'--paste-type','formats','--as','user']);
    await this.command(['sheets','+cells-set','--url',workbook,'--sheet-id',destination,'--writes','-','--as','user'],writes);
    const check=await this.read(destination);
    for(const w of writes){const match=w.range.match(/^([A-Z]+)(\d+)$/);let c=0;for(const ch of match[1])c=c*26+ch.charCodeAt(0)-64;requireValue(text(check[Number(match[2])-1]?.[c-1])===w.cells[0][0].value,'SHEET_READBACK_FAILED');}
    return workbook+'?sheet='+destination;
  }
}

