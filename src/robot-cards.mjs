const esc=value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const md=content=>({tag:'markdown',content});
export function robotErrorDetail(code){
 if(code==='AGGREGATION_TYPE_MISSING')return '物料信息表的聚合类型为空，请填写 TopOn 或 TradPlus 后重新提交。';
 if(code==='AGGREGATION_TYPE_INVALID')return '物料信息表的聚合类型无法识别，请检查是否填写 TopOn 或 TradPlus。';
 return code;
}
export function robotProgressCard({title='机器人同步',status,project,source,detail=''}){const lines=[`**${esc(status)}**`];if(project)lines.push(`项目：${esc(project)}`);if(source)lines.push(`复制来源：${esc(source)}`);else if(source===null)lines.push('复制来源：无');if(detail)lines.push(esc(detail));return {schema:'2.0',config:{width_mode:'default',enable_forward:false},header:{title:{tag:'plain_text',content:title},template:status==='失败'?'red':'blue'},body:{direction:'vertical',vertical_spacing:'12px',elements:[md(lines.join('\n'))]}};}
export function robotTerminalCard({entry,view,errorCode}){const result=view?.results??{},rows=[];for(const [platform,item] of Object.entries(result)){if(!item||typeof item!=='object')continue;rows.push(`**${esc(platform)}** 应用 ID：${esc(item.appId||'未取得')}`);if(platform==='topon'&&item.appKey)rows.push(`TopOn App Key：${esc(item.appKey)}`);for(const unit of item.units??[])rows.push(`广告位 ${esc(unit.name)}：${esc(unit.id)}`);}if(errorCode)rows.push(`错误码：${esc(errorCode)}`);rows.push(`物料信息表回填：${view?.sheet?'已完成或已进入回填检查':'未完成'}`);return robotProgressCard({title:'机器人创建结果',status:view?.status==='SUCCESS'?'已完成':'需处理',project:entry.project,source:entry.source,detail:rows.join('\n')});}
