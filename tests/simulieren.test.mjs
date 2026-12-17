// Rechenwerk M6: kernSimulieren, ohmwerk.simulieren mit Katalogwerten,
// Weg POST /api/app/ohm/simulieren (nur mit Fenster-Schlüssel) und Werkzeug schaltung_simulieren.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { freierPort } from './freier-port.mjs';
import { probenServerStarten, ordnerWeg } from './server-ende.mjs';
import { SCHLUESSEL, fenster } from './fenster-kopf.mjs';
import { kernProgramm, kernSimulieren } from '../werkzeuge/kern.mjs';
import * as O from '../werkzeuge/ohmwerk.mjs';
import { aktionen } from '../werkzeuge/aktionen.mjs';

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..');
const ohneKern = !existsSync(kernProgramm()) && 'Rechenkern nicht gebaut (node werkzeuge/kern.mjs bauen)';
const tmp = mkdtempSync(join(tmpdir(), 'ohmwerk-sim-'));
const warte = (ms) => new Promise((r) => setTimeout(r, ms));
let basis, beenden;

const post = async (p, o = {}, kopf = fenster(basis)) => {
  const r = await fetch(basis + p, { method: 'POST', headers: { ...kopf, 'Content-Type': 'application/json' }, body: JSON.stringify(o) });
  return { code: r.status, d: await r.json() };
};

const RC_AUFBAU = {
  ohmwerk: 1,
  traeger: [],
  bauteile: [
    { id: 'B1', modell: 'spannungsquelle', pins: {}, werte: { U: { wert: 0, quelle: 'annahme' } }, signal: { art: 'puls', u1: 0, u2: 5, td: 0, tr: 1e-9, tf: 1e-9, pw: 1, per: 2 } },
    { id: 'R1', modell: 'widerstand', pins: { 1: 'B1.+' }, werte: { R: { wert: 1000, quelle: 'annahme' } } },
    { id: 'C1', modell: 'kondensator', pins: { 1: 'R1.2', 2: 'B1.-' }, werte: { C: { wert: 1e-6, quelle: 'annahme' } } },
  ],
  leitungen: [],
  messungen: [],
};

before(async () => {
  cpSync(join(wurzel, 'tests', 'beispiele', 'lager', 'zwei-leds'), join(tmp, 'lager', 'zwei-leds'), { recursive: true });
  writeFileSync(join(tmp, 'ohmwerk.json'), JSON.stringify({ inventar: { art: 'aus' } }));
  const port = await freierPort(); basis = `http://127.0.0.1:${port}`;
  beenden = probenServerStarten(join(wurzel, 'server.mjs'), {
    cwd: wurzel, schluessel: SCHLUESSEL,
    env: {
      ...process.env, PORT: String(port),
      ENGINE_LAGER_ORDNER: join(tmp, 'lager'), ENGINE_ASSETS_ORDNER: join(tmp, 'assets'),
      ENGINE_AGENT_ORDNER: join(tmp, 'agent'), ENGINE_STAND_ORDNER: join(tmp, 'w'),
      ENGINE_AGENTEN_WURZELN: join(tmp, 'c'), ENGINE_EINSTELLUNGEN: join(tmp, 'einstellungen.json'),
      ENGINE_PAPIERKORB: join(tmp, 'korb'), ENGINE_NICHT_OEFFNEN: '1',
      OHMWERK_EINSTELLUNGEN: join(tmp, 'ohmwerk.json'), ENGINE_BEISPIELE_ORDNER: join(tmp, 'keine-beispiele'),
      CLAUDE_BIN: join(wurzel, 'tests', 'ersatz-claude.mjs'), CODEX_BIN: join(wurzel, 'tests', 'ersatz-codex.mjs'),
    },
  });
  // Frist: Probelauf startet Server mit Wächter (gleiche Frist 8 s wie tests/ohmwerk-wege.test.mjs)
  for (let i = 0; i < 80; i++) { try { if ((await fetch(`${basis}/api/engine`)).ok) break; } catch { await warte(100); } }
});

