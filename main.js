'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, safeStorage, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const { readWorkbook, writeCorrected } = require('./build/xlsx-io.bundle.js');

const userFile = (n) => path.join(app.getPath('userData'), n);
const readJson = (n, dflt) => { try { return JSON.parse(fs.readFileSync(userFile(n), 'utf8')); } catch (e) { return dflt; } };
const writeJson = (n, o) => { fs.mkdirSync(app.getPath('userData'), { recursive: true }); fs.writeFileSync(userFile(n), JSON.stringify(o, null, 2), 'utf8'); };

let win = null;
let sessionKey = null; // API-Key nur im Arbeitsspeicher, falls keine Verschlüsselung verfügbar

function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1100, minHeight: 700, backgroundColor: '#f4f6f8', title: 'MediaKPI Studio',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  Menu.setApplicationMenu(null);
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
}

app.whenReady().then(() => { createWindow(); app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); }); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

/* ---------- App / Dateien ---------- */
const PKG = require('./package.json');
ipcMain.handle('app:info', () => ({ version: PKG.version, name: PKG.productName }));

ipcMain.handle('file:pick', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Excel-Datei wählen', properties: ['openFile'], filters: [{ name: 'Excel', extensions: ['xlsx', 'xlsm'] }] });
  return r.canceled ? null : r.filePaths[0];
});

ipcMain.handle('file:read', async (_e, p) => {
  try {
    if (!p || !/\.(xlsx|xlsm)$/i.test(p)) return { error: 'Bitte eine Excel-Datei (.xlsx oder .xlsm) wählen. Ältere .xls-Dateien bitte zuerst in Excel als .xlsx speichern.' };
    const wb = await readWorkbook(p);
    return { path: p, name: path.basename(p), ...wb };
  } catch (e) { return { error: 'Datei konnte nicht gelesen werden: ' + e.message }; }
});

ipcMain.handle('file:save-corrected', async (_e, payload) => {
  try {
    const base = path.basename(payload.path).replace(/\.(xlsx|xlsm)$/i, '');
    const r = await dialog.showSaveDialog(win, { title: 'Korrigierte Datei speichern', defaultPath: path.join(path.dirname(payload.path), base + '_korrigiert.xlsx'), filters: [{ name: 'Excel', extensions: ['xlsx'] }] });
    if (r.canceled) return { canceled: true };
    if (path.resolve(r.filePath) === path.resolve(payload.path)) return { error: 'Die Originaldatei wird nie überschrieben. Bitte einen anderen Namen wählen.' };
    await writeCorrected(payload, r.filePath);
    return { path: r.filePath };
  } catch (e) { return { error: 'Speichern fehlgeschlagen: ' + e.message }; }
});
ipcMain.handle('file:reveal', (_e, p) => { if (p) shell.showItemInFolder(p); });

/* ---------- Methodiken ---------- */
ipcMain.handle('methods:load', () => readJson('methods.json', null));
ipcMain.handle('methods:save', (_e, m) => { writeJson('methods.json', m); return true; });
ipcMain.handle('methods:export', async (_e, m) => {
  const r = await dialog.showSaveDialog(win, { title: 'Methodiken exportieren', defaultPath: 'methodiken.json', filters: [{ name: 'JSON', extensions: ['json'] }] });
  if (r.canceled) return { canceled: true };
  fs.writeFileSync(r.filePath, JSON.stringify(m, null, 2), 'utf8'); return { path: r.filePath };
});
ipcMain.handle('methods:import', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Methodiken importieren', properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] });
  if (r.canceled) return { canceled: true };
  try { return { data: JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8')) }; } catch (e) { return { error: 'Datei ist keine gültige JSON-Datei.' }; }
});

/* ---------- Einstellungen + KI ---------- */
function loadKey() {
  if (sessionKey) return sessionKey;
  const s = readJson('settings.json', {});
  if (s.keyEnc && safeStorage.isEncryptionAvailable()) { try { return safeStorage.decryptString(Buffer.from(s.keyEnc, 'base64')); } catch (e) { return null; } }
  return null;
}
ipcMain.handle('settings:get', () => {
  const s = readJson('settings.json', {});
  return { aiEnabled: !!s.aiEnabled, model: s.model || 'claude-sonnet-5-5', sendNames: !!s.sendNames, hasKey: !!loadKey(), encrypted: safeStorage.isEncryptionAvailable() };
});
ipcMain.handle('settings:set', (_e, n) => {
  const s = readJson('settings.json', {});
  if ('aiEnabled' in n) s.aiEnabled = !!n.aiEnabled;
  if ('model' in n && n.model) s.model = String(n.model).trim();
  if ('sendNames' in n) s.sendNames = !!n.sendNames;
  if (n.clearKey) { delete s.keyEnc; sessionKey = null; }
  if (n.apiKey) {
    const k = String(n.apiKey).trim();
    if (safeStorage.isEncryptionAvailable()) { s.keyEnc = safeStorage.encryptString(k).toString('base64'); sessionKey = null; } else { sessionKey = k; }
  }
  writeJson('settings.json', s);
  return true;
});

ipcMain.handle('ai:explain', async (_e, { system, prompt }) => {
  const s = readJson('settings.json', {});
  const key = loadKey();
  if (!s.aiEnabled) return { error: 'Die KI-Anbindung ist in den Einstellungen ausgeschaltet.' };
  if (!key) return { error: 'Kein API-Schlüssel hinterlegt (Einstellungen).' };
  const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 60000);
  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', signal: ctl.signal,
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: s.model || 'claude-sonnet-5-5', max_tokens: 800, system, messages: [{ role: 'user', content: prompt }] }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return { error: 'KI-Anfrage fehlgeschlagen (' + res.status + '): ' + ((body.error && body.error.message) || 'unbekannter Fehler') };
    const text = (body.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
    return { text: text || 'Keine Antwort erhalten.' };
  } catch (e) { return { error: e.name === 'AbortError' ? 'Zeitüberschreitung bei der KI-Anfrage.' : 'KI nicht erreichbar: ' + e.message }; }
  finally { clearTimeout(timer); }
});
