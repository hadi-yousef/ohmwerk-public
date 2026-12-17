// Wie Texte für den Agenten und die Oberfläche den Menschen nennen, der die Engine bedient. engine.json → "nutzer": ein Name (etwa für eine Engine,
// die nur eine Person nutzt); ohne Eintrag neutral: für den Agenten „der Nutzer“, in der Oberfläche „du“. Eine Grammatik für Server und Seite:
// werkzeuge/nutzer.mjs liest den Namen aus engine.json, die Seite bekommt ihn über /api/engine (engine.js setzt ihn auf <html data-nutzer>).
// Texte schreiben die Anrede immer als Vorlage mit ${N.…}, nie zusammengesetzt mit +: So prüft der Baukasten, dass mit einem Namen dieselben Texte
// entstehen wie vor dem Schalter.
//   N.Wer / N.wer   Nominativ am Satzanfang / im Satz          „Anna“ · „Der Nutzer“ / „der Nutzer“
//   N.wem, N.wen    Dativ, Akkusativ                           „Anna“ · „dem Nutzer“, „den Nutzer“
//   N.von           „von Anna“ · „vom Nutzer“
//   N.kurz          Kurzname im Verlauf                        „Anna“ · „Nutzer“
//   N.gen(sache, artikel)    „Annas Freigabe“ · „die Freigabe des Nutzers“ (Artikel im Fall des Satzes)
//   N.nach                    nachgestellter Genitiv          „Annas“ · „des Nutzers“ (eine Antwort Annas)
//   N.vonGen(sache)           „von Annas Regeln“ · „der Regeln des Nutzers“ (im Stil …)
//   N.du(mitName, ohne)      Oberfläche: mitName mit {} für den Namen und {s} für seinen Genitiv, ohne in der Du-Form („legt {} an“ · „legst du an“)
export function nutzerName(n) { return typeof n === 'string' ? n.replace(/\s+/g, ' ').trim().slice(0, 40) : ''; }
export function anrede(name) {
  const n = nutzerName(name);
  if (!n) return { name: '', Wer: 'Der Nutzer', wer: 'der Nutzer', wem: 'dem Nutzer', wen: 'den Nutzer', von: 'vom Nutzer', kurz: 'Nutzer', nach: 'des Nutzers',
    gen: (sache, artikel) => `${artikel} ${sache} des Nutzers`, vonGen: (sache) => `der ${sache} des Nutzers`, du: (mit, ohne) => ohne };
  const s = /[sßxz]$/i.test(n) ? `${n}’` : `${n}s`;   // Genitiv eines Namens: „Annas“, „Max’“
  return { name: n, Wer: n, wer: n, wem: n, wen: n, von: `von ${n}`, kurz: n, nach: s,
    gen: (sache) => `${s} ${sache}`, vonGen: (sache) => `von ${s} ${sache}`, du: (mit) => mit.replaceAll('{s}', s).replaceAll('{}', n) };
}
// In der Seite: Anrede nach <html data-nutzer> (engine.js setzt es aus /api/engine); jedes Lesen gilt für den Augenblick
export const N = new Proxy({}, { get: (_, k) => anrede(globalThis.document?.documentElement?.dataset?.nutzer ?? '')[k] });