after(async () => { try { await beenden?.(); } finally { await ordnerWeg(tmp); } });

test('kernSimulieren: tran (RC) und ac (RC-Tiefpass) liefern exakte Ergebnisse', { skip: ohneKern }, async () => {
  const tr = await kernSimulieren(RC_AUFBAU, { art: 'tran', t_stop: 0.005, t_schritt: 1e-4 });
  assert.equal(tr.kern, '0.3.0');
  assert.equal(tr.zustand, 'geloest');
  const netzC = tr.bauteile.find((b) => b.id === 'C1').pins['1'];
  const idx = tr.zeit.findIndex((t) => Math.abs(t - 0.001) < 1e-9);
  assert.ok(idx > 0);
  const soll = 5 * (1 - Math.exp(-1));
  assert.ok(Math.abs(tr.netze[netzC][idx] - soll) / soll < 1e-3, `u_C(1 ms) = ${tr.netze[netzC][idx]} vs ${soll}`);

  const acAufbau = structuredClone(RC_AUFBAU);
  acAufbau.bauteile[0].signal = { art: 'ac', betrag: 1, phase_grad: 0 };
  const ac = await kernSimulieren(acAufbau, { art: 'ac', quelle: 'B1', f_start: 10, f_stop: 10000, punkte_je_dekade: 20 });
  assert.equal(ac.zustand, 'geloest');
  assert.ok(ac.frequenz.length > 50);
  assert.ok(ac.netze[netzC].betrag[0] > 0.99);
  assert.ok(ac.netze[netzC].betrag.at(-1) < 0.02);

  await assert.rejects(() => kernSimulieren(RC_AUFBAU, { art: 'unbekannt' }), (err) => err.code === 400);
});

test('ohmwerk.simulieren ergänzt Katalogwerte wie rechnen (Beispiel Zwei LEDs)', { skip: ohneKern }, async () => {
  const zuvor = process.env.ENGINE_LAGER_ORDNER;
  process.env.ENGINE_LAGER_ORDNER = join(tmp, 'lager');
  try {
    const e = await O.simulieren('zwei-leds', { analyse: { art: 'op' } });
    assert.equal(e.kern, '0.3.0');
    assert.equal(e.zustand, 'geloest');
    // D1 (led-5mm-rot) hat SPICE-Parameter mit Fundstelle im Katalog, also rechnet der Kern die Gleichung
    assert.equal(e.bauteile.find((b) => b.id === 'D1').modellstufe, 'spice');
    // Sollwert unabhängig vom Kern: Masche 9 V = I · (R1 + L1 + L2) + N·V_T·ln(1 + I/IS) + I·RS,
    // IS, N, RS aus dem Katalog, V_T bei 27 °C (SPICE-Vorgabe TNOM), Taster und Batterie ohne Werte ideal.
    const katalog = JSON.parse(readFileSync(join(wurzel, 'bauteile', 'katalog.json'), 'utf8'));
    const led = katalog.bauteile.find((t) => t.typ === 'led-5mm-rot').werte;
    const VT = 1.380649e-23 * (273.15 + 27) / 1.602176634e-19;
    const rLeitung = (id) => e.leitungen.find((l) => l.id === id).widerstand;
    const rMasche = 330 + rLeitung('L1') + rLeitung('L2');
    const rest = (i) => 9 - i * rMasche - (led.N.wert * VT * Math.log1p(i / led.IS.wert) + i * led.RS.wert);
    let lo = 0, hi = 9 / rMasche;
    for (let k = 0; k < 200; k++) { const m = (lo + hi) / 2; if (rest(m) > 0) lo = m; else hi = m; }
    const soll = (lo + hi) / 2;
    const iR1 = e.bauteile.find((b) => b.id === 'R1').groessen.find((g) => g.name === 'I').wert;
    // Toleranz 1e-9 relativ: Newton endet erst, wenn die Änderung unter RELTOL 1e-3 · Wert liegt und
    // konvergiert quadratisch; gemessen am 16.12.2026: 3,8e-12 relativ.
    assert.ok(Math.abs(iR1 - soll) / soll < 1e-9, `I_R1 = ${iR1}, Soll ${soll}`);
  } finally {
    if (zuvor === undefined) delete process.env.ENGINE_LAGER_ORDNER;
    else process.env.ENGINE_LAGER_ORDNER = zuvor;
  }
});

