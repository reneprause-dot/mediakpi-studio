'use strict';
// Erzeugt eine Beispieldatei mit absichtlich eingebauten Fehlern (für Tests und zum Ausprobieren).
const ExcelJS = require('exceljs');
const path = require('path');

(async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Mediaplan');
  ws.getCell('A1').value = 'Mediaplan Herbst – Beispielkunde'; ws.getCell('A1').font = { bold: true, size: 14 };
  ws.getCell('A2').value = 'Stand: Dezember'; ws.getCell('K2').value = { formula: '#REF!+1' };
  const head = ['Kampagnenname', 'Einblendungen', 'Klicks', 'Mediakosten (netto)', 'Conversions', 'Umsatz', 'TKP', 'CTR', 'CPC', 'CVR', 'CPA', 'ROAS'];
  head.forEach((h, i) => { const c = ws.getCell(4, i + 1); c.value = h; c.font = { bold: true }; });
  const data = [
    ['Search Brand', 120000, 6000, 3000, 300, 15000],
    ['Display Prospecting', 900000, 4500, 5400, 90, 4500],
    ['Social Retargeting', 450000, 9000, 4050, 270, 13500],   // Z7: Impressions fehlen
    ['Video Pre-Roll', 600000, '1.234', 7200, 60, 3000],        // Z8: Klicks als Text
    ['Native', 300000, 2100, 1800, 42, 2100],                  // Z9: TKP-Formel falsch
    ['Programmatic', 800000, 3200, 4000, 64, 3200],            // Z10: CTR fest
    ['Affiliate', 100000, 5000, 2000, 150, 9000],              // Z11: CPC falsche Zeile
    ['Newsletter', 50000, 2500, 500, 0, 0],                    // Z12: CPA #DIV/0!
  ];
  data.forEach((d, i) => {
    const r = 5 + i;
    d.forEach((v, j) => { if (v !== null) ws.getCell(r, j + 1).value = v; });
    ws.getCell(r, 7).value = { formula: `D${r}/B${r}*1000` };
    ws.getCell(r, 8).value = { formula: `IFERROR(C${r}/B${r},"")` };
    ws.getCell(r, 9).value = { formula: `D${r}/C${r}` };
    ws.getCell(r, 10).value = { formula: `E${r}/C${r}` };
    ws.getCell(r, 11).value = { formula: `D${r}/E${r}` };
    ws.getCell(r, 12).value = { formula: `F${r}/D${r}` };
  });
  ws.getCell('B7').value = null;                                  // fehlende Impressions
  ws.getCell('G9').value = { formula: 'D9/B9' };                  // TKP ohne *1000
  ws.getCell('H10').value = 0.05;                                 // fester Wert
  ws.getCell('I11').value = { formula: 'D11/C10' };               // falscher Zeilenbezug
  ws.getCell('C6').value = 9000000;                               // Klicks > Impressions
  // Summenzeile
  ws.getCell('A13').value = 'Summe';
  ws.getCell('B13').value = { formula: 'SUM(B5:B12)' };
  ws.getCell('C13').value = { formula: 'SUM(C5:C11)' };           // Bereich zu klein
  ['D', 'E', 'F'].forEach((c) => (ws.getCell(c + '13').value = { formula: `SUM(${c}5:${c}12)` }));
  ws.getCell('G13').value = { formula: 'D13/B13*1000' };
  ws.getCell('H13').value = { formula: 'AVERAGE(H5:H12)' };       // Durchschnitt statt Summenbildung
  ws.getCell('I13').value = { formula: 'D13/C13' };
  ws.getCell('J13').value = { formula: 'E13/C13' };
  ws.getCell('K13').value = { formula: 'D13/E13' };
  ws.getCell('L13').value = { formula: 'F13/D13' };
  ws.columns.forEach((c) => (c.width = 18));
  const out = path.join(__dirname, 'sample-mediaplan.xlsx');
  await wb.xlsx.writeFile(out);
  console.log('geschrieben:', out);
})();
