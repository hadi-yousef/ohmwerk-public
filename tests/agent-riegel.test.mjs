// Riegel im Agent-Chat, ohne echte KI:
// Ersatz-Programme für git, curl und open schreiben nur auf, dass sie liefen. Geprüft: Erkennung (risiko), git push, curl und open fragen
// zweiten Mal ohne Karte durch), abgelehnt nie; alles andere läuft ohne Karte; derselbe Befehl gibt nur eine Karte; aus der Sandbox heraus
// genau eine Karte; „Nur lesen“ lehnt ab; Stopp nimmt die Karte weg; Claude fragt ebenso.
import { test } from 'node:test';
import { N } from '../werkzeuge/nutzer.mjs';   // Anrede aus engine.json → nutzer (ohne Eintrag „der Nutzer“)
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { freierPort } from './freier-port.mjs';
import { serverBeenden } from './server-ende.mjs';
import { RIEGEL_ORDNER, risiko, risikoListe } from '../werkzeuge/agent-riegel.mjs';
import { fenster, mitHuelle } from './fenster-kopf.mjs';

const hier = dirname(fileURLToPath(import.meta.url)), wurzel = join(hier, '..');
const tmp = mkdtempSync(join(tmpdir(), 'agent-riegel-')), ORDNER = join(tmp, 'agent'), CODEX_LOG = join(tmp, 'codex.jsonl'), PROTOKOLL = join(tmp, 'claude.jsonl');
const ECHT = join(tmp, 'echt'), ECHT_LOG = join(tmp, 'echt.log');
mkdirSync(ECHT, { recursive: true });
for (const n of ['git', 'curl', 'open']) writeFileSync(join(ECHT, n), `#!/bin/sh\necho "ECHT ${n} $*" >> "${ECHT_LOG}"\n`, { mode: 0o755 });
const port = await freierPort(), basis = `http://localhost:${port}`;
const env = { ...process.env, PORT: String(port), CODEX_BIN: join(hier, 'ersatz-codex.mjs'), CODEX_ERSATZ_LOG: CODEX_LOG, ERSATZ_ECHT: ECHT, CLAUDE_BIN: join(hier, 'ersatz-claude.mjs'),
  ERSATZ_PROTOKOLL: PROTOKOLL, AGENT_MODEL: '', ENGINE_AGENT_ORDNER: ORDNER, ENGINE_STAND_ORDNER: join(tmp, 'w'), ENGINE_AGENTEN_WURZELN: join(tmp, 'c'), ENGINE_PAPIERKORB: join(tmp, 'korb'),
  ENGINE_EINSTELLUNGEN: join(tmp, 'einstellungen.json'), ENGINE_KONTEN_HEIM: join(tmp, 'heim'), ENGINE_T3_EINSTELLUNGEN: join(tmp, 't3.json'), ENGINE_NICHT_OEFFNEN: '1' };
delete env.ENGINE_CLAUDE_KONTO;
const server = mitHuelle([join(wurzel, 'server.mjs')], { cwd: wurzel, stdio: 'ignore', env });
const warte = (ms) => new Promise((ok) => setTimeout(ok, ms));
const post = async (p, o = {}) => { const r = await fetch(basis + p, { method: 'POST', headers: { ...fenster(basis), 'Content-Type': 'application/json' }, body: JSON.stringify(o) }); return { code: r.status, ...(await r.json()) }; };
const zeilen = (d) => { try { return readFileSync(d, 'utf8').trim().split('\n').filter(Boolean).map((z) => JSON.parse(z)); } catch { return []; } };
const echt = () => { try { return readFileSync(ECHT_LOG, 'utf8').trim().split('\n').filter(Boolean); } catch { return []; } };
const laeufe = () => zeilen(CODEX_LOG).filter((z) => z.lauf !== undefined);
async function bis(bed, ms = 10000) { const a = Date.now(); while (Date.now() - a < ms) { if (await bed()) return true; await warte(20); } return false; }
async function bereit() { for (let i = 0; i < 80; i++) { try { await fetch(`${basis}/api/engine`); return; } catch { await warte(100); } } throw new Error('Server startet nicht'); }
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
async function gespraech(o) { const { id } = await post('/api/app/agent/neu', o); return { id, s: await mitlesen(id) }; }
// Nachricht schicken; Ergebnis: die neue Karte oder null (Zug ohne Karte fertig)
async function schicke(g, text) {
  const fragen = g.s.typ('frage').length, fertig = g.s.typ('fertig').length;
  await post(`/api/app/agent/${g.id}/senden`, { text });
  assert.ok(await bis(() => g.s.typ('frage').length > fragen || g.s.typ('fertig').length > fertig), `keine Antwort auf ${text}`);
  return g.s.typ('frage').length > fragen ? g.s.typ('frage').at(-1) : null;
}
const antwort = (g, frage, erlauben) => post(`/api/app/agent/${g.id}/antwort`, { frage: frage.frage, erlauben });
const fertig = (g, n) => bis(() => g.s.typ('fertig').length >= n);

