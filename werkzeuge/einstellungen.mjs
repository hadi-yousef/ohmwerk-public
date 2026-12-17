// Einstellungen der Engine für Assets › Einstellungen (und Statuszeile › Einzelheiten › „Einstellungen …“). Übernommen aus tools/app-einstellungen.mjs
// Sprachausgabe, Stimmen, Prüfung der Sprache (Whisper) und Store. Nie Schlüssel oder Kennwörter in der Antwort, Benutzerordner als ~.
// Schreibbar ist wie dort nur das Modell, hier die Vorgabe für neue Gespräche im Agent-Chat (Modell und Denkstufe, dazu Konto und Rechte,
// Umlenken für Prüfungen: ENGINE_EINSTELLUNGEN.
//   GET  /api/app/einstellungen                                  Übersicht
//   POST /api/app/einstellungen { agent: { modell, denken, konto?, modus? } }   modell: a–z, 0–9, Punkt, Bindestrich, oder null = alles zurück auf
//                                                                die Vorgabe (engine.json, Konto der Anmeldung, Rechte „Fragen“); konto: Kennung aus
//                                                                werkzeuge/konten.mjs (wie in T3); modus: eine der Stufen aus agent.mjs (RECHTE)
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';
import { DATEN, WURZEL } from './stand.mjs';
import { blender, claudeCode, codexCli, git, istMac, istWin, laufen, pdftoppm } from './plattform.mjs';
import { DENKSTUFEN, RECHTE } from './agent.mjs';
import { konten, kontoStandard, kontoVon } from './konten.mjs';

const DATEI = () => process.env.ENGINE_EINSTELLUNGEN || join(DATEN, 'ausgabe', 'einstellungen.json');
const MODELL_FORM = /^[a-z0-9][a-z0-9.-]{1,63}$/, STUFEN = ['', ...DENKSTUFEN, 'ultra'];
const lies = () => { try { return JSON.parse(readFileSync(DATEI(), 'utf8')) ?? {}; } catch { return {}; } };
// Zum Schreiben: eine vorhandene, aber kaputte Datei wird nie überschrieben
const liesStreng = () => { if (!existsSync(DATEI())) return {}; try { return JSON.parse(readFileSync(DATEI(), 'utf8')) ?? {}; } catch { throw Object.assign(new Error('ausgabe/einstellungen.json ist beschädigt (kein gültiges JSON). Nichts geschrieben, bitte die Datei ansehen.'), { code: 500 }); } };
export const kurz = (p) => (p ? String(p).replace(homedir(), '~') : p);   // Benutzerordner als ~, damit Bildschirmfotos nichts verraten
const relativ = (p) => { const r = relative(WURZEL, p); return r && !r.startsWith('..') && !isAbsolute(r) ? r.split(sep).join('/') : kurz(p); };
const engineJson = () => { try { return JSON.parse(readFileSync(join(WURZEL, 'engine.json'), 'utf8')); } catch { return {}; } };