test('Weg POST /api/app/ohm/simulieren: geschützt (403) und liefert op, tran und ac (200)', { skip: ohneKern }, async () => {
  // Fremde Seite und fehlender Schlüssel werden abgewiesen
  assert.equal((await post('/api/app/ohm/simulieren', { id: 'zwei-leds', analyse: { art: 'op' } }, { Origin: 'https://fremd.example' })).code, 403);
  assert.equal((await post('/api/app/ohm/simulieren', { id: 'zwei-leds', analyse: { art: 'op' } }, { Origin: basis, 'Sec-Fetch-Site': 'same-origin' })).code, 403);

  // Fehlende Pflichtfelder -> 400
  assert.equal((await post('/api/app/ohm/simulieren', { id: 'zwei-leds' })).code, 400);
  assert.equal((await post('/api/app/ohm/simulieren', { analyse: { art: 'op' } })).code, 400);

  // Gespeicherter Aufbau (Katalogwerte werden ergänzt)
  const rOp = await post('/api/app/ohm/simulieren', { id: 'zwei-leds', analyse: { art: 'op' } });
  assert.equal(rOp.code, 200, JSON.stringify(rOp.d));
  assert.equal(rOp.d.ergebnis.zustand, 'geloest');
  assert.equal(rOp.d.ergebnis.kern, '0.3.0');
  assert.equal(rOp.d.zeige, 'zwei-leds');

  // Freier Aufbau im Zeitbereich
  const rTran = await post('/api/app/ohm/simulieren', { aufbau: RC_AUFBAU, analyse: { art: 'tran', t_stop: 0.002, t_schritt: 1e-4 } });
  assert.equal(rTran.code, 200, JSON.stringify(rTran.d));
  assert.equal(rTran.d.ergebnis.zustand, 'geloest');
  assert.ok(rTran.d.ergebnis.zeit.length >= 20);
});

test('Schaltzeitpunkte und Signal werden gespeichert, geprüft und im Zeitbereich gerechnet', { skip: ohneKern }, async () => {
  const weg = '/api/app/ohm/aufbau/zwei-leds/bauteil/';
  // Ungültiges wird schon beim Speichern abgewiesen, mit denselben Regeln wie im Kern
  assert.equal((await post(weg + 'T1', { ereignisse: [{ t: 0.001, zustand: 'an' }] })).code, 400);
  assert.equal((await post(weg + 'T1', { ereignisse: [{ t: -1, zustand: 'los' }] })).code, 400);
  assert.equal((await post(weg + 'R1', { ereignisse: [{ t: 0.001, zustand: 'los' }] })).code, 400);
  assert.equal((await post(weg + 'R1', { signal: { art: 'sinus', ua: 1, f: 50 } })).code, 400);
  assert.equal((await post(weg + 'B1', { signal: { art: 'puls', u1: 0, u2: 9, pw: 2, per: 1 } })).code, 400);
  assert.equal((await post(weg + 'B1', { signal: { art: 'unbekannt' } })).code, 400);

  // T1 öffnet nach 1 ms: Strom durch R1 und D1 vorher nach Shockley, danach nur noch Leckstrom über gmin
  const r = await post(weg + 'T1', { ereignisse: [{ t: 0.001, zustand: 'los' }] });
  assert.equal(r.code, 200, JSON.stringify(r.d));
  assert.deepEqual(r.d.bauteil.ereignisse, [{ t: 0.001, zustand: 'los' }]);
  const sim = await post('/api/app/ohm/simulieren', { id: 'zwei-leds', analyse: { art: 'tran', t_stop: 0.002, t_schritt: 1e-4 } });
  assert.equal(sim.code, 200, JSON.stringify(sim.d));
  const e = sim.d.ergebnis, iR1 = e.stroeme.R1;
  const bei = (t) => iR1[e.zeit.findIndex((x) => Math.abs(x - t) < 1e-9)];
  assert.ok(Math.abs(bei(0.0005) - 0.02115) < 1e-4, `vorher ${bei(0.0005)}`);
  // nach dem Öffnen: 9 V über gmin = 1 pS je Übergang ergibt höchstens Nanoampere, nie Milliampere
  assert.ok(Math.abs(bei(0.0015)) < 1e-8, `nachher ${bei(0.0015)}`);

  // Signal an der Batterie speichern und wieder entfernen
  const s = await post(weg + 'B1', { signal: { art: 'puls', u1: 0, u2: 9, td: 0, tr: 1e-6, tf: 1e-6, pw: 5e-4, per: 1e-3, fremd: 1 } });
  assert.equal(s.code, 200, JSON.stringify(s.d));
  assert.deepEqual(s.d.bauteil.signal, { art: 'puls', u1: 0, u2: 9, td: 0, tr: 1e-6, tf: 1e-6, pw: 5e-4, per: 1e-3 });
  const weg2 = await post(weg + 'B1', { signal: null });
  assert.equal(weg2.d.bauteil.signal, undefined);
  const weg3 = await post(weg + 'T1', { ereignisse: [] });
  assert.equal(weg3.d.bauteil.ereignisse, undefined);
});

