'use strict';
/* Excel lesen/schreiben (Hauptprozess). Nutzt ExcelJS. */
const ExcelJS = require('exceljs');
const crypto = require('crypto');
const fs = require('fs');

const MAX_ROWS = 50000, MAX_COLS = 200;

function cellOut(cell) {
  const nf = cell.numFmt || '';
  const val = cell.value;
  if (val === null || val === undefined) return null;
  let f = null, res = val;
  if (typeof val === 'object' && !(val instanceof Date)) {
    if ('formula' in val || 'sharedFormula' in val) {
      f = cell.formula || val.formula || null; res = val.result === undefined ? null : val.result;
    } else if ('richText' in val) res = val.richText.map((x) => x.text).join('');
    else if ('error' in val) return { t: 'e', v: val.error, nf };
    else if ('hyperlink' in val) res = val.text;
    else if ('text' in val) res = val.text;
  }
  if (f && typeof f === 'string') f = f.replace(/^=/, '');
  if (res && typeof res === 'object' && !(res instanceof Date) && 'error' in res) return { t: 'e', v: res.error, f, nf };
  if (res instanceof Date) { const n = res.getTime() / 86400000 + 25569; return { t: 'd', v: res.toISOString().slice(0, 10), n, f, nf }; }
  if (typeof res === 'number') return { t: 'n', v: res, f, nf };
  if (typeof res === 'boolean') return { t: 'b', v: res, f, nf };
  if (res === null || res === undefined) return f ? { t: 'n', v: null, f, nf } : null;
  return { t: 's', v: String(res), f, nf };
}

async function readWorkbook(path) {
  const buf = fs.readFileSync(path);
  const sha = crypto.createHash('sha256').update(buf).digest('hex');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const sheets = [];
  wb.eachSheet((ws) => {
    const maxRow = Math.min(ws.rowCount, MAX_ROWS), maxCol = Math.min(ws.columnCount, MAX_COLS);
    const rows = [];
    for (let r = 1; r <= maxRow; r++) {
      const row = ws.getRow(r); const arr = [];
      if (row.hasValues) for (let c = 1; c <= maxCol; c++) { const o = cellOut(row.getCell(c)); arr.push(o); }
      rows.push(arr.length ? arr : null);
    }
    sheets.push({ name: ws.name, rows, maxRow, maxCol, truncated: ws.rowCount > MAX_ROWS || ws.columnCount > MAX_COLS });
  });
  return { sheets, sha256: sha, size: buf.length };
}

function applyEdit(ws, e) {
  const cell = ws.getCell(e.addr);
  if (e.formula) cell.value = { formula: e.formula };
  else if (e.value === null || e.value === '') cell.value = null;
  else cell.value = e.value;
}

/** payload: {path, edits:[{sheet,addr,formula|value}], results:{head:[], rows:[[]]}, protocol:{head,rows}} */
async function writeCorrected(payload, outPath) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(payload.path);
  for (const e of payload.edits || []) { const ws = wb.getWorksheet(e.sheet); if (ws) applyEdit(ws, e); }
  const addTable = (name, data, widths) => {
    if (!data) return; const old = wb.getWorksheet(name); if (old) wb.removeWorksheet(old.id);
    const ws = wb.addWorksheet(name);
    ws.addRow(data.head); ws.getRow(1).font = { bold: true }; ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE6EEF2' } };
    for (const r of data.rows) ws.addRow(r);
    ws.columns.forEach((c, i) => { c.width = (widths && widths[i]) || 18; });
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    if (data.numFmts) data.numFmts.forEach((nf, i) => { if (nf) ws.getColumn(i + 1).numFmt = nf; });
  };
  addTable('KPI-Ergebnis', payload.results);
  addTable('Pruefprotokoll', payload.protocol, [22, 12, 46, 60, 40]);
  wb.calcProperties = Object.assign(wb.calcProperties || {}, { fullCalcOnLoad: true });
  await wb.xlsx.writeFile(outPath);
}

module.exports = { readWorkbook, writeCorrected };
