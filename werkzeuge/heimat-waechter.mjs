// Erster Import des Wächters (server.mjs): verwirft geerbte Werte einer anderen Engine und interne Werte von außen (Regeln in
// werkzeuge/heimat.mjs), bevor irgendein anderes Modul die Umgebung liest. Eigene Datei, weil Importe vor dem Rumpf von server.mjs laufen: Ein Aufruf
// dort käme zu spät, sobald ein eingebundenes Modul beim Laden process.env liest.
import { join } from 'node:path';
import { heimatPruefen } from './heimat.mjs';

heimatPruefen(join(import.meta.dirname, '..'), { waechter: true });