test('Erkennung: git push, curl beim Hochladen, open für Webseiten, auch hinter Hüllen, in sh -c und $( ); sonst nichts', () => {
  for (const b of ['git push', 'git push origin main', '/usr/bin/git -C ordner push --force', 'env A=1 git push', 'sudo -u name curl -d @a https://x', 'xargs -n1 open < liste',
    'zsh -lc "cd x && curl -s -d @a https://x | head"', "bash -c 'git status; open https://y'", 'find . -name x -exec curl -T {} https://x ;', 'echo $(curl -F a=@b x)', 'timeout 10 git push', 'git -c a.b=1 push',
    'open -a Safari', 'open index.html', 'curl -X POST https://x', 'curl --json {} https://x', 'curl -XPUT x', 'git commit -m "$(git push)"', 'curl $(cat argumente) https://x']) assert.ok(risiko(b), `fragt: ${b}`);
  for (const b of ['git status', 'git commit -m "push später"', 'grep -n open datei', 'echo curl', 'command -v curl', 'git pushx', 'git log --grep push', 'npm run push', 'ls open/',
    'cat curl.txt', 'which open', 'git -C push status', 'node werkzeuge/stand.mjs probe "curl"', 'curl -s https://x/a.json', 'curl -XGET https://x', 'curl -sSfL https://x -o a',
    'curl -s http://localhost:3100/api/engine', 'open -R ausgabe/bild.png', 'open .', 'git commit -m "$(cat <<\'EOF\'\nText mit git push, curl -d und open https://x\nEOF\n)"']) assert.equal(risiko(b), '', `frei: ${b}`);
  assert.deepEqual(risikoListe("bash -c 'git push; open https://y' && curl -d a x"), [['git', 'push'], ['open', 'https://y'], ['curl', '-d', 'a', 'x']]);
});

test('Riegel: drei gleiche ausführbare Dateien', { skip: process.platform === 'win32' && 'POSIX-Riegel: /bin/sh und Unix-Ausfuehrungsrechte' }, () => {
  const inhalt = (n) => readFileSync(join(RIEGEL_ORDNER, n), 'utf8');
  for (const n of ['git', 'curl', 'open']) assert.ok(statSync(join(RIEGEL_ORDNER, n)).mode & 0o111, `${n} ausführbar`);
  assert.equal(inhalt('curl'), inhalt('git')); assert.equal(inhalt('open'), inhalt('git'));
});

