'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');
const inv = (ch, ...a) => ipcRenderer.invoke(ch, ...a);
contextBridge.exposeInMainWorld('api', {
  appInfo: () => inv('app:info'),
  pickFile: () => inv('file:pick'),
  readFile: (p) => inv('file:read', p),
  pathForFile: (f) => { try { return webUtils.getPathForFile(f); } catch (e) { return ''; } },
  saveCorrected: (payload) => inv('file:save-corrected', payload),
  reveal: (p) => inv('file:reveal', p),
  methodsLoad: () => inv('methods:load'),
  methodsSave: (m) => inv('methods:save', m),
  methodsExport: (m) => inv('methods:export', m),
  methodsImport: () => inv('methods:import'),
  settingsGet: () => inv('settings:get'),
  settingsSet: (s) => inv('settings:set', s),
  aiExplain: (payload) => inv('ai:explain', payload),
});
