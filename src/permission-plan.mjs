export const requiredUserScopes=Object.freeze([
  'sheets:spreadsheet:read',
  'sheets:spreadsheet:write_only',
  'wiki:node:read',
  'offline_access',
]);
export const authorizationScope=requiredUserScopes.join(' ');
export const purposeByScope=Object.freeze({
  'sheets:spreadsheet:read':'读取项目资料、模板结构，并核对回填结果',
  'sheets:spreadsheet:write_only':'回填应用和广告位 ID，复制模板格式',
  'wiki:node:read':'将指定 /wiki/ 链接解析到其实际电子表格，不编辑或管理知识库',
  offline_access:'允许本机 CLI 续期用户令牌，减少到期后反复授权',
});
