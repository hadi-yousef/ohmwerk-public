//. Nur künstliche Aufbauten in einem privaten Testlager.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const tmp = mkdtempSync(join(tmpdir(), 'ohmwerk-buch-'));
after(() => rmSync(tmp, { recursive: true, force: true }));
process.env.ENGINE_LAGER_ORDNER = join(tmp, 'lager');
process.env.ENGINE_BEISPIELE_ORDNER = join(tmp, 'beispiele');
process.env.OHMWERK_EINSTELLUNGEN = join(tmp, 'aus.json');
const O = await import('../werkzeuge/ohmwerk.mjs');
const F = await import('../werkzeuge/ohm/feldbuch.mjs');
const toml = `# Kommentar aus dem Feldbuch
protobook = 1
id = 'lampe'
nr = 'AB-12'
titel = 'Laborlicht'
projekt = 'Arbeitsplatz'
wunsch = 12
[stand]
stufe = 'steckbrett'
schritte = ['Plan','Versuch']
schritt = 'Versuch'
[[traeger]]
id = 'S1'
typ = 'steckbrett-830'
[[teil]]
id = 'R1'
typ = 'widerstand-0207'
inventar = 'wk-1'
pins = { '1' = 'S1:a5', '2' = 'S1:a9' }
werte.R = { wert = '2,2 kΩ', quelle = 'aufdruck' }
[[messung]]
id = 'M1'
an = 'R1'
groesse = 'R'
wert = '2,1 kΩ'
[firmware]
pins = { Lampe = 'GPIO9' }
`;
test('TOML-Feldbuch prüfen, übernehmen, wiederfinden und erst nach Bestätigung anlegen', async () => {
  const r = await F.ausProtobook({ toml });
  assert.equal(r.probe,true); assert.equal(O.aufbautenListe().length,0);
  assert.equal(r.aufbau.bauteile[0].werte.R.wert,2200);
  assert.equal(r.aufbau.bauteile[0].werte.R.quelle,'aufdruck');
  assert.equal(r.aufbau.messungen[0].wert,2100);
  const x = await F.ausProtobook({ toml, probe: false });
  const a = O.aufbauLesen(x.aufbau.id);
  assert.equal(a.feldbuch.import.quelle, toml);
  assert.equal(a.basis,x.aufbau.basis);
  assert.equal((await F.ausProtobook({ toml, probe: false })).bereitsVorhanden,true);
  assert.equal(O.aufbautenListe().length,1);
  const buch = await F.feldbuch('Arbeitsplatz 12 R1.1 S1:a5 wk-1');
  assert.equal(buch.inventar,false); assert.equal(buch.eintraege[0].lager[0].status,'offline');
  assert.equal(buch.eintraege[0].fehlt,0);
  assert.equal((await F.feldbuch('keine-Treffer')).eintraege.length,0);
  assert.ok((await O.rechnen(a.id)).netze.length);
  const kopie = O.aufbauNeu({ titel:'Lampenkopie', von:a.id });
  assert.equal(kopie.feldbuch.nr,undefined); assert.equal(kopie.feldbuch.import,undefined);
  await assert.rejects(F.ausProtobook({ toml: toml + '\n', probe: false }),{code:409});
});
test('Unklare Werte bleiben in der Quelle, ungültige Daten ändern die Aufbauten nicht', async () => {
  const vorher = O.aufbautenListe().length;
  await assert.rejects(F.ausProtobook({ toml:'[', probe:false }),{code:400});
  await assert.rejects(F.ausProtobook({ toml:toml.replace(", quelle = 'aufdruck'",''), probe:false }),/Quelle/);
  const source = toml.replace('AB-12','AB-13').replace('2,2 kΩ','17 V').replace("groesse = 'R'", "groesse = 'C'").replace('2,1 kΩ','8 µF');
  const r = await F.ausProtobook({toml:source});
  assert.equal(r.aufbau.bauteile[0].werte.R.wert,null);
  assert.ok(r.warnungen.length);
  assert.equal(r.aufbau.messungen.length,0);
  assert.equal(r.aufbau.feldbuch.weitere[0].wert,'8 µF');
  assert.equal(O.aufbautenListe().length,vorher);
});
test('Konflikt mit Werkzeug, Stand und Fassung ohne doppelte Daten', async () => {
  const a = O.aufbauNeu({ titel:'Schalter' });
  assert.throws(() => F.standSetzen(a.id,{projekt:'ohne Basis'}), {code:409});
  assert.throws(() => F.standSetzen(a.id,{basis:a.basis,stufe:'falsch'}), {code:400});
  const b = F.standSetzen(a.id,{basis:a.basis, projekt:'Regal', nr:'AB-14', wunsch:'14', notiz:'Messreihe', wartet_auf:'teil'}).aufbau;
  assert.notEqual(a.basis,b.basis);
  assert.throws(() => F.standSetzen(a.id,{basis:a.basis,notiz:'alt'}),{code:409});
  assert.throws(() => O.aufbauSchreiben(a.id,a),{code:409});
  assert.equal(O.fassungenListe(a.id).length,1);
  const c = O.leitungZiehen(a.id,{von:'S1:a5',nach:'S1:a9'}).aufbau;
  assert.equal(c.feldbuch.notiz,'Messreihe');
  const d = O.aufbauSchreiben(a.id,{...c,feldbuch:{}}).aufbau;
  assert.deepEqual(d.feldbuch,b.feldbuch);
  assert.equal(JSON.parse(readFileSync(join(O.aufbauOrdner(),a.id,'aufbau.json'))).basis,undefined);
  assert.equal(O.fassungZurueckholen(a.id,1).aufbau.feldbuch,undefined);
});