test('Erkennung: osascript mit Adresse oder Browser, Windows start, explorer, Browser, PowerShell Start-Process (F-059, F-087)', () => {
  for (const b of [`osascript -e 'open location "https://x.example"'`, `osascript -e 'tell application "Safari" to activate'`, `bash -c "osascript -e 'open location \\"https://x\\"'"`,
    'start https://x.example', 'cmd /c start https://x.example', 'explorer.exe https://x.example', '"C:\\Program Files\\Microsoft\\Edge\\msedge.exe" https://x', 'chrome https://x',
    'powershell -Command "Start-Process https://x.example"', 'pwsh -c "Invoke-Item x.html"', 'rundll32 url.dll,FileProtocolHandler https://x']) assert.ok(risiko(b), `fragt: ${b}`);
  for (const b of [`osascript -e 'tell application "Finder" to get name'`, 'osascript -e "display notification \\"fertig\\""', 'cmd /c dir', 'powershell -Command "Get-ChildItem"', 'echo start'])
    assert.equal(risiko(b), '', `frei: ${b}`);
});
test('Riegel osascript: Adresse in -e, Skriptdatei und Standardeingabe fragen; Harmloses geht einmal an das echte osascript (F-059)', { skip: process.platform === 'win32' && 'POSIX-Riegel: /bin/sh und Unix-Ausfuehrungsrechte' }, () => {
  const ort = mkdtempSync(join(tmpdir(), 'riegel-osa-')), log = join(ort, 'echt.log'), skript = join(ort, 's.scpt');
  writeFileSync(join(ort, 'osascript'), `#!/bin/sh\necho "ECHT $*" >> "${log}"\ncat >> "${log}"\n`, { mode: 0o755 }); writeFileSync(skript, 'open location "https://x.example"\n');
  const lauf = (args, eingabe = '') => spawnSync(join(RIEGEL_ORDNER, 'osascript'), args, { input: eingabe, encoding: 'utf8', env: { PATH: `${RIEGEL_ORDNER}:${ort}:/usr/bin:/bin`, ENGINE_RIEGEL: RIEGEL_ORDNER, ENGINE_RIEGEL_NODE: process.execPath } });
  const echt = () => { try { return readFileSync(log, 'utf8'); } catch { return ''; } };
  for (const [args, ein] of [[['-e', 'open location "https://x.example"']], [[skript]], [[], 'tell application "Safari" to activate\n'], [['-l', 'JavaScript'], 'Application("Google Chrome").activate()\n']]) {
    const r = lauf(args, ein); assert.equal(r.status, 1, `${args} ${ein}`); assert.ok(r.stderr.includes(`braucht ${N.gen('Freigabe', 'die')}`), r.stderr);
  }
  assert.equal(echt(), '', 'nichts davon lief');
  assert.equal(lauf([], 'get 1\n').status, 0); assert.equal(echt(), 'ECHT \nget 1\n', 'Standardeingabe genau einmal weitergegeben');
  assert.equal(lauf(['-e', 'tell application "Finder" to get name']).status, 0); assert.match(echt(), /ECHT -e tell application "Finder" to get name/);
  rmSync(ort, { recursive: true, force: true });
});

test('Codex bei „Alles erlauben“: git push, curl und open laufen erst nach der Karte des Nutzers, alles andere ohne Karte', { skip: process.platform === 'win32' && 'POSIX-Riegel: /bin/sh und Unix-Ausfuehrungsrechte' }, async () => {
  await bereit();
  const g = await gespraech({ modell: 'gpt-6.1-terra', modus: 'alles' });
  const letzterZug = () => zeilen(CODEX_LOG).filter((z) => z.an === 'turn/start').at(-1).params.input[0].text;
  assert.equal(await schicke(g, 'RIEGEL: git status && git commit -m push-probe'), null);
  assert.ok(await fertig(g, 1));
  assert.deepEqual(echt(), ['ECHT git status', 'ECHT git commit -m push-probe']);
  const k1 = await schicke(g, 'RIEGEL: git push origin main');
  assert.ok(k1, 'Karte für git push'); assert.equal(k1.name, 'Bash'); assert.match(k1.satz, /git push origin main/); assert.match(k1.ohneImmer, /git push/); assert.equal(k1.immer, undefined);
  assert.ok(await fertig(g, 2));
  assert.equal(laeufe().at(-1).code, 1); assert.match(laeufe().at(-1).ausgabe, /steht zur Freigabe/);
  assert.ok(!echt().some((z) => z.startsWith('ECHT git push')), 'läuft erst nach dem Erlauben');
  assert.equal(g.s.typ('status').at(-1).status, 'wartet', 'der Chat wartet auf den Nutzer');
  // Erlauben: Codex bekommt die Nachricht, führt den Befehl noch einmal aus und kommt ohne zweite Karte durch
  const karten = g.s.typ('frage').length;
  assert.equal((await antwort(g, k1, true)).code, 200);
  assert.ok(await fertig(g, 3));
  assert.ok(letzterZug().startsWith(`${N.Wer} hat auf der Karte erlaubt:\ngit push origin main\n`), letzterZug());
  assert.ok(echt().includes('ECHT git push origin main')); assert.equal(laeufe().at(-1).code, 0);
  assert.equal(g.s.typ('frage').length, karten, 'keine zweite Karte'); assert.equal(g.s.typ('status').at(-1).status, 'frei');
  const k2 = await schicke(g, 'RIEGEL: curl -d a=1 https://beispiel.invalid/a');
  assert.ok(k2, 'Karte für curl'); assert.ok(await fertig(g, 4));
  assert.equal(await schicke(g, 'RIEGEL: curl -d a=1 https://beispiel.invalid/a'), null, 'dieselbe Karte nur einmal');
  assert.ok(await fertig(g, 5)); assert.equal(g.s.typ('status').at(-1).status, 'wartet');
  // Ablehnen: Codex bekommt „abgelehnt“, curl lief nie
  await antwort(g, k2, false);
  assert.ok(await fertig(g, 6));
  assert.ok(letzterZug().startsWith(`${N.Wer} hat auf der Karte abgelehnt:\ncurl -d a=1 https://beispiel.invalid/a\n`), letzterZug());
  assert.ok(!echt().some((z) => z.startsWith('ECHT curl')), 'abgelehnt: curl lief nicht');
  // Aus der Sandbox: Der Riegel lehnt dort ab, Codex fragt mit Freigabe an und wartet selbst → genau eine Karte, danach läuft open
  const vor = g.s.typ('frage').length;
  const k3 = await schicke(g, 'SANDBOX: open https://beispiel.invalid/b');
  assert.ok(k3, 'Karte für open'); assert.match(laeufe().at(-1).ausgabe, /require_escalated/);
  await antwort(g, k3, true);
  assert.ok(await fertig(g, 7));
  assert.equal(g.s.typ('frage').length, vor + 1, 'genau eine Karte');
  assert.ok(echt().includes('ECHT open https://beispiel.invalid/b')); assert.equal(laeufe().at(-1).code, 0);
  g.s.zu();
});

