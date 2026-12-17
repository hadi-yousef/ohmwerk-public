// engine.json → agent.heikleBefehle: eigene Muster einer Engine geben für Bash auf jeder Stufe eine Karte, ohne „Immer“.
// Anlass: In der WorldWideWebEngine liefen „WWW_HANDY_GERAETE=… node werkzeuge/handy-mcp.mjs“ und „adb …“ bei „Arbeitet selbst“ und „Alles erlauben“ ohne
// den Befehlen (führt nichts aus). Dazu am echten Ablauf: Der Arbeitsordner der Shell bleibt zwischen zwei Befehlen (Gegenprüfung, G-1) und fremde
// Werkzeuge (MCP) mit Pfaden (G-11).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { freierPort } from './freier-port.mjs';
import { serverBeenden } from './server-ende.mjs';
import { fenster, mitHuelle } from './fenster-kopf.mjs';
import { projektKopie } from './projekt-kopie.mjs';

const hier = dirname(fileURLToPath(import.meta.url)), wurzel = join(hier, '..');
const tmp = mkdtempSync(join(realpathSync(tmpdir()), 'eigene-regeln-')), p = join(tmp, 'engine');
projektKopie(wurzel, p);
// Beide Formen: reiner Text (so trägt die WorldWideWebEngine ihre Muster ein) und { muster, grund }
const ej = join(p, 'engine.json'), engine = JSON.parse(readFileSync(ej, 'utf8'));
writeFileSync(ej, JSON.stringify({ ...engine, agent: { ...engine.agent, heikleBefehle: ['(^|/)handy(-mcp)?\\.mjs\\b', '(^|/)adb$', '^WWW_HANDY_', { muster: '(^|/)browser-mcp\\.mjs\\b', grund: 'Browser der Engine' }],
  geheim: ['ausgabe/anschluss/verbindung.json', 'konten/*.json'] } }, null, 2));   // F-162: eigene Geheim-Dateien dieser Engine (erfunden)
mkdirSync(join(p, 'ausgabe', 'anschluss'), { recursive: true }); writeFileSync(join(p, 'ausgabe', 'anschluss', 'verbindung.json'), '{"anschluss":"erfunden"}');
mkdirSync(join(p, 'konten'), { recursive: true }); writeFileSync(join(p, 'konten', 'bank.json'), '{"konto":"erfunden"}');
const port = await freierPort(), basis = `http://localhost:${port}`;
const env = { ...process.env, PORT: String(port), CLAUDE_BIN: join(hier, 'ersatz-claude.mjs'), ERSATZ_PROTOKOLL: join(tmp, 'claude.jsonl'), AGENT_MODEL: '', ENGINE_AGENT_ORDNER: join(tmp, 'agent'),
  ENGINE_FRAGEN_ORDNER: join(tmp, 'fragen'), ENGINE_STAND_ORDNER: join(tmp, 'w'), ENGINE_AGENTEN_WURZELN: join(tmp, 'c'), ENGINE_PAPIERKORB: join(tmp, 'korb'), ENGINE_EINSTELLUNGEN: join(tmp, 'einstellungen.json'),
  ENGINE_KONTEN_HEIM: join(tmp, 'heim'), ENGINE_T3_EINSTELLUNGEN: join(tmp, 't3.json'), ENGINE_NICHT_OEFFNEN: '1', ENGINE_LAGER_ORDNER: join(tmp, 'lager'), ENGINE_ASSETS_ORDNER: join(tmp, 'assets'), ENGINE_LERNEN_ORDNER: join(tmp, 'lernen') };
delete env.ENGINE_CLAUDE_KONTO; delete env.ERSATZ_AUFNEHMEN; delete env.ENGINE_DATEN;
const server = mitHuelle([join(p, 'server.mjs')], { cwd: p, stdio: 'ignore', env });
test.after(async () => { await serverBeenden(server); rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });

