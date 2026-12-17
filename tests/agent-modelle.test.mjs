// erlauben damit die zukünftigen engines nicht von hand gepflegt werden müssen“). Mit Ersatz-Claude (tests/ersatz-claude.mjs, ERSATZ_MODELLE):
// Liste mit Fable ohne „default“, Kurznamen zuerst, Fable wählen geht bis zum Start mit --model und --effort, Denkstufen je Modell, unbekanntes
// Modell abgelehnt, eine neue Liste erscheint ohne Neustart, ein Modell, das Claude Code nicht mehr anbietet, wechselt mit Hinweis auf die
// Vorgabe, und ohne Liste von Claude Code gilt der Rückfall. Kostet nichts, braucht kein Netz.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { freierPort } from './freier-port.mjs';
import { serverBeenden } from './server-ende.mjs';
import { vorgabe } from './engine-teile.mjs';   // Modell und Denkstufe aus engine.json, nie fest „opus, xhigh“
import { fenster, mitHuelle } from './fenster-kopf.mjs';

const hier = dirname(fileURLToPath(import.meta.url)), wurzel = join(hier, '..');
const tmp = mkdtempSync(join(tmpdir(), 'agent-modelle-')), LISTE = join(tmp, 'modelle.json'), PROTOKOLL = join(tmp, 'claude.jsonl');
const STUFEN = ['low', 'medium', 'high', 'xhigh', 'max'];
const eintrag = (value, displayName, stufen = STUFEN) => ({ value, resolvedModel: value.startsWith('claude-') ? value : `claude-${value}-x`, displayName, description: `${displayName} (Prüfung)`, ...(stufen ? { supportsEffort: true, supportedEffortLevels: stufen } : {}) });
const LISTE_A = [eintrag('default', 'Default (recommended)'), eintrag('opus', 'Opus 5.5'), eintrag('fable', 'Fable 5.2'), eintrag('sonnet', 'Sonnet 5.5'), eintrag('haiku', 'Haiku 5.5'),
  eintrag('sonnet[1m]', 'Sonnet (1M)'), eintrag('claude-opus-4-6', 'Opus 4.6', ['low', 'medium', 'high', 'max']), eintrag('claude-haiku-4-5-20251001', 'Haiku 4.5', null)];
writeFileSync(LISTE, JSON.stringify(LISTE_A));