test('Oberfläche liest die echte Kernausgabe: Netznamen im Zeitbereich aus netzliste, Ströme und Grenzen je Bauteil', { skip: ohneKern }, async () => {
  const { normalisiereErgebnis } = await import('../public/ohm/simulation.js');
  const sim = await post('/api/app/ohm/simulieren', { id: 'zwei-leds', analyse: { art: 'tran', t_stop: 0.001, t_schritt: 1e-4 } });
  assert.equal(sim.code, 200, JSON.stringify(sim.d));
  const n = normalisiereErgebnis(sim.d.ergebnis, {});
  assert.ok(n.netzeMeta.length >= 2);
  for (const m of n.netzeMeta) {
    const roh = sim.d.ergebnis.netzliste.find((x) => x.id === m.id);
    assert.ok(roh, `Netz ${m.id} fehlt in netzliste`);
    assert.equal(m.name, roh.name);
    assert.deepEqual(m.punkte, roh.punkte);
    assert.equal(n.netzeReihen[m.id].length, sim.d.ergebnis.zeit.length);
  }
  for (const b of ['B1', 'R1', 'D1', 'R2', 'D2']) {
    assert.equal(n.stroemeReihen[b]?.length, sim.d.ergebnis.zeit.length, `Stromreihe ${b}`);
    assert.ok(Number.isFinite(n.extreme.stroeme?.[b]?.max), `Grenze ${b}`);
  }
});

