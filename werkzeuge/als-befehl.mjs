// Läuft eine Datei als Befehl (node werkzeuge/x.mjs) und wird nicht nur eingebunden? Vergleicht echte Pfade. Vorher verglichen die Befehle
// process.argv[1] mit import.meta.url; über einen verlinkten Ordner (am Mac /var → /private/var, /tmp → /private/tmp) taten sie nichts und endeten
// mit 0 (gefunden an frage.mjs in einer Prüfung im Temp-Ordner). Eigene Datei ohne Nebenwirkung (beenden.mjs setzt Fehler-Haken).
//   if ((await import('./als-befehl.mjs')).alsBefehl(import.meta.url)) { … }
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export function alsBefehl(metaUrl) { try { return !!process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(metaUrl)); } catch { return false; } }
