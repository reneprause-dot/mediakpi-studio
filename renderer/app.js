/* MediaKPI Studio – Oberfläche */
(function () {
  'use strict';
  const K = window.KPI;
  const DEFAULTS = () => JSON.parse(JSON.stringify(window.DEFAULT_METHODS));

  /* ---------------------------------------------------------------- Helfer */
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style') el.style.cssText = v;
      else if (k === 'html') el.innerHTML = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k in el) { try { el[k] = v; } catch (e) { el.setAttribute(k, v); } }
      else el.setAttribute(k, v);
    }
    for (const kid of kids.flat(Infinity)) { if (kid == null || kid === false) continue; el.append(kid.nodeType ? kid : document.createTextNode(String(kid))); }
    return el;
  }
  const $main = () => document.getElementById('main');
  const clone = (o) => (o == null ? o : JSON.parse(JSON.stringify(o)));
  let toastTimer = null;
  function toast(msg) { const t = document.getElementById('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 3200); }

  function openModal(title, body, footer, narrow) {
    const root = document.getElementById('modal-root');
    const close = () => { root.replaceChildren(); document.removeEventListener('keydown', onKey); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    const modal = h('div', { class: 'modal' + (narrow ? ' narrow' : '') }, h('header', null, h('h2', null, title), h('button', { class: 'btn ghost small', onclick: close }, 'Schließen')), h('div', { class: 'body' }, body), footer ? h('footer', null, footer(close)) : null);
    root.replaceChildren(h('div', { class: 'modal-back', onmousedown: (e) => { if (e.target.classList.contains('modal-back')) close(); } }, modal));
    return close;
  }

  /* ---------------------------------------------------------------- Zustand */
  const S = {
    step: 1, methods: [], methodId: null, file: null, sheetIdx: 0, orig: null, ws: null, mapping: null,
    analysis: null, rt: null, sel: null, selSig: null, filter: 'all', ignored: new Set(), log: [], history: [],
    settings: { aiEnabled: false, hasKey: false, model: 'claude-sonnet-5-5', sendNames: false }, info: { version: '?' },
    loading: false, loadError: '', aiText: {}, aiBusy: false, showIgnored: false,
  };
  const curMethod = () => S.methods.find((m) => m.id === S.methodId) || null;
  const sigOf = (i) => [i.type, i.r || 0, i.c || 0, i.field || i.kpi || ''].join('|');
  const colLetter = K.numToCol;

  /* ---------------------------------------------------------------- Navigation */
  const STEPS = ['Methodik', 'Datei', 'Prüfung', 'Ergebnis'];
  function renderSteps() {
    const nav = document.getElementById('steps'); nav.replaceChildren();
    STEPS.forEach((n, i) => {
      const no = i + 1;
      const enabled = no === 1 || (no === 2 && S.methodId) || (no === 3 && S.ws && S.methodId) || (no === 4 && S.ws && S.methodId);
      nav.append(h('button', { class: 'step' + (S.step === no ? ' active' : '') + (S.step > no ? ' done' : ''), disabled: !enabled, onclick: () => go(no) }, h('i', null, S.step > no ? '✓' : no), n));
    });
  }
  function go(n) { S.step = n; render(); }
  function render() {
    renderSteps();
    document.getElementById('ver').textContent = 'Version ' + S.info.version;
    ({ 1: renderStep1, 2: renderStep2, 3: renderStep3, 4: renderStep4 })[S.step]();
  }

  /* ---------------------------------------------------------------- Schritt 1: Methodik */
  function renderStep1() {
    const main = $main(); main.className = '';
    const cards = S.methods.map((m) => h('div', { class: 'card' + (m.id === S.methodId ? ' sel' : ''), onclick: () => selectMethod(m.id) },
      h('div', { class: 'row' }, h('h3', null, m.name), m.placeholder ? h('span', { class: 'badge' }, 'Platzhalter') : null),
      h('div', { class: 'desc' }, m.description || ''),
      h('div', null, h('small', { class: 'muted' }, 'Pflichtfelder')),
      h('div', { class: 'chips' }, m.fields.filter((f) => f.required).map((f) => h('span', { class: 'chip req' }, f.label)), m.fields.every((f) => !f.required) ? h('span', { class: 'muted' }, 'keine') : null),
      h('div', null, h('small', { class: 'muted' }, 'Kennzahlen')),
      h('div', { class: 'chips' }, m.kpis.map((k) => h('span', { class: 'chip kpi', title: k.expr }, k.label))),
      h('div', { class: 'row' }, h('button', { class: 'btn small', onclick: (e) => { e.stopPropagation(); openMethodEditor(m); } }, 'Bearbeiten'))));
    main.replaceChildren(
      h('h1', null, 'Methodik wählen'),
      h('p', { class: 'lead' }, 'Jede Methodik legt fest, welche Spalten benötigt werden und wie die Kennzahlen berechnet werden. Die drei Methodiken sind aktuell Platzhalter und können über „Bearbeiten“ oder per Import mit den echten Formeln befüllt werden.'),
      h('div', { class: 'cards' }, cards),
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', disabled: !S.methodId, onclick: () => go(2) }, 'Weiter zur Datei →'),
        h('span', { class: 'spacer' }),
        h('button', { class: 'btn', onclick: importMethods }, 'Methodiken importieren…'),
        h('button', { class: 'btn', onclick: exportMethods }, 'Methodiken exportieren…')));
  }
  function selectMethod(id) {
    S.methodId = id;
    if (S.ws) { remap(); }
    render();
  }
  async function persistMethods() { await window.api.methodsSave(S.methods); }
  async function exportMethods() { const r = await window.api.methodsExport(S.methods); if (r && r.path) toast('Exportiert: ' + r.path); }
  async function importMethods() {
    const r = await window.api.methodsImport(); if (!r || r.canceled) return;
    if (r.error) return toast(r.error);
    const arr = Array.isArray(r.data) ? r.data : r.data && r.data.methods;
    if (!Array.isArray(arr) || !arr.length) return toast('Die Datei enthält keine Methodiken.');
    const errs = []; arr.forEach((m) => validateMethod(m).forEach((e) => errs.push((m.name || '?') + ': ' + e)));
    if (errs.length) return openModal('Import nicht möglich', h('div', null, h('p', null, 'Die Datei enthält Fehler:'), h('ul', null, errs.slice(0, 15).map((e) => h('li', null, e)))), null, true);
    S.methods = arr.map((m, i) => Object.assign({ id: m.id || 'm' + (i + 1) }, m)); await persistMethods();
    if (!S.methods.some((m) => m.id === S.methodId)) S.methodId = null;
    toast(S.methods.length + ' Methodik(en) importiert'); render();
  }

  /* ---- Methodik-Editor */
  function validateMethod(m) {
    const errs = []; if (!m.name || !String(m.name).trim()) errs.push('Name fehlt');
    if (!Array.isArray(m.fields) || !Array.isArray(m.kpis)) return errs.concat('fields/kpis fehlen');
    const keys = [];
    [...m.fields, ...m.kpis].forEach((x) => { if (!/^[a-z][a-z0-9_]*$/.test(x.key || '')) errs.push('Schlüssel „' + x.key + '“ ungültig (nur a–z, 0–9, _; beginnt mit Buchstabe)'); if (keys.includes(x.key)) errs.push('Schlüssel „' + x.key + '“ doppelt'); keys.push(x.key); if (!x.label) errs.push('Bezeichnung fehlt bei „' + x.key + '“'); });
    const chk = (src, what) => { try { const a = K.parseExpr(src); K.collectVars(a).forEach((v) => { if (!keys.includes(v)) errs.push(what + ': unbekannte Größe „' + v + '“'); }); } catch (e) { errs.push(what + ': ' + e.message); } };
    m.kpis.forEach((k) => chk(k.expr || '', 'Kennzahl ' + k.label));
    (m.rules || []).forEach((r) => chk(r.expr || '', 'Regel ' + (r.id || r.expr)));
    m.fields.forEach((f) => { if (f.derive) chk(f.derive, 'Ableitung ' + f.label); });
    return errs;
  }

  function openMethodEditor(method) {
    const d = clone(method); d.rules = d.rules || [];
    const body = h('div'); const errBox = h('div', { class: 'errs' });
    const inp = (obj, key, o) => h('input', Object.assign({ type: 'text', value: obj[key] == null ? '' : obj[key], oninput: (e) => (obj[key] = e.target.value) }, o || {}));
    const syn = (obj) => h('input', { type: 'text', value: (obj.synonyms || []).join(', '), oninput: (e) => (obj.synonyms = e.target.value.split(',').map((x) => x.trim()).filter(Boolean)) });
    const chk = (obj, key) => h('input', { type: 'checkbox', checked: !!obj[key], onchange: (e) => (obj[key] = e.target.checked) });
    function draw() {
      body.replaceChildren(
        h('label', { class: 'fld' }, h('span', null, 'Name der Methodik'), inp(d, 'name')),
        h('label', { class: 'fld' }, h('span', null, 'Beschreibung'), inp(d, 'description')),
        h('label', { class: 'row', style: 'margin-bottom:12px' }, chk(d, 'placeholder'), 'als Platzhalter markieren'),
        h('h2', null, 'Eingangsfelder (Spalten der Excel-Datei)'),
        h('table', { class: 'ed' }, h('thead', null, h('tr', null, ['Schlüssel', 'Bezeichnung', 'Pflicht', 'Typ', 'Summe bilden', 'nicht negativ', 'Spaltennamen (kommagetrennt)', 'Ableitung bei fehlendem Wert', ''].map((x) => h('th', null, x)))),
          h('tbody', null, d.fields.map((f, i) => h('tr', null,
            h('td', null, inp(f, 'key', { style: 'width:100px' })), h('td', null, inp(f, 'label')), h('td', null, chk(f, 'required')),
            h('td', null, h('select', { onchange: (e) => (f.type = e.target.value) }, ['number', 'text'].map((t) => h('option', { value: t, selected: f.type === t }, t === 'number' ? 'Zahl' : 'Text')))),
            h('td', null, h('input', { type: 'checkbox', checked: f.agg !== 'none', onchange: (e) => (f.agg = e.target.checked ? 'sum' : 'none') })),
            h('td', null, h('input', { type: 'checkbox', checked: f.min === 0, onchange: (e) => (f.min = e.target.checked ? 0 : null) })),
            h('td', null, syn(f)), h('td', null, inp(f, 'derive', { placeholder: 'z. B. ctr * impressions' })),
            h('td', null, h('button', { class: 'btn small danger', onclick: () => { d.fields.splice(i, 1); draw(); } }, '✕')))))),
        h('button', { class: 'btn small', onclick: () => { d.fields.push({ key: 'neu' + (d.fields.length + 1), label: 'Neues Feld', type: 'number', required: false, agg: 'sum', min: 0, synonyms: [], derive: '' }); draw(); } }, '+ Feld'),
        h('h2', { style: 'margin-top:18px' }, 'Kennzahlen (Berechnungsformeln)'),
        h('table', { class: 'ed' }, h('thead', null, h('tr', null, ['Schlüssel', 'Bezeichnung', 'Formel', 'Format', 'Spaltennamen (kommagetrennt)', ''].map((x) => h('th', null, x)))),
          h('tbody', null, d.kpis.map((k, i) => h('tr', null,
            h('td', null, inp(k, 'key', { style: 'width:100px' })), h('td', null, inp(k, 'label')), h('td', null, inp(k, 'expr', { placeholder: 'cost / impressions * 1000' })),
            h('td', null, h('select', { onchange: (e) => (k.format = e.target.value) }, [['number', 'Zahl'], ['percent', 'Prozent'], ['currency', 'Euro'], ['integer', 'Ganzzahl']].map(([v, l]) => h('option', { value: v, selected: k.format === v }, l)))),
            h('td', null, syn(k)), h('td', null, h('button', { class: 'btn small danger', onclick: () => { d.kpis.splice(i, 1); draw(); } }, '✕')))))),
        h('button', { class: 'btn small', onclick: () => { d.kpis.push({ key: 'kpi' + (d.kpis.length + 1), label: 'Neue Kennzahl', expr: '', format: 'number', synonyms: [] }); draw(); } }, '+ Kennzahl'),
        h('h2', { style: 'margin-top:18px' }, 'Plausibilitätsregeln (Bedingung muss gelten)'),
        h('table', { class: 'ed' }, h('thead', null, h('tr', null, ['Kennung', 'Bedingung', 'Meldung bei Verstoß', ''].map((x) => h('th', null, x)))),
          h('tbody', null, d.rules.map((r, i) => h('tr', null, h('td', null, inp(r, 'id', { style: 'width:100px' })), h('td', null, inp(r, 'expr', { placeholder: 'clicks <= impressions' })), h('td', null, inp(r, 'message')),
            h('td', null, h('button', { class: 'btn small danger', onclick: () => { d.rules.splice(i, 1); draw(); } }, '✕')))))),
        h('button', { class: 'btn small', onclick: () => { d.rules.push({ id: 'regel' + (d.rules.length + 1), expr: '', message: '' }); draw(); } }, '+ Regel'),
        h('p', { class: 'muted', style: 'margin-top:14px;font-size:12.5px' }, 'Formeln: + − * / ^ ( ) und Vergleiche; Funktionen IF, MIN, MAX, ABS, ROUND, SUM. Verwende die Schlüssel (z. B. cost / impressions * 1000). Kennzahlen dürfen auf andere Kennzahlen verweisen.'),
        errBox);
    }
    draw();
    openModal('Methodik bearbeiten', body, (close) => [
      h('button', { class: 'btn', onclick: () => { const def = DEFAULTS().find((m) => m.id === method.id); if (!def) return toast('Kein Standard vorhanden'); Object.assign(d, clone(def)); draw(); } }, 'Auf Standard zurücksetzen'),
      h('span', { class: 'spacer' }),
      h('button', { class: 'btn', onclick: close }, 'Abbrechen'),
      h('button', { class: 'btn primary', onclick: async () => {
        d.fields.forEach((f) => { f.key = String(f.key || '').trim().toLowerCase(); }); d.kpis.forEach((k) => { k.key = String(k.key || '').trim().toLowerCase(); k.expr = (k.expr || '').trim(); });
        d.rules = d.rules.filter((r) => (r.expr || '').trim());
        const errs = validateMethod(d); if (errs.length) { errBox.replaceChildren(...errs.map((e) => h('div', null, '• ' + e))); return; }
        const i = S.methods.findIndex((m) => m.id === method.id); S.methods[i] = d; await persistMethods(); close(); toast('Methodik gespeichert');
        if (S.ws && S.methodId === d.id) remap(); render();
      } }, 'Speichern')]);
  }

  /* ---------------------------------------------------------------- Schritt 2: Datei */
  async function loadPath(p) {
    if (!p) return toast('Pfad der Datei konnte nicht ermittelt werden – bitte „Datei wählen“ nutzen.');
    S.loading = true; S.loadError = ''; render();
    const res = await window.api.readFile(p);
    S.loading = false;
    if (res.error) { S.loadError = res.error; return render(); }
    S.file = res; const best = res.sheets.findIndex((s) => s.maxRow > 0 && s.rows.some(Boolean)); selectSheet(best < 0 ? 0 : best); render();
  }
  function selectSheet(i) {
    S.sheetIdx = i; S.orig = S.file.sheets[i]; S.ws = clone(S.orig);
    S.ws.rows.forEach((r, ri) => { if (r === null) S.ws.rows[ri] = null; });
    S.log = []; S.history = []; S.ignored = new Set(); S.sel = null; S.selSig = null; S.aiText = {};
    remap();
  }
  function remap() { const m = curMethod(); if (!m || !S.ws) return; const hr = K.detectHeaderRow(S.ws, m); S.mapping = K.autoMap(S.ws, hr, m); }
  function setHeaderRow(n) { const m = curMethod(); S.mapping = K.autoMap(S.ws, Math.max(1, Math.min(S.ws.maxRow, n)), m); }

  function renderStep2() {
    const main = $main(); main.className = ''; const m = curMethod();
    const drop = h('div', { class: 'drop' },
      h('big', null, S.loading ? 'Datei wird gelesen …' : 'Excel-Datei hierher ziehen'),
      h('div', { class: 'muted', style: 'margin-bottom:12px' }, '.xlsx oder .xlsm · die Originaldatei wird nie verändert'),
      h('button', { class: 'btn primary', disabled: S.loading, onclick: async () => { const p = await window.api.pickFile(); if (p) loadPath(p); } }, 'Datei wählen…'));
    ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
    drop.addEventListener('drop', (e) => { const f = e.dataTransfer.files && e.dataTransfer.files[0]; if (f) loadPath(window.api.pathForFile(f)); });
    const parts = [h('h1', null, 'Datei laden'), h('p', { class: 'lead' }, 'Methodik: ', h('b', null, m.name), '. Die App liest die Datei, erkennt Kopfzeile und Spalten und ordnet sie den Feldern der Methodik zu. Abweichende Spaltennamen werden ähnlichkeitsbasiert erkannt; die Zuordnung kannst du unten korrigieren.'), drop];
    if (S.loadError) parts.push(h('div', { class: 'banner err', style: 'margin-top:14px' }, S.loadError));
    if (S.file && S.ws && S.mapping) parts.push(mappingPanel(m));
    main.replaceChildren(...parts);
  }

  function mappingPanel(m) {
    const prep = K.prepareMethod(m); const keyCol = {};
    Object.keys(S.mapping.cols).forEach((c) => { const k = S.mapping.cols[c]; if (k && !keyCol[k]) keyCol[k] = +c; });
    const reqMissing = m.fields.filter((f) => f.required && !keyCol[f.key]);
    const cols = Object.keys(S.mapping.headers).map(Number).sort((a, b) => a - b);
    const sheetSel = h('select', { onchange: (e) => { selectSheet(+e.target.value); render(); } }, S.file.sheets.map((s, i) => h('option', { value: i, selected: i === S.sheetIdx }, s.name)));
    const hrIn = h('input', { type: 'number', min: 1, value: S.mapping.headerRow, style: 'width:70px', onchange: (e) => { setHeaderRow(+e.target.value || 1); render(); } });
    const opt = (k) => h('option', { value: k.key }, k.label);
    const rows = cols.map((c) => {
      const sc = S.mapping.scores[c]; const key = S.mapping.cols[c];
      const sel = h('select', { onchange: (e) => { const v = e.target.value || null; if (v) Object.keys(S.mapping.cols).forEach((c2) => { if (S.mapping.cols[c2] === v) S.mapping.cols[c2] = null; }); S.mapping.cols[c] = v; S.mapping.scores[c] = 1; render(); } },
        h('option', { value: '' }, '— nicht verwenden —'),
        h('optgroup', { label: 'Eingangsfelder' }, m.fields.map((f) => h('option', { value: f.key, selected: key === f.key }, f.label + (f.required ? ' *' : '')))),
        h('optgroup', { label: 'Kennzahlen' }, m.kpis.map((k) => h('option', { value: k.key, selected: key === k.key }, k.label))));
      return h('tr', null, h('td', { class: 'muted' }, colLetter(c)), h('td', null, S.mapping.headers[c]), h('td', null, sel),
        h('td', null, key ? h('span', { class: 'conf ' + (sc >= 0.75 ? 'hi' : 'mid') }, sc >= 0.99 ? 'sicher' : sc >= 0.75 ? 'wahrscheinlich' : 'bitte prüfen') : h('span', { class: 'conf none' }, 'ignoriert')));
    });
    const kp = m.kpis.map((k) => { const a = prep.inl[k.key.toLowerCase()]; const lack = a ? K.collectVars(a).filter((v) => !Object.keys(keyCol).some((kk) => kk.toLowerCase() === v && m.fields.some((f) => f.key === kk))) : ['?']; return { k, ok: !lack.length, lack }; });
    return h('div', { style: 'margin-top:18px' },
      h('div', { class: 'panel' },
        h('div', { class: 'row' }, h('b', null, S.file.name), h('span', { class: 'muted' }, '· SHA-256 ' + S.file.sha256.slice(0, 12) + '…'), h('span', { class: 'spacer' }),
          h('label', null, 'Blatt ', sheetSel), h('label', null, 'Kopfzeile ', hrIn),
          h('button', { class: 'btn small', onclick: () => { remap(); render(); toast('Kopfzeile und Zuordnung neu erkannt'); } }, 'Neu analysieren')),
        S.orig.truncated ? h('div', { class: 'banner warn', style: 'margin-top:10px' }, 'Das Blatt ist sehr groß und wurde gekürzt eingelesen.') : null),
      reqMissing.length ? h('div', { class: 'banner err' }, h('div', null, h('b', null, 'Pflichtfelder ohne Spalte: '), reqMissing.map((f) => f.label).join(', '), '. Bitte unten zuordnen, falls die Spalte anders heißt – sonst meldet die Prüfung den Mangel und du kannst sie in der Datei ergänzen.'))
        : h('div', { class: 'banner ok' }, 'Alle Pflichtfelder der Methodik wurden Spalten zugeordnet.'),
      h('div', { class: 'panel' }, h('h2', null, 'Spaltenzuordnung'),
        h('table', { class: 'map' }, h('thead', null, h('tr', null, ['Spalte', 'Überschrift in der Datei', 'Zuordnung', 'Erkennung'].map((x) => h('th', null, x)))), h('tbody', null, rows))),
      h('div', { class: 'panel' }, h('h2', null, 'Berechenbare Kennzahlen'), h('div', { class: 'chips' }, kp.map(({ k, ok, lack }) => h('span', { class: 'chip ' + (ok ? 'req' : ''), title: ok ? k.expr : 'Es fehlt: ' + lack.join(', ') }, (ok ? '✓ ' : '✗ ') + k.label)))),
      h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => go(1) }, '← Methodik'), h('span', { class: 'spacer' }), h('button', { class: 'btn primary', onclick: () => go(3) }, 'Prüfen →')));
  }

  /* ---------------------------------------------------------------- Zellen bearbeiten */
  const getCell = (r, c) => K.cellAt(S.ws, r, c);
  function rawOf(cell) {
    if (!cell) return ''; if (cell.f) return '=' + cell.f; if (cell.t === 'd') return cell.v;
    if (cell.v == null) return ''; return typeof cell.v === 'number' ? String(cell.v).replace('.', ',') : String(cell.v);
  }
  function dispOf(cell, r, c) {
    if (cell && cell.t === 'd' && !cell.f) { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(cell.v); return m ? m[3] + '.' + m[2] + '.' + m[1] : cell.v; }
    const v = S.rt.eff(c, r);
    if (v == null) return ''; if (v instanceof K.XlErr) return v.code;
    if (typeof v === 'number') { if (cell && /%/.test(cell.nf || '')) return (v * 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' %'; return v.toLocaleString('de-DE', { maximumFractionDigits: 4 }); }
    if (typeof v === 'boolean') return v ? 'WAHR' : 'FALSCH'; return String(v);
  }
  function ensureCell(r, c) {
    while (S.ws.rows.length < r) S.ws.rows.push(null);
    if (!S.ws.rows[r - 1]) S.ws.rows[r - 1] = [];
    const row = S.ws.rows[r - 1]; while (row.length < c) row.push(null);
    S.ws.maxRow = Math.max(S.ws.maxRow, r); S.ws.maxCol = Math.max(S.ws.maxCol, c);
    return row;
  }
  function writeCell(r, c, nc, source, reason, quiet) {
    const row = ensureCell(r, c); const before = clone(row[c - 1]);
    row[c - 1] = nc; S.history.push({ r, c, before });
    S.log.push({ time: new Date().toLocaleString('de-DE'), addr: K.addr(r, c), before: rawOf(before), after: rawOf(nc), source, reason: reason || '' });
    if (!quiet) afterEdit();
  }
  function cellFromText(r, c, text) {
    const old = clone(getCell(r, c)) || { t: 'n', v: null, nf: '' }; const t = text.trim(); const nc = { nf: old.nf || '' };
    if (t === '') return null;
    if (t[0] === '=') { nc.t = 'n'; nc.v = null; nc.f = t.slice(1); return nc; }
    const p = K.parseLooseNumber(t);
    if (p && /^[-+]?[\d.,\s]+(%|€)?$/.test(t)) { nc.t = 'n'; nc.v = p.value; } else { nc.t = 's'; nc.v = t; }
    return nc;
  }
  function applyFix(issue, quiet) {
    const f = issue.fix; if (!f || f.kind === 'none') return;
    const old = clone(getCell(issue.r, issue.c)) || { t: 'n', v: null, nf: '' }; const nc = { nf: old.nf || '' };
    if (f.kind === 'formula') { nc.t = 'n'; nc.v = null; nc.f = f.formula; } else { nc.t = typeof f.value === 'number' ? 'n' : 's'; nc.v = f.value; }
    writeCell(issue.r, issue.c, nc, 'Vorschlag', issue.title, quiet);
  }
  function undo() {
    const hst = S.history.pop(); if (!hst) return; S.log.pop();
    const row = ensureCell(hst.r, hst.c); row[hst.c - 1] = hst.before; afterEdit();
  }
  function afterEdit() { const scroll = captureScroll(); runAnalysis(); drawWork(scroll); }
  function diffEdits() {
    const out = []; const R = Math.max(S.ws.maxRow, S.orig.maxRow), C = Math.max(S.ws.maxCol, S.orig.maxCol);
    const key = (cell) => (!cell ? '' : cell.f ? 'f:' + cell.f : 'v:' + (cell.v == null ? '' : cell.v));
    for (let r = 1; r <= R; r++) for (let c = 1; c <= C; c++) {
      const a = K.cellAt(S.orig, r, c), b = K.cellAt(S.ws, r, c); if (key(a) === key(b)) continue;
      const e = { sheet: S.ws.name, addr: K.addr(r, c) };
      if (b && b.f) e.formula = b.f; else e.value = b && b.v != null ? b.v : null; out.push(e);
    }
    return out;
  }

  /* ---------------------------------------------------------------- Schritt 3: Prüfung */
  function runAnalysis() { S.analysis = K.analyze(S.ws, curMethod(), S.mapping); S.rt = S.analysis.rt; }
  const visible = () => S.analysis.issues.filter((i) => S.showIgnored || !S.ignored.has(sigOf(i)));
  const active = () => S.analysis.issues.filter((i) => !S.ignored.has(sigOf(i)));
  const selIssue = () => (S.selSig ? S.analysis.issues.find((i) => sigOf(i) === S.selSig) : null);
  function captureScroll() { const g = document.querySelector('.gridwrap'); return g ? { t: g.scrollTop, l: g.scrollLeft } : null; }

  let tdMap = new Map();
  function renderStep3() {
    const main = $main(); main.className = 'flush'; runAnalysis(); S.sel = S.sel || null; drawWork(null, true);
  }
  function drawWork(scroll, first) {
    const main = $main();
    const left = h('div', { class: 'left' }, toolbar(), formulaBar(), gridView());
    const side = sidePanel();
    main.replaceChildren(h('div', { class: 'work' }, left, side));
    const g = document.querySelector('.gridwrap');
    if (scroll && g) { g.scrollTop = scroll.t; g.scrollLeft = scroll.l; }
    else if (first && g) { const hr = tdMap.get(S.mapping.headerRow * 1000 + 1); if (hr) g.scrollTop = Math.max(0, hr.offsetTop - 60); }
  }

  function toolbar() {
    const act = active(); const fixable = act.filter((i) => i.fix.kind !== 'none' && !['type', 'missing', 'plausibility'].includes(i.type));
    return h('div', { class: 'toolbar' },
      h('b', null, S.ws.name), h('span', { class: 'muted' }, '· ' + curMethod().name),
      h('span', { class: 'spacer' }),
      h('button', { class: 'btn small', disabled: !S.history.length, onclick: undo }, '↶ Rückgängig'),
      h('button', { class: 'btn small', onclick: () => go(2) }, 'Spaltenzuordnung'),
      h('button', { class: 'btn small', disabled: !fixable.length, title: 'Übernimmt alle Vorschläge für Formeln und Werte (ausgenommen fehlende Eingaben, Textzahlen und Plausibilität)', onclick: () => applyAll(fixable) }, 'Sichere Vorschläge übernehmen (' + fixable.length + ')'),
      h('button', { class: 'btn primary small', onclick: () => go(4) }, 'Ergebnis →'));
  }
  function applyAll(list) {
    if (!list.length) return;
    if (!confirm(list.length + ' Vorschläge übernehmen? Jede Änderung wird im Prüfprotokoll festgehalten und lässt sich einzeln rückgängig machen.')) return;
    list.forEach((i) => applyFix(i, true)); toast(list.length + ' Änderungen übernommen'); afterEdit();
  }

  function formulaBar() {
    const s = S.sel; const cell = s ? getCell(s.r, s.c) : null;
    const input = h('input', { type: 'text', id: 'fbar', disabled: !s, value: s ? rawOf(cell) : '', placeholder: 'Zelle wählen, um Inhalt oder Formel zu bearbeiten', onkeydown: (e) => { if (e.key === 'Enter') commitBar(); if (e.key === 'Escape') { e.target.value = rawOf(getCell(S.sel.r, S.sel.c)); } } });
    const commitBar = () => { if (!S.sel) return; const nc = cellFromText(S.sel.r, S.sel.c, input.value); if (JSON.stringify(nc) === JSON.stringify(getCell(S.sel.r, S.sel.c))) return; writeCell(S.sel.r, S.sel.c, nc, 'Manuell', ''); };
    return h('div', { class: 'fbar' }, h('span', { class: 'addr' }, s ? K.addr(s.r, s.c) : '–'), h('span', { class: 'muted' }, 'ƒx'), input,
      h('button', { class: 'btn small', disabled: !s, onclick: commitBar }, 'Übernehmen'));
  }

  function gridView() {
    tdMap = new Map(); const m = curMethod(); const mp = S.mapping; const ws = S.ws;
    const byCell = new Map(); S.analysis.issues.forEach((i) => { if (i.r && i.c && !S.ignored.has(sigOf(i))) { const k = i.r * 1000 + i.c; const o = byCell.get(k); const rank = { error: 3, warn: 2, info: 1 }; if (!o || rank[i.sev] > rank[o]) byCell.set(k, i.sev); } });
    const rowsInfo = {}; S.analysis.rows.forEach((x) => (rowsInfo[x.r] = x));
    const maxC = Math.max(ws.maxCol, ...Object.keys(mp.headers).map(Number), 1); const maxR = Math.min(ws.maxRow, 3000);
    const label = (k) => { const f = m.fields.find((x) => x.key === k); if (f) return { t: f.label, req: f.required }; const kp = m.kpis.find((x) => x.key === k); return kp ? { t: kp.label + ' ƒ', req: false } : null; };
    const head1 = h('tr', null, h('th', { class: 'rn' }, ''), ...Array.from({ length: maxC }, (_, i) => h('th', null, colLetter(i + 1))));
    const head2 = h('tr', null, h('th', { class: 'rn' }, ''), ...Array.from({ length: maxC }, (_, i) => { const k = mp.cols[i + 1]; const l = k ? label(k) : null; return h('th', { class: 'maplabel' + (l ? ' on' : '') + (l && l.req ? ' req' : '') }, l ? l.t : ''); }));
    const body = [];
    for (let r = 1; r <= maxR; r++) {
      const row = ws.rows[r - 1]; const info = rowsInfo[r];
      const tr = h('tr', { class: r === mp.headerRow ? 'hdr' : info && info.total ? 'tot' : '' }, h('th', { class: 'rn' }, r));
      for (let c = 1; c <= maxC; c++) {
        const cell = row ? row[c - 1] : null; const key = r * 1000 + c; const sev = byCell.get(key);
        const v = cell ? S.rt.eff(c, r) : null;
        const td = h('td', { class: [typeof v === 'number' || (cell && cell.t === 'n') ? 'num' : '', cell && cell.f ? 'fx' : '', mp.cols[c] && r > mp.headerRow ? 'mapped' : '', sev ? 'i-' + sev : '', S.sel && S.sel.r === r && S.sel.c === c ? 'sel' : ''].filter(Boolean).join(' '), title: cell && cell.f ? '=' + cell.f : null, onclick: () => selectCell(r, c) }, cell ? dispOf(cell, r, c) : '');
        td.dataset.rc = key; tdMap.set(key, td); tr.append(td);
      }
      body.push(tr);
    }
    const wrap = h('div', { class: 'gridwrap' }, h('table', { class: 'grid' }, h('thead', null, head1, head2), h('tbody', null, body)));
    if (ws.maxRow > maxR) wrap.append(h('div', { class: 'empty' }, 'Anzeige auf die ersten ' + maxR + ' Zeilen begrenzt.'));
    return wrap;
  }

  function selectCell(r, c, opts) {
    const prev = S.sel && tdMap.get(S.sel.r * 1000 + S.sel.c); if (prev) prev.classList.remove('sel');
    S.sel = { r, c }; const td = tdMap.get(r * 1000 + c); if (td) { td.classList.add('sel'); if (opts && opts.scroll) td.scrollIntoView({ block: 'center', inline: 'center' }); }
    const here = S.analysis.issues.filter((i) => i.r === r && i.c === c && !S.ignored.has(sigOf(i)));
    if (here.length) { if (!here.some((i) => sigOf(i) === S.selSig)) S.selSig = sigOf(here[0]); } else if (!(opts && opts.keepIssue)) S.selSig = null;
    refreshChrome();
  }
  function refreshChrome() {
    const fb = document.querySelector('.fbar'); if (fb) fb.replaceWith(formulaBar());
    const sd = document.querySelector('.side'); if (sd) sd.replaceWith(sidePanel());
  }
  function selectIssue(i) {
    S.selSig = sigOf(i);
    if (i.r && i.c) selectCell(i.r, i.c, { scroll: true, keepIssue: true }); else refreshChrome();
  }

  const SEV = { error: 'Fehler', warn: 'Warnung', info: 'Hinweis' };
  function sidePanel() {
    const all = active(); const nErr = all.filter((i) => i.sev === 'error').length, nWarn = all.filter((i) => i.sev === 'warn').length;
    const list = visible().filter((i) => S.filter === 'all' || i.sev === S.filter);
    const pill = (k, t) => h('button', { class: 'pill' + (S.filter === k ? ' on' : ''), onclick: () => { S.filter = k; refreshChrome(); } }, t);
    const head = h('div', { class: 'side-head' },
      h('div', { class: 'row' }, h('b', null, 'Prüfergebnis'), h('span', { class: 'spacer' }), nErr + nWarn === 0 ? h('span', { class: 'banner ok', style: 'margin:0;padding:2px 10px' }, 'Keine Auffälligkeiten') : null),
      h('div', { class: 'counts' }, pill('all', 'Alle ' + all.length), pill('error', nErr + ' Fehler'), pill('warn', nWarn + ' Warnungen'),
        S.ignored.size ? h('button', { class: 'pill', onclick: () => { S.showIgnored = !S.showIgnored; refreshChrome(); } }, S.ignored.size + ' ignoriert ' + (S.showIgnored ? '(ausblenden)' : '(anzeigen)')) : null));
    const items = list.map((i) => h('div', { class: 'item' + (sigOf(i) === S.selSig ? ' sel' : ''), onclick: () => selectIssue(i) },
      h('span', { class: 'dot ' + i.sev, style: 'margin-top:6px' }), h('div', { class: 't' }, h('b', null, i.title), h('small', null, i.fix.kind !== 'none' ? 'Vorschlag verfügbar' : i.r ? 'manuell prüfen' : 'Struktur')), h('span', { class: 'a' }, i.r ? K.addr(i.r, i.c) : '–')));
    return h('aside', { class: 'side' }, head, detailCard(), h('div', { class: 'ilist' }, items.length ? items : h('div', { class: 'empty' }, all.length ? 'Keine Befunde in dieser Ansicht.' : '✓ Alle geprüften Zellen sind in Ordnung.')));
  }

  function detailCard() {
    const i = selIssue(); const box = h('div', { class: 'detail' });
    if (!i) {
      if (S.sel) { const c = getCell(S.sel.r, S.sel.c); box.append(h('b', null, 'Zelle ' + K.addr(S.sel.r, S.sel.c)), h('p', { class: 'muted' }, c ? 'Keine Auffälligkeit. Inhalt: ' + (rawOf(c) || '(leer)') : 'Leere Zelle ohne Auffälligkeit. Inhalt oder Formel kannst du oben in der Formelleiste eingeben.')); }
      else box.append(h('p', { class: 'muted', style: 'margin:0' }, 'Wähle einen Befund aus der Liste oder klicke auf eine farbig markierte Zelle. Rot = Fehler, orange = Warnung.'));
      return box;
    }
    const cell = i.r ? getCell(i.r, i.c) : null;
    box.append(h('h3', null, h('span', { class: 'dot ' + i.sev, style: 'margin-top:6px' }), h('span', null, i.title, ' ', i.r ? h('span', { class: 'a mono muted' }, '(' + K.addr(i.r, i.c) + ')') : null)),
      h('div', { class: 'muted', style: 'font-size:12px' }, SEV[i.sev] + ' · ' + ({ missing: 'Fehlender Wert', type: 'Falscher Datentyp', negative: 'Negativwert', 'formula-error': 'Formelfehler', 'formula-dev': 'Formel weicht von Methodik ab', 'formula-inconsistent': 'Uneinheitliche Spaltenformel', hardcoded: 'Fester Wert statt Formel', 'value-dev': 'Abweichender Wert', 'kpi-empty': 'Kennzahl fehlt', plausibility: 'Plausibilität', 'total-sum': 'Summenzeile', 'total-ratio': 'Summenzeile (Kennzahl)', struct: 'Struktur', method: 'Methodik' }[i.type] || i.type)),
      h('div', { class: 'why' }, i.why));
    if (i.fix.kind !== 'none') {
      const newRaw = i.fix.kind === 'formula' ? '=' + i.fix.formula : String(i.fix.value).replace('.', ',');
      box.append(h('div', { class: 'suggest' }, h('b', null, 'Vorschlag'), h('div', null, i.fix.label), h('div', { class: 'diff' }, h('span', null, 'jetzt'), h('span', { class: 'mono' }, rawOf(cell) || '(leer)'), h('span', null, 'neu'), h('span', { class: 'mono' }, newRaw))));
    } else if (i.type === 'struct') {
      box.append(h('div', { class: 'suggest' }, h('b', null, 'Vorschlag'), h('div', null, 'Spalte zuordnen oder in der Datei ergänzen.'), h('button', { class: 'btn small', style: 'margin-top:6px', onclick: () => go(2) }, 'Zur Spaltenzuordnung')));
    } else if (i.r) {
      box.append(h('div', { class: 'suggest' }, h('b', null, 'Vorschlag'), h('div', null, 'Kein automatischer Vorschlag möglich. Trage den korrekten Wert oder die Formel in der Formelleiste ein.')));
    }
    const btns = h('div', { class: 'row' },
      i.fix.kind !== 'none' ? h('button', { class: 'btn primary small', onclick: () => applyFix(i) }, 'Übernehmen') : null,
      i.r ? h('button', { class: 'btn small', onclick: () => document.getElementById('fbar').focus() }, 'Manuell bearbeiten') : null,
      h('button', { class: 'btn small', onclick: () => { const sg = sigOf(i); if (S.ignored.has(sg)) S.ignored.delete(sg); else S.ignored.add(sg); S.selSig = null; afterEdit(); } }, S.ignored.has(sigOf(i)) ? 'Nicht mehr ignorieren' : 'Ignorieren'),
      S.settings.aiEnabled && S.settings.hasKey ? h('button', { class: 'btn small', disabled: S.aiBusy, onclick: () => askAi(i) }, S.aiBusy ? 'KI denkt …' : 'Mit KI erklären') : null);
    box.append(btns);
    const t = S.aiText[sigOf(i)]; if (t) box.append(h('div', { class: 'ai' }, t));
    return box;
  }

  /* ---- KI */
  async function askAi(i) {
    const m = curMethod(); S.aiBusy = true; refreshChrome();
    const rowCtx = [];
    if (i.r) for (const c of Object.keys(S.mapping.headers).map(Number)) {
      const k = S.mapping.cols[c]; if (!k) continue; const f = m.fields.find((x) => x.key === k);
      if (f && f.type === 'text' && !S.settings.sendNames) continue;
      const cell = getCell(i.r, c); rowCtx.push('  ' + S.mapping.headers[c] + ' [' + K.addr(i.r, c) + ']: ' + (cell && cell.f ? '=' + cell.f + ' → ' : '') + dispOf(cell, i.r, c));
    }
    const prompt = ['Methodik: ' + m.name, 'Kennzahlen: ' + m.kpis.map((k) => k.label + ' = ' + k.expr).join('; '), '',
      'Befund: ' + i.title + (i.r ? ' (Zelle ' + K.addr(i.r, i.c) + ')' : ''), 'Automatische Analyse: ' + i.why, i.fix.kind !== 'none' ? 'Regelbasierter Vorschlag: ' + i.fix.label : '', '',
      rowCtx.length ? 'Zeile:\n' + rowCtx.join('\n') : '', '', 'Erkläre knapp, was vermutlich schiefgelaufen ist, und nenne die konkrete Korrektur (Excel-Formel mit englischen Funktionsnamen oder Wert). Wenn der regelbasierte Vorschlag falsch erscheint, sage das.'].join('\n');
    const res = await window.api.aiExplain({ system: 'Du bist Controlling-Experte für Mediaagenturen (Mediaplanung, Reporting, KPI-Berechnung). Antworte auf Deutsch, präzise, maximal 120 Wörter, ohne Einleitung.', prompt });
    S.aiBusy = false; S.aiText[sigOf(i)] = res.error ? '⚠ ' + res.error : res.text; refreshChrome();
  }

  /* ---------------------------------------------------------------- Schritt 4: Ergebnis */
  function buildResult() {
    const m = curMethod(); const res = K.computeResults(S.ws, m, S.mapping);
    const fields = m.fields.filter((f) => f.type !== 'text' && Object.values(S.mapping.cols).includes(f.key));
    const head = ['Excel-Zeile', 'Bezeichnung', ...fields.map((f) => f.label), ...m.kpis.map((k) => k.label)];
    const fmt = (v, o) => K.formatKpi(v, o);
    const cellsFor = (vals, kp) => [...fields.map((f) => vals[f.key]), ...m.kpis.map((k) => kp[k.key])];
    const rows = res.rows.map((x) => [x.r, x.label, ...cellsFor(x.vals, x.kpis)]);
    const total = ['', 'Gesamt', ...cellsFor(res.total.vals, res.total.kpis)];
    return { m, res, fields, head, rows, total, fmt };
  }
  function renderStep4() {
    const main = $main(); main.className = ''; runAnalysis(); const R = buildResult(); const act = active();
    const nErr = act.filter((i) => i.sev === 'error').length, nWarn = act.filter((i) => i.sev === 'warn').length; const edits = diffEdits();
    const kpiCols = R.m.kpis; const numFields = R.fields;
    const tbl = h('table', { class: 'res' }, h('thead', null, h('tr', null, h('th', null, 'Zeile'), h('th', null, 'Bezeichnung'), numFields.map((f) => h('th', null, f.label)), kpiCols.map((k) => h('th', { class: 'k' }, k.label)))),
      h('tbody', null, R.res.rows.map((x) => h('tr', null, h('td', null, x.r), h('td', null, x.label), numFields.map((f) => h('td', null, x.vals[f.key] == null ? '–' : K.fmtDE(x.vals[f.key], 2))), kpiCols.map((k) => h('td', { class: 'k' }, K.formatKpi(x.kpis[k.key], k))))),
        h('tr', { class: 't' }, h('td', null, ''), h('td', null, 'Gesamt (aus Summen)'), numFields.map((f) => h('td', null, R.res.total.vals[f.key] == null ? '–' : K.fmtDE(R.res.total.vals[f.key], 2))), kpiCols.map((k) => h('td', { class: 'k' }, K.formatKpi(R.res.total.kpis[k.key], k))))));
    main.replaceChildren(...[
      h('h1', null, 'Ergebnis'),
      h('p', { class: 'lead' }, 'Alle Kennzahlen sind nach der Methodik „' + R.m.name + '“ neu berechnet – aus den Eingangswerten der Datei, nicht aus eventuell fehlerhaften Excel-Formeln. Quoten in der Gesamtzeile entstehen aus den Summen, nicht als Durchschnitt.'),
      nErr ? h('div', { class: 'banner err' }, nErr + ' Fehler sind noch offen' + (nWarn ? ' (+ ' + nWarn + ' Warnungen)' : '') + '. Die Ergebnisse unten verwenden die aktuellen Zellwerte; offene Fehler können sie verfälschen. ', h('button', { class: 'btn small', onclick: () => go(3) }, 'Zur Prüfung')) : nWarn ? h('div', { class: 'banner warn' }, nWarn + ' Warnungen offen. ', h('button', { class: 'btn small', onclick: () => go(3) }, 'Zur Prüfung')) : h('div', { class: 'banner ok' }, 'Keine offenen Auffälligkeiten.'),
      R.res.lacking.length ? h('div', { class: 'banner warn' }, 'Nicht berechenbar (Eingangsspalten fehlen): ' + R.res.lacking.map((k) => R.m.kpis.find((x) => x.key === k).label).join(', ')) : null,
      h('div', { class: 'panel', style: 'overflow:auto' }, tbl),
      h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => go(3) }, '← Zur Prüfung'), h('span', { class: 'spacer' }), h('span', { class: 'muted' }, edits.length + ' geänderte Zellen'),
        h('button', { class: 'btn primary', onclick: () => exportFile(R, edits) }, 'Korrigierte Excel speichern…'))].filter(Boolean));
  }

  async function exportFile(R, edits) {
    const m = R.m; const act = active();
    const nf = (o) => ({ percent: '0.00%', currency: '#,##0.00 "€"', integer: '#,##0', number: '#,##0.00' }[(o && o.format) || 'number']);
    const results = { head: R.head, rows: [...R.rows, R.total], numFmts: ['0', '@', ...R.fields.map(() => '#,##0.##'), ...m.kpis.map(nf)] };
    const pr = [];
    pr.push(['Metadaten', '', '', 'Datei', S.file.name], ['Metadaten', '', '', 'SHA-256 der Originaldatei', S.file.sha256], ['Metadaten', '', '', 'Blatt', S.ws.name], ['Metadaten', '', '', 'Methodik', m.name + (m.placeholder ? ' (Platzhalter)' : '')],
      ['Metadaten', '', '', 'Programm', 'MediaKPI Studio ' + S.info.version], ['Metadaten', new Date().toLocaleString('de-DE'), '', 'Erstellt', '']);
    S.log.forEach((l) => pr.push(['Änderung', l.time, l.addr, (l.reason || 'Manuelle Änderung') + ' [' + l.source + ']', (l.before || '(leer)') + '  →  ' + (l.after || '(leer)')]));
    S.analysis.issues.forEach((i) => pr.push([S.ignored.has(sigOf(i)) ? 'Ignoriert' : 'Offener Befund', '', i.r ? K.addr(i.r, i.c) : '–', i.title, i.why]));
    const payload = { path: S.file.path, edits, results, protocol: { head: ['Bereich', 'Zeitpunkt', 'Zelle', 'Beschreibung', 'Aktion / Details'], rows: pr } };
    const r = await window.api.saveCorrected(payload);
    if (r.canceled) return; if (r.error) return toast(r.error);
    toast('Gespeichert: ' + r.path); window.api.reveal(r.path);
  }

  /* ---------------------------------------------------------------- Einstellungen */
  async function openSettings() {
    S.settings = await window.api.settingsGet(); const st = S.settings;
    const key = h('input', { type: 'password', placeholder: st.hasKey ? '••••••••  (hinterlegt)' : 'sk-ant-…', autocomplete: 'off' });
    const model = h('input', { type: 'text', value: st.model }); const en = h('input', { type: 'checkbox', checked: st.aiEnabled }); const names = h('input', { type: 'checkbox', checked: st.sendNames });
    openModal('Einstellungen', h('div', null,
      h('h2', null, 'KI-Anbindung (optional)'),
      h('p', { class: 'muted' }, 'Die Prüfung und die Vorschläge laufen vollständig lokal. Nur wenn du bei einem Befund „Mit KI erklären“ drückst, werden der Befund, die Methodikformeln und die Werte der betroffenen Zeile an die Anthropic-API gesendet. Alle anderen Daten bleiben auf diesem Rechner.'),
      h('label', { class: 'row', style: 'margin:8px 0' }, en, 'KI-Erklärungen aktivieren'),
      h('label', { class: 'fld' }, h('span', null, 'API-Schlüssel' + (st.encrypted ? ' (wird verschlüsselt über Windows gespeichert)' : ' (wird nur für diese Sitzung gehalten)')), key),
      h('label', { class: 'fld' }, h('span', null, 'Modell'), model),
      h('label', { class: 'row', style: 'margin:8px 0' }, names, 'Kampagnen- und Bezeichnungstexte an die KI mitsenden (standardmäßig aus)'),
      st.hasKey ? h('button', { class: 'btn small danger', onclick: async () => { await window.api.settingsSet({ clearKey: true }); S.settings = await window.api.settingsGet(); toast('Schlüssel entfernt'); } }, 'Gespeicherten Schlüssel entfernen') : null,
      h('hr', { style: 'border:none;border-top:1px solid var(--line);margin:18px 0' }),
      h('p', { class: 'muted' }, 'MediaKPI Studio · Version ' + S.info.version)),
    (close) => [h('button', { class: 'btn', onclick: close }, 'Abbrechen'), h('button', { class: 'btn primary', onclick: async () => {
      await window.api.settingsSet({ aiEnabled: en.checked, model: model.value, sendNames: names.checked, apiKey: key.value || undefined });
      S.settings = await window.api.settingsGet(); close(); toast('Einstellungen gespeichert'); if (S.step === 3) refreshChrome();
    } }, 'Speichern')], true);
  }

  /* ---------------------------------------------------------------- Start */
  async function init() {
    window.addEventListener('dragover', (e) => e.preventDefault()); window.addEventListener('drop', (e) => e.preventDefault());
    document.getElementById('btn-settings').addEventListener('click', openSettings);
    document.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'z' && S.step === 3 && document.activeElement && document.activeElement.tagName !== 'INPUT') { e.preventDefault(); undo(); } });
    S.info = await window.api.appInfo(); S.settings = await window.api.settingsGet();
    const saved = await window.api.methodsLoad(); S.methods = Array.isArray(saved) && saved.length ? saved : DEFAULTS();
    render();
  }
  init();
})();