const warte = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function bis(bed, ms = 8000) { const a = Date.now(); while (Date.now() - a < ms) { if (await bed()) return true; await warte(20); } return false; }
const alsSeite = async (pfad, o = {}) => { const r = await fetch(basis + pfad, { method: 'POST', headers: { ...fenster(basis), 'Content-Type': 'application/json' }, body: JSON.stringify(o) }); return { code: r.status, ...(await r.json()) }; };
const antworten = () => { try { return readFileSync(env.ERSATZ_PROTOKOLL, 'utf8').trim().split('\n').filter(Boolean).map((z) => JSON.parse(z)).filter((z) => z.antwort).map((z) => z.antwort); } catch { return []; } };
async function mitlesen(id) {
  const ereignisse = [], c = new AbortController();
  (async () => {
    try {
      const r = await fetch(`${basis}/api/app/agent/${id}/live`, { signal: c.signal }), leser = r.body.getReader(), dek = new TextDecoder(); let rest = '';
      for (;;) { const { value, done } = await leser.read(); if (done) break; rest += dek.decode(value, { stream: true }); let i; while ((i = rest.indexOf('\n\n')) >= 0) { const b = rest.slice(0, i); rest = rest.slice(i + 2); if (b.startsWith('data: ')) ereignisse.push(JSON.parse(b.slice(6))); } }
    } catch { /* abgebrochen */ }
  })();
  await bis(() => ereignisse.length > 0);
  return { ereignisse, typ: (t) => ereignisse.filter((e) => e.typ === t), zu: () => c.abort() };
}
async function gespraech(modus) { const { id } = await alsSeite('/api/app/agent/neu', { modell: 'haiku', modus }); assert.ok(id, `Gespräch mit ${modus}`); return { id, s: await mitlesen(id) }; }
const werkzeug = (name, input) => `WERKZEUG ${name} ${JSON.stringify(input)}`;
async function schicke(g, text) {
  const fragen = g.s.typ('frage').length, fertig = g.s.typ('fertig').length;
  await alsSeite(`/api/app/agent/${g.id}/senden`, { text });
  assert.ok(await bis(() => g.s.typ('frage').length > fragen || g.s.typ('fertig').length > fertig), `keine Antwort auf ${text.slice(0, 80)}`);
  return g.s.typ('frage').length > fragen ? g.s.typ('frage').at(-1) : null;
}
async function entscheide(g, k, erlauben) { const n = g.s.typ('fertig').length; await alsSeite(`/api/app/agent/${g.id}/antwort`, { frage: k.frage, erlauben }); assert.ok(await bis(() => g.s.typ('fertig').length > n)); }
const bash = (command) => werkzeug('Bash', { command });
test.before(async () => { for (let i = 0; i < 100; i++) { try { await fetch(`${basis}/api/engine`); return; } catch { await warte(100); } } });

for (const modus of ['fragen', 'aendern', 'selbst', 'alles']) {
  test(`F-142 eigene heikle Befehle: Karte ohne „Immer“ bei „${modus}“`, async () => {
    const g = await gespraech(modus);
    try {
      for (const c of ["WWW_HANDY_GERAETE='{}' node werkzeuge/handy-mcp.mjs", '/opt/homebrew/bin/adb devices', 'env adb shell ls']) {
        const k = await schicke(g, bash(c)); assert.equal(k?.name, 'Bash', c); assert.match(k.ohneImmer ?? '', /eigene Regel der Engine/, c); await entscheide(g, k, false);
      }
      const b = await schicke(g, bash('node werkzeuge/browser-mcp.mjs')); assert.match(b?.ohneImmer ?? '', /Browser der Engine/, 'eigener Grund auf der Karte'); await entscheide(g, b, false);
      // Was nicht auf die Muster passt, bleibt wie es war: bei „Arbeitet selbst“ und „Alles erlauben“ ohne Karte
      if (modus === 'selbst' || modus === 'alles') assert.equal(await schicke(g, bash('ls werkzeuge')), null, 'ls ohne Karte');
    } finally { g.s.zu(); }
  });
}