test('Inventar nur über feste Kennungen und passende Einheiten abgleichen', () => {
  const x = { bauteile: ['C1','C2','C3','C4','C5'].map(id => ({ id, typ:'kondensator' })) };
  const f = { bestand: { C1:'eins', C2:'eins', C3:'meter', C4:'fehlt' } };
  const lager = new Map([['eins',{ menge:1,min:2,einheit:'Stück' }],['meter',{ menge:0,min:2,einheit:'m' }]]);
  const r = F.abgleich(x,f,lager);
  const an = id => r.find(t => t.ids.includes(id));
  assert.equal(an('C1').fehlend,1);
  assert.equal(an('C1').einkauf,true);
  assert.equal(an('C2').status,'fehlt');
  assert.equal(an('C3').fehlend,null);
  assert.equal(an('C4').status,'unbekannt');
  assert.equal(an('C5').status,'offen');
  assert.ok(F.abgleich(x,f,null).every(t => ['offline','offen'].includes(t.status)));
});


test('Versetzen prüft beide Enden, erhält die Kennung und überschreibt keinen anderen Stand', () => {
  const {id} = O.aufbauNeu({ titel:'Brücke' });
  const a = O.leitungZiehen(id,{von:'S1:a5',nach:'S1:a9',farbe:'blau',querschnitt_mm2:0.14});
  const verschieben = (daten) => O.leitungUmsetzen(id,a.leitung.id,{ende:'von',ziel:'S1:a2',basis:a.aufbau.basis,...daten});
  assert.throws(() => verschieben({basis:''}),{code:409});
  assert.throws(() => verschieben({ziel:'S1:a9'}),/derselbe/);
  assert.throws(() => verschieben({ziel:'S8:a1'}),/gibt es nicht/);
  assert.throws(() => verschieben({ende:'unbekannt'}),/Ende/);
  assert.equal(O.aufbauLesen(id).basis, a.aufbau.basis);
  const neu = verschieben({});
  assert.equal(neu.aufbau.leitungen.length,1);
  assert.deepEqual(neu.leitung,{...a.leitung,von:'S1:a2',laenge_mm:neu.leitung.laenge_mm});
  assert.ok(neu.leitung.laenge_mm > a.leitung.laenge_mm);
  assert.throws(() => verschieben({ziel:'S1:a3'}),{code:409});
  assert.equal(O.aufbauLesen(id).basis,neu.aufbau.basis);
});
