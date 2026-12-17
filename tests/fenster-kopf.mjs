// spielen (Karten beantworten, Rechte ändern, Gespräch mit mehr Rechten anlegen), brauchen zweierlei:
//   mitHuelle([…/server.mjs], optionen)  startet den Server wie die Mac- und die Windows-Hülle: Der Fenster-Schlüssel geht über die Standardeingabe
//                                        (ENGINE_FENSTER_LEITUNG=1), nie über die Umgebung oder eine Datei. Sonst wie spawn(process.execPath, …).
//   fenster(adresse)                     Köpfe, die das Fenster dieser Hülle schickt: Origin, Sec-Fetch-Site und der Schlüssel. Ohne sie: 403.
//   nurKoepfe(adresse)                   was jedes Programm fälschen kann (Origin und Sec-Fetch-Site ohne Schlüssel): muss 403 geben (F-149).
//   fensterSkript(adresse)                   für Chrome-Prüfungen: Skript, das die Hülle vor dem Laden der Seite setzt (Page.addScriptToEvaluateOnNewDocument)
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';

export const SCHLUESSEL = randomBytes(32).toString('base64url');   // je Testlauf neu, nur im Speicher
export const nurKoepfe = (adresse) => ({ Origin: new URL(adresse).origin, 'Sec-Fetch-Site': 'same-origin' });
export const fenster = (adresse) => ({ ...nurKoepfe(adresse), 'X-Engine-Fenster': SCHLUESSEL });
// dieselbe Bedingung wie in app/Sources/Engine/main.swift und windows/huelle.cs: nur oberstes Fenster, eigene Herkunft, Pfad /app/
export const fensterSkript = (adresse) => `if (window.top === window && self.origin === ${JSON.stringify(new URL(adresse).origin)} && location.pathname.indexOf('/app/') === 0) window.__engineFenster = ${JSON.stringify(SCHLUESSEL)};`;
export function mitHuelle(args, opt = {}) {
  const s = opt.stdio ?? 'pipe', stdio = Array.isArray(s) ? [...s] : [s, s, s]; stdio[0] = 'pipe';
  const k = spawn(process.execPath, args, { ...opt, stdio, env: { ...(opt.env ?? process.env), ENGINE_FENSTER_LEITUNG: '1' } });
  k.stdin.on('error', () => {}); k.stdin.end(`${SCHLUESSEL}\n`);
  return k;
}
