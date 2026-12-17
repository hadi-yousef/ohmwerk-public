// Konten wie in T3 (werkzeuge/konten.mjs): Liste aus den Einstellungen von T3, Rückfall ohne T3, Umgebung für Claude Code,
// Sitzung beim Wechsel KOPIEREN (nie verschieben oder löschen; eine abweichende ältere Fassung im Ziel kommt in den Papierkorb).
// Alles in einem Probe-Ordner: ENGINE_KONTEN_HEIM statt des Benutzerordners, ENGINE_T3_EINSTELLUNGEN statt der Datei von T3.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chatKonto, konten, kontoStandard, kontoUmgebung, kontoVon, projektName, sitzungKopieren } from '../werkzeuge/konten.mjs';

const tmp = mkdtempSync(join(tmpdir(), 'konten-')), heim = join(tmp, 'heim'), t3 = join(tmp, 't3.json');
mkdirSync(heim); process.env.ENGINE_KONTEN_HEIM = heim; process.env.ENGINE_T3_EINSTELLUNGEN = t3; process.env.ENGINE_PAPIERKORB = join(tmp, 'korb');
delete process.env.ENGINE_CLAUDE_KONTO;
const T3 = { providerInstances: {
  opencode: { driver: 'opencode', enabled: true, config: { serverPassword: 'GEHEIM-123' } },
  claudeAgent: { driver: 'claudeAgent', enabled: true, displayName: 'ClaudePrivat' },
  claudeAgent_claudeteam: { driver: 'claudeAgent', enabled: true, displayName: 'ClaudeTeam', config: { homePath: '~/.claude-team' } },
  claudeAgent_alt: { driver: 'claudeAgent', enabled: false, displayName: 'ClaudeAlt', config: { homePath: '~/.claude-alt' } },
} };