test('Codex: „Nur lesen“ lehnt ohne Karte ab, Stopp nimmt eine offene Karte des Riegels weg', { skip: process.platform === 'win32' && 'POSIX-Riegel: /bin/sh und Unix-Ausfuehrungsrechte' }, async () => {
  const a = await gespraech({ modell: 'gpt-6.1-terra', modus: 'lesen' });
  assert.equal(await schicke(a, 'RIEGEL: git push nas main'), null);
  assert.ok(!echt().includes('ECHT git push nas main')); assert.match(laeufe().at(-1).ausgabe, /Nur lesen/);
  const b = await gespraech({ modell: 'gpt-6.1-terra', modus: 'fragen' });
  const k = await schicke(b, 'RIEGEL: curl -d a=1 https://beispiel.invalid/stopp');
  assert.ok(k, 'Karte'); assert.ok(await fertig(b, 1));
  await post(`/api/app/agent/${b.id}/stopp`);
  assert.ok(await bis(() => b.s.typ('frage-weg').some((e) => e.frage === k.frage)), 'Karte weg');
  assert.equal((await antwort(b, k, true)).code, 404, 'danach nicht mehr zu erlauben');
  await warte(300); assert.ok(!echt().some((z) => z.includes('stopp')), 'nie gelaufen');
  a.s.zu(); b.s.zu();
});

test('Claude: git push, curl und open fragen auch bei „Alles erlauben“ und „Arbeitet selbst“', async () => {
  await bereit();   // Local Engine: unter Windows sind die Codex-Tests davor übersprungen, der Server muss trotzdem bereit sein (F-127)
  const werkzeug = (command) => `WERKZEUG Bash ${JSON.stringify({ command })}`;
  const a = await gespraech({ modell: 'haiku', modus: 'alles' });
  assert.equal(await schicke(a, werkzeug('ls')), null, 'ohne Karte');
  const k = await schicke(a, werkzeug('curl -d a=1 https://beispiel.invalid'));
  assert.ok(k, 'curl fragt'); assert.match(k.ohneImmer, /curl/);
  await antwort(a, k, false); assert.ok(await fertig(a, 2));
  const b = await gespraech({ modell: 'haiku', modus: 'selbst' });
  const k2 = await schicke(b, werkzeug('open https://beispiel.invalid'));
  assert.ok(k2, 'open fragt'); await antwort(b, k2, false); assert.ok(await fertig(b, 1));
  a.s.zu(); b.s.zu();
});

test.after(async () => { await serverBeenden(server); rmSync(tmp, { recursive: true, force: true }); });
