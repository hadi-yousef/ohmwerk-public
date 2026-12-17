// Ausweis der Agenten von außen (Vorlage 0.6.0): Claude Code und Codex in T3, die im Projekt einer Engine arbeiten, rufen ihre Werkzeuge
// über den MCP-Server „engine“ (engine-mcp.mjs). Der zeigt dem Agenten-Dienst diesen Ausweis vor. Er ist NICHT der Schlüssel des Fensters (F-101, F-149):
// Mit ihm gehen nur die Aktionen des Verzeichnisses (werkzeuge/aktionen.mjs) nach den Rechten für Agenten von außen; Riskantes fragt der Dienst mit einer
// Karte im Fenster, die nur der Nutzer mit dem Fenster-Schlüssel beantwortet. Karten, Rechte und Einstellungen bleiben dem Fenster vorbehalten.
// Ort: eine Datei je Engine außerhalb von Git, nur für den Benutzer lesbar (Ordner 700, Datei 600), wie die anderen Geheim-Orte unter ~/.config/engines/:
//   ~/.config/engines/ausweise/engine-<16 Zeichen aus dem echten Pfad der Wurzel>.json   { engine, ausweis, adresse }
// adresse: Socket des laufenden Dienstes (schreibt nur der Dienst der echten Engine, kein Probe-Server), damit der MCP-Server ihn auch findet, wenn er
// selbst einen anderen Temp-Ordner hat (Codex gibt TMPDIR nicht weiter)
// ENGINE_AUSWEIS_ORDNER lenkt um (Prüfungen, Pflichtprüfung). Der Agenten-Dienst legt die Datei beim Start an, wenn sie fehlt; neu würfeln: Datei löschen.
// Der Agent-Chat der Engine fragt vor jedem Lesen dieses Ordners (agent-heikel.mjs, Zugangsdaten).
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { echt } from './heimat.mjs';

export const AUSWEIS_KOPF = 'x-engine-ausweis';
export const ausweisOrdner = () => resolve(process.env.ENGINE_AUSWEIS_ORDNER || join(homedir(), '.config', 'engines', 'ausweise'));
export const ausweisDatei = (wurzel) => join(ausweisOrdner(), `engine-${createHash('sha256').update(echt(wurzel)).digest('hex').slice(0, 16)}.json`);
const gut = (s) => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);

export function ausweisLesen(wurzel) {
  try { const o = JSON.parse(readFileSync(ausweisDatei(wurzel), 'utf8')); return gut(o?.ausweis) ? o : null; } catch { return null; }
}
// Anlegen, wenn es noch keinen gültigen gibt; der vorhandene bleibt (Agenten, die schon laufen, behalten ihn). Mit adresse: dazu eintragen
export function ausweisSichern(wurzel, { name = '', adresse } = {}) {
  const da = ausweisLesen(wurzel); if (da && (adresse === undefined || da.adresse === adresse)) return da;
  const o = ausweisOrdner(), d = ausweisDatei(wurzel);
  const neu = { engine: String(name).slice(0, 80), ausweis: da?.ausweis ?? randomBytes(32).toString('hex'), ...(adresse !== undefined ? { adresse } : da?.adresse ? { adresse: da.adresse } : {}) };
  mkdirSync(o, { recursive: true, mode: 0o700 }); try { chmodSync(o, 0o700); } catch { /* Windows */ }
  writeFileSync(`${d}.neu`, JSON.stringify(neu) + '\n', { mode: 0o600 }); try { chmodSync(`${d}.neu`, 0o600); } catch { /* Windows */ }
  renameSync(`${d}.neu`, d);
  return neu;
}
export function ausweisGilt(wurzel, s) {
  const a = ausweisLesen(wurzel)?.ausweis; if (!a || typeof s !== 'string' || s.length !== a.length) return false;
  return timingSafeEqual(Buffer.from(a), Buffer.from(s));
}
