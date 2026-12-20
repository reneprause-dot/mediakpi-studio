/* Standard-Methodiken (PLATZHALTER).
 * Die drei echten Methodiken werden später hier bzw. im Methodik-Editor der App hinterlegt.
 * Ausdrücke: + - * / ^ ( ) % , Vergleiche (<=, >=, <, >, =), Funktionen IF, MIN, MAX, ABS, ROUND, SUM.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DEFAULT_METHODS = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const F = (key, label, o) => Object.assign({ key, label, type: 'number', required: false, agg: 'sum', min: 0, synonyms: [], derive: '', int: false }, o || {});
  const K = (key, label, expr, format, synonyms) => ({ key, label, expr, format: format || 'number', synonyms: synonyms || [] });

  const textFields = [
    F('kampagne', 'Kampagne', { type: 'text', agg: 'none', min: null, synonyms: ['Campaign', 'Kampagnenname', 'Werbemittel', 'Placement', 'Maßnahme', 'Position', 'Kanal', 'Medium'] }),
  ];
  const imp = (req) => F('impressions', 'Impressions', { required: req, int: true, synonyms: ['Impr', 'Imps', 'Ad Impressions', 'AIs', 'Einblendungen', 'Sichtkontakte', 'Kontakte', 'Bruttokontakte'] });
  const clk = (req) => F('clicks', 'Klicks', { required: req, int: true, synonyms: ['Clicks', 'Klicks gesamt', 'Link Clicks', 'Ad Clicks'], derive: 'ctr * impressions' });
  const cost = (req) => F('cost', 'Kosten', { required: req, synonyms: ['Spend', 'Budget', 'Mediakosten', 'Media Spend', 'Werbekosten', 'Ausgaben', 'Kosten netto', 'Bruttokosten', 'Cost'] });
  const conv = (req) => F('conversions', 'Conversions', { required: req, int: true, synonyms: ['Conv', 'Käufe', 'Leads', 'Abschlüsse', 'Orders', 'Bestellungen', 'Transaktionen', 'Sales'] });
  const rev = (req) => F('revenue', 'Umsatz', { required: req, synonyms: ['Revenue', 'Conversion Value', 'Conversionwert', 'Erlös', 'Warenkorbwert', 'Umsatz netto'] });
  const reach = (req) => F('reach', 'Reichweite', { required: req, int: true, synonyms: ['Reach', 'Unique Users', 'Unique Reach', 'Nettoreichweite', 'Uniques'] });
  const views = (req) => F('views', 'Video Views', { required: req, int: true, synonyms: ['Views', 'Completed Views', 'Video Completions', 'Vollständige Views', 'Video Plays', 'Aufrufe'] });

  const kTkp = K('tkp', 'TKP', 'cost / impressions * 1000', 'currency', ['CPM', 'Tausenderkontaktpreis', 'Tausender-Kontakt-Preis', 'eCPM']);
  const kCtr = K('ctr', 'CTR', 'clicks / impressions', 'percent', ['Click-Through-Rate', 'Klickrate', 'Click Rate']);
  const kCpc = K('cpc', 'CPC', 'cost / clicks', 'currency', ['Kosten pro Klick', 'Cost per Click', 'Klickpreis']);
  const kCvr = K('cvr', 'CVR', 'conversions / clicks', 'percent', ['Conversion Rate', 'Conversionrate', 'Konversionsrate']);
  const kCpa = K('cpa', 'CPA', 'cost / conversions', 'currency', ['CPO', 'CPL', 'Cost per Action', 'Kosten pro Conversion', 'Kosten pro Order', 'Kosten pro Lead', 'Cost per Order']);
  const kRoas = K('roas', 'ROAS', 'revenue / cost', 'number', ['Return on Ad Spend', 'Werbekostenumsatzverhältnis']);
  const kFreq = K('frequency', 'Frequency', 'impressions / reach', 'number', ['Frequenz', 'Kontaktdosis', 'Ø Kontakte', 'Durchschnittsfrequenz', 'Avg Frequency']);
  const kTkr = K('tkr', 'TKR', 'cost / reach * 1000', 'currency', ['Tausender-Reichweite-Preis', 'Cost per Reach', 'CPR', 'Kosten pro 1000 Reichweite']);
  const kVtr = K('vtr', 'VTR', 'views / impressions', 'percent', ['View-Through-Rate', 'View Rate', 'Viewrate', 'Completion Rate']);
  const kCpv = K('cpv', 'CPV', 'cost / views', 'currency', ['Cost per View', 'Kosten pro View', 'CPCV', 'Cost per Completed View']);

  const rImpClk = { id: 'clicks-impr', expr: 'clicks <= impressions', message: 'Klicks sind höher als Impressions' };
  const rClkConv = { id: 'conv-clicks', expr: 'conversions <= clicks', message: 'Conversions sind höher als Klicks' };
  const rReach = { id: 'reach-impr', expr: 'reach <= impressions', message: 'Reichweite ist höher als Impressions' };
  const rViews = { id: 'views-impr', expr: 'views <= impressions', message: 'Views sind höher als Impressions' };

  return [
    {
      id: 'm1', placeholder: true, name: 'Methodik 1 – Performance',
      description: 'PLATZHALTER · klick- und conversionbasierte Kampagnen (TKP, CTR, CPC, CVR, CPA, ROAS)',
      fields: textFields.concat([imp(true), clk(true), cost(true), conv(true), rev(false)]),
      kpis: [kTkp, kCtr, kCpc, kCvr, kCpa, kRoas], rules: [rImpClk, rClkConv],
    },
    {
      id: 'm2', placeholder: true, name: 'Methodik 2 – Reichweite',
      description: 'PLATZHALTER · Branding und Reichweite (TKP, Frequency, TKR, VTR)',
      fields: textFields.concat([imp(true), cost(true), reach(true), views(false)]),
      kpis: [kTkp, kFreq, kTkr, kVtr], rules: [rReach, rViews],
    },
    {
      id: 'm3', placeholder: true, name: 'Methodik 3 – Video',
      description: 'PLATZHALTER · Video und Engagement (TKP, VTR, CPV, CTR)',
      fields: textFields.concat([imp(true), cost(true), views(true), clk(false)]),
      kpis: [kTkp, kVtr, kCpv, kCtr], rules: [rViews, rImpClk],
    },
  ];
});
