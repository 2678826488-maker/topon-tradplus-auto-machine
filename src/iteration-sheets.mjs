import { Sheets, sourceWorkbook } from './lark-local.mjs';
import { projectKey } from './planning.mjs';
import { platformFromField } from './iteration-matching.mjs';
import { requireValue } from './storage.mjs';

// Robot-only adapter. It reuses the existing safe Sheets reader and reads only
// the schema labels plus the single project column needed to resolve the
// aggregation type; it never returns credentials or unrelated cell contents.
export class IterationSheets {
  constructor({ command, sheets, sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms)) } = {}) { this.sheets = sheets??new Sheets({ command }); this.sleep=sleep; }

  async projectForIteration(input) {
    const project = await this.sheets.project(projectKey(input));
    const ref = String(project.sourceRef ?? '');
    const [sheetId, indexText] = ref.split(':');
    const index = Number(indexText);
    requireValue(sheetId && Number.isInteger(index) && index >= 1, 'PROJECT_SOURCE_REF_INVALID');
    const meta = await this.sheets.metadata(sourceWorkbook);
    const sheet = meta.find(item => item.sheet_id === sheetId);
    requireValue(sheet, 'PROJECT_SHEET_NOT_FOUND');
    const rowLimit = sheet.row_count ?? sheet.grid_properties?.row_count ?? 1000;
    const labels = await this.sheets.read(sheetId, `A1:A${rowLimit}`, sourceWorkbook);
    let aggregationRow = -1;
    for (let row = 0; row < labels.length; row++) {
      if (String(labels[row]?.[0] ?? '').trim() === '聚合类型') {
        requireValue(aggregationRow < 0, 'PROJECT_FIELD_DUPLICATE');
        aggregationRow = row + 1;
      }
    }
    const col = n => { let s = ''; for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s; return s; };
    const address=`${col(index + 1)}${aggregationRow}`;
    let value;
    for(const delay of aggregationRow > 0 ? [0,5000,10000,20000] : []){
      if(delay)await this.sleep(delay);
      value=(await this.sheets.read(sheetId,address,sourceWorkbook))[0]?.[0];
      if(value!==undefined&&value!==null&&String(value).trim())break;
    }
    let platform;
    if (value === undefined || value === null || !String(value).trim()) {
      const fields = labels.map(row => String(row?.[0] ?? '').normalize('NFKC').toUpperCase().replace(/[\s_\-]+/g, ''));
      const top = fields.some(field => /^TOPON(?:APP)?(?:ID|KEY)$/.test(field));
      const trad = fields.some(field => /^TRADPLUS(?:APP)?(?:ID|KEY)$/.test(field));
      if (top !== trad) platform = top ? 'topon' : 'tradplus';
      else platform = platformFromField(value);
    } else platform = platformFromField(value);
    return { ...project, platform, selectionRequired: false };
  }
}