// Vorgabe für neue Gespräche: ausgabe/einstellungen.json, sonst engine.json
export function vorgabeLesen(engine = engineJson()) {
  const e = lies().agent ?? {}, m = typeof e.modell === 'string' && MODELL_FORM.test(e.modell) ? e.modell : null;
  // Konto und Rechte für neue Gespräche: ein Konto, das es nicht mehr gibt, fällt auf die Anmeldung des Rechners zurück
  const k = kontoVon(e.konto) ?? kontoStandard(), modus = RECHTE.includes(e.modus) ? e.modus : 'fragen';
  return { modell: m ?? engine.agent?.modell ?? 'sonnet', denken: m && STUFEN.includes(e.denken ?? '') ? e.denken ?? '' : engine.agent?.denken ?? '', konto: k?.id ?? null, modus, quelle: m ? 'einstellungen' : 'engine.json' };
}
// Vorgabe für den Agenten-Dienst (eigener Prozess): liest ausgabe/einstellungen.json neu, sobald sich die Datei ändert. Vorher hielt
// server.mjs ein Objekt, das einstellungenApi nachführte; der Web-Server, der die Einstellungen schreibt, ist jetzt ein anderer Prozess.
export function vorgabeLebend(engine = engineJson()) {
  let merk = null, kennung = null;
  const aktuell = () => {
    let k = 'keine Datei'; try { const s = statSync(DATEI()); k = `${s.mtimeMs}:${s.size}`; } catch { /* dann engine.json */ }
    if (!merk || k !== kennung) { merk = vorgabeLesen(engine); kennung = k; }
    return merk;
  };
  return { get modell() { return aktuell().modell; }, get denken() { return aktuell().denken; }, get konto() { return aktuell().konto; }, get modus() { return aktuell().modus; } };
}
export function vorgabeSetzen({ modell, denken = '', konto, modus } = {}) {
  if (modell !== null && (typeof modell !== 'string' || !MODELL_FORM.test(modell))) throw Object.assign(new Error('Modell: 2 bis 64 Zeichen, a–z, 0–9, Punkt und Bindestrich'), { code: 400 });
  if (!STUFEN.includes(String(denken ?? ''))) throw Object.assign(new Error(`Denkstufe: ${STUFEN.filter(Boolean).join(', ')} oder leer`), { code: 400 });
  if (konto != null && konto !== '' && !kontoVon(konto)) throw Object.assign(new Error(`Konto: eines von ${konten().map((x) => x.id).join(', ')}`), { code: 400 });
  if (modus != null && modus !== '' && !RECHTE.includes(modus)) throw Object.assign(new Error(`Rechte: ${RECHTE.join(', ')}`), { code: 400 });
  const alles = liesStreng();
  if (modell === null) delete alles.agent;
  else alles.agent = { modell, denken: String(denken ?? ''), ...(konto ? { konto: kontoVon(konto).id } : {}), ...(modus ? { modus } : {}) };
  mkdirSync(dirname(DATEI()), { recursive: true }); writeFileSync(`${DATEI()}.neu`, JSON.stringify(alles, null, 2) + '\n'); renameSync(`${DATEI()}.neu`, DATEI());
  return vorgabeLesen();
}

// Werkzeuge: gefunden, Ort (mit ~) und Fassung. Die Fassung kostet einen Programmstart, darum eine Minute im Speicher.
let MERK = { zeit: 0, o: null };
async function werkzeuge() {
  if (MERK.o && Date.now() - MERK.zeit < 60e3) return MERK.o;
  const fassung = async (p, args, re) => { const t = p ? await laufen(p, args, { ms: 8000 }) : null; return t ? (re.exec(t)?.[1] ?? null) : null; };
  const b = blender(), g = git(), pp = pdftoppm();
  const o = {
    node: { gefunden: true, pfad: kurz(process.execPath), version: process.version.replace(/^v/, '') },
    git: { gefunden: !!g, pfad: kurz(g), version: await fassung(g, ['--version'], /(\d+\.\d+(?:\.\d+)?)/) },
    blender: { gefunden: !!b, pfad: kurz(b), version: await fassung(b, ['--version'], /Blender (\d+\.\d+(?:\.\d+)?)/) },
    pdftoppm: { gefunden: !!pp, pfad: kurz(pp), version: null },
  };
  MERK = { zeit: Date.now(), o }; return o;
}
// Updates: Die Engine kommt über Git. Gezeigt werden nur Name des Remotes und des Repos, nie die Adresse (sie nennt Rechner und Konten).
async function updates() {
  const g = git(); if (!g) return { git: false, remotes: [], stand: null, zweig: null };
  const [rv, log, zweig] = await Promise.all([laufen(g, ['remote', '-v'], { cwd: WURZEL, ms: 5000 }), laufen(g, ['log', '-1', '--format=%cI'], { cwd: WURZEL, ms: 5000 }), laufen(g, ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: WURZEL, ms: 5000 })]);
  const remotes = [...new Map(String(rv ?? '').split('\n').map((z) => z.split(/\s+/)).filter((t) => t[0] && t[1]).map(([name, adr]) => [name, { name, repo: adr.replace(/\/+$/, '').split(/[/:]/).pop().replace(/\.git$/, '') }])).values()];
  return { git: true, remotes, stand: log?.trim() || null, zweig: zweig?.trim() || null };
}

