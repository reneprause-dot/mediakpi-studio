'use strict';
const assert = require('assert');
const path = require('path');
const K = require('../renderer/engine.js');
const METHODS = require('../renderer/methods-default.js');
const { readWorkbook } = require('../xlsx-io.js');

let fails = 0;
const t = (name, fn) => { try { fn(); console.log('  ok  ', name); } catch (e) { fails++; console.log('  FAIL', name, '\n       ', e.message); } };

(async () => {
  console.log('Ausdrücke');
  t('TKP rechnen', () => assert.strictEqual(K.evalAst(K.parseExpr('cost / impressions * 1000'), { cost: 50, impressions: 10000 }), 5));
  t('Division durch 0 → null', () => assert.strictEqual(K.evalAst(K.parseExpr('a / b'), { a: 1, b: 0 }), null));
  t('Excel-Text mit Absicherung', () => assert.strictEqual(K.buildExcelFormula(K.parseExpr('cost / impressions * 1000'), (k) => ({ cost: 'D5', impressions: 'B5' }[k])), 'IF(B5=0,"",D5/B5*1000)'));
  t('Klammern korrekt', () => assert.strictEqual(K.buildExcelFormula(K.parseExpr('a / (b + c)'), (k) => k.toUpperCase()), 'IF((B+C)=0,"",A/(B+C))'));
  t('Excel-Formel auswerten', () => { const ast = K.parseExcel('IFERROR(D5/B5*1000,"")'); assert.strictEqual(K.evalXl(ast, { getCell: (c, r) => (c === 4 ? 50 : 10000) }), 5); });
  t('Excel #DIV/0!', () => { const v = K.evalXl(K.parseExcel('A1/B1'), { getCell: (c) => (c === 1 ? 1 : 0) }); assert.ok(v instanceof K.XlErr && v.code === '#DIV/0!'); });
  t('relForm gleich über Zeilen', () => assert.strictEqual(K.relForm('D5/B5*1000', 5, 7), K.relForm('D9/B9*1000', 9, 7)));
  t('shiftRows', () => assert.strictEqual(K.shiftRows('D5/$B$2*1000', 3), 'D8/$B$2*1000'));
  t('Zahl aus Text', () => { assert.strictEqual(K.parseLooseNumber('1.234,50 €').value, 1234.5); assert.strictEqual(K.parseLooseNumber('1.234').value, 1234); assert.strictEqual(K.parseLooseNumber('abc'), null); });
  t('Header-Ähnlichkeit', () => { assert.ok(K.headerScore('Einblendungen', 'Einblendungen') === 1); assert.ok(K.headerScore('Mediakosten (netto)', 'Mediakosten') > 0.7); assert.ok(K.headerScore('Kosten pro Klick', 'Kosten') < K.headerScore('Kosten pro Klick', 'Kosten pro Klick')); });

  console.log('Beispieldatei');
  const wbk = await readWorkbook(path.join(__dirname, 'sample-mediaplan.xlsx'));
  const ws = wbk.sheets[0];
  const m = METHODS[0];
  const hr = K.detectHeaderRow(ws, m);
  t('Kopfzeile = 4', () => assert.strictEqual(hr, 4));
  const mapping = K.autoMap(ws, hr, m);
  const byKey = {}; Object.entries(mapping.cols).forEach(([c, k]) => { if (k) byKey[k] = +c; });
  t('Spalten erkannt', () => assert.deepStrictEqual(byKey, { kampagne: 1, impressions: 2, clicks: 3, cost: 4, conversions: 5, revenue: 6, tkp: 7, ctr: 8, cpc: 9, cvr: 10, cpa: 11, roas: 12 }));
  const res = K.analyze(ws, m, mapping);
  const at = (a) => res.issues.filter((i) => K.addr(i.r, i.c) === a).map((i) => i.type);
  console.log('   Issues:', res.issues.map((i) => (i.r ? K.addr(i.r, i.c) : '–') + ':' + i.type).join(', '));
  t('B7 fehlt', () => assert.ok(at('B7').includes('missing')));
  t('C8 Text', () => assert.ok(at('C8').includes('type')));
  t('G9 Formel weicht ab', () => assert.ok(at('G9').includes('formula-dev')));
  t('H10 fester Wert', () => assert.ok(at('H10').includes('hardcoded') || at('H10').includes('value-dev')));
  t('I11 Formel/Wert falsch', () => assert.ok(at('I11').some((x) => ['formula-inconsistent', 'value-dev', 'formula-dev'].includes(x))));
  t('K12 #DIV/0!', () => assert.ok(at('K12').includes('formula-error')));
  t('C6 Plausibilität', () => assert.ok(res.issues.some((i) => i.type === 'plausibility' && i.r === 6)));
  t('C13 Summe falsch', () => assert.ok(at('C13').includes('total-sum')));
  t('H13 Summenzeilen-Kennzahl', () => assert.ok(at('H13').includes('total-ratio')));
  t('K2 #REF! außerhalb', () => assert.ok(at('K2').includes('formula-error')));
  t('saubere Zeile 5 ohne Befund', () => assert.strictEqual(res.issues.filter((i) => i.r === 5).length, 0));
  t('Fix für G9 ist Methodik-Formel', () => { const i = res.issues.find((x) => K.addr(x.r, x.c) === 'G9'); assert.strictEqual(i.fix.formula, 'IF(B9=0,"",D9/B9*1000)'); });
  const out = K.computeResults(ws, m, mapping);
  t('Ergebnis Zeile 1 TKP=25', () => assert.strictEqual(Math.round(out.rows[0].kpis.tkp * 100) / 100, 25));
  t('Gesamt-CTR aus Summen', () => assert.ok(out.total.kpis.ctr > 0));

  console.log(fails ? '\n' + fails + ' Test(s) fehlgeschlagen' : '\nAlle Tests bestanden');
  process.exit(fails ? 1 : 0);
})();