// Kurze Reihen für Agenten: Der Zeitbereich des NE555-Blinkers (6 s, 1201 Punkte, 22 Netze) ergab 1 471 476 Zeichen,
// der Agenten-Dienst nimmt höchstens 1 MiB, und schaltung_simulieren meldete im Agent-Chat „Werkzeugantwort zu groß“.
test('reihenKuerzen: gleichmäßig verteilte Punkte, Werte unverändert, Extreme und Ereignisse vollständig', () => {
  const n = 1001, zeit = Array.from({ length: n }, (_, i) => i * 1e-3), reihe = (f) => zeit.map(f);
  const e = {
    zustand: 'geloest', zeit,
    netze: { N1: reihe((t) => Math.sin(t)), N2: reihe((t) => t * 2) },
    stroeme: { R1: reihe((t) => -t) }, leistung: { R1: reihe((t) => t * t) }, elemente: { 'U1/FF.q': reihe((t) => (t > 0.5 ? 1 : 0)) },
    extreme: { netze: { N1: { min: -1, max: 1, t_min: 0, t_max: 0.5 } } }, ereignisse: [{ t: 0.5, bauteil: 'U1/FF', zustand: 'high' }],
    netzliste: Array.from({ length: n }, (_, i) => ({ id: `X${i}` })),   // gleiche Länge wie die Achse, aber keine Reihe: bleibt ganz
  };
  const k = O.reihenKuerzen(e, 100);
  assert.equal(k.zeit.length, 100);
  assert.equal(k.zeit[0], zeit[0]); assert.equal(k.zeit.at(-1), zeit.at(-1));
  for (const [i, t] of k.zeit.entries()) {
    const j = zeit.indexOf(t);
    assert.ok(j >= 0, `Punkt ${t} gibt es in der vollen Reihe nicht`);
    assert.equal(k.netze.N1[i], e.netze.N1[j]); assert.equal(k.stroeme.R1[i], e.stroeme.R1[j]);
    assert.equal(k.leistung.R1[i], e.leistung.R1[j]); assert.equal(k.elemente['U1/FF.q'][i], e.elemente['U1/FF.q'][j]);
  }
  assert.deepEqual(k.extreme, e.extreme); assert.deepEqual(k.ereignisse, e.ereignisse);
  assert.equal(k.netzliste.length, n);
  assert.deepEqual({ achse: k.gekuerzt.achse, punkte_voll: k.gekuerzt.punkte_voll, punkte: k.gekuerzt.punkte }, { achse: 'zeit', punkte_voll: n, punkte: 100 });
  assert.equal(e.zeit.length, n, 'das volle Ergebnis bleibt unverändert');

  // Wechselstrom (Betrag und Phase je Netz) und Gleichstrom-Durchlauf (Größen je Bauteil) genauso
  const f = Array.from({ length: 401 }, (_, i) => 10 ** (1 + i / 100));
  const ac = O.reihenKuerzen({ frequenz: f, netze: { N1: { betrag: f.map((x) => 1 / x), phase_grad: f.map(() => -45) } } }, 50);
  assert.equal(ac.frequenz.length, 50); assert.equal(ac.netze.N1.betrag.length, 50); assert.equal(ac.netze.N1.phase_grad.length, 50);
  assert.equal(ac.netze.N1.betrag[0], 1 / f[0]);
  const w = Array.from({ length: 301 }, (_, i) => i / 100);
  const dc = O.reihenKuerzen({ werte: w, netze: { N1: w }, groessen: { B1: { U: w, I: w.map((x) => -x) } } }, 30);
  assert.equal(dc.werte.length, 30); assert.equal(dc.groessen.B1.I.length, 30); assert.equal(dc.groessen.B1.I.at(-1), -w.at(-1));

  // Kurz genug: dasselbe Ergebnis ohne Vermerk; zu groß fürs Budget: weniger Punkte, bis es passt
  const klein = { zeit: [0, 1], netze: { N1: [0, 1] } };
  assert.equal(O.reihenKuerzen(klein, 100), klein);
  const eng = O.reihenKuerzen(e, 1000, 20000);
  assert.ok(JSON.stringify(eng).length <= 20000, `Budget überschritten: ${JSON.stringify(eng).length}`);
  assert.ok(eng.zeit.length < 1000 && eng.zeit.length >= 2);
});

test('Weg POST /api/app/ohm/simulieren kürzt die Reihen nur für Agenten, antwort: "voll" liefert alle Punkte', { skip: ohneKern }, async () => {
  const analyse = { art: 'tran', t_stop: 0.02, t_schritt: 1e-5 };   // 2001 Ausgabepunkte
  const agent = { ...fenster(basis), 'x-engine-aktion': 'schaltung_simulieren' };
  const voll = await post('/api/app/ohm/simulieren', { aufbau: RC_AUFBAU, analyse });
  assert.equal(voll.code, 200, JSON.stringify(voll.d).slice(0, 300));
  assert.equal(voll.d.ergebnis.zeit.length, 2001, 'das Fenster bekommt alle Punkte');
  assert.equal(voll.d.ergebnis.gekuerzt, undefined);
  const kurz = await post('/api/app/ohm/simulieren', { aufbau: RC_AUFBAU, analyse }, agent);
  assert.equal(kurz.code, 200, JSON.stringify(kurz.d).slice(0, 300));
  assert.equal(kurz.d.ergebnis.zeit.length, 100);
  assert.equal(kurz.d.ergebnis.gekuerzt.punkte_voll, 2001);
  assert.deepEqual(kurz.d.ergebnis.extreme, voll.d.ergebnis.extreme, 'Extreme aus allen inneren Schritten bleiben');
  const eigen = await post('/api/app/ohm/simulieren', { aufbau: RC_AUFBAU, analyse, punkte: 250 }, agent);
  assert.equal(eigen.d.ergebnis.zeit.length, 250);
  const alle = await post('/api/app/ohm/simulieren', { aufbau: RC_AUFBAU, analyse, antwort: 'voll' }, agent);
  assert.equal(alle.d.ergebnis.zeit.length, 2001);
});

