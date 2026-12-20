# MediaKPI Studio

Windows-Programm zur Prüfung von Mediaagentur-Excel-Dateien und zur Berechnung der KPIs nach einer wählbaren Methodik.

## Ablauf in der App
1. **Methodik** wählen (drei Methodiken; aktuell Platzhalter, per „Bearbeiten“ oder JSON-Import befüllbar)
2. **Datei** per Drag and Drop oder Dateidialog laden. Kopfzeile und Spalten werden erkannt, die Zuordnung ist korrigierbar.
3. **Prüfung**: Tabelle mit markierten Zellen, rechts Befund, Begründung und Korrekturvorschlag. Bearbeiten über die Formelleiste.
4. **Ergebnis**: KPIs je Zeile und gesamt, Export als korrigierte Excel (Original bleibt unverändert) mit Blättern „KPI-Ergebnis“ und „Pruefprotokoll“.

## Was geprüft wird
Pflichtspalten und leere Pflichtzellen, Text statt Zahlen, Negativwerte, Formelfehler (#DIV/0!, #REF! …) im ganzen Blatt, Formeln gegen die Methodik (rechnerischer Vergleich), uneinheitliche Spaltenformeln, feste Werte statt Formeln, Plausibilitätsregeln (z. B. Klicks ≤ Impressions), Summenzeilen (Summen und Quoten aus Summen).

## Installer bauen
Der Installer wird auf GitHub gebaut: Projekt in ein Repository hochladen, unter *Actions → Windows-Installer bauen → Run workflow* starten, danach das Artefakt `MediaKPI-Studio-Setup` herunterladen.
Lokal unter Windows: `npm install` und `npm run dist`.

## Tests
`npm test` prüft die Rechen- und Prüf-Engine gegen `test/sample-mediaplan.xlsx` (mit absichtlich eingebauten Fehlern; neu erzeugbar mit `node test/make-sample.js`).

## KI-Anbindung (optional)
In den Einstellungen aktivierbar. Nur bei „Mit KI erklären“ werden Befund, Methodikformeln und die betroffene Zeile an die Anthropic-API gesendet. Der API-Schlüssel wird über Windows verschlüsselt gespeichert.
