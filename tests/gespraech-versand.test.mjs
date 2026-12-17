import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const quelle = readFileSync(new URL('../public/agent-chat.js', import.meta.url), 'utf8')
  .replace(/^import.*$/gm, '').replace(/^export /gm, '');

function pruefstand(post) {
  const feld = { value: '', style: {}, focus() {} }, element = {};
  let uploadFertig;
  const upload = new Promise((ok) => { uploadFertig = ok; });
  const welt = vm.createContext({
    addEventListener() {}, esc: String, sym: String, upload, feld,
    element, sicht: () => feld.bereich, setTimeout() {},
    document: { documentElement: { classList: { contains: () => true } } },
    window: { webkit: { messageHandlers: { engineAntwort: { postMessage: () => feld.bereich } } } },
    fetch: async (pfad, o) => {
      const antwort = await post(pfad, JSON.parse(o.body));
      return { json: async () => antwort };
    },
  });
  const aus = (code) => vm.runInContext(code, welt);
  aus(quelle);
  aus(`fenster = { querySelector: () => element }; eingabe = feld;
    verbinden = chips = knopfZeigen = anhaengeZeigen = dazu = () => {};
  `);
  return { aus, feld, uploadFertig };
}

for (const fehler of [false, true]) {
  test('Wechsel während des Uploads: ' + (fehler ? 'Entwurf bei A wiederherstellen' : 'Nachricht an A senden'), async () => {
    const aufrufe = [];
    const { aus, feld, uploadFertig } = pruefstand((pfad, daten) => {
      aufrufe.push({ pfad, ...daten });
      return fehler ? { fehler: 'offline' } : { ok: true };
    });
    aus(`agentOeffnen('a'); eingabe.value = 'Nachricht'; eingabe.bereich = 'Ansicht A';
      entwurf.anhaenge.push({ ref: 'a.pdf', laden: upload });`);
    const versand = aus('abschicken()');
    aus(`agentOeffnen('b'); eingabe.bereich = 'Ansicht B'; eingabe.value = 'Entwurf B';`);
    uploadFertig();
    await versand;
    assert.deepEqual(aufrufe, [{ pfad: '/api/app/agent/a/senden', text: 'Nachricht', kontext: 'Ansicht A', bildschirm: 'Ansicht A', anhaenge: ['a.pdf'] }]);
    assert.equal(feld.value, 'Entwurf B');
    aus("agentOeffnen('a')");
    assert.equal(feld.value, fehler ? 'Nachricht' : '');
    assert.equal(aus('entwurf.anhaenge.length'), fehler ? 1 : 0);
    assert.equal(aus('element.textContent'), fehler ? 'offline' : '');
    aus("agentOeffnen('b')");
    assert.equal(feld.value, 'Entwurf B');
  });
}

test('Versand vor der ersten Gesprächskennung behält sein eigenes neu angelegtes Ziel', async () => {
  const aufrufe = [];
  let anlegen;
  const { aus, feld } = pruefstand((pfad) => {
    aufrufe.push(pfad);
    if (pfad.endsWith('/neu')) return new Promise((ok) => { anlegen = ok; });
    return { ok: true };
  });
  const erzeugt = aus('neu()');
  feld.value = 'Erste Nachricht';
  const versand = aus('abschicken()');
  aus("agentOeffnen('b')");
  feld.value = 'Entwurf B';
  anlegen({ id: 'a' });
  assert.equal(await erzeugt, 'a');
  await versand;
  assert.deepEqual(aufrufe, ['/api/app/agent/neu', '/api/app/agent/a/senden']);
  assert.equal(aus('agentGespraech()'), 'b');
  assert.equal(feld.value, 'Entwurf B');
});

test('Beim Wiederholen gilt nur das Ersatzgespräch, auch wenn B geöffnet wurde', async () => {
  const aufrufe = [];
  let antwort, begonnen;
  const wartet = new Promise((ok) => { begonnen = ok; });
  const { aus, feld } = pruefstand((pfad) => {
    aufrufe.push(pfad);
    if (pfad.endsWith('/a/senden')) { begonnen(); return new Promise((ok) => { antwort = ok; }); }
    if (pfad.endsWith('/neu')) return { id: 'ersatz' };
    return { ok: true };
  });
  aus("agentOeffnen('a'); verlauf = { querySelector: () => null }");
  feld.value = 'Text';
  const versand = aus('abschicken()');
  await wartet;
  assert.equal(await aus("ersetzen('a')"), true);
  aus("agentOeffnen('b')");
  antwort({ fehler: 'Gespräch unbekannt' });
  await versand;
  assert.deepEqual(aufrufe, ['/api/app/agent/a/senden', '/api/app/agent/neu', '/api/app/agent/ersatz/senden']);
  assert.equal(aus('agentGespraech()'), 'b');
});