test('Konten aus T3: Name ohne „Claude“, Ordner aus homePath (mit ~), ohne homePath ~/.claude; ausgeschaltete und andere Anbieter nicht', () => {
  writeFileSync(t3, JSON.stringify(T3));
  const k = konten();
  assert.deepEqual(k.map(({ id, name, t3: n, standard }) => [id, name, n, standard]), [['~/.claude', 'Privat', 'ClaudePrivat', true], ['~/.claude-team', 'Team', 'ClaudeTeam', false]]);
  assert.equal(k[1].ordner, join(heim, '.claude-team'));
  assert.ok(!JSON.stringify(k).includes('GEHEIM'), 'nichts von anderen Anbietern');
  assert.equal(kontoVon('~/.claude-team').name, 'Team'); assert.equal(kontoVon(join(heim, '.claude-team')).name, 'Team', 'auch als Ordner geschrieben');
  assert.equal(kontoVon('~/.claude-alt'), null, 'ausgeschaltet'); assert.equal(kontoVon('/etc'), null);
  assert.equal(kontoStandard().id, '~/.claude');
  process.env.ENGINE_CLAUDE_KONTO = join(heim, '.claude-team'); assert.equal(kontoStandard().id, '~/.claude-team', 'ENGINE_CLAUDE_KONTO wählt die Vorgabe'); delete process.env.ENGINE_CLAUDE_KONTO;
});
test('Ohne T3: ~/.claude als Privat, ~/.claude-team als Team nur, wenn es den Ordner gibt', () => {
  rmSync(t3, { force: true });
  assert.deepEqual(konten().map((k) => k.id), ['~/.claude']);
  mkdirSync(join(heim, '.claude-team'), { recursive: true });
  assert.deepEqual(konten().map((k) => [k.id, k.name]), [['~/.claude', 'Privat'], ['~/.claude-team', 'Team']]);
  writeFileSync(t3, '{ kaputt'); assert.deepEqual(konten().map((k) => k.id), ['~/.claude', '~/.claude-team'], 'kaputte T3-Datei: Rückfall');
});
test('Umgebung: Team mit CLAUDE_CONFIG_DIR, Privat ohne (sonst suchte Claude Code die Anmeldung am falschen Ort)', () => {
  writeFileSync(t3, JSON.stringify(T3));
  const [privat, team] = konten();
  assert.equal(kontoUmgebung(team, { PATH: '/bin' }).CLAUDE_CONFIG_DIR, join(heim, '.claude-team'));
  const e = kontoUmgebung(privat, { PATH: '/bin', CLAUDE_CONFIG_DIR: '/irgendwo' });
  assert.ok(!('CLAUDE_CONFIG_DIR' in e)); assert.equal(e.PATH, '/bin');
});
test('Sitzung kopieren: neueste Fassung ins neue Konto, samt Ordner; die Quelle bleibt; nichts geht verloren', () => {
  writeFileSync(t3, JSON.stringify(T3));
  const [privat, team] = konten(), wurzel = '/Users/name/Projekte/MeineEngine', name = projektName(wurzel);
  const inTeam = join(team.ordner, 'projects', name), inPrivat = join(privat.ordner, 'projects', name);
  mkdirSync(join(inTeam, 'abcd1234-0001', 'subagents'), { recursive: true });
  writeFileSync(join(inTeam, 'abcd1234-0001.jsonl'), '{"a":1}\n{"a":2}\n'); writeFileSync(join(inTeam, 'abcd1234-0001', 'subagents', 'h.jsonl'), 'helfer\n');
  let r = sitzungKopieren({ sitzung: 'abcd1234-0001', wurzel, nach: privat });
  assert.equal(r.kopiert, true); assert.equal(r.von.id, '~/.claude-team'); assert.deepEqual(r.gesichert, []);
  assert.equal(readFileSync(join(inPrivat, 'abcd1234-0001.jsonl'), 'utf8'), '{"a":1}\n{"a":2}\n');
  assert.equal(readFileSync(join(inPrivat, 'abcd1234-0001', 'subagents', 'h.jsonl'), 'utf8'), 'helfer\n');
  assert.ok(existsSync(join(inTeam, 'abcd1234-0001.jsonl')) && existsSync(join(inTeam, 'abcd1234-0001', 'subagents', 'h.jsonl')), 'kopiert, nicht verschoben');
  assert.equal(sitzungKopieren({ sitzung: 'abcd1234-0001', wurzel, nach: privat }).kopiert, false, 'liegt schon dort');
  // Im privaten Konto ging es weiter (Datei wächst), dann zurück zu Team: die Team-Fassung ist der Anfang → überschreiben ohne Papierkorb
  writeFileSync(join(inPrivat, 'abcd1234-0001.jsonl'), '{"a":1}\n{"a":2}\n{"a":3}\n'); const s = new Date(Date.now() + 2000); utimesSync(join(inPrivat, 'abcd1234-0001.jsonl'), s, s);
  r = sitzungKopieren({ sitzung: 'abcd1234-0001', wurzel, nach: team });
  assert.equal(r.kopiert, true); assert.deepEqual(r.gesichert, []); assert.equal(readFileSync(join(inTeam, 'abcd1234-0001.jsonl'), 'utf8'), '{"a":1}\n{"a":2}\n{"a":3}\n');
  // Team ging anders weiter (abweichend) und Privat ist neuer: die Team-Fassung kommt zuerst in den Papierkorb
  writeFileSync(join(inTeam, 'abcd1234-0001.jsonl'), '{"a":1}\n{"b":"anders"}\n'); utimesSync(join(inTeam, 'abcd1234-0001.jsonl'), new Date(Date.now() - 60e3), new Date(Date.now() - 60e3));
  writeFileSync(join(inPrivat, 'abcd1234-0001.jsonl'), '{"a":1}\n{"a":2}\n{"a":3}\n{"a":4}\n'); const s2 = new Date(Date.now() + 4000); utimesSync(join(inPrivat, 'abcd1234-0001.jsonl'), s2, s2);
  r = sitzungKopieren({ sitzung: 'abcd1234-0001', wurzel, nach: team });
  assert.equal(r.gesichert.length, 1); assert.equal(readFileSync(r.gesichert[0], 'utf8'), '{"a":1}\n{"b":"anders"}\n', 'die abweichende Fassung liegt im Papierkorb');
  assert.ok(r.gesichert[0].startsWith(join(tmp, 'korb'))); assert.equal(readFileSync(join(inTeam, 'abcd1234-0001.jsonl'), 'utf8'), '{"a":1}\n{"a":2}\n{"a":3}\n{"a":4}\n');
  assert.equal(sitzungKopieren({ sitzung: 'fehlt0000-0000', wurzel, nach: team }).fehlt, true);
  assert.equal(sitzungKopieren({ sitzung: '../../x', wurzel, nach: team }).kopiert, false, 'nur gültige Kennungen');
  assert.ok(readdirSync(inTeam).length >= 2);
});
test.after(() => { rmSync(tmp, { recursive: true, force: true }); delete process.env.ENGINE_KONTEN_HEIM; delete process.env.ENGINE_T3_EINSTELLUNGEN; });

//Chat auf Team, ein Werkzeug im Chat lief trotzdem über Privat
test('Konto-Marke: Claude Code bekommt sein Konto als ENGINE_AGENT_KONTO mit, chatKonto liest es zurück', () => {
  writeFileSync(t3, JSON.stringify(T3));
  const [privat, team] = konten();
  assert.equal(kontoUmgebung(team, { PATH: '/bin' }).ENGINE_AGENT_KONTO, team.ordner);
  assert.equal(kontoUmgebung(privat, { PATH: '/bin', ENGINE_AGENT_KONTO: team.ordner }).ENGINE_AGENT_KONTO, privat.ordner, 'auch für die Anmeldung des Rechners, eine alte Marke weicht');
  assert.equal(chatKonto({ ENGINE_AGENT_KONTO: team.ordner }).id, '~/.claude-team');
  assert.equal(chatKonto({ ENGINE_AGENT_KONTO: privat.ordner }).id, '~/.claude');
  assert.equal(chatKonto({}), null, 'ohne Chat keine Marke'); assert.equal(chatKonto({ ENGINE_AGENT_KONTO: '/etc' }), null, 'nur Konten aus der Liste');
});