export async function einstellungenStand({ port = Number(process.env.PORT) || 3100 } = {}) {
  const e = engineJson(), c = claudeCode(), x = codexCli(), o = e.ordner ?? {}, ort = (p, v) => relativ(isAbsolute(p ?? v) ? p ?? v : join(DATEN, p ?? v));
  return {
    agent: { anbieter: 'Anthropic (Claude Code) · OpenAI (Codex)', vorgabe: vorgabeLesen(e), engineVorgabe: { modell: e.agent?.modell ?? null, denken: e.agent?.denken ?? '' }, system: istWin ? 'windows' : istMac ? 'mac' : 'linux',
      konten: konten().map(({ id, name, t3, standard }) => ({ id, name, t3, standard })), rechte: RECHTE,
      claude: { gefunden: !!c, pfad: kurz(c?.pfad ?? null), quelle: c?.quelle ?? null }, codex: { gefunden: !!x, pfad: kurz(x?.pfad ?? null), quelle: x?.quelle ?? null } },
    werkzeuge: await werkzeuge(),
    ordner: { lager: process.env.ENGINE_LAGER_ORDNER ? kurz(process.env.ENGINE_LAGER_ORDNER) : ort(o.lager, 'lager'), assets: process.env.ENGINE_ASSETS_ORDNER ? kurz(process.env.ENGINE_ASSETS_ORDNER) : ort(o.assets, 'assets'),
      lernen: process.env.ENGINE_LERNEN_ORDNER ? kurz(process.env.ENGINE_LERNEN_ORDNER) : ort(o.lernen, 'lernen'), ausgabe: 'ausgabe',
      papierkorb: kurz(process.env.ENGINE_PAPIERKORB || (istWin ? 'C:\\Papierkorb' : join(homedir(), 'Papierkorb'))) },
    rechner: { system: istWin ? 'Windows' : istMac ? 'macOS' : 'Linux', port },
    updates: await updates(),
  };
}

// ── Route. vorgabe: das Objekt, mit dem der Agent-Chat neue Gespräche beginnt; es wird hier nachgeführt.
const json = (res, o, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o)); };
export async function einstellungenApi(req, res, { eigeneSeite, vorgabe, port }) {
  try {
    if (req.method === 'GET') return json(res, await einstellungenStand({ port }));
    if (req.method !== 'POST') return json(res, { fehler: 'Nur GET oder POST' }, 405);
    if (!eigeneSeite(req)) return json(res, { fehler: 'Nur von dieser Seite erlaubt' }, 403);
    let roh = ''; req.setEncoding?.('utf8'); for await (const s of req) { roh += s; if (roh.length > 10_000) return json(res, { fehler: 'Anfrage zu groß' }, 413); }
    let b; try { b = JSON.parse(roh || '{}'); } catch { return json(res, { fehler: 'Ungültiges JSON' }, 400); }
    const a = b?.agent;
    if (!a || typeof a !== 'object' || !('modell' in a) || Object.keys(b).length !== 1 || Object.keys(a).some((k) => !['modell', 'denken', 'konto', 'modus'].includes(k))) return json(res, { fehler: 'Schreibbar ist nur { agent: { modell, denken, konto, modus } }' }, 400);
    const v = vorgabeSetzen({ modell: a.modell === '' ? null : a.modell, denken: a.denken ?? '', konto: a.konto ?? null, modus: a.modus ?? null });
    if (vorgabe) { vorgabe.modell = v.modell; vorgabe.denken = v.denken; vorgabe.konto = v.konto; vorgabe.modus = v.modus; }   // gilt sofort für das nächste neue Gespräch
    return json(res, { ok: true, vorgabe: v });
  } catch (e) { if (!res.headersSent) json(res, { fehler: e.message }, Number.isInteger(e.code) ? e.code : 500); }
}
