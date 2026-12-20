// Nur für automatische UI-Tests: ersetzt die nativen Dateidialoge durch feste Pfade.
const { dialog } = require('electron');
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [process.env.T_PICK] });
dialog.showSaveDialog = async () => ({ canceled: false, filePath: process.env.T_SAVE });
require('../main.js');
