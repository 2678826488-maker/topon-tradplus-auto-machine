export function entryCard(url, mode='synthetic') {
  if (!/^http:\/\/127\.0\.0\.1:8787\/#[-\w]{43}$/.test(url)) throw new Error('ENTRY_URL_INVALID');
  return {
    schema: '2.0', config: { width_mode: 'default', update_multi: true, enable_forward: false },
    header: { title: { tag:'plain_text',content:'TopOn / TradPlus 创建助手' }, template:'blue' },
    body: { direction:'vertical', vertical_spacing:'12px', elements:[
      { tag:'column_set', flex_mode:'none', background_style:'blue-50', columns:[{tag:'column',width:'weighted',weight:1,padding:'12px',elements:[
        {tag:'markdown',content:'**本人专属提交入口**\n基础信息 → 选择来源 → 确认规则 → 结果回填'},
      ]}] },
      {tag:'markdown',text_size:'notation',content:mode==='live'?'请在运行助手的本人电脑打开。绑定本人账号、核对项目和创建规则后执行真实创建；结果回填测试表单2并同步本机工作台。入口 5 分钟内有效。':'当前为合成自测版本。请在运行助手的本机打开；不填写真实 Key，不创建真实资源。入口 5 分钟内有效。'},
      {tag:'button',type:'primary_filled',width:'fill',text:{tag:'plain_text',content:mode==='live'?'打开本人创建表单':'打开本机合成测试表单'},behaviors:[{type:'open_url',default_url:url}]},
    ] },
  };
}
export function shouldRespond(event, botId, groupId, startedAt) {
  if (event?.type !== 'im.message.receive_v1' || event.sender_type !== 'user' || event.message_type !== 'text' || event.chat_type !== 'group' || event.chat_id !== groupId) return false;
  if (!Array.isArray(event.mentions) || !event.mentions.some(m => m.id === botId)) return false;
  if (!/^om_[\w-]+$/.test(event.message_id) || !/^ou_[\w-]+$/.test(event.sender_id)) return false;
  const timestamp = Number(event.create_time);
  if (!Number.isFinite(timestamp) || timestamp < startedAt - 10_000 || timestamp > Date.now() + 60_000) return false;
  let content = event.content;
  if (typeof content !== 'string') return false;
  for (const mention of event.mentions) {
    if (typeof mention.key === 'string') content = content.replaceAll(mention.key, '');
    if (typeof mention.name === 'string') content = content.replaceAll(`@${mention.name}`, '');
  }
  return content.trim() === '创建';
}