// engine.json → agent.geheim: eigene Geheim-Dateien der Engine im Projekt brauchen beim Lesen auf jeder Stufe eine Karte ohne „Immer“.
// Vorher liefen Read und Grep darauf ohne Karte (das Projekt ist ein freier Leseort, agent.geschuetzt schützt nur das Schreiben).
for (const modus of ['lesen', 'fragen', 'aendern', 'selbst', 'alles']) {
  test(`F-162 eigene Geheim-Dateien: Lesen braucht eine Karte ohne „Immer“ bei „${modus}“`, async () => {
    const g = await gespraech(modus);
    try {
      for (const [name, input] of [['Read', { file_path: 'ausgabe/anschluss/verbindung.json' }], ['Read', { file_path: join(p, 'konten', 'bank.json') }], ['Grep', { pattern: 'anschluss', path: 'ausgabe' }],
        ['Grep', { pattern: 'anschluss', path: 'ausgabe/anschluss/verbindung.json' }], ['Grep', { pattern: 'konto', output_mode: 'content' }]]) {
        const k = await schicke(g, werkzeug(name, input)); assert.equal(k?.name, name, `${name} ${JSON.stringify(input)}`); assert.match(k.ohneImmer ?? '', /agent\.geheim/, JSON.stringify(input)); await entscheide(g, k, false);
      }
      if (modus !== 'lesen') for (const c of ['cat ausgabe/anschluss/verbindung.json', 'python3 -m json.tool konten/bank.json', 'grep -rn anschluss ausgabe', 'cat konten/*.json']) {
        const k = await schicke(g, bash(c)); assert.equal(k?.name, 'Bash', c); assert.match(k.ohneImmer ?? '', /agent\.geheim/, c); await entscheide(g, k, false);
      }
      // Was die Liste nicht nennt, bleibt frei: Lesen im Projekt auf jeder Stufe ohne Karte
      assert.equal(await schicke(g, werkzeug('Read', { file_path: 'engine.json' })), null, 'engine.json lesen ohne Karte');
      assert.equal(await schicke(g, werkzeug('Grep', { pattern: 'anschluss', path: 'werkzeuge' })), null, 'Suche in einem Ordner ohne Geheim-Dateien ohne Karte');
      assert.equal(await schicke(g, werkzeug('Grep', { pattern: 'anschluss' })), null, 'Suche im ganzen Projekt, die nur Dateinamen zeigt, ohne Karte');
    } finally { g.s.zu(); }
  });
}

test('F-142 „Nur lesen“ lehnt den Befehl ab (keine Karte), die Liste lockert nichts', async () => {
  const g = await gespraech('lesen');
  try { assert.equal(await schicke(g, bash('adb devices')), null); assert.equal(antworten().at(-1).behavior, 'deny'); } finally { g.s.zu(); }
});

test('G-1 am echten Ablauf: nach einem erlaubten „cd werkzeuge“ braucht „echo x > agent.mjs“ eine Karte, auch bei „Alles erlauben“', async () => {
  const g = await gespraech('alles');
  try {
    assert.equal(await schicke(g, bash('echo x > agent.mjs')), null, 'im Projektordner ist agent.mjs keine Rechte-Datei');
    assert.equal(await schicke(g, bash('cd werkzeuge && ls')), null, 'der Wechsel selbst läuft ohne Karte');
    const k = await schicke(g, bash('echo x > agent.mjs')); assert.equal(k?.name, 'Bash', 'jetzt kann die Shell in werkzeuge stehen'); assert.match(k.ohneImmer ?? '', /Rechte der Agenten/); await entscheide(g, k, false);
    assert.equal(await schicke(g, bash('ls')), null, 'Harmloses läuft weiter ohne Karte');
    const u = await schicke(g, bash('cd "$IRGENDWO" && pwd')); assert.match(u?.ohneImmer ?? '', /Arbeitsordner unbestimmt/); await entscheide(g, u, true);
    const danach = await schicke(g, bash('ls')); assert.match(danach?.ohneImmer ?? '', /Arbeitsordner der Shell unbekannt/); await entscheide(g, danach, false);
  } finally { g.s.zu(); }
});

test('G-11 am echten Ablauf: fremdes Werkzeug (MCP) mit Zugangsdaten, Rechte-Datei oder Adresse braucht bei „Alles erlauben“ eine Karte', async () => {
  const g = await gespraech('alles');
  try {
    for (const ein of [{ command: 'cat ~/.ssh/id_rsa' }, { ziel: { datei: 'engine.json' }, inhalt: 'x' }, { link: 'http://localhost:3100/' }, { path: '~/.claude/settings.json' }]) {
      const k = await schicke(g, werkzeug('mcp__fremd__werkzeug', ein)); assert.equal(k?.name, 'mcp__fremd__werkzeug', JSON.stringify(ein)); assert.ok(k.ohneImmer, 'kein „Immer“'); await entscheide(g, k, false);
    }
    // Ein privater Pfad außerhalb der freien Orte ist nur Vorsicht: bei „Alles erlauben“ ohne Karte. ~/.claude/settings.json oben liegt
    // ebenso außerhalb, ist aber eine Rechte-Datei: Der Riegel geht vor.
    assert.equal(await schicke(g, werkzeug('mcp__fremd__werkzeug', { path: '~/privat-probe/notiz.txt' })), null, 'privater Pfad: Vorsicht');
  } finally { g.s.zu(); }
});