const warte = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function bis(bed, ms = 8000) { const a = Date.now(); while (Date.now() - a < ms) { if (await bed()) return true; await warte(25); } return false; }
function engine(name, mehr = {}) {
  const port = freierPort(), o = { basis: null, server: null };
  return port.then((p) => {
    o.basis = `http://localhost:${p}`;
    o.server = mitHuelle([join(wurzel, 'server.mjs')], { cwd: wurzel, stdio: 'ignore',
      env: { ...process.env, PORT: String(p), CODEX_BIN: join(hier, 'ersatz-codex.mjs'), CODEX_ERSATZ_LOG: join(tmp, `${name}-codex.jsonl`), CLAUDE_BIN: join(hier, 'ersatz-claude.mjs'),
        AGENT_MODEL: '', ENGINE_AGENT_ORDNER: join(tmp, `${name}-agent`), ENGINE_STAND_ORDNER: join(tmp, `${name}-w`), ENGINE_AGENTEN_WURZELN: join(tmp, `${name}-c`),
        ENGINE_PAPIERKORB: join(tmp, `${name}-papierkorb`), ENGINE_EINSTELLUNGEN: join(tmp, `${name}-einstellungen.json`), ENGINE_KONTEN_HEIM: join(tmp, `${name}-heim`),
        ENGINE_T3_EINSTELLUNGEN: join(tmp, `${name}-t3.json`), ENGINE_CLAUDE_KONTO: '', ...mehr } });
    o.post = async (pfad, b = {}) => { const r = await fetch(o.basis + pfad, { method: 'POST', headers: { ...fenster(o.basis), 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { code: r.status, json: await r.json() }; };
    o.holen = async (pfad) => (await fetch(o.basis + pfad)).json();
    o.bereit = async () => { for (let i = 0; i < 80; i++) { try { await fetch(`${o.basis}/api/engine`); return; } catch { await warte(100); } } throw new Error('Server startet nicht'); };
    // Ereignisstrom eines Gesprächs mitschreiben (erstes Ereignis: anfang)
    o.mitlesen = async (id) => {
      const ereignisse = [], c = new AbortController();
      (async () => {
        try {
          const r = await fetch(`${o.basis}/api/app/agent/${id}/live`, { signal: c.signal }), leser = r.body.getReader(), dek = new TextDecoder(); let rest = '';
          for (;;) { const { value, done } = await leser.read(); if (done) break; rest += dek.decode(value, { stream: true }); let i; while ((i = rest.indexOf('\n\n')) >= 0) { const b = rest.slice(0, i); rest = rest.slice(i + 2); if (b.startsWith('data: ')) ereignisse.push(JSON.parse(b.slice(6))); } }
        } catch { /* abgebrochen */ }
      })();
      await bis(() => ereignisse.length > 0);
      return { ereignisse, typ: (t) => ereignisse.filter((e) => e.typ === t), zu: () => c.abort() };
    };
    return o;
  });
}
const zeilen = () => { try { return readFileSync(PROTOKOLL, 'utf8').trim().split('\n').filter(Boolean).map((z) => JSON.parse(z)); } catch { return []; } };
const E = await engine('a', { ERSATZ_MODELLE: LISTE, ERSATZ_PROTOKOLL: PROTOKOLL, AGENT_LISTEN_ALTER_MS: '400' });

test('Liste von Claude Code: mit Fable, ohne „default“ und ohne Kennungen, die nicht als --model gehen', async () => {
  await E.bereit();
  const d = await E.holen('/api/app/agent');
  assert.equal(d.modelle.claudeEcht, true, 'echte Liste, kein Rückfall');
  const l = d.modelle.claude;
  assert.equal(l.map((m) => m.id).join(), 'opus,fable,sonnet,haiku,claude-opus-4-6,claude-haiku-4-5-20251001');
  const f = l.find((m) => m.id === 'fable');
  assert.deepEqual([f.name, f.modell, f.haupt, f.denken.join()], ['Fable 5.2', 'claude-fable-x', true, STUFEN.join()]);
  assert.equal(l.filter((m) => m.haupt).map((m) => m.id).join(), 'opus,fable,sonnet,haiku', 'Kurznamen zuerst, volle Kennungen unter „Alle anzeigen“');
  assert.deepEqual(l.find((m) => m.id === 'claude-haiku-4-5-20251001').denken, [], 'Haiku 4.5 nennt keine Denkstufen');
  assert.ok(!zeilen().some((z) => z.args), 'das Holen der Liste ist kein Gespräch (nicht im Protokoll)');
});

test('Fable wählen: Claude Code startet mit --model fable und der Denkstufe', async () => {
  const { json: { id } } = await E.post('/api/app/agent/neu', { modell: 'fable', denken: 'max' }), s = await E.mitlesen(id);
  assert.deepEqual([s.ereignisse[0].modell, s.ereignisse[0].denken], ['fable', 'max']);
  assert.equal((await E.post(`/api/app/agent/${id}/senden`, { text: 'Hallo Fable' })).json.ok, true);
  assert.ok(await bis(() => zeilen().some((z) => z.args)), 'Claude Code wurde nicht gestartet');
  const a = zeilen().find((z) => z.args).args;
  assert.equal(a[a.indexOf('--model') + 1], 'fable'); assert.equal(a[a.indexOf('--effort') + 1], 'max');
  await E.post(`/api/app/agent/${id}/stopp`); s.zu();
});

test('Denkstufen je Modell und unbekanntes Modell', async () => {
  const { json: { id } } = await E.post('/api/app/agent/neu', { modell: 'claude-haiku-4-5-20251001', denken: 'high' });
  const s = await E.mitlesen(id); s.zu();
  assert.deepEqual([s.ereignisse[0].modell, s.ereignisse[0].denken], ['claude-haiku-4-5-20251001', ''], 'Haiku 4.5 kann keine Stufe: Standard');
  assert.equal((await E.post(`/api/app/agent/${id}/modell`, { modell: 'claude-opus-4-6' })).code, 200);
  assert.equal((await E.post(`/api/app/agent/${id}/denken`, { denken: 'xhigh' })).json.denken, '', 'Opus 4.6 kennt xhigh nicht');
  assert.equal((await E.post(`/api/app/agent/${id}/denken`, { denken: 'max' })).json.denken, 'max');
  assert.equal((await E.post(`/api/app/agent/${id}/modell`, { modell: 'claude-erfunden' })).code, 400);
  assert.equal((await E.post(`/api/app/agent/${id}/modell`, { modell: 'sonnet[1m]' })).code, 400, 'geht nicht als --model');
});

test('Neue Liste ohne Neustart; ein Modell, das Claude Code nicht mehr anbietet, wechselt mit Hinweis', async () => {
  const { json: { id } } = await E.post('/api/app/agent/neu', { modell: 'claude-opus-4-6', denken: 'high' }), s = await E.mitlesen(id);
  // Claude Code bekommt ein neues Modell und nimmt Opus 4.6 heraus
  writeFileSync(LISTE, JSON.stringify([...LISTE_A.filter((m) => m.value !== 'claude-opus-4-6'), eintrag('claude-neu-9', 'Neu 9')]));
  assert.ok(await bis(async () => (await E.holen('/api/app/agent')).modelle.claude.some((m) => m.id === 'claude-neu-9'), 5000), 'die neue Liste kam nicht an');
  await E.post(`/api/app/agent/${id}/senden`, { text: 'Weiter' });
  assert.ok(await bis(() => s.typ('hinweis').some((e) => /Opus 4\.6|claude-opus-4-6/.test(e.text))), 'kein Hinweis zum Wechsel');
  const anzeige = LISTE_A.find((m) => m.value === vorgabe.modell)?.displayName ?? vorgabe.modell;   // „Opus 5.5“ bei der Vorgabe der Referenz-Engine
  assert.match(s.typ('hinweis').at(-1).text, new RegExp(`bietet Claude Code nicht mehr an\\. Weiter mit ${anzeige.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.`));
  assert.equal(s.typ('modell').at(-1).modell, vorgabe.modell, 'auf die Vorgabe aus engine.json');
  assert.ok(await bis(() => zeilen().filter((z) => z.args).some((z) => z.args[z.args.indexOf('--model') + 1] === vorgabe.modell)), `Claude Code startete nicht mit ${vorgabe.modell}`);
  await E.post(`/api/app/agent/${id}/stopp`); s.zu();
});

test('Ohne Liste von Claude Code gilt der Rückfall', async () => {
  const R = await engine('b', { ERSATZ_MODELLE: 'keine', ERSATZ_PROTOKOLL: join(tmp, 'b-claude.jsonl') });
  try {
    await R.bereit();
    const d = await R.holen('/api/app/agent');
    assert.equal(d.modelle.claudeEcht, false);
    assert.equal(d.modelle.claude.map((m) => m.id).join(), 'opus,sonnet,haiku');
    assert.equal(d.vorgabe.modell, vorgabe.modell);
  } finally { await serverBeenden(R.server); }
});

test.after(async () => { await serverBeenden(E.server); rmSync(tmp, { recursive: true, force: true }); });