test('Werkzeug schaltung_simulieren ist in engine.json eingetragen und gültig', () => {
  const V = aktionen(wurzel);
  assert.deepEqual(V.fehler, [], `Fehler im Aktionenverzeichnis: ${V.fehler.join('; ')}`);
  const w = V.angebot.find((a) => a.name === 'schaltung_simulieren');
  assert.ok(w, 'Werkzeug schaltung_simulieren fehlt in engine.json -> aktionen.eigene');
  assert.equal(w.weg, 'POST /api/app/ohm/simulieren');
  assert.equal(w.stufe, 'harmlos');
  assert.equal(w.aendert, false);
});

test('aufbauVollstaendig gibt ersatz aus Katalog weiter und setzt es vor gespeichertes modell verbinder', { skip: ohneKern }, async () => {
  const katProbe = {
    bauteile: [
      {
        typ: 'pruef-teiler',
        name: 'Prüf-Teiler-IC',
        modell: 'ic',
        pins: [{ name: '1', dx: 0, dz: 0 }, { name: '2', dx: 1, dz: 0 }, { name: '3', dx: 2, dz: 0 }],
        werte: { R: { wert: 1000, quelle: 'annahme' } },
        ersatz: {
          fundstelle: 'Prüffall aufbauVollstaendig',
          elemente: [
            { id: 'R1', modell: 'widerstand', pins: { 1: '@1', 2: '#m' }, werte: { R: { wert: 1000, quelle: 'annahme' } } },
            { id: 'R2', modell: 'widerstand', pins: { 1: '#m', 2: '@2' }, werte: { R: { wert: 1000, quelle: 'annahme' } } },
            { id: 'R3', modell: 'widerstand', pins: { 1: '#m', 2: '@3' }, werte: { R: { wert: 1000, quelle: 'annahme' } } },
          ],
        },
      },
    ],
  };
  const alt = {
    ohmwerk: 1,
    traeger: [],
    bauteile: [
      { id: 'B1', modell: 'spannungsquelle', pins: {}, werte: { U: { wert: 6, quelle: 'annahme' } } },
      { id: 'U1', typ: 'pruef-teiler', modell: 'verbinder', pins: { 1: 'B1.+', 2: 'B1.-' }, werte: {} },
    ],
    leitungen: [],
    messungen: [],
  };
  const voll = O.aufbauVollstaendig(alt, katProbe);
  assert.ok(voll.bauteile[1].ersatz, 'ersatz muss aus Katalog übernommen werden');
  assert.equal(voll.bauteile[1].modell, 'ic', 'Katalogmodell hat Vorrang vor altem verbinder bei vorhandenem ersatz');
  const erg = await kernSimulieren(voll, { art: 'op' });
  assert.equal(erg.kern, '0.3.0');
  assert.equal(erg.zustand, 'geloest');
  const u1 = erg.bauteile.find((b) => b.id === 'U1');
  assert.equal(u1.modellstufe, 'ersatzschaltung');
  const i1 = u1.groessen.find((g) => g.name === 'I_1').wert;
  assert.ok(Math.abs(i1 - 0.003) < 1e-9, `I_1 = ${i1}, erwartet 3 mA`);
});
