/* MediaKPI Studio – Rechen- und Prüf-Engine
 * Läuft im Renderer (Browser) und in Node (Tests). Keine externen Abhängigkeiten.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.KPI = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ------------------------------------------------------------------ *
   * Hilfsfunktionen
   * ------------------------------------------------------------------ */
  const colToNum = (s) => { let n = 0; for (const ch of s.toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64; return n; };
  const numToCol = (n) => { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
  const addr = (r, c) => numToCol(c) + r;
  const isNum = (v) => typeof v === 'number' && isFinite(v);

  function fmtDE(v, digits) {
    if (v == null || !isFinite(v)) return '–';
    const d = digits == null ? 4 : digits;
    return Number(v).toLocaleString('de-DE', { maximumFractionDigits: d });
  }

  class Unsupported extends Error {}
  class XlErr { constructor(code) { this.code = code; } toString() { return this.code; } }

  /* ------------------------------------------------------------------ *
   * 1) Methodik-Ausdrücke  (z. B. "cost / impressions * 1000")
   * ------------------------------------------------------------------ */
  function tokenizeExpr(src) {
    const t = []; let i = 0;
    while (i < src.length) {
      const rest = src.slice(i); let m;
      if (/^\s/.test(rest)) { i++; continue; }
      if ((m = /^(\d+(\.\d+)?|\.\d+)/.exec(rest))) { t.push({ k: 'num', v: parseFloat(m[0]) }); i += m[0].length; continue; }
      if ((m = /^[A-Za-zÄÖÜäöüß_][A-Za-z0-9ÄÖÜäöüß_]*/.exec(rest))) { t.push({ k: 'id', v: m[0].toLowerCase() }); i += m[0].length; continue; }
      if ((m = /^(<=|>=|<>|!=|==)/.exec(rest))) { t.push({ k: 'op', v: m[0] }); i += 2; continue; }
      if ((m = /^[-+*\/^()<>=,;%]/.exec(rest))) { t.push({ k: 'op', v: m[0] }); i += 1; continue; }
      throw new Error('Unerwartetes Zeichen „' + rest[0] + '“ im Ausdruck');
    }
    return t;
  }

  function parseExpr(src) {
    const toks = tokenizeExpr(src); let p = 0;
    const peek = () => toks[p];
    const eat = (v) => { const t = toks[p]; if (t && t.k === 'op' && t.v === v) { p++; return true; } return false; };
    function cmp() {
      let a = add(); const t = peek();
      if (t && t.k === 'op' && ['<=', '>=', '<>', '!=', '==', '<', '>', '='].includes(t.v)) { p++; const b = add(); a = { t: 'bin', op: t.v === '=' ? '==' : (t.v === '<>' ? '!=' : t.v), a, b }; }
      return a;
    }
    function add() {
      let a = mul();
      for (;;) { if (eat('+')) a = { t: 'bin', op: '+', a, b: mul() }; else if (eat('-')) a = { t: 'bin', op: '-', a, b: mul() }; else return a; }
    }
    function mul() {
      let a = unary();
      for (;;) { if (eat('*')) a = { t: 'bin', op: '*', a, b: unary() }; else if (eat('/')) a = { t: 'bin', op: '/', a, b: unary() }; else return a; }
    }
    function unary() { if (eat('-')) return { t: 'un', a: unary() }; if (eat('+')) return unary(); return pow(); }
    function pow() { let a = post(); if (eat('^')) a = { t: 'bin', op: '^', a, b: unary() }; return a; }
    function post() { let a = primary(); while (eat('%')) a = { t: 'pct', a }; return a; }
    function primary() {
      const t = toks[p++];
      if (!t) throw new Error('Ausdruck endet unerwartet');
      if (t.k === 'num') return { t: 'num', v: t.v };
      if (t.k === 'id') {
        if (eat('(')) {
          const args = [];
          if (!eat(')')) { do { args.push(cmp()); } while (eat(',') || eat(';')); if (!eat(')')) throw new Error('„)“ fehlt'); }
          return { t: 'fn', name: t.v.toUpperCase(), args };
        }
        return { t: 'var', name: t.v };
      }
      if (t.k === 'op' && t.v === '(') { const e = cmp(); if (!eat(')')) throw new Error('„)“ fehlt'); return e; }
      throw new Error('Unerwartetes Symbol „' + t.v + '“');
    }
    const ast = cmp();
    if (p < toks.length) throw new Error('Unerwartetes Symbol „' + toks[p].v + '“');
    return ast;
  }

  function evalAst(n, env) {
    switch (n.t) {
      case 'num': return n.v;
      case 'var': { const v = env[n.name]; return isNum(v) ? v : null; }
      case 'un': { const a = evalAst(n.a, env); return a == null ? null : -a; }
      case 'pct': { const a = evalAst(n.a, env); return a == null ? null : a / 100; }
      case 'bin': {
        const a = evalAst(n.a, env), b = evalAst(n.b, env);
        if (a == null || b == null) return null;
        switch (n.op) {
          case '+': return a + b; case '-': return a - b; case '*': return a * b;
          case '/': return b === 0 ? null : a / b;
          case '^': return Math.pow(a, b);
          case '<': return a < b ? 1 : 0; case '>': return a > b ? 1 : 0;
          case '<=': return a <= b + 1e-9 ? 1 : 0; case '>=': return a >= b - 1e-9 ? 1 : 0;
          case '==': return Math.abs(a - b) < 1e-9 ? 1 : 0; case '!=': return Math.abs(a - b) >= 1e-9 ? 1 : 0;
        }
        return null;
      }
      case 'fn': {
        const a = n.args.map((x) => evalAst(x, env));
        switch (n.name) {
          case 'IF': { if (a[0] == null) return null; return a[0] !== 0 ? a[1] : (a[2] == null ? 0 : a[2]); }
          case 'ABS': return a[0] == null ? null : Math.abs(a[0]);
          case 'ROUND': { if (a[0] == null) return null; const f = Math.pow(10, a[1] || 0); return Math.round(a[0] * f) / f; }
          case 'MIN': return a.some((x) => x == null) ? null : Math.min(...a);
          case 'MAX': return a.some((x) => x == null) ? null : Math.max(...a);
          case 'SUM': return a.some((x) => x == null) ? null : a.reduce((s, x) => s + x, 0);
        }
        throw new Error('Funktion ' + n.name + ' wird in Methodik-Ausdrücken nicht unterstützt');
      }
    }
    return null;
  }

  function collectVars(n, out) {
    out = out || [];
    if (n.t === 'var') { if (!out.includes(n.name)) out.push(n.name); }
    else if (n.t === 'un' || n.t === 'pct') collectVars(n.a, out);
    else if (n.t === 'bin') { collectVars(n.a, out); collectVars(n.b, out); }
    else if (n.t === 'fn') n.args.forEach((x) => collectVars(x, out));
    return out;
  }

  /** ersetzt Verweise auf andere Kennzahlen durch deren Ausdruck → nur noch Felder */
  function inlineAst(n, kpiAsts, fieldKeys, depth) {
    depth = depth || 0;
    if (depth > 10) throw new Error('Zirkulärer Bezug zwischen Kennzahlen');
    switch (n.t) {
      case 'var': if (!fieldKeys.has(n.name) && kpiAsts[n.name]) return inlineAst(kpiAsts[n.name], kpiAsts, fieldKeys, depth + 1); return n;
      case 'un': case 'pct': return { t: n.t, a: inlineAst(n.a, kpiAsts, fieldKeys, depth) };
      case 'bin': return { t: 'bin', op: n.op, a: inlineAst(n.a, kpiAsts, fieldKeys, depth), b: inlineAst(n.b, kpiAsts, fieldKeys, depth) };
      case 'fn': return { t: 'fn', name: n.name, args: n.args.map((x) => inlineAst(x, kpiAsts, fieldKeys, depth)) };
    }
    return n;
  }

  const PREC = { '==': 1, '!=': 1, '<': 1, '>': 1, '<=': 1, '>=': 1, '+': 2, '-': 2, '*': 3, '/': 3, '^': 4 };
  /** Methodik-AST → Excel-Formeltext; refOf(key) liefert z. B. "E5" */
  function toExcelText(n, refOf, divs) {
    const go = (x, parentPrec, isRight, parentOp) => {
      switch (x.t) {
        case 'num': return String(x.v);
        case 'var': return refOf(x.name);
        case 'un': return '-' + go(x.a, 5);
        case 'pct': return go(x.a, 5) + '/100';
        case 'fn': return x.name + '(' + x.args.map((y) => go(y, 0)).join(',') + ')';
        case 'bin': {
          const pr = PREC[x.op];
          const L = go(x.a, pr, false, x.op), R = go(x.b, pr, true, x.op);
          if (x.op === '/' && divs) { if (!divs.includes(R)) divs.push(R); }
          const op = x.op === '==' ? '=' : x.op === '!=' ? '<>' : x.op;
          const s = L + op + R;
          const need = pr < parentPrec || (isRight && pr === parentPrec && (parentOp === '-' || parentOp === '/'));
          return need ? '(' + s + ')' : s;
        }
      }
      return '';
    };
    return go(n, 0);
  }

  /** komplette, gegen Division durch 0 abgesicherte Excel-Formel (ohne "=") */
  function buildExcelFormula(ast, refOf) {
    const divs = [];
    const body = toExcelText(ast, refOf, divs);
    if (!divs.length) return body;
    const wrapped = (d) => { if (!d.startsWith('(') || !d.endsWith(')')) return false; let depth = 0; for (let i = 0; i < d.length; i++) { if (d[i] === '(') depth++; else if (d[i] === ')') { depth--; if (depth === 0 && i < d.length - 1) return false; } } return true; };
    const conds = divs.map((d) => (/^[$A-Z0-9.]+$/.test(d) || wrapped(d) ? d : '(' + d + ')') + '=0');
    return 'IF(' + (conds.length > 1 ? 'OR(' + conds.join(',') + ')' : conds[0]) + ',"",' + body + ')';
  }

  /* ------------------------------------------------------------------ *
   * 2) Excel-Formeln: Parser + Auswerter (Teilmenge)
   * ------------------------------------------------------------------ */
  function parseExcel(src) {
    let s = String(src).replace(/^=/, '').replace(/_xlfn\./g, '');
    const toks = []; let i = 0;
    while (i < s.length) {
      const rest = s.slice(i); let m;
      if (/^\s/.test(rest)) { i++; continue; }
      if (rest[0] === '"') { let j = 1, out = ''; while (j < rest.length) { if (rest[j] === '"') { if (rest[j + 1] === '"') { out += '"'; j += 2; continue; } break; } out += rest[j++]; } toks.push({ k: 'str', v: out }); i += j + 1; continue; }
      if ((m = /^#(DIV\/0!|REF!|VALUE!|NAME\?|N\/A|NUM!|NULL!)/.exec(rest))) { toks.push({ k: 'err', v: m[0] }); i += m[0].length; continue; }
      if ((m = /^((?:'[^']+'|[A-Za-z0-9_.]+)!)?(\$?[A-Z]{1,3}\$?\d+)(:(\$?[A-Z]{1,3}\$?\d+))?(?![A-Za-z0-9_(])/.exec(rest))) {
        toks.push({ k: 'ref', sheet: m[1] ? m[1].slice(0, -1).replace(/^'|'$/g, '') : null, a: m[2], b: m[4] || null }); i += m[0].length; continue;
      }
      if ((m = /^(\d+(\.\d+)?([eE][+-]?\d+)?|\.\d+)/.exec(rest))) { toks.push({ k: 'num', v: parseFloat(m[0]) }); i += m[0].length; continue; }
      if ((m = /^(TRUE|FALSE)(?![A-Za-z0-9_(])/i.exec(rest))) { toks.push({ k: 'bool', v: m[0].toUpperCase() === 'TRUE' }); i += m[0].length; continue; }
      if ((m = /^[A-Za-z_][A-Za-z0-9_.]*(?=\()/.exec(rest))) { toks.push({ k: 'fn', v: m[0].toUpperCase() }); i += m[0].length; continue; }
      if ((m = /^(<=|>=|<>)/.exec(rest))) { toks.push({ k: 'op', v: m[0] }); i += 2; continue; }
      if ((m = /^[-+*\/^()<>=&,;%]/.exec(rest))) { toks.push({ k: 'op', v: m[0] }); i += 1; continue; }
      throw new Unsupported('Nicht unterstütztes Element in der Formel: ' + rest.slice(0, 12));
    }
    let p = 0;
    const eat = (v) => { const t = toks[p]; if (t && t.k === 'op' && t.v === v) { p++; return true; } return false; };
    const cmp = () => {
      let a = cat(); const t = toks[p];
      while (t && t.k === 'op' && ['=', '<>', '<', '>', '<=', '>='].includes(toks[p] && toks[p].v)) { const op = toks[p++].v; a = { t: 'bin', op, a, b: cat() }; }
      return a;
    };
    const cat = () => { let a = add(); while (eat('&')) a = { t: 'bin', op: '&', a, b: add() }; return a; };
    const add = () => { let a = mul(); for (;;) { if (eat('+')) a = { t: 'bin', op: '+', a, b: mul() }; else if (eat('-')) a = { t: 'bin', op: '-', a, b: mul() }; else return a; } };
    const mul = () => { let a = pw(); for (;;) { if (eat('*')) a = { t: 'bin', op: '*', a, b: pw() }; else if (eat('/')) a = { t: 'bin', op: '/', a, b: pw() }; else return a; } };
    const pw = () => { let a = un(); while (eat('^')) a = { t: 'bin', op: '^', a, b: un() }; return a; };
    const un = () => { if (eat('-')) return { t: 'un', a: un() }; if (eat('+')) return un(); return pc(); };
    const pc = () => { let a = prim(); while (eat('%')) a = { t: 'pct', a }; return a; };
    const prim = () => {
      const t = toks[p++];
      if (!t) throw new Unsupported('Formel endet unerwartet');
      if (t.k === 'num') return { t: 'num', v: t.v };
      if (t.k === 'str') return { t: 'str', v: t.v };
      if (t.k === 'bool') return { t: 'bool', v: t.v };
      if (t.k === 'err') return { t: 'err', v: t.v };
      if (t.k === 'ref') {
        const pa = /^(\$?)([A-Z]{1,3})(\$?)(\d+)$/.exec(t.a);
        if (!t.b) return { t: 'ref', sheet: t.sheet, col: colToNum(pa[2]), row: +pa[4], absC: !!pa[1], absR: !!pa[3] };
        const pb = /^(\$?)([A-Z]{1,3})(\$?)(\d+)$/.exec(t.b);
        return { t: 'range', sheet: t.sheet, c1: colToNum(pa[2]), r1: +pa[4], c2: colToNum(pb[2]), r2: +pb[4] };
      }
      if (t.k === 'fn') {
        if (!eat('(')) throw new Unsupported('Funktionsaufruf unvollständig');
        const args = [];
        if (!eat(')')) { do { args.push(cmp()); } while (eat(',') || eat(';')); if (!eat(')')) throw new Unsupported('„)“ fehlt'); }
        return { t: 'fn', name: t.v, args };
      }
      if (t.k === 'op' && t.v === '(') { const e = cmp(); if (!eat(')')) throw new Unsupported('„)“ fehlt'); return e; }
      throw new Unsupported('Unerwartetes Symbol ' + t.v);
    };
    const ast = cmp();
    if (p < toks.length) throw new Unsupported('Formel nicht vollständig lesbar');
    return ast;
  }

  const sameSheet = (a, b) => !a || !b || String(a).toLowerCase() === String(b).toLowerCase();

  function xlNum(v) {
    if (v instanceof XlErr) return v;
    if (v == null || v === '') return v === '' ? new XlErr('#VALUE!') : 0;
    if (typeof v === 'boolean') return v ? 1 : 0;
    if (typeof v === 'number') return v;
    const n = Number(String(v).replace(',', '.'));
    return isFinite(n) && String(v).trim() !== '' ? n : new XlErr('#VALUE!');
  }
  const truthy = (v) => (typeof v === 'string' ? v.toUpperCase() === 'TRUE' : !!v);

  function evalXl(n, ctx) {
    switch (n.t) {
      case 'num': case 'str': case 'bool': return n.v;
      case 'err': return new XlErr(n.v);
      case 'ref':
        if (!sameSheet(n.sheet, ctx.sheet)) throw new Unsupported('Bezug auf anderes Blatt');
        return ctx.getCell(n.col, n.row);
      case 'range': throw new Unsupported('Bereich außerhalb einer Funktion');
      case 'un': { const a = xlNum(evalXl(n.a, ctx)); return a instanceof XlErr ? a : -a; }
      case 'pct': { const a = xlNum(evalXl(n.a, ctx)); return a instanceof XlErr ? a : a / 100; }
      case 'bin': {
        const A = evalXl(n.a, ctx), B = evalXl(n.b, ctx);
        if (A instanceof XlErr) return A; if (B instanceof XlErr) return B;
        if (n.op === '&') return String(A == null ? '' : A) + String(B == null ? '' : B);
        if (['=', '<>', '<', '>', '<=', '>='].includes(n.op)) {
          let a = A, b = B;
          if (typeof a === 'string' || typeof b === 'string') { a = String(a == null ? '' : a).toLowerCase(); b = String(b == null ? '' : b).toLowerCase(); }
          else { a = a == null ? 0 : +a; b = b == null ? 0 : +b; }
          switch (n.op) { case '=': return a === b; case '<>': return a !== b; case '<': return a < b; case '>': return a > b; case '<=': return a <= b; case '>=': return a >= b; }
        }
        const a = xlNum(A), b = xlNum(B);
        if (a instanceof XlErr) return a; if (b instanceof XlErr) return b;
        switch (n.op) {
          case '+': return a + b; case '-': return a - b; case '*': return a * b;
          case '/': return b === 0 ? new XlErr('#DIV/0!') : a / b;
          case '^': return Math.pow(a, b);
        }
        return null;
      }
      case 'fn': return evalXlFn(n, ctx);
    }
    throw new Unsupported('Knoten ' + n.t);
  }

  function flatten(arg, ctx) {
    if (arg.t === 'range') {
      if (!sameSheet(arg.sheet, ctx.sheet)) throw new Unsupported('Bezug auf anderes Blatt');
      const out = [];
      if ((arg.r2 - arg.r1 + 1) * (arg.c2 - arg.c1 + 1) > 200000) throw new Unsupported('Bereich zu groß');
      for (let r = arg.r1; r <= arg.r2; r++) for (let c = arg.c1; c <= arg.c2; c++) out.push({ v: ctx.getCell(c, r), fromRange: true });
      return out;
    }
    return [{ v: evalXl(arg, ctx), fromRange: false }];
  }

  function evalXlFn(n, ctx) {
    const nm = n.name, A = n.args;
    const numbersOf = () => {
      const nums = [];
      for (const arg of A) for (const { v, fromRange } of flatten(arg, ctx)) {
        if (v instanceof XlErr) return v;
        if (fromRange) { if (typeof v === 'number') nums.push(v); }
        else { if (v === null) continue; const x = xlNum(v); if (x instanceof XlErr) return x; nums.push(x); }
      }
      return nums;
    };
    switch (nm) {
      case 'SUM': { const x = numbersOf(); return x instanceof XlErr ? x : x.reduce((s, y) => s + y, 0); }
      case 'AVERAGE': { const x = numbersOf(); if (x instanceof XlErr) return x; return x.length ? x.reduce((s, y) => s + y, 0) / x.length : new XlErr('#DIV/0!'); }
      case 'MIN': { const x = numbersOf(); if (x instanceof XlErr) return x; return x.length ? Math.min(...x) : 0; }
      case 'MAX': { const x = numbersOf(); if (x instanceof XlErr) return x; return x.length ? Math.max(...x) : 0; }
      case 'COUNT': { let c = 0; for (const arg of A) for (const { v } of flatten(arg, ctx)) if (typeof v === 'number') c++; return c; }
      case 'ROUND': { const a = xlNum(evalXl(A[0], ctx)), d = A[1] ? xlNum(evalXl(A[1], ctx)) : 0; if (a instanceof XlErr) return a; if (d instanceof XlErr) return d; const f = Math.pow(10, d); return Math.round(a * f) / f; }
      case 'ABS': { const a = xlNum(evalXl(A[0], ctx)); return a instanceof XlErr ? a : Math.abs(a); }
      case 'IF': { const c = evalXl(A[0], ctx); if (c instanceof XlErr) return c; if (truthy(c)) return A[1] ? evalXl(A[1], ctx) : true; return A[2] ? evalXl(A[2], ctx) : false; }
      case 'IFERROR': { const v = evalXl(A[0], ctx); return v instanceof XlErr ? evalXl(A[1], ctx) : v; }
      case 'AND': { for (const arg of A) for (const { v } of flatten(arg, ctx)) { if (v instanceof XlErr) return v; if (!truthy(v)) return false; } return true; }
      case 'OR': { let r = false; for (const arg of A) for (const { v } of flatten(arg, ctx)) { if (v instanceof XlErr) return v; if (truthy(v)) r = true; } return r; }
      case 'ISNUMBER': { const v = evalXl(A[0], ctx); return typeof v === 'number'; }
      case 'ISERROR': { const v = evalXl(A[0], ctx); return v instanceof XlErr; }
    }
    throw new Unsupported('Funktion ' + nm + ' wird nicht ausgewertet');
  }

  /* relative Schreibweise (R1C1) für Konsistenzvergleich */
  const REF_RE = /(^|[^A-Za-z0-9_.!'$])(\$?)([A-Z]{1,3})(\$?)(\d+)(?![\d(A-Za-z_])/g;
  function mapOutsideStrings(f, fn) { return f.split(/("(?:[^"]|"")*")/).map((seg, i) => (i % 2 ? seg : fn(seg))).join(''); }
  function relForm(f, row, col) {
    return mapOutsideStrings(f, (seg) => seg.replace(REF_RE, (m, pre, d1, cl, d2, rw) => {
      const c = colToNum(cl), r = +rw;
      return pre + (d2 ? 'R' + r : 'R[' + (r - row) + ']') + (d1 ? 'C' + c : 'C[' + (c - col) + ']');
    }));
  }
  function shiftRows(f, delta) {
    return mapOutsideStrings(f, (seg) => seg.replace(REF_RE, (m, pre, d1, cl, d2, rw) => pre + d1 + cl + d2 + (d2 ? rw : (+rw + delta))));
  }

  /* ------------------------------------------------------------------ *
   * 3) Laufzeit: effektive Zellwerte (inkl. Neuberechnung von Formeln)
   * ------------------------------------------------------------------ */
  function cellAt(ws, r, c) { const row = ws.rows[r - 1]; return (row && row[c - 1]) || null; }

  function makeRuntime(ws) {
    const cache = new Map(), astCache = new Map(), busy = new Set();
    const cellVal = (cell) => {
      if (!cell) return null;
      if (cell.t === 'e') return new XlErr(String(cell.v));
      if (cell.t === 'd') return cell.n != null ? cell.n : null;
      if (cell.v === '' || cell.v == null) return null;
      return cell.v;
    };
    function eff(c, r) {
      const cell = cellAt(ws, r, c);
      if (!cell) return null;
      if (!cell.f) return cellVal(cell);
      const k = r * 20000 + c;
      if (cache.has(k)) return cache.get(k);
      if (busy.has(k)) return cellVal(cell);
      busy.add(k);
      let res;
      try {
        let ast = astCache.get(cell.f);
        if (!ast) { ast = parseExcel(cell.f); astCache.set(cell.f, ast); }
        res = evalXl(ast, { sheet: ws.name, getCell: eff });
      } catch (e) { res = cellVal(cell); }
      busy.delete(k); cache.set(k, res);
      return res;
    }
    return { eff, cellVal, astOf: (f) => { let a = astCache.get(f); if (!a) { a = parseExcel(f); astCache.set(f, a); } return a; } };
  }

  const numOf = (v) => (typeof v === 'number' && isFinite(v) ? v : null);
  const isEmptyVal = (v) => v == null || (typeof v === 'string' && v.trim() === '');

  /* ------------------------------------------------------------------ *
   * 4) Spalten-Erkennung (Kopfzeile + Zuordnung)
   * ------------------------------------------------------------------ */
  function normHeader(s) {
    return String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss')
      .replace(/[^a-z0-9%€$]+/g, ' ').trim();
  }
  function lev(a, b) {
    const m = a.length, n = b.length; if (!m) return n; if (!n) return m;
    let prev = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) { const cur = [i]; for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; }
    return prev[n];
  }
  function headerScore(header, syn) {
    const h = normHeader(header), s = normHeader(syn);
    if (!h || !s) return 0;
    if (h === s) return 1;
    const hw = ' ' + h + ' ', sw = ' ' + s + ' ';
    if (hw.includes(sw)) return 0.6 + 0.3 * (s.length / h.length);
    if (sw.includes(hw) && h.length >= 3) return 0.6 + 0.25 * (h.length / s.length);
    if (h.length >= 4 && s.length >= 4) { const sim = 1 - lev(h, s) / Math.max(h.length, s.length); if (sim >= 0.8) return sim * 0.9; }
    return 0;
  }
  function targetsOf(method) {
    const out = [];
    for (const f of method.fields) out.push({ key: f.key, kind: 'field', syn: [f.label, f.key].concat(f.synonyms || []) });
    for (const k of method.kpis) out.push({ key: k.key, kind: 'kpi', syn: [k.label, k.key].concat(k.synonyms || []) });
    return out;
  }
  function bestScore(text, target) { let b = 0; for (const s of target.syn) b = Math.max(b, headerScore(text, s)); return b; }

  function detectHeaderRow(ws, method) {
    const targets = targetsOf(method); let best = { row: 0, score: 0 };
    const lim = Math.min(ws.maxRow, 40);
    for (let r = 1; r <= lim; r++) {
      const row = ws.rows[r - 1] || []; let score = 0, texts = 0;
      for (const cell of row) {
        if (!cell || cell.t !== 's' || !String(cell.v).trim()) continue; texts++;
        let b = 0; for (const t of targets) b = Math.max(b, bestScore(cell.v, t)); if (b >= 0.6) score += b;
      }
      if (texts >= 2 && score > best.score + 1e-9) best = { row: r, score };
    }
    if (best.score >= 1) return best.row;
    for (let r = 1; r <= lim; r++) { const row = ws.rows[r - 1] || []; if (row.filter((c) => c && c.t === 's' && String(c.v).trim()).length >= 3) return r; }
    return 1;
  }

  function autoMap(ws, headerRow, method) {
    const targets = targetsOf(method);
    const row = ws.rows[headerRow - 1] || [];
    const cols = {}, scores = {}, headers = {};
    const cand = [];
    row.forEach((cell, i) => {
      if (!cell || cell.v == null || String(cell.v).trim() === '') return;
      const c = i + 1; headers[c] = String(cell.v).trim(); cols[c] = null;
      for (const t of targets) { const s = bestScore(cell.v, t); if (s >= 0.6) cand.push({ c, key: t.key, s }); }
    });
    cand.sort((a, b) => b.s - a.s || a.c - b.c);
    const usedC = new Set(), usedK = new Set();
    for (const x of cand) { if (usedC.has(x.c) || usedK.has(x.key)) continue; usedC.add(x.c); usedK.add(x.key); cols[x.c] = x.key; scores[x.c] = x.s; }
    return { headerRow, cols, scores, headers };
  }

  /* ------------------------------------------------------------------ *
   * 5) Methodik vorbereiten
   * ------------------------------------------------------------------ */
  function prepareMethod(method) {
    const fieldKeys = new Set(method.fields.map((f) => f.key.toLowerCase()));
    const kpiAsts = {}, errors = [];
    for (const k of method.kpis) { try { kpiAsts[k.key.toLowerCase()] = parseExpr(k.expr); } catch (e) { errors.push('Kennzahl ' + k.label + ': ' + e.message); } }
    const inl = {};
    for (const k of method.kpis) {
      const key = k.key.toLowerCase(); if (!kpiAsts[key]) continue;
      try { inl[key] = inlineAst(kpiAsts[key], kpiAsts, fieldKeys); } catch (e) { errors.push('Kennzahl ' + k.label + ': ' + e.message); }
    }
    const rules = [];
    for (const r of method.rules || []) { try { rules.push({ rule: r, ast: inlineAst(parseExpr(r.expr), kpiAsts, fieldKeys) }); } catch (e) { errors.push('Regel ' + (r.id || r.expr) + ': ' + e.message); } }
    const derive = {};
    for (const f of method.fields) if (f.derive) { try { derive[f.key.toLowerCase()] = inlineAst(parseExpr(f.derive), kpiAsts, fieldKeys); } catch (e) { errors.push('Ableitung ' + f.label + ': ' + e.message); } }
    return { method, fieldKeys, kpiAsts, inl, rules, derive, errors };
  }

  /* ------------------------------------------------------------------ *
   * 6) Zahlen aus Text lesen (deutsche Schreibweisen)
   * ------------------------------------------------------------------ */
  function parseLooseNumber(str) {
    let s = String(str).trim(); if (!s) return null;
    let pct = false; if (/%/.test(s)) pct = true;
    s = s.replace(/€|eur|euro|\$|usd|%|\s|\u00a0/gi, '');
    if (!/^[-+]?[\d.,]+$/.test(s)) return null;
    let ambiguous = false;
    if (s.includes('.') && s.includes(',')) { if (s.lastIndexOf(',') > s.lastIndexOf('.')) s = s.replace(/\./g, '').replace(',', '.'); else s = s.replace(/,/g, ''); }
    else if (s.includes(',')) { if (/^[-+]?\d{1,3}(,\d{3})+$/.test(s)) ambiguous = true; s = s.replace(',', '.'); }
    else if (s.includes('.')) { if (/^[-+]?\d{1,3}(\.\d{3})+$/.test(s)) { s = s.replace(/\./g, ''); ambiguous = true; } }
    const n = parseFloat(s); if (!isFinite(n)) return null;
    return { value: pct ? n / 100 : n, pct, ambiguous };
  }

  const ERR_INFO = {
    '#DIV/0!': 'Division durch 0 oder durch eine leere Zelle. Der Nenner der Kennzahl (z. B. Impressions, Klicks) ist leer oder 0.',
    '#REF!': 'Ein Zellbezug ist ungültig, meist weil Zeilen/Spalten gelöscht wurden. Die Formel muss neu auf die richtigen Zellen zeigen.',
    '#VALUE!': 'Die Formel rechnet mit Text statt Zahlen (z. B. ein Wert „n/a“ oder eine als Text gespeicherte Zahl).',
    '#NAME?': 'Excel kennt einen Funktions- oder Namensbestandteil der Formel nicht (Tippfehler oder fehlender Name).',
    '#N/A': 'Ein gesuchter Wert wurde nicht gefunden (z. B. bei SVERWEIS).',
    '#NUM!': 'Ungültige Zahl in der Berechnung (z. B. Wurzel aus negativer Zahl).',
    '#NULL!': 'Ungültiger Bereichsoperator in der Formel.',
  };

  const TOTAL_RE = /^\s*(σ\s*)?(summe|gesamtsumme|gesamtergebnis|gesamt|total|sum|zwischensumme|subtotal)\b/i;

  /* ------------------------------------------------------------------ *
   * 7) Hauptanalyse
   * ------------------------------------------------------------------ */
  function seededSamples(n, keys) {
    let seed = 12345; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    const out = [];
    for (let i = 0; i < n; i++) { const env = {}; keys.forEach((k) => { env[k] = 2 + Math.floor(rnd() * 898); }); out.push(env); }
    return out;
  }

  /** Vergleicht eine Excel-Formel mit der Methodik-Formel. 'ok' | 'dev' | 'unknown' */
  function compareFormula(formula, row, colKey, expectedAst, kpi, rt, fieldKeys) {
    let ast; try { ast = rt.astOf(formula); } catch (e) { return { res: 'unknown' }; }
    if (ast.t === 'fn' && ast.name === 'ROUND') ast = ast.args[0];
    const keys = Array.from(new Set(collectVars(expectedAst).concat(Object.values(colKey).filter(Boolean).map((k) => k.toLowerCase()))));
    const samples = seededSamples(6, keys);
    let factor100 = false, allOk = true;
    for (const env of samples) {
      const exp = evalAst(expectedAst, env);
      let got;
      try {
        got = evalXl(ast, { sheet: null, getCell: (c, r) => { if (r !== row || !colKey[c] || !fieldKeys.has(colKey[c].toLowerCase())) throw new Unsupported('Fremdbezug'); return env[colKey[c].toLowerCase()]; } });
      } catch (e) { if (e instanceof Unsupported) return { res: 'unknown' }; throw e; }
      if (!isNum(got) || exp == null) { allOk = false; break; }
      const close = (a, b) => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b));
      if (close(got, exp)) continue;
      if (kpi.format === 'percent' && close(got, exp * 100)) { factor100 = true; continue; }
      allOk = false; break;
    }
    return { res: allOk ? 'ok' : 'dev', factor100 };
  }

  function analyze(ws, method, mapping) {
    const prep = prepareMethod(method);
    const rt = makeRuntime(ws);
    const issues = []; let idn = 0;
    const claimed = new Set();
    const add = (o) => { o.id = ++idn; o.sev = o.sev || 'error'; o.fix = o.fix || { kind: 'none' }; issues.push(o); if (o.r && o.c) claimed.add(o.r + ':' + o.c); return o; };

    prep.errors.forEach((e) => add({ type: 'method', sev: 'error', r: null, c: null, title: 'Methodik fehlerhaft definiert', why: e }));

    const colKey = {}, keyCol = {};
    Object.keys(mapping.cols).forEach((c) => { const k = mapping.cols[c]; if (k) { colKey[+c] = k; if (!keyCol[k]) keyCol[k] = +c; } });
    const fieldOf = {}; method.fields.forEach((f) => (fieldOf[f.key] = f));
    const kpiOf = {}; method.kpis.forEach((k) => (kpiOf[k.key] = k));
    const tableCols = Object.keys(mapping.headers).map(Number).sort((a, b) => a - b);

    // fehlende Pflichtspalten
    const missingFields = [];
    for (const f of method.fields) if (f.required && !keyCol[f.key]) {
      missingFields.push(f);
      add({ type: 'struct', sev: 'error', r: null, c: null, field: f.key, title: 'Pflichtfeld „' + f.label + '“ nicht zugeordnet',
        why: 'Für diese Methodik wird die Spalte „' + f.label + '“ benötigt. In der Datei wurde keine passende Spalte gefunden. Ordne unter „Spaltenzuordnung“ die richtige Spalte zu, falls sie anders heißt, oder ergänze sie in der Datei.' });
    }
    const kpiState = {};
    for (const k of method.kpis) {
      const key = k.key.toLowerCase(); const ast = prep.inl[key];
      const vars = ast ? collectVars(ast) : [];
      const lacking = vars.filter((v) => !Object.keys(keyCol).some((kk) => kk.toLowerCase() === v && fieldOf[kk]));
      kpiState[k.key] = { computable: !!ast && lacking.length === 0, lacking };
    }

    // Zeilen einsammeln
    const rows = [];
    let lastTotal = null;
    const labelCols = tableCols.slice(0, 3);
    const numericFieldCols = method.fields.filter((f) => f.type !== 'text' && keyCol[f.key]).map((f) => keyCol[f.key]);
    for (let r = mapping.headerRow + 1; r <= ws.maxRow; r++) {
      const row = ws.rows[r - 1]; if (!row) continue;
      const has = tableCols.some((c) => { const cell = row[c - 1]; return cell && !isEmptyVal(cell.v) || (cell && cell.f); });
      if (!has) continue;
      const isTotal = labelCols.some((c) => { const cell = row[c - 1]; return cell && cell.t === 's' && TOTAL_RE.test(String(cell.v)); });
      const hasNum = numericFieldCols.some((c) => { const cell = row[c - 1]; return cell && (!isEmptyVal(cell.v) || cell.f); });
      if (!isTotal && !hasNum) continue; // Abschnittsüberschrift
      rows.push({ r, total: isTotal });
    }

    const envOf = (r) => {
      const env = {};
      for (const f of method.fields) { const c = keyCol[f.key]; if (c && f.type !== 'text') env[f.key.toLowerCase()] = numOf(rt.eff(c, r)); }
      return env;
    };
    const refFor = (r) => (key) => { const k = Object.keys(keyCol).find((x) => x.toLowerCase() === key); if (!k) throw new Error('Spalte für ' + key + ' fehlt'); return numToCol(keyCol[k]) + r; };
    const tryFormula = (kpiKey, r) => { const ast = prep.inl[kpiKey.toLowerCase()]; if (!ast) return null; try { return buildExcelFormula(ast, refFor(r)); } catch (e) { return null; } };
    const closeEnough = (v, exp) => { const tol = Math.max(Math.abs(exp) * 0.005, Math.abs(exp) >= 1 ? 0.0051 : 1e-9); return Math.abs(v - exp) <= tol; };

    const patterns = {}; // kpi -> {rel -> [{r,f}]}
    const verified = new Set(); // Zellen, deren Formel rechnerisch der Methodik entspricht
    const normalRows = rows.filter((x) => !x.total);

    for (const { r } of normalRows) {
      const env = envOf(r);
      // --- Felder
      for (const f of method.fields) {
        const c = keyCol[f.key]; if (!c || f.type === 'text') continue;
        const cell = cellAt(ws, r, c); const v = rt.eff(c, r);
        if (v instanceof XlErr) continue; // wird im Fehler-Scan gemeldet
        if (isEmptyVal(v)) {
          if (f.required) {
            let fix = { kind: 'none' }, extra = '';
            const dAst = prep.derive[f.key.toLowerCase()];
            if (dAst) {
              const e2 = Object.assign({}, env);
              for (const k of method.kpis) { const kc = keyCol[k.key]; if (kc) e2[k.key.toLowerCase()] = numOf(rt.eff(kc, r)); }
              const dv = evalAst(dAst, e2);
              if (dv != null) { const val = f.int ? Math.round(dv) : Math.round(dv * 1e6) / 1e6; fix = { kind: 'value', value: val, label: 'Wert ergänzen: ' + fmtDE(val) }; extra = ' Aus den übrigen Werten der Zeile lässt sich ' + fmtDE(val) + ' ableiten (' + f.derive + ').'; }
            }
            add({ type: 'missing', sev: 'error', r, c, field: f.key, title: f.label + ' fehlt', why: 'Für diese Methodik ist „' + f.label + '“ ein Pflichtfeld; ohne den Wert lassen sich abhängige Kennzahlen nicht korrekt berechnen.' + extra, fix });
          }
        } else if (typeof v === 'string' || typeof v === 'boolean') {
          const pr = typeof v === 'string' ? parseLooseNumber(v) : null;
          let fix = { kind: 'none' }, why = 'Die Zelle enthält Text („' + v + '“) statt einer Zahl. Text wird bei Berechnungen ignoriert oder erzeugt #WERT!.';
          if (pr) { const val = pr.value; fix = { kind: 'value', value: val, label: 'Als Zahl speichern: ' + fmtDE(val) }; why += ' Gelesen als ' + fmtDE(val) + (pr.ambiguous ? ' (Tausender-/Dezimaltrennzeichen mehrdeutig – bitte prüfen)' : '') + '.'; }
          add({ type: 'type', sev: f.required ? 'error' : 'warn', r, c, field: f.key, title: f.label + ' ist keine Zahl', why, fix });
        } else if (isNum(v) && f.min != null && v < f.min) {
          add({ type: 'negative', sev: 'warn', r, c, field: f.key, title: f.label + ' ist negativ', why: 'Für „' + f.label + '“ sind keine Werte unter ' + f.min + ' vorgesehen (Wert: ' + fmtDE(v) + '). Gutschriften oder Stornos sollten bewusst so gebucht sein.' });
        }
      }
      // --- Kennzahlen
      for (const k of method.kpis) {
        const c = keyCol[k.key]; if (!c) continue;
        const key = k.key.toLowerCase(); const ast = prep.inl[key]; if (!ast) continue;
        const cell = cellAt(ws, r, c); const v = rt.eff(c, r);
        const expected = evalAst(ast, env);
        const fx = tryFormula(k.key, r);
        const fixF = fx ? { kind: 'formula', formula: fx, label: 'Formel setzen: =' + fx } : { kind: 'none' };
        if (v instanceof XlErr) {
          const info = ERR_INFO[v.code] || '';
          const lackingIn = collectVars(ast).filter((x) => env[x] == null || env[x] === 0).map((x) => { const f = method.fields.find((ff) => ff.key.toLowerCase() === x); return f ? f.label : x; });
          const follow = lackingIn.length ? ' Ursache liegt in dieser Zeile bei den Eingangswerten (leer oder 0): ' + lackingIn.join(', ') + '. Erst dort korrigieren.' : '';
          add({ type: 'formula-error', sev: lackingIn.length ? 'warn' : 'error', r, c, kpi: k.key, title: k.label + ': Formelfehler ' + v.code, why: info + follow + (fx ? ' Vorschlag: die Methodik-Formel mit Absicherung gegen Division durch 0 verwenden.' : ''), fix: fixF });
          continue;
        }
        if (cell && cell.f) {
          const cmp = compareFormula(cell.f, r, colKey, ast, k, rt, prep.fieldKeys);
          if (cmp.res === 'dev') {
            add({ type: 'formula-dev', sev: 'error', r, c, kpi: k.key, title: k.label + ': Formel weicht von der Methodik ab',
              why: 'Die Formel in dieser Zelle (=' + cell.f + ') liefert nicht das gleiche Ergebnis wie die Methodik „' + method.name + '“ (' + k.label + ' = ' + k.expr + ').', fix: fixF });
            continue;
          }
          if (cmp.res === 'ok') verified.add(r + ':' + c);
          if (!patterns[k.key]) patterns[k.key] = {};
          const rel = relForm(cell.f, r, c); (patterns[k.key][rel] = patterns[k.key][rel] || []).push({ r, f: cell.f });
        }
        if (expected != null && isNum(v)) {
          const ok = closeEnough(v, expected) || (k.format === 'percent' && closeEnough(v, expected * 100));
          if (!ok) {
            add({ type: 'value-dev', sev: 'error', r, c, kpi: k.key, title: k.label + ': Wert stimmt nicht', why: 'Laut Methodik (' + k.label + ' = ' + k.expr + ') müsste hier ' + fmtDE(expected, 6) + ' stehen, in der Zelle steht ' + fmtDE(v, 6) + (cell && cell.f ? ' (Ergebnis der vorhandenen Formel).' : ' (fest eingetragener Wert).'), fix: fixF.kind === 'formula' ? fixF : { kind: 'value', value: expected, label: 'Wert setzen: ' + fmtDE(expected, 6) } });
            continue;
          }
        } else if (expected != null && isEmptyVal(v)) {
          add({ type: 'kpi-empty', sev: 'warn', r, c, kpi: k.key, title: k.label + ' ist leer, obwohl berechenbar', why: 'Alle Eingangswerte der Zeile sind vorhanden, die Kennzahl fehlt aber. Sie kann nach „' + k.expr + '“ berechnet werden.', fix: fixF.kind === 'formula' ? fixF : { kind: 'value', value: expected, label: 'Wert setzen: ' + fmtDE(expected, 6) } });
        }
      }
      // --- Plausibilitätsregeln
      const env2 = Object.assign({}, env);
      for (const k of method.kpis) { const e = prep.inl[k.key.toLowerCase()]; if (e) env2[k.key.toLowerCase()] = evalAst(e, env); }
      for (const { rule, ast } of prep.rules) {
        if (evalAst(ast, env2) === 0) {
          const vars = collectVars(ast); const anchorKey = vars.map((x) => Object.keys(keyCol).find((kk) => kk.toLowerCase() === x)).find((kk) => kk && fieldOf[kk]);
          const c = anchorKey ? keyCol[anchorKey] : tableCols[0];
          add({ type: 'plausibility', sev: 'warn', r, c, field: anchorKey, title: rule.message || ('Regel verletzt: ' + rule.expr), why: 'Plausibilitätsregel der Methodik: ' + rule.expr + '. ' + (rule.message || '') + ' Bitte Quelle (Adserver/Reporting) prüfen – ggf. liegt ein Eingabefehler oder Zahlendreher vor.' });
        }
      }
    }

    // Konsistenz der Spaltenformeln
    for (const k of method.kpis) {
      const c = keyCol[k.key]; if (!c) continue;
      const pat = patterns[k.key]; if (!pat) continue;
      const entries = Object.entries(pat).sort((a, b) => b[1].length - a[1].length);
      const [modeRel, modeList] = entries[0];
      const total = normalRows.length;
      if (modeList.length < 2 || modeList.length / total < 0.5) continue;
      const rep = modeList[0];
      for (const { r } of normalRows) {
        if (claimed.has(r + ':' + c) || verified.has(r + ':' + c)) continue;
        const cell = cellAt(ws, r, c); if (!cell) continue;
        const shifted = shiftRows(rep.f, r - rep.r);
        if (cell.f && relForm(cell.f, r, c) !== modeRel) {
          add({ type: 'formula-inconsistent', sev: 'warn', r, c, kpi: k.key, title: k.label + ': Formel weicht von den anderen Zeilen ab', why: 'Die Formel (=' + cell.f + ') unterscheidet sich vom Muster der übrigen Zeilen dieser Spalte (z. B. =' + rep.f + ' in Zeile ' + rep.r + '). Meist ist das ein Kopierfehler, auch wenn das Ergebnis zufällig stimmt.', fix: { kind: 'formula', formula: shifted, label: 'Spaltenformel übernehmen: =' + shifted } });
        } else if (!cell.f && !isEmptyVal(cell.v)) {
          add({ type: 'hardcoded', sev: 'warn', r, c, kpi: k.key, title: k.label + ': fester Wert statt Formel', why: 'In dieser Spalte steht sonst überall eine Formel (z. B. =' + rep.f + '). Der feste Wert ' + fmtDE(cell.v) + ' wird bei Änderungen der Eingangswerte nicht mitgerechnet.', fix: { kind: 'formula', formula: shifted, label: 'Spaltenformel übernehmen: =' + shifted } });
        }
      }
    }

    // Summenzeilen
    const totals = rows.filter((x) => x.total);
    totals.forEach((t, ti) => {
      const prevTotal = ti > 0 ? totals[ti - 1].r : mapping.headerRow;
      const block = normalRows.filter((x) => x.r > prevTotal && x.r < t.r);
      const allAbove = normalRows.filter((x) => x.r < t.r);
      const prevTotals = totals.slice(0, ti);
      for (const f of method.fields) {
        const c = keyCol[f.key]; if (!c || f.type === 'text' || f.agg === 'none') continue;
        const v = rt.eff(c, t.r); if (v instanceof XlErr || !isNum(v)) continue;
        const sum = (list) => list.reduce((s, x) => s + (numOf(rt.eff(c, x.r)) || 0), 0);
        const cands = [];
        if (block.length) cands.push({ val: sum(block), first: block[0].r, last: block[block.length - 1].r });
        if (allAbove.length) cands.push({ val: sum(allAbove), first: allAbove[0].r, last: allAbove[allAbove.length - 1].r });
        if (prevTotals.length) cands.push({ val: prevTotals.reduce((s, x) => s + (numOf(rt.eff(c, x.r)) || 0), 0) + sum(block) });
        if (!cands.length) continue;
        if (cands.some((x) => Math.abs(v - x.val) <= 0.005 + 1e-9 * Math.abs(x.val))) continue;
        const fix = cands[0].first ? { kind: 'formula', formula: 'SUM(' + numToCol(c) + cands[0].first + ':' + numToCol(c) + cands[0].last + ')', label: 'Summe neu bilden: =SUM(' + numToCol(c) + cands[0].first + ':' + numToCol(c) + cands[0].last + ')' } : { kind: 'value', value: cands[0].val, label: 'Wert setzen: ' + fmtDE(cands[0].val) };
        add({ type: 'total-sum', sev: 'error', r: t.r, c, field: f.key, title: 'Summe „' + f.label + '“ stimmt nicht', why: 'Die Summenzeile zeigt ' + fmtDE(v) + ', die Zeilen darüber ergeben ' + fmtDE(cands[0].val) + '. Mögliche Ursache: Bereich der SUMME-Formel zu klein/zu groß oder ein Wert wurde überschrieben.', fix });
      }
      for (const k of method.kpis) {
        const c = keyCol[k.key]; if (!c) continue;
        const ast = prep.inl[k.key.toLowerCase()]; if (!ast) continue;
        const v = rt.eff(c, t.r); if (v instanceof XlErr || !isNum(v)) continue;
        const expected = evalAst(ast, envOf(t.r)); if (expected == null) continue;
        if (closeEnough(v, expected) || (k.format === 'percent' && closeEnough(v, expected * 100))) continue;
        const fx = tryFormula(k.key, t.r);
        add({ type: 'total-ratio', sev: 'error', r: t.r, c, kpi: k.key, title: k.label + ' in der Summenzeile falsch',
          why: 'Kennzahlen in Summenzeilen müssen aus den Summen der Eingangswerte berechnet werden (' + k.label + ' = ' + k.expr + '), nicht als Durchschnitt oder Summe der Zeilenwerte. Erwartet: ' + fmtDE(expected, 6) + ', vorhanden: ' + fmtDE(v, 6) + '.',
          fix: fx ? { kind: 'formula', formula: fx, label: 'Formel setzen: =' + fx } : { kind: 'value', value: expected, label: 'Wert setzen: ' + fmtDE(expected, 6) } });
      }
    });

    // Fehler-Scan über das gesamte Blatt
    for (let r = 1; r <= ws.maxRow; r++) {
      const row = ws.rows[r - 1]; if (!row) continue;
      for (let c = 1; c <= row.length; c++) {
        const cell = row[c - 1]; if (!cell) continue;
        if (claimed.has(r + ':' + c)) continue;
        const v = rt.eff(c, r);
        const refErr = cell.f && /#REF!/.test(cell.f);
        if (v instanceof XlErr || refErr) {
          const code = v instanceof XlErr ? v.code : '#REF!';
          const inTable = r > mapping.headerRow && colKey[c];
          add({ type: 'formula-error', sev: inTable ? 'error' : 'warn', r, c, field: colKey[c], title: 'Formelfehler ' + code, why: (ERR_INFO[code] || '') + (inTable ? ' Die Zelle liegt in der ausgewerteten Tabelle und beeinflusst die Kennzahlen.' : ' Die Zelle liegt außerhalb der ausgewerteten Spalten.') });
        }
      }
    }

    issues.sort((a, b) => (a.r || 0) - (b.r || 0) || (a.c || 0) - (b.c || 0));
    return { issues, kpiState, rows, keyCol, missingFields, prep, rt };
  }

  /* ------------------------------------------------------------------ *
   * 8) Ergebnisse (Kennzahlen je Zeile + Gesamt)
   * ------------------------------------------------------------------ */
  function computeResults(ws, method, mapping) {
    const prep = prepareMethod(method); const rt = makeRuntime(ws);
    const keyCol = {}; Object.keys(mapping.cols).forEach((c) => { const k = mapping.cols[c]; if (k && !keyCol[k]) keyCol[k] = +c; });
    const tableCols = Object.keys(mapping.headers).map(Number).sort((a, b) => a - b);
    const labelCol = (method.fields.find((f) => f.type === 'text' && keyCol[f.key]) || {}).key;
    const lc = labelCol ? keyCol[labelCol] : tableCols.find((c) => !mapping.cols[c]) || tableCols[0];
    const numCols = method.fields.filter((f) => f.type !== 'text' && keyCol[f.key]).map((f) => keyCol[f.key]);
    const out = []; const sums = {};
    for (let r = mapping.headerRow + 1; r <= ws.maxRow; r++) {
      const row = ws.rows[r - 1]; if (!row) continue;
      const labCell = row[lc - 1]; const label = labCell && !isEmptyVal(labCell.v) ? String(labCell.v) : '';
      const isTotal = tableCols.slice(0, 3).some((c) => { const cell = row[c - 1]; return cell && cell.t === 's' && TOTAL_RE.test(String(cell.v)); });
      const hasNum = numCols.some((c) => { const cell = row[c - 1]; return cell && (!isEmptyVal(cell.v) || cell.f); });
      if (isTotal || !hasNum) continue;
      const env = {}; const vals = {};
      for (const f of method.fields) { const c = keyCol[f.key]; if (c && f.type !== 'text') { const n = numOf(rt.eff(c, r)); env[f.key.toLowerCase()] = n; vals[f.key] = n; if (n != null && f.agg !== 'none') sums[f.key.toLowerCase()] = (sums[f.key.toLowerCase()] || 0) + n; } }
      const kp = {}; for (const k of method.kpis) { const a = prep.inl[k.key.toLowerCase()]; kp[k.key] = a ? evalAst(a, env) : null; }
      out.push({ r, label, vals, kpis: kp });
    }
    const totalKp = {}; for (const k of method.kpis) { const a = prep.inl[k.key.toLowerCase()]; totalKp[k.key] = a ? evalAst(a, sums) : null; }
    const totalVals = {}; for (const f of method.fields) if (f.type !== 'text' && f.agg !== 'none') totalVals[f.key] = sums[f.key.toLowerCase()] != null ? sums[f.key.toLowerCase()] : null;
    return { rows: out, total: { vals: totalVals, kpis: totalKp }, lacking: method.kpis.filter((k) => { const a = prep.inl[k.key.toLowerCase()]; return !a || collectVars(a).some((v) => !Object.keys(keyCol).some((kk) => kk.toLowerCase() === v)); }).map((k) => k.key) };
  }

  /* Format-Helfer für Anzeige */
  function formatKpi(v, kpiOrField) {
    if (v == null || !isFinite(v)) return '–';
    const f = (kpiOrField && kpiOrField.format) || 'number';
    if (f === 'percent') return (v * 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' %';
    if (f === 'currency') return v.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
    if (f === 'integer') return Math.round(v).toLocaleString('de-DE');
    return v.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  return {
    colToNum, numToCol, addr, fmtDE, formatKpi,
    parseExpr, evalAst, collectVars, inlineAst, buildExcelFormula,
    parseExcel, evalXl, XlErr, Unsupported, relForm, shiftRows,
    normHeader, headerScore, detectHeaderRow, autoMap, prepareMethod,
    makeRuntime, analyze, computeResults, parseLooseNumber, cellAt, targetsOf,
  };
});
