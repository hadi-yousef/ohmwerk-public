// Prüfskript für Ohmwerk-SPICE-Netzlisten und Aufgabenlisten.
// Spezifikation: docs/PRUEFSKRIPT.md. Rechnet mit dem Rust-Rechenwerk (kernSimulieren) und Katalogwerten (bauteile/katalog.json).
//   node werkzeuge/pruefskript.mjs <netzliste.cir | aufgaben.jsonl | -> [--ziel '<json>'] [--streng] [--jsonl]
//   node werkzeuge/pruefskript.mjs <antworten.jsonl> --aufgaben <aufgaben.jsonl> [--streng]
//   node werkzeuge/pruefskript.mjs --netzliste '<text>' [--ziel '<json>'] [--streng]
import { lstatSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { kernSimulieren } from './kern.mjs';
import { aufbauVollstaendig, katalogLesen } from './ohmwerk.mjs';

const WURZEL = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// Die 44 Bauteile der Teileliste (ERLAUBTE_TYPEN).
export const ERLAUBTE_TYPEN = Object.freeze([
  // Dioden (8)
  'diode-1n4007',
  'diode-1n4148',
  'diode-1n5399',
  'diode-1n5408',
  'diode-1n5819',
  'diode-1n5822',
  'diode-fr107',
  'diode-fr207',
  // LEDs (6)
  'led-5mm-rot',
  'led-5mm-gruen',
  'led-5mm-gelb',
  'led-5mm-blau',
  'led-5mm-weiss',
  'led-0402-vorverdrahtet',
  // NPN-Transistoren (12)
  'npn-2n2222',
  'npn-2n3904',
  'npn-2n5551',
  'npn-2sc945',
  'npn-2sc1317',
  'npn-2sc1359',
  'npn-2sc1815',
  'npn-bc546b',
  'npn-s8050',
  'npn-s9013',
  'npn-s9014',
  'npn-s9018',
  // PNP-Transistoren (7)
  'pnp-2n3906',
  'pnp-2n5401',
  'pnp-2sa1015',
  'pnp-bc640',
  'pnp-s8550',
  'pnp-s9012',
  'pnp-s9015',
  // MOSFET (1)
  'nmos-ao3400',
  // ICs (10)
  'ne555',
  'lm358',
  'lm324-dip14',
  'lm386-dip8',
  'lm393-dip8',
  'ne5532-dip8',
  'ua741cp-dip8',
  'cd4011ub',
  'cd4018b',
  'sn7410',
]);

export const ERLAUBTE_TYPEN_SET = new Set(ERLAUBTE_TYPEN);

// Eindeutige Datenblatt-Kurznamen für die 44 erlaubten Teile (nur ohne --streng aktiv).
export const TYP_ALIASE = new Map([
  // Dioden
  ['1n4007', 'diode-1n4007'],
  ['1n4148', 'diode-1n4148'],
  ['1n5399', 'diode-1n5399'],
  ['1n5408', 'diode-1n5408'],
  ['1n5819', 'diode-1n5819'],
  ['1n5822', 'diode-1n5822'],
  ['fr107', 'diode-fr107'],
  ['fr207', 'diode-fr207'],
  // NPN
  ['2n2222', 'npn-2n2222'],
  ['2n2222a', 'npn-2n2222'],
  ['pn2222', 'npn-2n2222'],
  ['pn2222a', 'npn-2n2222'],
  ['2n3904', 'npn-2n3904'],
  ['2n5551', 'npn-2n5551'],
  ['2sc945', 'npn-2sc945'],
  ['c945', 'npn-2sc945'],
  ['2sc1317', 'npn-2sc1317'],
  ['c1317', 'npn-2sc1317'],
  ['2sc1359', 'npn-2sc1359'],
  ['c1359', 'npn-2sc1359'],
  ['2sc1815', 'npn-2sc1815'],
  ['c1815', 'npn-2sc1815'],
  ['bc546b', 'npn-bc546b'],
  ['s8050', 'npn-s8050'],
  ['ss8050', 'npn-s8050'],
  ['s9013', 'npn-s9013'],
  ['ss9013', 'npn-s9013'],
  ['s9014', 'npn-s9014'],
  ['ss9014', 'npn-s9014'],
  ['s9018', 'npn-s9018'],
  ['ss9018', 'npn-s9018'],
  // PNP
  ['2n3906', 'pnp-2n3906'],
  ['2n5401', 'pnp-2n5401'],
  ['2sa1015', 'pnp-2sa1015'],
  ['a1015', 'pnp-2sa1015'],
  ['bc640', 'pnp-bc640'],
  ['s8550', 'pnp-s8550'],
  ['ss8550', 'pnp-s8550'],
  ['s9012', 'pnp-s9012'],
  ['ss9012', 'pnp-s9012'],
  ['s9015', 'pnp-s9015'],
  ['ss9015', 'pnp-s9015'],
  // MOSFET
  ['ao3400', 'nmos-ao3400'],
  ['ao3400a', 'nmos-ao3400'],
  ['a09t', 'nmos-ao3400'],
  // ICs
  ['lm555', 'ne555'],
  ['lm324', 'lm324-dip14'],
  ['lm386', 'lm386-dip8'],
  ['lm393', 'lm393-dip8'],
  ['ne5532', 'ne5532-dip8'],
  ['ua741', 'ua741cp-dip8'],
  ['ua741cp', 'ua741cp-dip8'],
  ['cd4011', 'cd4011ub'],
  ['cd4011ube', 'cd4011ub'],
  ['cd4018', 'cd4018b'],
  ['cd4018be', 'cd4018b'],
  ['sn7410n', 'sn7410'],
  ['sn7410ne', 'sn7410'],
]);

// Ausdrückliche Liste der IC-Eingänge je Katalogtyp, die nicht offen (NC / unbeschaltet) bleiben dürfen.
// Bewusst erlaubt bleiben: CONT (Pin 5) am NE555, OFF1/OFF2 (Pins 1, 5) und NC (Pin 8) am µA741,
// sowie GAIN1/BYPASS/GAIN8 (Pins 1, 7, 8) am LM386.
export const IC_PFLICHT_EINGAENGE = Object.freeze({
  ne555: Object.freeze([
    Object.freeze({ pin: '2', name: 'TRIG' }),
    Object.freeze({ pin: '4', name: 'RESET' }),
    Object.freeze({ pin: '6', name: 'THRES' }),
  ]),
  lm358: Object.freeze([
    Object.freeze({ pin: '2', name: 'IN1-' }),
    Object.freeze({ pin: '3', name: 'IN1+' }),
    Object.freeze({ pin: '5', name: 'IN2+' }),
    Object.freeze({ pin: '6', name: 'IN2-' }),
  ]),
  'lm324-dip14': Object.freeze([
    Object.freeze({ pin: '2', name: '1IN-' }),
    Object.freeze({ pin: '3', name: '1IN+' }),
    Object.freeze({ pin: '5', name: '2IN+' }),
    Object.freeze({ pin: '6', name: '2IN-' }),
    Object.freeze({ pin: '9', name: '3IN-' }),
    Object.freeze({ pin: '10', name: '3IN+' }),
    Object.freeze({ pin: '12', name: '4IN+' }),
    Object.freeze({ pin: '13', name: '4IN-' }),
  ]),
  'lm386-dip8': Object.freeze([
    Object.freeze({ pin: '2', name: 'IN-' }),
    Object.freeze({ pin: '3', name: 'IN+' }),
  ]),
  'lm393-dip8': Object.freeze([
    Object.freeze({ pin: '2', name: '1IN-' }),
    Object.freeze({ pin: '3', name: '1IN+' }),
    Object.freeze({ pin: '5', name: '2IN+' }),
    Object.freeze({ pin: '6', name: '2IN-' }),
  ]),
  'ne5532-dip8': Object.freeze([
    Object.freeze({ pin: '2', name: '1IN-' }),
    Object.freeze({ pin: '3', name: '1IN+' }),
    Object.freeze({ pin: '5', name: '2IN+' }),
    Object.freeze({ pin: '6', name: '2IN-' }),
  ]),
  'ua741cp-dip8': Object.freeze([
    Object.freeze({ pin: '2', name: 'IN-' }),
    Object.freeze({ pin: '3', name: 'IN+' }),
  ]),
  cd4011ub: Object.freeze([
    Object.freeze({ pin: '1', name: 'A' }),
    Object.freeze({ pin: '2', name: 'B' }),
    Object.freeze({ pin: '5', name: 'C' }),
    Object.freeze({ pin: '6', name: 'D' }),
    Object.freeze({ pin: '8', name: 'E' }),
    Object.freeze({ pin: '9', name: 'F' }),
    Object.freeze({ pin: '12', name: 'G' }),
    Object.freeze({ pin: '13', name: 'H' }),
  ]),
  cd4018b: Object.freeze([
    Object.freeze({ pin: '1', name: 'DATA' }),
    Object.freeze({ pin: '2', name: 'JAM1' }),
    Object.freeze({ pin: '3', name: 'JAM2' }),
    Object.freeze({ pin: '7', name: 'JAM3' }),
    Object.freeze({ pin: '9', name: 'JAM4' }),
    Object.freeze({ pin: '10', name: 'PE' }),
    Object.freeze({ pin: '12', name: 'JAM5' }),
    Object.freeze({ pin: '14', name: 'CLK' }),
    Object.freeze({ pin: '15', name: 'RST' }),
  ]),
  sn7410: Object.freeze([
    Object.freeze({ pin: '1', name: '1A' }),
    Object.freeze({ pin: '2', name: '1B' }),
    Object.freeze({ pin: '3', name: '2A' }),
    Object.freeze({ pin: '4', name: '2B' }),
    Object.freeze({ pin: '5', name: '2C' }),
    Object.freeze({ pin: '9', name: '3A' }),
    Object.freeze({ pin: '10', name: '3B' }),
    Object.freeze({ pin: '11', name: '3C' }),
    Object.freeze({ pin: '13', name: '1C' }),
  ]),
});

const MODELL_ZU_PRAEFIX = {
  D: new Set(['diode', 'led', 'zenerdiode']),
  Q: new Set(['npn', 'pnp']),
  M: new Set(['nmos', 'pmos']),
  X: new Set(['ic']),
};

const SI_EXP = {
  f: -15,
  p: -12,
  P: -12,
  n: -9,
  N: -9,
  u: -6,
  U: -6,
  µ: -6,
  m: -3,
  k: 3,
  K: 3,
  M: 6,
  G: 9,
  g: 9,
  T: 12,
};

const EINHEIT_RE = /^(?:ohm|Ω|hz|v|a|f|h|s|w|%)$/i;
const PRAEFIX_EINHEIT_RE = /^([fpPnNuUµmkKMGgT])(?:ohm|Ω|hz|v|a|f|h|s|w)?$/i;
const MEG_RE = /^meg(?:ohm|Ω|hz|v|a|f|h|s|w)?$/i;
const ID_RE = /^[A-Za-z][A-Za-z0-9_-]{0,60}$/;
const KNOTEN_RE = /^[A-Za-z0-9_$-]{1,64}$/;
const NC_RE = /^nc(?:[_-][A-Za-z0-9_-]*)?$/i;

const runde = (x, stellen = 6) => {
  if (typeof x !== 'number' || !Number.isFinite(x)) return x;
  const f = 10 ** stellen;
  return Math.round(x * f) / f;
};

function mitZehnerpotenz(mantisseStr, expShift) {
  const m = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))(?:[eE]([+-]?\d+))?$/.exec(mantisseStr);
  if (!m) return null;
  const eAlt = m[2] ? parseInt(m[2], 10) : 0;
  const v = Number(`${m[1]}e${eAlt + expShift}`);
  return Number.isFinite(v) ? v : null;
}

// Parst eine SPICE/SI-Zahl mit optionalem SI-Vorsatz und optionaler Einheit (docs/PRUEFSKRIPT.md Abschnitt 2).
export function wertParsen(roh) {
  if (typeof roh === 'number') return Number.isFinite(roh) ? roh : null;
  if (typeof roh !== 'string') return null;
  const s = roh.trim().replace('−', '-');
  if (!s) return null;
  const m = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)(.*)$/.exec(s);
  if (!m) return null;
  const zahl = Number(m[1]);
  if (!Number.isFinite(zahl)) return null;
  const rest = m[2].trim();
  if (!rest) return zahl;
  if (MEG_RE.test(rest)) return mitZehnerpotenz(m[1], 6);
  // Reines Einheitszeichen ohne Vorsatz (aber lowercase 'f' allein ist Femto, 'm' allein ist Milli, 'M' allein ist Mega)
  if (rest !== 'f' && rest !== 'm' && rest !== 'M' && EINHEIT_RE.test(rest)) {
    return rest === '%' ? mitZehnerpotenz(m[1], -2) : zahl;
  }
  const pm = PRAEFIX_EINHEIT_RE.exec(rest);
  if (pm) {
    const p = pm[1];
    if (Object.hasOwn(SI_EXP, p)) return mitZehnerpotenz(m[1], SI_EXP[p]);
  }
  return null;
}

function knotenNorm(name) {
  const k = String(name).trim().toLowerCase();
  if (k === 'gnd') return '0';
  return k;
}

function istNcKnoten(name) {
  return NC_RE.test(String(name).trim());
}

// Zerlegt eine Zeile in Tokens; Klammer-Ausdrücke wie PULSE(0 5 0 1n) bleiben zusammenhängend erkennbar.
function zeileTokenisieren(zeile) {
  // Inline-Kommentar ab ';' entfernen
  const ohneKomm = zeile.replace(/;.*$/, '').trim();
  if (!ohneKomm) return [];
  const tokens = [];
  let i = 0;
  while (i < ohneKomm.length) {
    while (i < ohneKomm.length && /[\s,]/.test(ohneKomm[i])) i++;
    if (i >= ohneKomm.length) break;
    let start = i;
    let tiefe = 0;
    while (i < ohneKomm.length) {
      const ch = ohneKomm[i];
      if (ch === '(') tiefe++;
      else if (ch === ')') {
        tiefe = Math.max(0, tiefe - 1);
        if (tiefe === 0) {
          i++;
          break;
        }
      } else if (tiefe === 0 && /[\s,]/.test(ch)) {
        break;
      }
      i++;
    }
    const tok = ohneKomm.slice(start, i).trim();
    if (tok) tokens.push(tok);
  }
  return tokens;
}

// Parst optionale key=wert-Paare am Zeilenende.
function parameterParsen(tokens, erlaubt, zeileNr, fehler) {
  const out = {};
  for (const tok of tokens) {
    const eq = tok.indexOf('=');
    if (eq <= 0) {
      fehler.push({ zeile: zeileNr, grund: `Unerwarteter Zusatz „${tok}“ (erwartet Parameter „name=wert“).` });
      continue;
    }
    const rohKey = tok.slice(0, eq).trim();
    const valStr = tok.slice(eq + 1).trim();
    const normKey = erlaubt.get(rohKey.toLowerCase());
    if (!normKey) {
      fehler.push({ zeile: zeileNr, grund: `Unbekannter Parameter „${rohKey}“ (erlaubt: ${[...new Set(erlaubt.values())].join(', ')}).` });
      continue;
    }
    const v = wertParsen(valStr);
    if (v === null) {
      fehler.push({ zeile: zeileNr, grund: `Ungültiger Zahlenwert für ${rohKey}=„${valStr}“.` });
      continue;
    }
    out[normKey] = v;
  }
  return out;
}

// Parst Quellen-Spezifikation bei V/I: [DC val | val] [AC mag [phase]] [PULSE(...) | SIN(...) | PWL(...)] [key=val...]
function quelleParsen(tokens, zeileNr, fehler, modell) {
  const erlaubt = modell === 'spannungsquelle'
    ? new Map([['r_i', 'R_i'], ['ri', 'R_i'], ['rser', 'R_i'], ['i_max', 'I_max']])
    : new Map([['u_max', 'U_max']]);
  let dc = null;
  let ac = null;
  let tranSignal = null;
  const params = {};

  const klammerWerte = (fnName, idx) => {
    const t = tokens[idx];
    const open = t.indexOf('(');
    let inner = [];
    let nextIdx = idx + 1;
    if (open >= 0) {
      const close = t.lastIndexOf(')');
      if (close <= open) {
        fehler.push({ zeile: zeileNr, grund: `${fnName}: schließende Klammer „)“ fehlt.` });
        return { werte: null, nextIdx };
      }
      const inhalt = t.slice(open + 1, close).trim();
      inner = inhalt ? inhalt.split(/[\s,]+/).filter(Boolean) : [];
    } else {
      // Ohne Klammern: direkt folgende Zahlen aufsammeln (oder nächstes Token ist "(...)")
      if (nextIdx < tokens.length && tokens[nextIdx].startsWith('(')) {
        const gt = tokens[nextIdx];
        if (!gt.endsWith(')')) {
          fehler.push({ zeile: zeileNr, grund: `${fnName}: schließende Klammer „)“ fehlt.` });
          return { werte: null, nextIdx: nextIdx + 1 };
        }
        const inhalt = gt.slice(1, -1).trim();
        inner = inhalt ? inhalt.split(/[\s,]+/).filter(Boolean) : [];
        nextIdx++;
      } else {
        while (nextIdx < tokens.length && wertParsen(tokens[nextIdx]) !== null) {
          inner.push(tokens[nextIdx]);
          nextIdx++;
        }
      }
    }
    const zahlen = [];
    for (const s of inner) {
      const v = wertParsen(s);
      if (v === null) {
        fehler.push({ zeile: zeileNr, grund: `${fnName}: „${s}“ ist keine gültige Zahl.` });
        return { werte: null, nextIdx };
      }
      zahlen.push(v);
    }
    return { werte: zahlen, nextIdx };
  };

  let i = 0;
  while (i < tokens.length) {
    const tok = tokens[i];
    const upper = tok.toUpperCase();
    if (tok.includes('=')) {
      const p = parameterParsen([tok], erlaubt, zeileNr, fehler);
      Object.assign(params, p);
      i++;
      continue;
    }
    if (upper === 'DC') {
      if (i + 1 >= tokens.length) {
        fehler.push({ zeile: zeileNr, grund: 'DC-Wert fehlt.' });
        break;
      }
      const v = wertParsen(tokens[i + 1]);
      if (v === null) {
        fehler.push({ zeile: zeileNr, grund: `Ungültiger DC-Wert „${tokens[i + 1]}“.` });
      } else {
        dc = v;
      }
      i += 2;
      continue;
    }
    if (upper === 'AC') {
      let betrag = 1;
      let phase_grad = 0;
      i++;
      if (i < tokens.length && wertParsen(tokens[i]) !== null) {
        betrag = wertParsen(tokens[i]);
        i++;
        if (i < tokens.length && wertParsen(tokens[i]) !== null) {
          phase_grad = wertParsen(tokens[i]);
          i++;
        }
      }
      ac = { art: 'ac', betrag, phase_grad };
      continue;
    }
    if (upper === 'PULSE' || upper.startsWith('PULSE(')) {
      const { werte, nextIdx } = klammerWerte('PULSE', i);
      i = nextIdx;
      if (werte) {
        if (werte.length < 2 || werte.length > 7) {
          fehler.push({ zeile: zeileNr, grund: `PULSE erwartet 2 bis 7 Parameter (u1 u2 [td [tr [tf [pw [per]]]]]), erhalten ${werte.length}.` });
        } else {
          const [u1, u2, td = 0, tr = 0, tf = 0, pw, per] = werte;
          if (pw === undefined) {
            fehler.push({ zeile: zeileNr, grund: 'PULSE benötigt mindestens u1, u2, td, tr, tf und pw (Pulsbreite).' });
          } else if (td < 0 || tr < 0 || tf < 0 || pw < 0 || (per !== undefined && per <= 0)) {
            fehler.push({ zeile: zeileNr, grund: 'PULSE: Zeiten dürfen nicht negativ sein, Periode muss > 0 sein.' });
          } else if (per !== undefined && tr + pw + tf > per * (1 + 1e-12)) {
            fehler.push({ zeile: zeileNr, grund: 'PULSE: Periode per muss mindestens tr + pw + tf sein.' });
          } else {
            tranSignal = { art: 'puls', u1, u2, td, tr, tf, pw, ...(per !== undefined ? { per } : {}) };
          }
        }
      }
      continue;
    }
    if (upper === 'SIN' || upper.startsWith('SIN(')) {
      const { werte, nextIdx } = klammerWerte('SIN', i);
      i = nextIdx;
      if (werte) {
        if (werte.length < 3 || werte.length > 6) {
          fehler.push({ zeile: zeileNr, grund: `SIN erwartet 3 bis 6 Parameter (u0 ua f [td [theta [phase]]]), erhalten ${werte.length}.` });
        } else {
          const [u0, ua, f, td = 0, theta = 0, phase_grad = 0] = werte;
          if (f < 0 || td < 0) {
            fehler.push({ zeile: zeileNr, grund: 'SIN: Frequenz f und Verzögerung td dürfen nicht negativ sein.' });
          } else {
            tranSignal = { art: 'sinus', u0, ua, f, td, theta, phase_grad };
          }
        }
      }
      continue;
    }
    if (upper === 'PWL' || upper.startsWith('PWL(')) {
      const { werte, nextIdx } = klammerWerte('PWL', i);
      i = nextIdx;
      if (werte) {
        if (werte.length < 2 || werte.length % 2 !== 0) {
          fehler.push({ zeile: zeileNr, grund: `PWL benötigt paarweise Zeit-Wert-Angaben (t1 w1 …), erhalten ${werte.length} Zahlen.` });
        } else {
          const punkte = [];
          let letztesT = -Infinity;
          let zeitOk = true;
          for (let k = 0; k < werte.length; k += 2) {
            if (werte[k] < letztesT) {
              fehler.push({ zeile: zeileNr, grund: 'PWL: Zeitpunkte müssen aufsteigend sortiert sein.' });
              zeitOk = false;
              break;
            }
            letztesT = werte[k];
            punkte.push([werte[k], werte[k + 1]]);
          }
          if (zeitOk) tranSignal = { art: 'stueckweise', punkte };
        }
      }
      continue;
    }
    // Einzelner Zahlenwert als Gleichwert
    const v = wertParsen(tok);
    if (v !== null && dc === null) {
      dc = v;
      i++;
      continue;
    }
    fehler.push({ zeile: zeileNr, grund: `Unbekannte Quellenangabe „${tok}“.` });
    i++;
  }

  if (dc === null && ac === null && tranSignal === null) {
    fehler.push({ zeile: zeileNr, grund: 'Quelle benötigt einen Wert (Gleichwert, AC, PULSE, SIN oder PWL).' });
  }
  return { dc, ac, tranSignal, params };
}

// Löst einen Modellnamen gegen die 44 erlaubten Katalogtypen (und ggf. eindeutige Aliase) auf.
function modellAufloesen(rohName, praefix, katalogMap, streng) {
  const norm = String(rohName).trim().toLowerCase();
  let katalogtyp = null;
  let alias = false;
  if (ERLAUBTE_TYPEN_SET.has(norm)) {
    katalogtyp = norm;
  } else if (!streng && TYP_ALIASE.has(norm)) {
    katalogtyp = TYP_ALIASE.get(norm);
    alias = true;
  }
  if (!katalogtyp) {
    return { ok: false, fremd: true, angegeben: rohName, grund: `„${rohName}“ gehört nicht zu den 44 Bauteilen der Teileliste (ERLAUBTE_TYPEN).` };
  }
  const eintrag = katalogMap.get(katalogtyp);
  if (!eintrag) {
    return { ok: false, fremd: true, angegeben: rohName, grund: `Katalogtyp „${katalogtyp}“ fehlt in bauteile/katalog.json.` };
  }
  const erlaubteModelle = MODELL_ZU_PRAEFIX[praefix];
  if (!erlaubteModelle?.has(eintrag.modell)) {
    return {
      ok: false,
      fremd: false,
      modellFehler: true,
      angegeben: rohName,
      katalogtyp,
      grund: `Elementtyp „${praefix}“ passt nicht zum Katalogmodell „${eintrag.modell}“ von „${katalogtyp}“.`,
    };
  }
  return { ok: true, angegeben: rohName, katalogtyp, alias, eintrag };
}

// Parst eine Netzliste im Ohmwerk-SPICE-Dialekt und prüft Syntax und Katalogtreue (44 Teile).
export function netzlisteParsen(text, { streng = false, katalog = katalogLesen() } = {}) {
  const syntaxFehler = [];
  const fremdeTeile = [];
  const katalogZuordnung = [];
  const bauteile = [];
  const analysen = [];
  const knotenSet = new Set();
  const ids = new Map(); // lowercase -> original id
  const katalogMap = new Map(katalog.bauteile.map((e) => [e.typ, e]));

  if (typeof text !== 'string' || !text.trim()) {
    syntaxFehler.push({ zeile: 1, grund: 'Netzliste ist leer.' });
    return {
      ok: false,
      syntax: { gueltig: false, fehler: syntaxFehler },
      katalog: { gueltig: false, erlaubt_anzahl: ERLAUBTE_TYPEN.length, zuordnung: [], fremde_teile: [] },
      bauteile: [],
      analysen: [],
      knoten: [],
      bezug_vorhanden: false,
      hinweise: [],
    };
  }

  // Zeilen mit Fortsetzungen (+) zusammenführen, dabei Original-Zeilennummer behalten
  const rohZeilen = text.replace(/\r\n?/g, '\n').split('\n');
  const logischeZeilen = [];
  for (let i = 0; i < rohZeilen.length; i++) {
    const zNr = i + 1;
    const z = rohZeilen[i];
    const trimmed = z.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('*') || trimmed.startsWith(';')) continue;
    if (trimmed.startsWith('+')) {
      if (!logischeZeilen.length) {
        syntaxFehler.push({ zeile: zNr, grund: 'Fortsetzungszeile „+“ ohne vorherige Zeile.' });
        continue;
      }
      logischeZeilen[logischeZeilen.length - 1].text += ' ' + trimmed.slice(1).trim();
      continue;
    }
    logischeZeilen.push({ zeile: zNr, text: trimmed });
  }

  const hinweise = [];
  let beendet = false;

  for (const { zeile: zNr, text: zeile } of logischeZeilen) {
    if (beendet) break;
    const tokens = zeileTokenisieren(zeile);
    if (!tokens.length) continue;
    const erst = tokens[0];
    const erstLower = erst.toLowerCase();

    // Steuerzeilen (beginnen mit '.')
    if (erst.startsWith('.')) {
      if (erstLower === '.end') {
        beendet = true;
        continue;
      }
      if (erstLower === '.title') continue;
      if (erstLower === '.op') {
        if (tokens.length > 1) {
          syntaxFehler.push({ zeile: zNr, grund: `.op erwartet keine Parameter, erhalten: ${tokens.slice(1).join(' ')}.` });
        } else {
          analysen.push({ art: 'op', zeile: zNr });
        }
        continue;
      }
      if (erstLower === '.dc') {
        if (tokens.length !== 5) {
          syntaxFehler.push({ zeile: zNr, grund: `.dc erwartet „.dc <quelle> <von> <bis> <schritt>“, erhalten ${tokens.length - 1} Argumente.` });
          continue;
        }
        const [, quelle, vonS, bisS, schrittS] = tokens;
        const von = wertParsen(vonS), bis = wertParsen(bisS), schritt = wertParsen(schrittS);
        if (von === null || bis === null || schritt === null) {
          syntaxFehler.push({ zeile: zNr, grund: `.dc: ungültige Zahlenwerte (${vonS}, ${bisS}, ${schrittS}).` });
          continue;
        }
        if (schritt === 0 || (bis - von) * schritt < 0) {
          syntaxFehler.push({ zeile: zNr, grund: '.dc: Schrittweite muss ungleich 0 sein und in Richtung von → bis zeigen.' });
          continue;
        }
        analysen.push({ art: 'dc', quelle, von, bis, schritt, zeile: zNr });
        continue;
      }
      if (erstLower === '.tran') {
        const rest = tokens.slice(1);
        let uic = false;
        let verfahren = null;
        const pos = [];
        for (const t of rest) {
          if (t.toLowerCase() === 'uic') {
            uic = true;
          } else if (t.includes('=')) {
            const [k, v] = t.split('=');
            if (k.toLowerCase() === 'verfahren' && ['trapez', 'gear2', 'euler'].includes(v.toLowerCase())) {
              verfahren = v.toLowerCase();
            } else {
              syntaxFehler.push({ zeile: zNr, grund: `.tran: unbekannte Option „${t}“.` });
            }
          } else {
            pos.push(t);
          }
        }
        if (pos.length < 2 || pos.length > 4) {
          syntaxFehler.push({ zeile: zNr, grund: '.tran erwartet „.tran <t_schritt> <t_stop> [t_start [t_max]] [uic]“.' });
          continue;
        }
        const zahlen = pos.map(wertParsen);
        if (zahlen.some((v) => v === null)) {
          syntaxFehler.push({ zeile: zNr, grund: `.tran: ungültiger Zeitwert in „${pos.join(' ')}“.` });
          continue;
        }
        const [t_schritt, t_stop, t_start = 0, t_max = null] = zahlen;
        if (!(t_schritt > 0 && t_stop > 0) || t_start < 0 || (t_max !== null && !(t_max > 0))) {
          syntaxFehler.push({ zeile: zNr, grund: '.tran: t_schritt und t_stop müssen > 0 sein.' });
          continue;
        }
        analysen.push({
          art: 'tran',
          t_schritt,
          t_stop,
          ...(t_start > 0 ? { t_start } : {}),
          ...(t_max !== null ? { t_max } : {}),
          start: uic ? 'anfangswerte' : 'arbeitspunkt',
          ...(verfahren ? { verfahren } : {}),
          zeile: zNr,
        });
        continue;
      }
      if (erstLower === '.ac') {
        const rest = tokens.slice(1);
        let quelle = null;
        const pos = [];
        for (const t of rest) {
          if (t.toLowerCase().startsWith('quelle=')) {
            quelle = t.slice('quelle='.length).trim();
          } else {
            pos.push(t);
          }
        }
        if (pos.length !== 4) {
          syntaxFehler.push({ zeile: zNr, grund: '.ac erwartet „.ac <dec|lin|oct> <punkte> <f_start> <f_stop>“.' });
          continue;
        }
        const art = pos[0].toLowerCase();
        const punkte = wertParsen(pos[1]);
        const f_start = wertParsen(pos[2]);
        const f_stop = wertParsen(pos[3]);
        if (!['dec', 'lin', 'oct'].includes(art)) {
          syntaxFehler.push({ zeile: zNr, grund: `.ac: unbekannter Verlauf „${pos[0]}“ (erlaubt: dec, lin, oct).` });
          continue;
        }
        if (punkte === null || !Number.isInteger(punkte) || punkte < 1 || f_start === null || f_stop === null) {
          syntaxFehler.push({ zeile: zNr, grund: '.ac: punkte muss eine ganze Zahl ≥ 1 sein, f_start und f_stop gültige Frequenzen.' });
          continue;
        }
        if (f_stop < f_start || (art !== 'lin' && f_start <= 0) || (art === 'lin' && f_start < 0)) {
          syntaxFehler.push({ zeile: zNr, grund: '.ac: f_stop muss ≥ f_start sein (bei dec/oct f_start > 0).' });
          continue;
        }
        if (art === 'lin') {
          analysen.push({ art: 'ac', verlauf: 'linear', punkte, f_start, f_stop, ...(quelle ? { quelle } : {}), zeile: zNr });
        } else {
          const punkte_je_dekade = art === 'oct' ? Math.max(1, Math.round(punkte / Math.log10(2))) : punkte;
          analysen.push({ art: 'ac', verlauf: 'dekadisch', punkte_je_dekade, f_start, f_stop, ...(quelle ? { quelle } : {}), zeile: zNr });
        }
        continue;
      }
      syntaxFehler.push({
        zeile: zNr,
        grund: `Nicht unterstützte Steuerzeile „${erst}“ (erlaubt: .op, .dc, .tran, .ac, .title, .end; eigene .model/.subckt sind im Ohmwerk-Dialekt nicht zulässig).`,
      });
      continue;
    }

    // Bauteilzeile
    const praefix = erst[0].toUpperCase();
    if (!['R', 'C', 'L', 'V', 'I', 'D', 'Q', 'M', 'X'].includes(praefix)) {
      syntaxFehler.push({ zeile: zNr, grund: `Unbekanntes Element „${erst}“ (erlaubt: R, C, L, V, I, D, Q, M, X).` });
      continue;
    }
    if (!ID_RE.test(erst)) {
      syntaxFehler.push({ zeile: zNr, grund: `Ungültige Bauteilkennung „${erst}“.` });
      continue;
    }
    if (ids.has(erstLower)) {
      syntaxFehler.push({ zeile: zNr, grund: `Doppelte Bauteilkennung „${erst}“ (bereits als „${ids.get(erstLower)}“ definiert).` });
      continue;
    }
    ids.set(erstLower, erst);

    const pruefeKnoten = (k, label) => {
      if (!KNOTEN_RE.test(k)) {
        syntaxFehler.push({ zeile: zNr, grund: `${erst} (${label}): ungültiger Knotenname „${k}“.` });
        return null;
      }
      const norm = knotenNorm(k);
      if (!istNcKnoten(k)) knotenSet.add(norm);
      return istNcKnoten(k) ? null : norm;
    };

    if (praefix === 'R' || praefix === 'C' || praefix === 'L') {
      if (tokens.length < 4) {
        syntaxFehler.push({ zeile: zNr, grund: `${erst}: erwartet „${praefix}<id> <n1> <n2> <wert> [Parameter]“.` });
        continue;
      }
      const n1 = pruefeKnoten(tokens[1], 'Pin 1');
      const n2 = pruefeKnoten(tokens[2], 'Pin 2');
      const val = wertParsen(tokens[3]);
      if (val === null) {
        syntaxFehler.push({ zeile: zNr, grund: `${erst}: „${tokens[3]}“ ist kein gültiger Wert.` });
        continue;
      }
      if (praefix === 'R' && !(val > 0)) {
        syntaxFehler.push({ zeile: zNr, grund: `${erst}: Widerstandswert muss > 0 sein.` });
        continue;
      }
      if ((praefix === 'C' || praefix === 'L') && !(val > 0)) {
        syntaxFehler.push({ zeile: zNr, grund: `${erst}: ${praefix === 'C' ? 'Kapazität' : 'Induktivität'} muss > 0 sein.` });
        continue;
      }
      const erlaubtParam = praefix === 'R'
        ? new Map([['p_max', 'P_max'], ['pmax', 'P_max'], ['toleranz', 'toleranz']])
        : praefix === 'C'
          ? new Map([['ic', 'U_0'], ['u_0', 'U_0'], ['esr', 'ESR'], ['r_leck', 'R_leck'], ['u_max', 'U_max']])
          : new Map([['ic', 'I_0'], ['i_0', 'I_0'], ['r_dc', 'R_DC'], ['rdc', 'R_DC'], ['i_max', 'I_max']]);
      const params = parameterParsen(tokens.slice(4), erlaubtParam, zNr, syntaxFehler);
      const modell = praefix === 'R' ? 'widerstand' : praefix === 'C' ? 'kondensator' : 'spule';
      const hauptKey = praefix;
      bauteile.push({
        id: erst,
        praefix,
        modell,
        typ: null,
        zeile: zNr,
        pins: { 1: n1, 2: n2 },
        werte: { [hauptKey]: val, ...params },
      });
      continue;
    }

    if (praefix === 'V' || praefix === 'I') {
      if (tokens.length < 4) {
        syntaxFehler.push({ zeile: zNr, grund: `${erst}: erwartet „${praefix}<id> <n+> <n-> <Quelle>“.` });
        continue;
      }
      const np = pruefeKnoten(tokens[1], 'Pin +');
      const nm = pruefeKnoten(tokens[2], 'Pin −');
      const modell = praefix === 'V' ? 'spannungsquelle' : 'stromquelle';
      const q = quelleParsen(tokens.slice(3), zNr, syntaxFehler, modell);
      // SPICE-Stromquelle I1 n+ n- val treibt Strom intern von n+ nach n-, also aus n- in die Schaltung (= Ohmwerk-Pin "+").
      const pins = praefix === 'V' ? { '+': np, '-': nm } : { '+': nm, '-': np };
      bauteile.push({
        id: erst,
        praefix,
        modell,
        typ: null,
        zeile: zNr,
        pins,
        werte: { ...q.params },
        quelle: { dc: q.dc, ac: q.ac, tranSignal: q.tranSignal },
      });
      continue;
    }

    if (praefix === 'D') {
      if (tokens.length < 4) {
        syntaxFehler.push({ zeile: zNr, grund: `${erst}: erwartet „D<id> <Anode> <Kathode> <katalogtyp> [U_F=<V>]“.` });
        continue;
      }
      const nA = pruefeKnoten(tokens[1], 'A');
      const nK = pruefeKnoten(tokens[2], 'K');
      const res = modellAufloesen(tokens[3], 'D', katalogMap, streng);
      if (!res.ok) {
        if (res.fremd) fremdeTeile.push({ bauteil: erst, name: tokens[3], zeile: zNr, grund: res.grund });
        else syntaxFehler.push({ zeile: zNr, grund: `${erst}: ${res.grund}` });
        continue;
      }
      const erlaubtParam = new Map([['u_f', 'U_F'], ['uf', 'U_F'], ['i_max', 'I_max']]);
      const params = parameterParsen(tokens.slice(4), erlaubtParam, zNr, syntaxFehler);
      // U_F-Überschreibung nur zulassen, wenn U_F im Katalog offen ist (z. B. led-0402-vorverdrahtet)
      if (params.U_F !== undefined && res.eintrag.werte?.U_F?.wert !== null && res.eintrag.werte?.U_F?.wert !== undefined) {
        syntaxFehler.push({
          zeile: zNr,
          grund: `${erst}: U_F ist für „${res.katalogtyp}“ bereits im Katalog belegt und darf nicht überschrieben werden.`,
        });
        continue;
      }
      katalogZuordnung.push({ bauteil: erst, angegeben: tokens[3], katalogtyp: res.katalogtyp, alias: res.alias });
      bauteile.push({
        id: erst,
        praefix: 'D',
        modell: res.eintrag.modell,
        typ: res.katalogtyp,
        zeile: zNr,
        pins: { A: nA, K: nK },
        werte: params,
      });
      continue;
    }

    if (praefix === 'Q') {
      if (tokens.length !== 5) {
        syntaxFehler.push({ zeile: zNr, grund: `${erst}: erwartet „Q<id> <C> <B> <E> <katalogtyp>“ (SPICE-Pinfolge C B E).` });
        continue;
      }
      const nC = pruefeKnoten(tokens[1], 'C');
      const nB = pruefeKnoten(tokens[2], 'B');
      const nE = pruefeKnoten(tokens[3], 'E');
      const res = modellAufloesen(tokens[4], 'Q', katalogMap, streng);
      if (!res.ok) {
        if (res.fremd) fremdeTeile.push({ bauteil: erst, name: tokens[4], zeile: zNr, grund: res.grund });
        else syntaxFehler.push({ zeile: zNr, grund: `${erst}: ${res.grund}` });
        continue;
      }
      katalogZuordnung.push({ bauteil: erst, angegeben: tokens[4], katalogtyp: res.katalogtyp, alias: res.alias });
      bauteile.push({
        id: erst,
        praefix: 'Q',
        modell: res.eintrag.modell,
        typ: res.katalogtyp,
        zeile: zNr,
        pins: { C: nC, B: nB, E: nE },
        werte: {},
      });
      continue;
    }

    if (praefix === 'M') {
      if (tokens.length !== 5 && tokens.length !== 6) {
        syntaxFehler.push({ zeile: zNr, grund: `${erst}: erwartet „M<id> <D> <G> <S> [<B>] <katalogtyp>“.` });
        continue;
      }
      const nD = pruefeKnoten(tokens[1], 'D');
      const nG = pruefeKnoten(tokens[2], 'G');
      const nS = pruefeKnoten(tokens[3], 'S');
      const hatBulk = tokens.length === 6;
      const nB = hatBulk ? pruefeKnoten(tokens[4], 'B') : nS;
      const modellTok = hatBulk ? tokens[5] : tokens[4];
      if (hatBulk && nB !== nS) {
        hinweise.push(`${erst}: Bulk-Anschluss (${tokens[4]}) weicht von Source (${tokens[3]}) ab; 3-Pin-MOSFET in Ohmwerk verbindet Bulk intern mit Source.`);
      }
      const res = modellAufloesen(modellTok, 'M', katalogMap, streng);
      if (!res.ok) {
        if (res.fremd) fremdeTeile.push({ bauteil: erst, name: modellTok, zeile: zNr, grund: res.grund });
        else syntaxFehler.push({ zeile: zNr, grund: `${erst}: ${res.grund}` });
        continue;
      }
      katalogZuordnung.push({ bauteil: erst, angegeben: modellTok, katalogtyp: res.katalogtyp, alias: res.alias });
      bauteile.push({
        id: erst,
        praefix: 'M',
        modell: res.eintrag.modell,
        typ: res.katalogtyp,
        zeile: zNr,
        pins: { D: nD, G: nG, S: nS },
        werte: {},
      });
      continue;
    }

    if (praefix === 'X') {
      if (tokens.length < 3) {
        syntaxFehler.push({ zeile: zNr, grund: `${erst}: erwartet „X<id> <pin1> … <pinN> <katalogtyp>“.` });
        continue;
      }
      const modellTok = tokens[tokens.length - 1];
      const knotenTokens = tokens.slice(1, -1);
      const res = modellAufloesen(modellTok, 'X', katalogMap, streng);
      if (!res.ok) {
        if (res.fremd) fremdeTeile.push({ bauteil: erst, name: modellTok, zeile: zNr, grund: res.grund });
        else syntaxFehler.push({ zeile: zNr, grund: `${erst}: ${res.grund}` });
        continue;
      }
      const erwartetPins = res.eintrag.pins ?? [];
      if (knotenTokens.length !== erwartetPins.length) {
        syntaxFehler.push({
          zeile: zNr,
          grund: `${erst} (${res.katalogtyp}): erwartet ${erwartetPins.length} Pins in Gehäusefolge (${erwartetPins.map((p) => p.name).join(', ')}), erhalten ${knotenTokens.length}.`,
        });
        continue;
      }
      const pins = {};
      for (let pi = 0; pi < erwartetPins.length; pi++) {
        const pinName = erwartetPins[pi].name;
        const kt = knotenTokens[pi];
        if (istNcKnoten(kt)) {
          pins[pinName] = null;
        } else {
          pins[pinName] = pruefeKnoten(kt, `Pin ${pinName}`);
        }
      }
      katalogZuordnung.push({ bauteil: erst, angegeben: modellTok, katalogtyp: res.katalogtyp, alias: res.alias });
      bauteile.push({
        id: erst,
        praefix: 'X',
        modell: res.eintrag.modell,
        typ: res.katalogtyp,
        zeile: zNr,
        pins,
        werte: {},
      });
    }
  }

  if (!bauteile.length) {
    syntaxFehler.push({ zeile: 1, grund: 'Netzliste enthält keine Bauteile.' });
  }
  if (!analysen.length) {
    syntaxFehler.push({ zeile: rohZeilen.length, grund: 'Keine Analysezeile gefunden (.op, .dc, .tran oder .ac fehlt).' });
  }

  // .dc-Quelle und .ac-Quelle gegen geparste Quellen auflösen
  const quellen = bauteile.filter((b) => b.praefix === 'V' || b.praefix === 'I');
  const quelleFinden = (name) => quellen.find((q) => q.id.toLowerCase() === String(name).toLowerCase()) ?? null;

  for (const an of analysen) {
    if (an.art === 'dc') {
      const q = quelleFinden(an.quelle);
      if (!q) {
        syntaxFehler.push({ zeile: an.zeile, grund: `.dc: Quelle „${an.quelle}“ ist nicht in der Netzliste vorhanden.` });
      } else {
        an.quelle = q.id;
      }
    } else if (an.art === 'ac') {
      if (an.quelle) {
        const q = quelleFinden(an.quelle);
        if (!q) syntaxFehler.push({ zeile: an.zeile, grund: `.ac: Quelle „${an.quelle}“ ist nicht vorhanden.` });
        else an.quelle = q.id;
      } else {
        const acQuellen = quellen.filter((q) => q.quelle?.ac);
        if (acQuellen.length === 1) {
          an.quelle = acQuellen[0].id;
        } else if (acQuellen.length === 0) {
          syntaxFehler.push({ zeile: an.zeile, grund: '.ac: keine Quelle mit AC-Erregung (z. B. „AC 1“) in der Netzliste gefunden.' });
        } else {
          syntaxFehler.push({
            zeile: an.zeile,
            grund: `.ac: mehrere Quellen tragen AC-Erregung (${acQuellen.map((q) => q.id).join(', ')}); genau eine AC-Quelle verwenden oder „quelle=<id>“ angeben.`,
          });
        }
      }
    }
  }

  const syntaxGueltig = syntaxFehler.length === 0;
  const katalogGueltig = fremdeTeile.length === 0;
  return {
    ok: syntaxGueltig && katalogGueltig,
    syntax: { gueltig: syntaxGueltig, fehler: syntaxFehler },
    katalog: {
      gueltig: katalogGueltig,
      erlaubt_anzahl: ERLAUBTE_TYPEN.length,
      zuordnung: katalogZuordnung,
      fremde_teile: fremdeTeile,
    },
    bauteile,
    analysen,
    knoten: [...knotenSet].sort(),
    bezug_vorhanden: knotenSet.has('0'),
    hinweise,
  };
}

// Übersetzt das geparste Netzlisten-Objekt in einen freien Ohmwerk-Aufbau (ohne Steckbrett).
export function zuAufbau(geparst, { katalog = katalogLesen(), analyseArt = 'op' } = {}) {
  const knotenZuAnker = new Map();
  const bauteilPins = new Map();
  const ohmBauteile = [];

  for (const b of geparst.bauteile) {
    const pinsOut = {};
    const pinMap = {};
    for (const [pinName, knoten] of Object.entries(b.pins)) {
      if (knoten === null || knoten === undefined) continue;
      const punkt = `${b.id}.${pinName}`;
      pinMap[pinName] = knoten;
      if (!knotenZuAnker.has(knoten)) {
        knotenZuAnker.set(knoten, punkt);
      } else {
        pinsOut[pinName] = knotenZuAnker.get(knoten);
      }
    }
    bauteilPins.set(b.id, pinMap);

    const werteOut = {};
    for (const [k, v] of Object.entries(b.werte ?? {})) {
      werteOut[k] = { wert: v, quelle: 'einstellung' };
    }

    let signal;
    if (b.quelle) {
      const { dc, ac, tranSignal } = b.quelle;
      if (analyseArt === 'ac' && ac) {
        signal = { ...ac };
        const basisU = dc ?? (tranSignal?.art === 'puls' ? tranSignal.u1 : tranSignal?.art === 'sinus' ? tranSignal.u0 : tranSignal?.art === 'stueckweise' ? tranSignal.punkte[0]?.[1] : 0) ?? 0;
        werteOut[b.praefix === 'V' ? 'U' : 'I'] = { wert: basisU, quelle: 'einstellung' };
      } else if (tranSignal && (analyseArt === 'tran' || analyseArt === 'op' || analyseArt === 'dc')) {
        signal = structuredClone(tranSignal);
        const basisU = dc ?? (tranSignal.art === 'puls' ? tranSignal.u1 : tranSignal.art === 'sinus' ? tranSignal.u0 : tranSignal.art === 'stueckweise' ? tranSignal.punkte[0]?.[1] : 0) ?? 0;
        werteOut[b.praefix === 'V' ? 'U' : 'I'] = { wert: basisU, quelle: 'einstellung' };
      } else {
        werteOut[b.praefix === 'V' ? 'U' : 'I'] = { wert: dc ?? 0, quelle: 'einstellung' };
      }
    }

    const eintrag = {
      id: b.id,
      ...(b.typ ? { typ: b.typ } : {}),
      modell: b.modell,
      pins: pinsOut,
      werte: werteOut,
      ...(signal ? { signal } : {}),
    };
    ohmBauteile.push(eintrag);
  }

  const rohAufbau = {
    ohmwerk: 1,
    ...(knotenZuAnker.has('0') ? { bezug: knotenZuAnker.get('0') } : {}),
    traeger: [],
    bauteile: ohmBauteile,
    leitungen: [],
    messungen: [],
  };
  const aufbau = aufbauVollstaendig(rohAufbau, katalog);
  return { aufbau, knotenZuAnker, bauteilPins, bauteileAnzahl: ohmBauteile.length };
}

// ── Mess- und Auswertefunktionen für zielMessen ────────────────────────────────────────────────────────────────────────────────

function findeNetzId(knotenName, erg, knotenZuAnker) {
  const norm = knotenNorm(knotenName);
  const anker = knotenZuAnker.get(norm);
  if (!anker) return { fehler: `Knoten „${knotenName}“ existiert nicht in der Netzliste.` };
  const liste = Array.isArray(erg.netze) ? erg.netze : (erg.netzliste ?? []);
  const netz = liste.find((n) => Array.isArray(n.punkte) && n.punkte.includes(anker));
  if (!netz) return { fehler: `Knoten „${knotenName}“ (Anker ${anker}) hat kein Netz im Simulationsergebnis.` };
  return { id: netz.id, netz };
}

function findeBauteil(bauteilName, erg) {
  const lower = String(bauteilName).toLowerCase();
  return (erg.bauteile ?? []).find((b) => b.id.toLowerCase() === lower) ?? null;
}

function interpoliereBei(xReihe, yReihe, xZiel) {
  if (!xReihe?.length || xReihe.length !== yReihe?.length) return null;
  if (xZiel <= xReihe[0]) return yReihe[0];
  if (xZiel >= xReihe[xReihe.length - 1]) return yReihe[yReihe.length - 1];
  for (let i = 0; i < xReihe.length - 1; i++) {
    const x0 = xReihe[i], x1 = xReihe[i + 1];
    if ((xZiel >= x0 && xZiel <= x1) || (xZiel <= x0 && xZiel >= x1)) {
      const dx = x1 - x0;
      if (dx === 0) return yReihe[i];
      return yReihe[i] + ((xZiel - x0) / dx) * (yReihe[i + 1] - yReihe[i]);
    }
  }
  return null;
}

function interpoliereLogX(fReihe, yReihe, fZiel) {
  if (!fReihe?.length || fReihe.length !== yReihe?.length || !(fZiel > 0)) return null;
  if (fZiel <= fReihe[0]) return yReihe[0];
  if (fZiel >= fReihe[fReihe.length - 1]) return yReihe[yReihe.length - 1];
  const lx = Math.log10(fZiel);
  for (let i = 0; i < fReihe.length - 1; i++) {
    if (fZiel >= fReihe[i] && fZiel <= fReihe[i + 1]) {
      const l0 = Math.log10(fReihe[i]), l1 = Math.log10(fReihe[i + 1]);
      const a = l1 === l0 ? 0 : (lx - l0) / (l1 - l0);
      return yReihe[i] + a * (yReihe[i + 1] - yReihe[i]);
    }
  }
  return null;
}

function acDifferenzReihe(r1, r2) {
  const n = r1.betrag.length;
  const betrag = new Array(n);
  const phase_grad = new Array(n);
  for (let i = 0; i < n; i++) {
    const p1 = (r1.phase_grad[i] * Math.PI) / 180;
    const p2 = (r2.phase_grad[i] * Math.PI) / 180;
    const re = r1.betrag[i] * Math.cos(p1) - r2.betrag[i] * Math.cos(p2);
    const im = r1.betrag[i] * Math.sin(p1) - r2.betrag[i] * Math.sin(p2);
    betrag[i] = Math.hypot(re, im);
    phase_grad[i] = (Math.atan2(im, re) * 180) / Math.PI;
  }
  return { betrag, phase_grad };
}

function knotenReihe(knotenName, bezugName, erg, knotenZuAnker) {
  const r1 = findeNetzId(knotenName, erg, knotenZuAnker);
  if (r1.fehler) return { fehler: r1.fehler };
  const r2 = bezugName ? findeNetzId(bezugName, erg, knotenZuAnker) : null;
  if (r2?.fehler) return { fehler: r2.fehler };

  if (Array.isArray(erg.netze)) {
    // op
    if (!r1.netz.bestimmt || typeof r1.netz.spannung !== 'number') {
      return { fehler: `Potential von „${knotenName}“ ist im Arbeitspunkt unbestimmt.` };
    }
    if (r2 && (!r2.netz.bestimmt || typeof r2.netz.spannung !== 'number')) {
      return { fehler: `Potential von „${bezugName}“ ist im Arbeitspunkt unbestimmt.` };
    }
    return { wert: r1.netz.spannung - (r2 ? r2.netz.spannung : 0) };
  }
  if (erg.frequenz) {
    // ac
    const s1 = erg.netze[r1.id];
    if (!s1) return { fehler: `Keine AC-Reihe für Netz ${r1.id}.` };
    if (!r2) return { ac: s1 };
    const s2 = erg.netze[r2.id];
    if (!s2) return { fehler: `Keine AC-Reihe für Netz ${r2.id}.` };
    return { ac: acDifferenzReihe(s1, s2) };
  }
  // tran oder dc
  const s1 = erg.netze[r1.id];
  if (!Array.isArray(s1)) return { fehler: `Keine Verlaufsreihe für Netz ${r1.id}.` };
  if (!r2) return { reihe: s1 };
  const s2 = erg.netze[r2.id];
  if (!Array.isArray(s2)) return { fehler: `Keine Verlaufsreihe für Netz ${r2.id}.` };
  return { reihe: s1.map((v, i) => v - s2[i]) };
}

function reiheAuswerten(zeit, werte, { auswertung = 'ende', ab_t = 0, t = null } = {}) {
  if (!werte?.length) return { fehler: 'Leere Messreihe.' };
  let startIdx = 0;
  if (ab_t > 0 && zeit?.length === werte.length) {
    const idx = zeit.findIndex((x) => x >= ab_t - 1e-15);
    startIdx = idx >= 0 ? idx : 0;
  }
  const ausschnitt = werte.slice(startIdx);
  const tAusschnitt = zeit?.slice(startIdx);
  if (!ausschnitt.length) return { fehler: 'Messfenster ab_t enthält keine Punkte.' };

  if (auswertung === 'ende') return { wert: ausschnitt[ausschnitt.length - 1] };
  if (auswertung === 'anfang') return { wert: ausschnitt[0] };
  if (auswertung === 'max') return { wert: Math.max(...ausschnitt) };
  if (auswertung === 'min') return { wert: Math.min(...ausschnitt) };
  if (auswertung === 'spitze_spitze' || auswertung === 'pp') {
    return { wert: Math.max(...ausschnitt) - Math.min(...ausschnitt) };
  }
  if (auswertung === 'bei_t' || auswertung === 'bei_wert') {
    if (typeof t !== 'number' || !Number.isFinite(t)) return { fehler: `auswertung „${auswertung}“ erfordert numerisches Feld t bzw. wert.` };
    const v = interpoliereBei(zeit, werte, t);
    return v === null ? { fehler: `Kein Wert bei ${t} interpolierbar.` } : { wert: v };
  }
  if (auswertung === 'mittel' || auswertung === 'rms') {
    if (tAusschnitt && tAusschnitt.length >= 2 && tAusschnitt[tAusschnitt.length - 1] > tAusschnitt[0]) {
      let sum = 0;
      const dtGes = tAusschnitt[tAusschnitt.length - 1] - tAusschnitt[0];
      for (let i = 0; i < ausschnitt.length - 1; i++) {
        const dt = tAusschnitt[i + 1] - tAusschnitt[i];
        const y0 = auswertung === 'rms' ? ausschnitt[i] ** 2 : ausschnitt[i];
        const y1 = auswertung === 'rms' ? ausschnitt[i + 1] ** 2 : ausschnitt[i + 1];
        sum += 0.5 * (y0 + y1) * dt;
      }
      const m = sum / dtGes;
      return { wert: auswertung === 'rms' ? Math.sqrt(Math.max(0, m)) : m };
    }
    const sum = ausschnitt.reduce((a, y) => a + (auswertung === 'rms' ? y * y : y), 0) / ausschnitt.length;
    return { wert: auswertung === 'rms' ? Math.sqrt(Math.max(0, sum)) : sum };
  }
  return { fehler: `Unbekannte Auswertung „${auswertung}“.` };
}

function flankenMessen(zeit, werte, { ab_t = null, schwelle = null } = {}) {
  const startT = ab_t ?? 0;
  let i0 = zeit.findIndex((t) => t >= startT - 1e-15);
  if (i0 < 0) i0 = 0;
  const teil = werte.slice(i0);
  if (teil.length < 4) return { fehler: 'Zu wenige Zeitpunkte für Periodenmessung.' };
  const vMin = Math.min(...teil);
  const vMax = Math.max(...teil);
  const amp = vMax - vMin;
  if (!(amp > 1e-3)) return { fehler: `Kein periodisches Signal erkannt (Spitze-Spitze ${amp.toExponential(2)}).` };

  const mid = schwelle ?? 0.5 * (vMin + vMax);
  const hyst = 0.1 * amp;
  const hiSchwelle = mid + hyst;
  const loSchwelle = mid - hyst;

  let zustand = werte[i0] >= mid ? 1 : 0;
  const steigend = [];
  const fallend = [];

  for (let i = i0 + 1; i < zeit.length; i++) {
    const yPrev = werte[i - 1], yCurr = werte[i];
    if (zustand === 0 && yCurr >= hiSchwelle) {
      // Exakten Durchgang durch mid rückwärts suchen
      let j = i;
      while (j > i0 && werte[j - 1] > mid) j--;
      const y0 = werte[Math.max(i0, j - 1)], y1 = werte[j];
      const t0 = zeit[Math.max(i0, j - 1)], t1 = zeit[j];
      const tc = y1 !== y0 ? t0 + ((mid - y0) / (y1 - y0)) * (t1 - t0) : t1;
      steigend.push(tc);
      zustand = 1;
    } else if (zustand === 1 && yCurr <= loSchwelle) {
      let j = i;
      while (j > i0 && werte[j - 1] < mid) j--;
      const y0 = werte[Math.max(i0, j - 1)], y1 = werte[j];
      const t0 = zeit[Math.max(i0, j - 1)], t1 = zeit[j];
      const tc = y1 !== y0 ? t0 + ((mid - y0) / (y1 - y0)) * (t1 - t0) : t1;
      fallend.push(tc);
      zustand = 0;
    }
  }
  return { steigend, fallend, vMin, vMax, amp, mid };
}

function grenzfrequenzMessen(freq, betrag, filterart = 'auto') {
  if (!freq?.length || freq.length < 2) return { fehler: 'Zu wenige AC-Frequenzpunkte.' };
  let art = filterart;
  if (art === 'auto') {
    if (betrag[0] >= betrag[betrag.length - 1] * 1.4) art = 'tiefpass';
    else if (betrag[betrag.length - 1] >= betrag[0] * 1.4) art = 'hochpass';
    else art = 'tiefpass';
  }
  const interpLog = (i0, i1, zielDb) => {
    const db0 = 20 * Math.log10(Math.max(betrag[i0], 1e-30));
    const db1 = 20 * Math.log10(Math.max(betrag[i1], 1e-30));
    const lf0 = Math.log10(freq[i0]);
    const lf1 = Math.log10(freq[i1]);
    const a = db1 === db0 ? 0 : (zielDb - db0) / (db1 - db0);
    return 10 ** (lf0 + a * (lf1 - lf0));
  };

  if (art === 'tiefpass') {
    const mRef = betrag[0];
    const m3 = mRef / Math.SQRT2;
    const db3 = 20 * Math.log10(Math.max(m3, 1e-30));
    for (let i = 0; i < betrag.length - 1; i++) {
      if (betrag[i] >= m3 && betrag[i + 1] <= m3) {
        return { wert: interpLog(i, i + 1, db3), details: { filterart: art, referenz_betrag: mRef } };
      }
    }
    return { fehler: `Kein −3-dB-Durchgang für Tiefpass im Bereich ${freq[0]}–${freq[freq.length - 1]} Hz gefunden.` };
  }
  if (art === 'hochpass') {
    const mRef = betrag[betrag.length - 1];
    const m3 = mRef / Math.SQRT2;
    const db3 = 20 * Math.log10(Math.max(m3, 1e-30));
    for (let i = 0; i < betrag.length - 1; i++) {
      if (betrag[i] <= m3 && betrag[i + 1] >= m3) {
        return { wert: interpLog(i, i + 1, db3), details: { filterart: art, referenz_betrag: mRef } };
      }
    }
    return { fehler: `Kein −3-dB-Durchgang für Hochpass im Bereich ${freq[0]}–${freq[freq.length - 1]} Hz gefunden.` };
  }
  if (art === 'bandpass_unten' || art === 'bandpass_oben') {
    let iMax = 0;
    for (let i = 1; i < betrag.length; i++) if (betrag[i] > betrag[iMax]) iMax = i;
    const m3 = betrag[iMax] / Math.SQRT2;
    const db3 = 20 * Math.log10(Math.max(m3, 1e-30));
    if (art === 'bandpass_unten') {
      for (let i = iMax; i > 0; i--) {
        if (betrag[i] >= m3 && betrag[i - 1] <= m3) {
          return { wert: interpLog(i - 1, i, db3), details: { filterart: art, f_peak: freq[iMax], referenz_betrag: betrag[iMax] } };
        }
      }
      return { fehler: 'Keine untere −3-dB-Grenzfrequenz gefunden.' };
    }
    for (let i = iMax; i < betrag.length - 1; i++) {
      if (betrag[i] >= m3 && betrag[i + 1] <= m3) {
        return { wert: interpLog(i, i + 1, db3), details: { filterart: art, f_peak: freq[iMax], referenz_betrag: betrag[iMax] } };
      }
    }
    return { fehler: 'Keine obere −3-dB-Grenzfrequenz gefunden.' };
  }
  return { fehler: `Unbekannte filterart „${filterart}“.` };
}

function resonanzMessen(freq, betrag, art = 'maximum') {
  if (!freq?.length || freq.length < 3) return { fehler: 'Zu wenige AC-Frequenzpunkte für Resonanzmessung.' };
  let idx = 0;
  for (let i = 1; i < betrag.length; i++) {
    if (art === 'minimum' ? betrag[i] < betrag[idx] : betrag[i] > betrag[idx]) idx = i;
  }
  let fPeak = freq[idx];
  if (idx > 0 && idx < freq.length - 1) {
    // Quadratische Interpolation in log10(f)
    const x0 = Math.log10(freq[idx - 1]), x1 = Math.log10(freq[idx]), x2 = Math.log10(freq[idx + 1]);
    const y0 = betrag[idx - 1], y1 = betrag[idx], y2 = betrag[idx + 1];
    const denom = (x0 - x1) * (x0 - x2) * (x1 - x2);
    if (Math.abs(denom) > 1e-30) {
      const a = (x2 * (y1 - y0) + x1 * (y0 - y2) + x0 * (y2 - y1)) / denom;
      const b = (x2 * x2 * (y0 - y1) + x1 * x1 * (y2 - y0) + x0 * x0 * (y1 - y2)) / denom;
      if (Math.abs(a) > 1e-30) {
        const xv = -b / (2 * a);
        if (xv >= x0 && xv <= x2) fPeak = 10 ** xv;
      }
    }
  }
  return { wert: fPeak, idx, peakWert: betrag[idx] };
}

// Misst ein Ziel gegen die vorhandenen Simulationsergebnisse.
export function zielMessen(ziel, simErgebnisse, uebersetzt) {
  const groesse = String(ziel?.groesse ?? '').toLowerCase();
  const soll = ziel?.soll;
  const einheit = ziel?.einheit ?? '';
  const toleranzRel = ziel?.toleranz !== undefined ? Number(ziel.toleranz) : (ziel?.toleranz_abs === undefined ? 0.1 : null);
  const toleranzAbs = ziel?.toleranz_abs !== undefined ? Number(ziel.toleranz_abs) : null;

  const ort = ziel?.knoten
    ? (ziel.bezug_knoten ? `V(${ziel.knoten},${ziel.bezug_knoten})` : `V(${ziel.knoten})`)
    : (ziel?.bauteil ? (ziel.pin ? `${ziel.bauteil}.${ziel.pin}` : ziel.bauteil) : '');

  const fehl = (grund, analyseArt = ziel?.analyse ?? null) => ({
    getroffen: false,
    groesse,
    ort,
    soll,
    ist: null,
    einheit,
    abweichung: null,
    abweichung_prozent: null,
    toleranz: toleranzRel,
    ...(toleranzAbs !== null ? { toleranz_abs: toleranzAbs } : {}),
    analyse: analyseArt,
    grund,
  });

  if (!groesse) return fehl('Ziel enthält keine „groesse“.');

  // Passende Analyse auswählen
  const waehleAnalyse = () => {
    if (ziel.analyse) {
      const treffer = simErgebnisse.find((e) => e.art === ziel.analyse);
      return treffer ?? null;
    }
    const prio = {
      frequenz: ['tran'],
      tastverhaeltnis: ['tran'],
      pulsbreite: ['tran'],
      zeitkonstante: ['tran'],
      teilerverhaeltnis: ['tran'],
      grenzfrequenz: ['ac'],
      resonanzfrequenz: ['ac'],
      bandbreite: ['ac'],
      guete: ['ac'],
      phase: ['ac'],
      schaltschwelle: ['dc'],
      verstaerkung: ['ac', 'op', 'dc', 'tran'],
      spannung: ['op', 'tran', 'dc', 'ac'],
      strom: ['op', 'tran', 'dc', 'ac'],
      leistung: ['op', 'tran', 'dc'],
    }[groesse] ?? ['op', 'tran', 'dc', 'ac'];
    for (const art of prio) {
      const treffer = simErgebnisse.find((e) => e.art === art);
      if (treffer) return treffer;
    }
    return null;
  };

  const sim = waehleAnalyse();
  if (!sim) return fehl(`Keine passende Analyse für Größe „${groesse}“ in der Netzliste.`);
  if (!sim.konvergiert || !sim.roh) {
    return fehl(`Analyse „${sim.art}“ nicht konvergiert (${sim.zustand}${sim.fehler ? `: ${sim.fehler}` : ''}).`, sim.art);
  }
  const erg = sim.roh;
  const { knotenZuAnker } = uebersetzt;

  let ist = null;
  let details = undefined;

  if (groesse === 'spannung') {
    if (ziel.knoten) {
      const r = knotenReihe(ziel.knoten, ziel.bezug_knoten, erg, knotenZuAnker);
      if (r.fehler) return fehl(r.fehler, sim.art);
      if (sim.art === 'op') ist = r.wert;
      else if (sim.art === 'tran') {
        const a = reiheAuswerten(erg.zeit, r.reihe, { auswertung: ziel.auswertung ?? 'ende', ab_t: ziel.ab_t ?? 0, t: ziel.t });
        if (a.fehler) return fehl(a.fehler, sim.art);
        ist = a.wert;
      } else if (sim.art === 'dc') {
        const xWert = ziel.wert ?? ziel.bei_wert;
        const a = reiheAuswerten(erg.werte, r.reihe, { auswertung: ziel.auswertung ?? (xWert !== undefined ? 'bei_wert' : 'ende'), t: xWert });
        if (a.fehler) return fehl(a.fehler, sim.art);
        ist = a.wert;
      } else if (sim.art === 'ac') {
        ist = ziel.bei_f !== undefined ? interpoliereLogX(erg.frequenz, r.ac.betrag, ziel.bei_f) : Math.max(...r.ac.betrag);
      }
    } else if (ziel.bauteil) {
      const bt = findeBauteil(ziel.bauteil, erg);
      if (!bt) return fehl(`Bauteil „${ziel.bauteil}“ nicht gefunden.`, sim.art);
      if (sim.art === 'op') {
        if (Array.isArray(ziel.pins) && ziel.pins.length === 2) {
          const n1 = erg.netze.find((n) => n.id === bt.pins?.[ziel.pins[0]]);
          const n2 = erg.netze.find((n) => n.id === bt.pins?.[ziel.pins[1]]);
          if (!n1?.bestimmt || !n2?.bestimmt) return fehl(`Pin-Spannung an ${bt.id} unbestimmt.`, sim.art);
          ist = n1.spannung - n2.spannung;
        } else {
          const g = (bt.groessen ?? []).find((x) => ['U', 'U_CE', 'U_DS', 'U_AK', 'U_aus'].includes(x.name) && typeof x.wert === 'number');
          if (!g) return fehl(`Keine Spannungsgröße an ${bt.id}.`, sim.art);
          ist = g.wert;
        }
      } else if (sim.art === 'dc') {
        const gr = erg.groessen?.[bt.id];
        const key = ['U', 'U_CE', 'U_DS', 'U_AK', 'U_aus'].find((k) => Array.isArray(gr?.[k]));
        if (!key) return fehl(`Keine DC-Spannungsreihe für ${bt.id}.`, sim.art);
        const xWert = ziel.wert ?? ziel.bei_wert;
        const a = reiheAuswerten(erg.werte, gr[key], { auswertung: ziel.auswertung ?? (xWert !== undefined ? 'bei_wert' : 'ende'), t: xWert });
        if (a.fehler) return fehl(a.fehler, sim.art);
        ist = a.wert;
      } else {
        return fehl('Spannung an Bauteil bitte mit „knoten“ (und optional „bezug_knoten“) oder in op/dc messen.', sim.art);
      }
    } else {
      return fehl('Spannungsziel benötigt „knoten“ oder „bauteil“.', sim.art);
    }
  } else if (groesse === 'strom') {
    if (!ziel.bauteil) return fehl('Stromziel benötigt „bauteil“.', sim.art);
    const bt = findeBauteil(ziel.bauteil, erg);
    if (!bt) return fehl(`Bauteil „${ziel.bauteil}“ nicht gefunden.`, sim.art);
    if (sim.art === 'op') {
      const such = ziel.pin ? [`I_${ziel.pin}`] : ['I', 'I_C', 'I_D', 'I_aus'];
      const g = (bt.groessen ?? []).find((x) => such.includes(x.name) && typeof x.wert === 'number');
      if (!g) return fehl(`Keine Stromgröße (${such.join('/')}) an ${bt.id}.`, sim.art);
      ist = g.wert;
    } else if (sim.art === 'tran') {
      const key = ziel.pin
        ? `${bt.id}.${ziel.pin}`
        : (erg.stroeme?.[bt.id] ? bt.id : (erg.stroeme?.[`${bt.id}.C`] ? `${bt.id}.C` : (erg.stroeme?.[`${bt.id}.D`] ? `${bt.id}.D` : null)));
      if (!key || !Array.isArray(erg.stroeme?.[key])) return fehl(`Keine Stromreihe für ${bt.id}${ziel.pin ? `.${ziel.pin}` : ''} im Zeitbereich.`, sim.art);
      const a = reiheAuswerten(erg.zeit, erg.stroeme[key], { auswertung: ziel.auswertung ?? 'ende', ab_t: ziel.ab_t ?? 0, t: ziel.t });
      if (a.fehler) return fehl(a.fehler, sim.art);
      ist = a.wert;
    } else if (sim.art === 'dc') {
      const gr = erg.groessen?.[bt.id];
      const such = ziel.pin ? [`I_${ziel.pin}`] : ['I', 'I_C', 'I_D', 'I_aus'];
      const key = such.find((k) => Array.isArray(gr?.[k]));
      if (!key) return fehl(`Keine DC-Stromreihe für ${bt.id}.`, sim.art);
      const xWert = ziel.wert ?? ziel.bei_wert;
      const a = reiheAuswerten(erg.werte, gr[key], { auswertung: ziel.auswertung ?? (xWert !== undefined ? 'bei_wert' : 'ende'), t: xWert });
      if (a.fehler) return fehl(a.fehler, sim.art);
      ist = a.wert;
    } else if (sim.art === 'ac') {
      const key = ziel.pin ? `${bt.id}.${ziel.pin}` : bt.id;
      const s = erg.stroeme?.[key];
      if (!s) return fehl(`Keine AC-Stromreihe für ${key}.`, sim.art);
      ist = ziel.bei_f !== undefined ? interpoliereLogX(erg.frequenz, s.betrag, ziel.bei_f) : Math.max(...s.betrag);
    }
  } else if (groesse === 'leistung') {
    if (!ziel.bauteil) return fehl('Leistungsziel benötigt „bauteil“.', sim.art);
    const bt = findeBauteil(ziel.bauteil, erg);
    if (!bt) return fehl(`Bauteil „${ziel.bauteil}“ nicht gefunden.`, sim.art);
    if (sim.art === 'op') {
      const g = (bt.groessen ?? []).find((x) => x.name === 'P' && typeof x.wert === 'number');
      if (!g) return fehl(`Keine Leistungsgröße P an ${bt.id}.`, sim.art);
      ist = g.wert;
    } else if (sim.art === 'tran') {
      const r = erg.leistung?.[bt.id];
      if (!Array.isArray(r)) return fehl(`Keine Leistungsreihe für ${bt.id} im Zeitbereich.`, sim.art);
      const a = reiheAuswerten(erg.zeit, r, { auswertung: ziel.auswertung ?? 'mittel', ab_t: ziel.ab_t ?? 0, t: ziel.t });
      if (a.fehler) return fehl(a.fehler, sim.art);
      ist = a.wert;
    } else if (sim.art === 'dc') {
      const r = erg.groessen?.[bt.id]?.P;
      if (!Array.isArray(r)) return fehl(`Keine DC-Leistungsreihe für ${bt.id}.`, sim.art);
      const xWert = ziel.wert ?? ziel.bei_wert;
      const a = reiheAuswerten(erg.werte, r, { auswertung: ziel.auswertung ?? (xWert !== undefined ? 'bei_wert' : 'ende'), t: xWert });
      if (a.fehler) return fehl(a.fehler, sim.art);
      ist = a.wert;
    }
  } else if (groesse === 'frequenz' || groesse === 'tastverhaeltnis' || groesse === 'pulsbreite') {
    if (sim.art !== 'tran') return fehl(`Größe „${groesse}“ erfordert eine Zeitbereichsanalyse (.tran).`, sim.art);
    let reihe;
    if (ziel.knoten) {
      const r = knotenReihe(ziel.knoten, ziel.bezug_knoten, erg, knotenZuAnker);
      if (r.fehler) return fehl(r.fehler, sim.art);
      reihe = r.reihe;
    } else if (ziel.bauteil) {
      const bt = findeBauteil(ziel.bauteil, erg);
      const key = bt ? (ziel.pin ? `${bt.id}.${ziel.pin}` : bt.id) : ziel.bauteil;
      reihe = erg.stroeme?.[key];
      if (!Array.isArray(reihe)) return fehl(`Keine Stromreihe für ${key}.`, sim.art);
    } else {
      return fehl(`Größe „${groesse}“ benötigt „knoten“ oder „bauteil“.`, sim.art);
    }
    const fl = flankenMessen(erg.zeit, reihe, { ab_t: ziel.ab_t ?? null, schwelle: ziel.schwelle ?? null });
    if (fl.fehler) return fehl(fl.fehler, sim.art);

    if (groesse === 'frequenz') {
      if (fl.steigend.length < 2) {
        return fehl(`Zu wenige Perioden für Frequenzmessung (nur ${fl.steigend.length} steigende Flanke(n) erkannt).`, sim.art);
      }
      const perioden = [];
      for (let i = 1; i < fl.steigend.length; i++) perioden.push(fl.steigend[i] - fl.steigend[i - 1]);
      // Bei ≥ 3 Perioden ohne explizites ab_t erste Periode gegen Einschwingeffekt verwerfen
      const genutzt = ziel.ab_t === undefined && perioden.length >= 3 ? perioden.slice(1) : perioden;
      const tMittel = genutzt.reduce((a, b) => a + b, 0) / genutzt.length;
      ist = 1 / tMittel;
      details = { perioden_gemessen: genutzt.length, periode_s: runde(tMittel, 9), amplitude_pp: runde(fl.amp, 6) };
    } else if (groesse === 'tastverhaeltnis') {
      const paare = [];
      for (let i = 0; i < fl.steigend.length - 1; i++) {
        const tStart = fl.steigend[i];
        const tEnde = fl.steigend[i + 1];
        const tFall = fl.fallend.find((tf) => tf > tStart && tf < tEnde);
        if (tFall !== undefined && tEnde > tStart) {
          paare.push((tFall - tStart) / (tEnde - tStart));
        }
      }
      if (!paare.length) return fehl('Keine vollständige Periode für Tastverhältnis gefunden.', sim.art);
      const genutzt = ziel.ab_t === undefined && paare.length >= 3 ? paare.slice(1) : paare;
      const anteil = genutzt.reduce((a, b) => a + b, 0) / genutzt.length;
      ist = einheit === '%' ? anteil * 100 : anteil;
      details = { perioden_gemessen: genutzt.length, anteil: runde(anteil, 6) };
    } else {
      // pulsbreite: Zeit zwischen erster steigender und darauf folgender fallender Flanke
      if (!fl.steigend.length) return fehl('Keine steigende Flanke für Pulsbreitenmessung gefunden.', sim.art);
      const tSteig = fl.steigend[0];
      const tFall = fl.fallend.find((tf) => tf > tSteig);
      if (tFall === undefined) return fehl('Keine fallende Flanke nach Pulsbeginn gefunden (t_stop zu kurz?).', sim.art);
      ist = tFall - tSteig;
      details = { t_beginn_s: runde(tSteig, 9), t_ende_s: runde(tFall, 9) };
    }
  } else if (groesse === 'teilerverhaeltnis') {
    if (sim.art !== 'tran') return fehl('Teilerverhältnis erfordert eine Zeitbereichsanalyse (.tran).', sim.art);
    if (!ziel.knoten || !ziel.eingang) return fehl('Teilerverhältnis benötigt „eingang“ und „knoten“.', sim.art);
    const rIn = knotenReihe(ziel.eingang, null, erg, knotenZuAnker);
    const rOut = knotenReihe(ziel.knoten, ziel.bezug_knoten, erg, knotenZuAnker);
    if (rIn.fehler) return fehl(rIn.fehler, sim.art);
    if (rOut.fehler) return fehl(rOut.fehler, sim.art);
    const flIn = flankenMessen(erg.zeit, rIn.reihe, { ab_t: ziel.ab_t ?? null });
    const flOut = flankenMessen(erg.zeit, rOut.reihe, { ab_t: ziel.ab_t ?? null });
    if (flIn.fehler) return fehl(`Eingang: ${flIn.fehler}`, sim.art);
    if (flOut.fehler) return fehl(`Ausgang: ${flOut.fehler}`, sim.art);
    if (flIn.steigend.length < 2 || flOut.steigend.length < 2) {
      return fehl(`Zu wenige Perioden (Eingang ${flIn.steigend.length}, Ausgang ${flOut.steigend.length} Flanken).`, sim.art);
    }
    const pIn = [];
    for (let i = 1; i < flIn.steigend.length; i++) pIn.push(flIn.steigend[i] - flIn.steigend[i - 1]);
    const pOut = [];
    for (let i = 1; i < flOut.steigend.length; i++) pOut.push(flOut.steigend[i] - flOut.steigend[i - 1]);
    const tIn = pIn.reduce((a, b) => a + b, 0) / pIn.length;
    const tOut = pOut.reduce((a, b) => a + b, 0) / pOut.length;
    ist = tOut / tIn;
    details = { f_ein_hz: runde(1 / tIn, 6), f_aus_hz: runde(1 / tOut, 6) };
  } else if (groesse === 'verstaerkung') {
    if (!ziel.knoten) return fehl('Verstärkungsziel benötigt „knoten“.', sim.art);
    const rOut = knotenReihe(ziel.knoten, ziel.bezug_knoten, erg, knotenZuAnker);
    if (rOut.fehler) return fehl(rOut.fehler, sim.art);

    if (sim.art === 'op') {
      if (!ziel.eingang) return fehl('Verstärkung in .op benötigt „eingang“.', sim.art);
      const rIn = knotenReihe(ziel.eingang, null, erg, knotenZuAnker);
      if (rIn.fehler) return fehl(rIn.fehler, sim.art);
      if (Math.abs(rIn.wert) < 1e-15) return fehl('Eingangsspannung ist 0 V; Verstärkung nicht bestimmbar.', sim.art);
      ist = (rOut.wert - (ziel.offset ?? 0)) / rIn.wert;
    } else if (sim.art === 'ac') {
      const f = ziel.bei_f;
      let magOut = f !== undefined ? interpoliereLogX(erg.frequenz, rOut.ac.betrag, f) : Math.max(...rOut.ac.betrag);
      let phOut = f !== undefined ? interpoliereLogX(erg.frequenz, rOut.ac.phase_grad, f) : rOut.ac.phase_grad[rOut.ac.betrag.indexOf(magOut)];
      let magIn = 1;
      let phIn = 0;
      if (ziel.eingang) {
        const rIn = knotenReihe(ziel.eingang, null, erg, knotenZuAnker);
        if (rIn.fehler) return fehl(rIn.fehler, sim.art);
        magIn = f !== undefined ? interpoliereLogX(erg.frequenz, rIn.ac.betrag, f) : rIn.ac.betrag[rOut.ac.betrag.indexOf(magOut)];
        phIn = f !== undefined ? interpoliereLogX(erg.frequenz, rIn.ac.phase_grad, f) : rIn.ac.phase_grad[rOut.ac.betrag.indexOf(magOut)];
      }
      if (!(magIn > 0)) return fehl('AC-Eingangsamplitude ist 0.', sim.art);
      const ratio = magOut / magIn;
      if (einheit.toLowerCase() === 'db') {
        ist = 20 * Math.log10(Math.max(ratio, 1e-30));
      } else if (ziel.vorzeichen) {
        const dPh = ((((phOut - phIn) % 360) + 540) % 360) - 180;
        ist = Math.abs(dPh) > 90 ? -ratio : ratio;
      } else {
        ist = ratio;
      }
      details = { betrag: runde(ratio, 6), phase_grad: runde(phOut - phIn, 4) };
    } else if (sim.art === 'dc') {
      const xReihe = ziel.eingang
        ? (() => {
            const r = knotenReihe(ziel.eingang, null, erg, knotenZuAnker);
            return r.fehler ? null : r.reihe;
          })()
        : erg.werte;
      if (!xReihe) return fehl('Eingangsreihe für DC-Verstärkung nicht lesbar.', sim.art);
      const y = rOut.reihe;
      const dx = xReihe[xReihe.length - 1] - xReihe[0];
      if (Math.abs(dx) < 1e-15) return fehl('DC-Durchlaufspanne ist 0.', sim.art);
      ist = (y[y.length - 1] - y[0]) / dx;
    } else if (sim.art === 'tran') {
      if (!ziel.eingang) return fehl('Verstärkung im Zeitbereich benötigt „eingang“.', sim.art);
      const rIn = knotenReihe(ziel.eingang, null, erg, knotenZuAnker);
      if (rIn.fehler) return fehl(rIn.fehler, sim.art);
      const aOut = reiheAuswerten(erg.zeit, rOut.reihe, { auswertung: 'spitze_spitze', ab_t: ziel.ab_t ?? 0 });
      const aIn = reiheAuswerten(erg.zeit, rIn.reihe, { auswertung: 'spitze_spitze', ab_t: ziel.ab_t ?? 0 });
      if (aOut.fehler || aIn.fehler || !(aIn.wert > 1e-12)) return fehl('Spitze-Spitze-Verstärkung nicht bestimmbar.', sim.art);
      const ratio = aOut.wert / aIn.wert;
      ist = einheit.toLowerCase() === 'db' ? 20 * Math.log10(ratio) : ratio;
    }
  } else if (groesse === 'grenzfrequenz') {
    if (sim.art !== 'ac') return fehl('Grenzfrequenz erfordert eine AC-Analyse (.ac).', sim.art);
    if (!ziel.knoten) return fehl('Grenzfrequenz benötigt „knoten“.', sim.art);
    const r = knotenReihe(ziel.knoten, ziel.bezug_knoten, erg, knotenZuAnker);
    if (r.fehler) return fehl(r.fehler, sim.art);
    const gm = grenzfrequenzMessen(erg.frequenz, r.ac.betrag, ziel.filterart ?? 'auto');
    if (gm.fehler) return fehl(gm.fehler, sim.art);
    ist = gm.wert;
    details = gm.details;
  } else if (groesse === 'resonanzfrequenz') {
    if (sim.art !== 'ac') return fehl('Resonanzfrequenz erfordert eine AC-Analyse (.ac).', sim.art);
    let betrag;
    if (ziel.knoten) {
      const r = knotenReihe(ziel.knoten, ziel.bezug_knoten, erg, knotenZuAnker);
      if (r.fehler) return fehl(r.fehler, sim.art);
      betrag = r.ac.betrag;
    } else if (ziel.bauteil) {
      const bt = findeBauteil(ziel.bauteil, erg);
      const s = erg.stroeme?.[bt ? bt.id : ziel.bauteil];
      if (!s) return fehl(`Keine AC-Stromreihe für ${ziel.bauteil}.`, sim.art);
      betrag = s.betrag;
    } else {
      return fehl('Resonanzfrequenz benötigt „knoten“ oder „bauteil“.', sim.art);
    }
    const rm = resonanzMessen(erg.frequenz, betrag, ziel.art ?? 'maximum');
    if (rm.fehler) return fehl(rm.fehler, sim.art);
    ist = rm.wert;
    details = { peak_betrag: runde(rm.peakWert, 6) };
  } else if (groesse === 'bandbreite' || groesse === 'guete') {
    if (sim.art !== 'ac') return fehl(`Größe „${groesse}“ erfordert eine AC-Analyse (.ac).`, sim.art);
    if (!ziel.knoten) return fehl(`Größe „${groesse}“ benötigt „knoten“.`, sim.art);
    const r = knotenReihe(ziel.knoten, ziel.bezug_knoten, erg, knotenZuAnker);
    if (r.fehler) return fehl(r.fehler, sim.art);
    const fLo = grenzfrequenzMessen(erg.frequenz, r.ac.betrag, 'bandpass_unten');
    const fHi = grenzfrequenzMessen(erg.frequenz, r.ac.betrag, 'bandpass_oben');
    const f0 = resonanzMessen(erg.frequenz, r.ac.betrag, 'maximum');
    if (fLo.fehler || fHi.fehler || f0.fehler) return fehl(fLo.fehler || fHi.fehler || f0.fehler, sim.art);
    const bw = fHi.wert - fLo.wert;
    ist = groesse === 'bandbreite' ? bw : f0.wert / bw;
    details = { f_0_hz: runde(f0.wert, 4), f_unten_hz: runde(fLo.wert, 4), f_oben_hz: runde(fHi.wert, 4), bandbreite_hz: runde(bw, 4) };
  } else if (groesse === 'phase') {
    if (sim.art !== 'ac') return fehl('Phase erfordert eine AC-Analyse (.ac).', sim.art);
    if (!ziel.knoten || typeof ziel.bei_f !== 'number') return fehl('Phase benötigt „knoten“ und „bei_f“.', sim.art);
    const r = knotenReihe(ziel.knoten, ziel.bezug_knoten, erg, knotenZuAnker);
    if (r.fehler) return fehl(r.fehler, sim.art);
    ist = interpoliereLogX(erg.frequenz, r.ac.phase_grad, ziel.bei_f);
  } else if (groesse === 'schaltschwelle') {
    if (sim.art !== 'dc') return fehl('Schaltschwelle erfordert eine DC-Durchlaufanalyse (.dc).', sim.art);
    if (!ziel.knoten) return fehl('Schaltschwelle benötigt „knoten“.', sim.art);
    const r = knotenReihe(ziel.knoten, ziel.bezug_knoten, erg, knotenZuAnker);
    if (r.fehler) return fehl(r.fehler, sim.art);
    const y = r.reihe;
    const x = erg.werte;
    const yMin = Math.min(...y), yMax = Math.max(...y);
    if (!(yMax - yMin > 1e-3)) return fehl('Kein Schaltübergang im DC-Durchlauf erkannt.', sim.art);
    const s = ziel.schwelle ?? 0.5 * (yMin + yMax);
    let gefunden = null;
    for (let i = 0; i < y.length - 1; i++) {
      const d0 = y[i] - s, d1 = y[i + 1] - s;
      if (d0 === 0) { gefunden = x[i]; break; }
      if (d0 * d1 <= 0 && d1 !== d0) {
        gefunden = x[i] + ((0 - d0) / (d1 - d0)) * (x[i + 1] - x[i]);
        break;
      }
    }
    if (gefunden === null) return fehl(`Schaltschwelle bei ${s} V nicht durchquert.`, sim.art);
    ist = gefunden;
    details = { ausgang_min_v: runde(yMin, 6), ausgang_max_v: runde(yMax, 6), pegel_schwelle_v: runde(s, 6) };
  } else if (groesse === 'zeitkonstante') {
    if (sim.art !== 'tran') return fehl('Zeitkonstante erfordert eine Zeitbereichsanalyse (.tran).', sim.art);
    if (!ziel.knoten) return fehl('Zeitkonstante benötigt „knoten“.', sim.art);
    const r = knotenReihe(ziel.knoten, ziel.bezug_knoten, erg, knotenZuAnker);
    if (r.fehler) return fehl(r.fehler, sim.art);
    const t0 = ziel.ab_t ?? 0;
    const i0 = Math.max(0, erg.zeit.findIndex((t) => t >= t0 - 1e-15));
    const uStart = r.reihe[i0];
    const uEnd = ziel.endwert ?? r.reihe[r.reihe.length - 1];
    const uTau = uStart + (1 - Math.exp(-1)) * (uEnd - uStart);
    if (Math.abs(uEnd - uStart) < 1e-6) return fehl('Kein Sprungverlauf für Zeitkonstante erkannt.', sim.art);
    let tTau = null;
    for (let i = i0; i < r.reihe.length - 1; i++) {
      const d0 = r.reihe[i] - uTau, d1 = r.reihe[i + 1] - uTau;
      if (d0 === 0) { tTau = erg.zeit[i]; break; }
      if (d0 * d1 <= 0 && d1 !== d0) {
        tTau = erg.zeit[i] + ((0 - d0) / (d1 - d0)) * (erg.zeit[i + 1] - erg.zeit[i]);
        break;
      }
    }
    if (tTau === null) return fehl('63,2-%-Wert im Zeitfenster nicht erreicht.', sim.art);
    ist = tTau - erg.zeit[i0];
    details = { u_start_v: runde(uStart, 6), u_end_v: runde(uEnd, 6), u_tau_v: runde(uTau, 6) };
  } else {
    return fehl(`Unbekannte Zielgröße „${groesse}“.`, sim.art);
  }

  if (typeof ist !== 'number' || !Number.isFinite(ist)) {
    return fehl(`Istwert für „${groesse}“ konnte nicht bestimmt werden.`, sim.art);
  }
  if (ziel.betrag) ist = Math.abs(ist);

  // Bereichsziel (min/max) oder Sollwert-Vergleich
  if (typeof soll !== 'number' || !Number.isFinite(soll)) {
    if (typeof ziel.min === 'number' || typeof ziel.max === 'number') {
      const okMin = ziel.min === undefined || ist >= ziel.min;
      const okMax = ziel.max === undefined || ist <= ziel.max;
      return {
        getroffen: okMin && okMax,
        groesse,
        ort,
        soll: null,
        min: ziel.min ?? null,
        max: ziel.max ?? null,
        ist,
        einheit,
        abweichung: null,
        abweichung_prozent: null,
        analyse: sim.art,
        grund: okMin && okMax ? 'innerhalb des Bereichs' : 'außerhalb des Bereichs',
        ...(details ? { details } : {}),
      };
    }
    return fehl('Ziel benötigt numerisches „soll“ (oder min/max).', sim.art);
  }

  const abweichung = ist - soll;
  const abweichungProzent = soll !== 0 ? (abweichung / Math.abs(soll)) * 100 : null;
  let grenze;
  if (toleranzAbs !== null && toleranzRel !== null) {
    grenze = Math.max(toleranzAbs, toleranzRel * Math.abs(soll));
  } else if (toleranzAbs !== null) {
    grenze = toleranzAbs;
  } else if (soll !== 0) {
    grenze = (toleranzRel ?? 0.1) * Math.abs(soll);
  } else {
    grenze = 1e-3;
  }
  const getroffen = Math.abs(abweichung) <= grenze * (1 + 1e-12);
  return {
    getroffen,
    groesse,
    ort,
    soll,
    ist,
    einheit,
    abweichung,
    abweichung_prozent: abweichungProzent !== null ? runde(abweichungProzent, 4) : null,
    toleranz: toleranzRel,
    ...(toleranzAbs !== null ? { toleranz_abs: toleranzAbs } : {}),
    analyse: sim.art,
    grund: getroffen ? 'getroffen' : 'nicht getroffen',
    ...(details ? { details } : {}),
  };
}

// ── Mängel-Erkennung aus den Prüfungen des Kerns ───────────────────────────────────────────────────────────────────────────────

const KURZSCHLUSS_RE = /Kurzschluss|Quellen im Ring|Spannungsquellen liegen parallel/i;
const SCHWEBEND_RE = /hat keine Verbindung|Potential unbestimmt/i;
const UEBERLAST_RE = /überschreitet die Grenze|liefert zu viel Strom|löst aus|>\s*(?:P_max|I_max|I_C_max|I_D_max|I_nenn|U_max|U_R_max)\b/i;

function maengelAuswerten(geparst, simErgebnisse) {
  const kurzschluss = [];
  const schwebender_knoten = [];
  const ueberlast = [];
  const gesehen = new Set();

  const dazu = (liste, eintrag) => {
    const k = `${eintrag.analyse}|${eintrag.bauteil ?? ''}|${eintrag.text}`;
    if (!gesehen.has(k)) {
      gesehen.add(k);
      liste.push(eintrag);
    }
  };

  if (geparst.syntax.gueltig && !geparst.bezug_vorhanden) {
    dazu(schwebender_knoten, { analyse: 'netzliste', bauteil: null, text: 'Bezugsknoten 0 (GND) fehlt in der Netzliste.' });
  }

  for (const s of simErgebnisse) {
    for (const p of s.pruefungen ?? []) {
      const txt = String(p.text ?? '');
      const eintrag = { analyse: s.art, bauteil: p.bauteil ?? null, stufe: p.stufe, text: txt };
      if (p.stufe === 'fehler' && KURZSCHLUSS_RE.test(txt)) {
        dazu(kurzschluss, eintrag);
      } else if (p.stufe === 'fehler' && UEBERLAST_RE.test(txt)) {
        dazu(ueberlast, eintrag);
      } else if ((p.stufe === 'warnung' || p.stufe === 'hinweis') && SCHWEBEND_RE.test(txt)) {
        dazu(schwebender_knoten, eintrag);
      }
    }
  }
  return {
    hat_mangel: kurzschluss.length > 0 || schwebender_knoten.length > 0 || ueberlast.length > 0,
    kurzschluss,
    schwebender_knoten,
    ueberlast,
  };
}

function offeneIcEingaengeFinden(geparst) {
  const pinAnzahlJeNetz = new Map();
  for (const b of geparst.bauteile ?? []) {
    for (const k of Object.values(b.pins ?? {})) {
      if (k !== null && k !== undefined) {
        pinAnzahlJeNetz.set(k, (pinAnzahlJeNetz.get(k) ?? 0) + 1);
      }
    }
  }
  const funde = [];
  for (const b of geparst.bauteile ?? []) {
    if (b.praefix !== 'X' || !b.typ || !Object.hasOwn(IC_PFLICHT_EINGAENGE, b.typ)) continue;
    const offene = [];
    for (const { pin, name } of IC_PFLICHT_EINGAENGE[b.typ]) {
      const k = b.pins?.[pin];
      if (k === null || k === undefined || (pinAnzahlJeNetz.get(k) ?? 0) < 2) {
        offene.push({ pin, name });
      }
    }
    if (offene.length > 0) {
      funde.push({ bauteil: b.id, typ: b.typ, pins: offene });
    }
  }
  return funde;
}

function kompaktPruefen(geparst, simErgebnisse, maengel, { max_bauteile = null, referenz_bauteile = null } = {}) {
  const gruende = [];
  if (!geparst.ok) gruende.push('Syntax oder Katalog ungültig');
  const alleKonv = simErgebnisse.length > 0 && simErgebnisse.every((s) => s.konvergiert);
  if (!alleKonv) gruende.push('Nicht alle Analysen konvergiert');
  if (maengel.hat_mangel) gruende.push('Schaltungsfehler oder Überlast vorhanden');

  // Tote/kurzgeschlossene Passivteile (n1 === n2) erkennen
  for (const b of geparst.bauteile) {
    if (['R', 'C', 'L'].includes(b.praefix) && b.pins['1'] !== null && b.pins['1'] === b.pins['2']) {
      gruende.push(`${b.id} ist in sich selbst kurzgeschlossen (beide Anschlüsse auf Knoten „${b.pins['1']}“).`);
    }
  }
  // Offene IC-Eingänge melden, die nicht schweben dürfen (kein Abzug, aber kein +0,1)
  const offeneIcEingaenge = offeneIcEingaengeFinden(geparst);
  for (const f of offeneIcEingaenge) {
    const pinListe = f.pins.map((p) => `Pin ${p.pin} (${p.name})`).join(', ');
    gruende.push(
      f.pins.length === 1
        ? `Offener IC-Eingang an ${f.bauteil} (${f.typ}): ${pinListe} darf nicht offen bleiben.`
        : `Offene IC-Eingänge an ${f.bauteil} (${f.typ}): ${pinListe} dürfen nicht offen bleiben.`,
    );
  }
  // Getrennte Inseln ohne Quelle erkennen
  for (const s of simErgebnisse) {
    for (const p of s.pruefungen ?? []) {
      if (p.stufe === 'hinweis' && /eigener Stromkreis/i.test(String(p.text ?? ''))) {
        gruende.push(`Getrennte Teilkreise (${p.text})`);
      }
    }
  }
  const anzahl = geparst.bauteile.length;
  const obergrenze = max_bauteile ?? (referenz_bauteile ? Math.max(referenz_bauteile + 4, Math.ceil(referenz_bauteile * 1.5)) : 40);
  if (anzahl > obergrenze) {
    gruende.push(`Zu viele Bauteile (${anzahl} > Grenze ${obergrenze}).`);
  }
  return {
    kompakt: gruende.length === 0,
    bauteile_anzahl: anzahl,
    obergrenze,
    gruende,
    ...(offeneIcEingaenge.length ? { offene_ic_eingaenge: offeneIcEingaenge } : {}),
  };
}

// ── Simulation & Aufgabentreue (Pflichtteile, Quellen, Wirkprobe) ──────────────────────────────────────────────────────────────

function kanonischerTyp(roh) {
  const norm = String(roh ?? '').trim().toLowerCase();
  if (!norm) return null;
  if (ERLAUBTE_TYPEN_SET.has(norm)) return norm;
  if (TYP_ALIASE.has(norm)) return TYP_ALIASE.get(norm);
  return norm;
}

function dcQuellenMenge(geparst) {
  return new Set(
    (geparst?.analysen ?? [])
      .filter((a) => a.art === 'dc' && a.quelle)
      .map((a) => String(a.quelle).toLowerCase()),
  );
}

function istFesteGleichquelle(b, dcSet) {
  return Boolean(
    (b.praefix === 'V' || b.praefix === 'I')
    && b.quelle
    && !b.quelle.ac
    && !b.quelle.tranSignal
    && typeof b.quelle.dc === 'number'
    && Number.isFinite(b.quelle.dc)
    && b.quelle.dc !== 0
    && !dcSet.has(b.id.toLowerCase()),
  );
}

function bipartiteMatching(adj, rechtsAnzahl) {
  const zugeordnet = new Array(rechtsAnzahl).fill(-1);
  const versuche = (u, besucht) => {
    for (const v of adj[u]) {
      if (besucht[v]) continue;
      besucht[v] = true;
      if (zugeordnet[v] === -1 || versuche(zugeordnet[v], besucht)) {
        zugeordnet[v] = u;
        return true;
      }
    }
    return false;
  };
  for (let u = 0; u < adj.length; u++) {
    const besucht = new Array(rechtsAnzahl).fill(false);
    versuche(u, besucht);
  }
  return new Set(zugeordnet.filter((u) => u >= 0));
}

async function simuliereGeparst(geparst, { katalog, optionen } = {}) {
  const simErgebnisse = [];
  const nichtSimuliert = [];
  const nichtSimGesehen = new Set();
  let letzteUebersetzung = null;

  for (const an of geparst.analysen ?? []) {
    const ueb = zuAufbau(geparst, { katalog, analyseArt: an.art });
    letzteUebersetzung = ueb;
    const { zeile: _z, t_start: _ts, ...kernAnalyse } = an;
    try {
      const erg = await kernSimulieren(ueb.aufbau, kernAnalyse, optionen);
      for (const ns of erg.nicht_simuliert ?? []) {
        const k = `${ns.bauteil}|${ns.grund}`;
        if (!nichtSimGesehen.has(k)) {
          nichtSimGesehen.add(k);
          nichtSimuliert.push(ns);
        }
      }
      for (const bt of erg.bauteile ?? []) {
        if (bt.modellstufe === 'nicht_gerechnet') {
          const k = `${bt.id}|${bt.grund_modellstufe}`;
          if (!nichtSimGesehen.has(k)) {
            nichtSimGesehen.add(k);
            nichtSimuliert.push({
              bauteil: bt.id,
              typ: geparst.bauteile.find((x) => x.id === bt.id)?.typ ?? bt.modell,
              grund: bt.grund_modellstufe,
            });
          }
        }
      }
      simErgebnisse.push({
        art: an.art,
        analyse: kernAnalyse,
        konvergiert: erg.zustand === 'geloest',
        zustand: erg.zustand,
        kern: erg.kern,
        dauer_ms: erg.dauer_ms,
        konvergenz: erg.konvergenz,
        pruefungen: erg.pruefungen ?? [],
        roh: erg,
      });
    } catch (err) {
      simErgebnisse.push({
        art: an.art,
        analyse: kernAnalyse,
        konvergiert: false,
        zustand: 'fehler',
        fehler: err.message,
        pruefungen: [{ stufe: 'fehler', text: err.message }],
        roh: null,
      });
    }
  }
  return { simErgebnisse, nichtSimuliert, letzteUebersetzung };
}

async function aufgabentreuePruefen({
  geparst,
  pflichtteile = [],
  refGeparst = null,
  zielListe = [],
  zielAuswertung = null,
  alleKonvergiert = false,
  katalog = katalogLesen(),
  optionen = undefined,
}) {
  const gruende = [];
  const pflicht = [...new Set((pflichtteile ?? []).map(kanonischerTyp).filter(Boolean))];

  // 1. Pflichtteile: vorhanden (nach Alias-Auflösung) und mindestens zwei Pins auf Netzen mit der übrigen Schaltung verbunden
  let pflichtteileOk = true;
  for (const typ of pflicht) {
    const instanzen = (geparst.bauteile ?? []).filter((b) => b.typ === typ);
    if (!instanzen.length) {
      pflichtteileOk = false;
      gruende.push(`Pflichtteil „${typ}“ fehlt in der Netzliste.`);
      continue;
    }
    const beschaltet = instanzen.some((b) => {
      const verbundeneNetze = new Set();
      let verbundenePins = 0;
      for (const k of Object.values(b.pins ?? {})) {
        if (k === null || k === undefined) continue;
        const mitRest = geparst.bauteile.some(
          (other) => other.id !== b.id && Object.values(other.pins ?? {}).includes(k),
        );
        if (mitRest) {
          verbundenePins++;
          verbundeneNetze.add(k);
        }
      }
      return verbundenePins >= 2 && verbundeneNetze.size >= 2;
    });
    if (!beschaltet) {
      pflichtteileOk = false;
      gruende.push(`Pflichtteil „${typ}“ ist nicht beschaltet (mindestens zwei Pins auf Netzen der übrigen Schaltung erforderlich).`);
    }
  }

  // 2. Quellen wie in der Referenz: höchstens so viele V/I-Quellen, und jede reine feste DC-Quelle (!= 0, nicht von .dc durchfahren) mit gleichem Betrag (±1 %)
  let quellenOk = true;
  if (refGeparst?.syntax?.gueltig) {
    const refQuellen = refGeparst.bauteile.filter((b) => b.praefix === 'V' || b.praefix === 'I');
    const kandQuellen = (geparst.bauteile ?? []).filter((b) => b.praefix === 'V' || b.praefix === 'I');
    if (kandQuellen.length > refQuellen.length) {
      quellenOk = false;
      gruende.push(`Zu viele unabhängige Quellen (${kandQuellen.length} > erlaubt ${refQuellen.length}).`);
    }
    const refDc = dcQuellenMenge(refGeparst);
    const kandDc = dcQuellenMenge(geparst);
    const refFest = refQuellen.filter((q) => istFesteGleichquelle(q, refDc));
    const kandFest = kandQuellen.filter((q) => istFesteGleichquelle(q, kandDc));
    if (refFest.length > 0) {
      const adj = refFest.map((r) => {
        const rBetrag = Math.abs(r.quelle.dc);
        const tol = 0.01 * rBetrag * (1 + 1e-12);
        const kanten = [];
        for (let j = 0; j < kandFest.length; j++) {
          const k = kandFest[j];
          if (k.praefix === r.praefix && Math.abs(Math.abs(k.quelle.dc) - rBetrag) <= tol) {
            kanten.push(j);
          }
        }
        return kanten;
      });
      const matched = bipartiteMatching(adj, kandFest.length);
      for (let i = 0; i < refFest.length; i++) {
        if (!matched.has(i)) {
          quellenOk = false;
          const r = refFest[i];
          const art = r.praefix === 'V' ? 'Gleichspannungsquelle' : 'Gleichstromquelle';
          const einheit = r.praefix === 'V' ? 'V' : 'A';
          gruende.push(`Fehlende feste ${art} mit Betrag ${Math.abs(r.quelle.dc)} ${einheit} (±1 %).`);
        }
      }
    }
  }

  // 3. Wirkprobe: Kopie ohne alle Pflichtteile auf einmal rechnen; werden trotzdem alle Ziele getroffen, wirken die Teile nicht
  let wirkprobe = { geprueft: false, ok: null };
  if (pflicht.length > 0 && zielListe.length > 0 && geparst.ok && alleKonvergiert && zielAuswertung?.getroffen) {
    const pflichtSet = new Set(pflicht);
    const entfernt = (geparst.bauteile ?? []).filter((b) => b.typ && pflichtSet.has(b.typ));
    if (entfernt.length > 0) {
      const restBauteile = geparst.bauteile.filter((b) => !(b.typ && pflichtSet.has(b.typ)));
      const restKnoten = new Set();
      for (const b of restBauteile) {
        for (const k of Object.values(b.pins ?? {})) {
          if (k !== null && k !== undefined) restKnoten.add(k);
        }
      }
      let alleOhneGetroffen = false;
      if (restBauteile.length > 0 && restKnoten.has('0')) {
        const kopieGeparst = {
          ...geparst,
          bauteile: restBauteile,
          knoten: [...restKnoten].sort(),
          bezug_vorhanden: true,
        };
        const kopieSim = await simuliereGeparst(kopieGeparst, { katalog, optionen });
        if (kopieSim.letzteUebersetzung) {
          const kopieZiele = zielListe.map((z) => zielMessen(z, kopieSim.simErgebnisse, kopieSim.letzteUebersetzung));
          alleOhneGetroffen = kopieZiele.length > 0 && kopieZiele.every((z) => z.getroffen);
        }
      }
      wirkprobe = { geprueft: true, ok: !alleOhneGetroffen, entfernte_teile: pflicht };
      if (alleOhneGetroffen) {
        gruende.push(`Wirkprobe fehlgeschlagen: Alle Ziele werden auch ohne die Pflichtteile (${pflicht.join(', ')}) erreicht.`);
      }
    }
  }

  return {
    ok: gruende.length === 0,
    gruende,
    pflichtteile_ok: pflichtteileOk,
    quellen_ok: quellenOk,
    wirkprobe,
  };
}

// Hauptfunktion: prüft eine einzelne Netzliste und liefert das JSON-Ergebnis inkl. Bewertung.
export async function pruefeNetzliste(
  text,
  {
    ziel = null,
    ziele = null,
    max_bauteile = null,
    referenz_bauteile = null,
    streng = false,
    optionen = undefined,
    katalog = katalogLesen(),
    pflichtteile = null,
    referenz = null,
    aufgabentreue_pruefen = false,
  } = {},
) {
  const geparst = netzlisteParsen(text, { streng, katalog });
  const zielListe = Array.isArray(ziele) ? ziele : (ziel ? [ziel] : []);
  const refGeparst = typeof referenz === 'string'
    ? netzlisteParsen(referenz, { streng: false, katalog })
    : (referenz && typeof referenz === 'object' ? referenz : null);
  const effReferenzBauteile = referenz_bauteile ?? (refGeparst?.bauteile?.length || null);

  let simErgebnisse = [];
  let nichtSimuliert = [];
  let letzteUebersetzung = null;
  if (geparst.ok) {
    const sim = await simuliereGeparst(geparst, { katalog, optionen });
    simErgebnisse = sim.simErgebnisse;
    nichtSimuliert = sim.nichtSimuliert;
    letzteUebersetzung = sim.letzteUebersetzung;
  }

  const maengel = maengelAuswerten(geparst, simErgebnisse);
  const alleKonvergiert = geparst.ok && simErgebnisse.length > 0 && simErgebnisse.every((s) => s.konvergiert) && nichtSimuliert.length === 0;

  let zielAuswertung = null;
  let zieleAuswertung = [];
  if (zielListe.length > 0) {
    zieleAuswertung = zielListe.map((z) => (
      letzteUebersetzung
        ? zielMessen(z, simErgebnisse, letzteUebersetzung)
        : { getroffen: false, groesse: z.groesse, soll: z.soll ?? null, ist: null, einheit: z.einheit ?? '', grund: 'Keine Simulation ausgeführt (Syntax- oder Katalogfehler).' }
    ));
    zielAuswertung = zieleAuswertung.length === 1
      ? zieleAuswertung[0]
      : {
          getroffen: zieleAuswertung.every((x) => x.getroffen),
          anzahl: zieleAuswertung.length,
          getroffen_anzahl: zieleAuswertung.filter((x) => x.getroffen).length,
          einzeln: zieleAuswertung,
        };
  }

  let aufgabentreue = null;
  if (aufgabentreue_pruefen || Array.isArray(pflichtteile) || refGeparst) {
    aufgabentreue = await aufgabentreuePruefen({
      geparst,
      pflichtteile: pflichtteile ?? [],
      refGeparst,
      zielListe,
      zielAuswertung,
      alleKonvergiert,
      katalog,
      optionen,
    });
  }

  const kompaktInfo = kompaktPruefen(geparst, simErgebnisse, maengel, {
    max_bauteile,
    referenz_bauteile: effReferenzBauteile,
  });

  // Punktebewertung (+0,2 / +0,3 / +0,4 / +0,1 / -0,5)
  const aufgabentreueOk = aufgabentreue ? aufgabentreue.ok : true;
  const pSyntaxKatalog = geparst.ok ? 0.2 : 0;
  const pKonvergenz = alleKonvergiert ? 0.3 : 0;
  const pZiel = zielListe.length > 0 ? (zielAuswertung.getroffen && aufgabentreueOk ? 0.4 : 0) : null;
  const pKompakt = kompaktInfo.kompakt && alleKonvergiert ? 0.1 : 0;
  const pAbzug = maengel.hat_mangel ? -0.5 : 0;
  const pGesamt = runde(pSyntaxKatalog + pKonvergenz + (pZiel ?? 0) + pKompakt + pAbzug, 4);

  const punkteGruende = [];
  if (!geparst.syntax.gueltig) punkteGruende.push('Syntaxfehler');
  if (!geparst.katalog.gueltig) punkteGruende.push(`Fremde Teile: ${geparst.katalog.fremde_teile.map((x) => x.name).join(', ')}`);
  if (nichtSimuliert.length) punkteGruende.push(`Nicht simuliert: ${nichtSimuliert.map((x) => `${x.bauteil} (${x.grund})`).join('; ')}`);
  if (geparst.ok && !alleKonvergiert) punkteGruende.push('Mindestens eine Analyse nicht konvergiert');
  if (zielListe.length > 0 && !zielAuswertung.getroffen) punkteGruende.push('Ziel nicht getroffen');
  if (aufgabentreue && !aufgabentreue.ok) punkteGruende.push('Nicht aufgabentreu');
  if (maengel.kurzschluss.length) punkteGruende.push('Kurzschluss (−0,5)');
  if (maengel.schwebender_knoten.length) punkteGruende.push('Schwebender Knoten (−0,5)');
  if (maengel.ueberlast.length) punkteGruende.push('Überlast (−0,5)');

  const bestanden = geparst.ok
    && alleKonvergiert
    && !maengel.hat_mangel
    && aufgabentreueOk
    && (zielListe.length === 0 || zielAuswertung.getroffen);

  return {
    ok: bestanden,
    syntax: geparst.syntax,
    katalog: geparst.katalog,
    bauteile_anzahl: geparst.bauteile.length,
    analysen: simErgebnisse.map(({ roh: _r, ...rest }) => rest),
    alle_konvergiert: alleKonvergiert,
    nicht_simuliert: nichtSimuliert,
    maengel,
    kompakt: kompaktInfo,
    ...(aufgabentreue ? { aufgabentreue } : {}),
    ...(zielAuswertung ? { ziel: zielAuswertung } : {}),
    punkte: {
      gesamt: pGesamt,
      syntax_katalog: pSyntaxKatalog,
      konvergenz: pKonvergenz,
      ziel: pZiel,
      kompakt: pKompakt,
      abzug: pAbzug,
      gruende: punkteGruende,
    },
    ...(geparst.hinweise.length ? { hinweise: geparst.hinweise } : {}),
  };
}

function fehlendeAntwortErgebnis(aufgabe, { referenz_bauteile = null } = {}) {
  const zielListe = Array.isArray(aufgabe?.ziele) ? aufgabe.ziele : (aufgabe?.ziel ? [aufgabe.ziel] : []);
  const obergrenze = aufgabe?.max_bauteile ?? (referenz_bauteile ? Math.max(referenz_bauteile + 4, Math.ceil(referenz_bauteile * 1.5)) : 40);
  let zielAuswertung = undefined;
  if (zielListe.length === 1) {
    const z = zielListe[0];
    zielAuswertung = {
      getroffen: false,
      groesse: z.groesse ?? '',
      soll: z.soll ?? null,
      ist: null,
      einheit: z.einheit ?? '',
      grund: 'Keine Antwort vorhanden.',
    };
  } else if (zielListe.length > 1) {
    zielAuswertung = {
      getroffen: false,
      anzahl: zielListe.length,
      getroffen_anzahl: 0,
      einzeln: zielListe.map((z) => ({
        getroffen: false,
        groesse: z.groesse ?? '',
        soll: z.soll ?? null,
        ist: null,
        einheit: z.einheit ?? '',
        grund: 'Keine Antwort vorhanden.',
      })),
    };
  }
  return {
    id: aufgabe?.id ?? null,
    aufgabe: aufgabe?.aufgabe ?? null,
    ok: false,
    antwort_fehlt: true,
    syntax: { gueltig: false, fehler: [{ zeile: 1, grund: 'Keine Antwort für diese Aufgabe vorhanden.' }] },
    katalog: { gueltig: false, erlaubt_anzahl: ERLAUBTE_TYPEN.length, zuordnung: [], fremde_teile: [] },
    bauteile_anzahl: 0,
    analysen: [],
    alle_konvergiert: false,
    nicht_simuliert: [],
    maengel: { hat_mangel: false, kurzschluss: [], schwebender_knoten: [], ueberlast: [] },
    kompakt: { kompakt: false, bauteile_anzahl: 0, obergrenze, gruende: ['Keine Antwort vorhanden'] },
    aufgabentreue: {
      ok: false,
      gruende: ['Keine Antwort vorhanden.'],
      pflichtteile_ok: false,
      quellen_ok: false,
      wirkprobe: { geprueft: false, ok: null },
    },
    ...(zielAuswertung ? { ziel: zielAuswertung } : {}),
    punkte: {
      gesamt: 0,
      syntax_katalog: 0,
      konvergenz: 0,
      ziel: zielListe.length > 0 ? 0 : null,
      kompakt: 0,
      abzug: 0,
      gruende: ['Keine Antwort vorhanden'],
    },
  };
}

// Bewertet eine Aufgabe (Selbstprüfung von aufgabe.netzliste oder Kandidat via { kandidat }).
// Schutz vor Datenleck: Ausgabe enthält nie aufgabe.netzliste und nie aufgabe.herleitung.
export async function pruefeAufgabe(aufgabe, { kandidat, ...optionen } = {}) {
  const katalog = optionen.katalog ?? katalogLesen();
  const referenzText = typeof aufgabe?.netzliste === 'string' && aufgabe.netzliste.trim() ? aufgabe.netzliste : null;
  const refGeparst = referenzText ? netzlisteParsen(referenzText, { streng: false, katalog }) : null;
  const referenzBauteile = aufgabe?.referenz_bauteile ?? (refGeparst?.bauteile?.length || null);

  if (kandidat === null) {
    return fehlendeAntwortErgebnis(aufgabe, { referenz_bauteile: referenzBauteile });
  }
  const text = kandidat !== undefined ? kandidat : aufgabe?.netzliste;
  const res = await pruefeNetzliste(text, {
    ziel: aufgabe?.ziel ?? null,
    ziele: aufgabe?.ziele ?? null,
    max_bauteile: aufgabe?.max_bauteile ?? null,
    referenz_bauteile: referenzBauteile,
    pflichtteile: Array.isArray(aufgabe?.teile) ? aufgabe.teile : [],
    referenz: refGeparst,
    aufgabentreue_pruefen: true,
    ...optionen,
    katalog,
  });
  return {
    id: aufgabe?.id ?? null,
    aufgabe: aufgabe?.aufgabe ?? null,
    ...res,
  };
}

export async function pruefeAufgabenListe(aufgaben, { antworten = null, ...optionen } = {}) {
  let antwortMap = null;
  const unbekannteAntworten = [];
  if (antworten !== null && antworten !== undefined) {
    antwortMap = new Map();
    if (antworten instanceof Map) {
      for (const [id, val] of antworten.entries()) {
        antwortMap.set(String(id), typeof val === 'string' ? val : (typeof val?.netzliste === 'string' ? val.netzliste : null));
      }
    } else if (Array.isArray(antworten)) {
      for (const eintrag of antworten) {
        if (eintrag && typeof eintrag.id === 'string' && eintrag.id.trim()) {
          antwortMap.set(eintrag.id, typeof eintrag.netzliste === 'string' ? eintrag.netzliste : null);
        }
      }
    } else if (typeof antworten === 'object') {
      for (const [id, val] of Object.entries(antworten)) {
        antwortMap.set(id, typeof val === 'string' ? val : (typeof val?.netzliste === 'string' ? val.netzliste : null));
      }
    }
    const aufgabenIds = new Set(aufgaben.map((a) => a?.id).filter(Boolean));
    for (const id of antwortMap.keys()) {
      if (!aufgabenIds.has(id)) unbekannteAntworten.push(id);
    }
  }

  const ergebnisse = [];
  const abgedeckt = new Set();
  let antwortenVorhanden = 0;
  for (const a of aufgaben) {
    let r;
    if (antwortMap) {
      if (antwortMap.has(a.id) && antwortMap.get(a.id) !== null) {
        antwortenVorhanden++;
        r = await pruefeAufgabe(a, { ...optionen, kandidat: antwortMap.get(a.id) });
      } else {
        r = await pruefeAufgabe(a, { ...optionen, kandidat: null });
      }
    } else {
      antwortenVorhanden++;
      r = await pruefeAufgabe(a, optionen);
    }
    ergebnisse.push(r);
    for (const z of r.katalog.zuordnung ?? []) abgedeckt.add(z.katalogtyp);
  }

  const n = ergebnisse.length;
  const syntaxOk = ergebnisse.filter((r) => r.syntax.gueltig).length;
  const katalogOk = ergebnisse.filter((r) => r.katalog.gueltig).length;
  const konvOk = ergebnisse.filter((r) => r.alle_konvergiert).length;
  const aufgabentreueOk = ergebnisse.filter((r) => r.aufgabentreue?.ok).length;
  const mitZiel = ergebnisse.filter((r) => r.ziel !== undefined);
  const zielOk = mitZiel.filter((r) => r.ziel.getroffen).length;
  const ohneMaengel = ergebnisse.filter((r) => !r.maengel.hat_mangel).length;
  const bestanden = ergebnisse.filter((r) => r.ok).length;
  const passAt1 = n ? runde(bestanden / n, 4) : 0;
  const punkteMittel = n ? runde(ergebnisse.reduce((s, r) => s + r.punkte.gesamt, 0) / n, 4) : 0;
  const fehlend44 = ERLAUBTE_TYPEN.filter((t) => !abgedeckt.has(t));

  return {
    ok: n > 0 && bestanden === n,
    anzahl: n,
    zusammenfassung: {
      bestanden,
      pass_at_1: passAt1,
      syntax_ok: syntaxOk,
      katalog_ok: katalogOk,
      konvergiert: konvOk,
      aufgabentreue_ok: aufgabentreueOk,
      mit_ziel: mitZiel.length,
      ziel_getroffen: zielOk,
      ohne_maengel: ohneMaengel,
      ...(antwortMap ? {
        antworten_vorhanden: antwortenVorhanden,
        antworten_fehlend: n - antwortenVorhanden,
        ...(unbekannteAntworten.length ? { unbekannte_antworten: unbekannteAntworten } : {}),
      } : {}),
      punkte_mittel: punkteMittel,
      abdeckung_44: {
        abgedeckt: abgedeckt.size,
        gesamt: ERLAUBTE_TYPEN.length,
        fehlend: fehlend44,
      },
    },
    ergebnisse,
  };
}

export async function pruefeAntwortenListe(aufgaben, antworten, optionen = {}) {
  return pruefeAufgabenListe(aufgaben, { ...optionen, antworten });
}

// ── Pfadschutz für das Werkzeug netzliste_pruefen (nur innerhalb des Projektordners) ───────────────────────────────────────────

export function pfadImProjektPruefen(datei, projektWurzel = WURZEL) {
  if (typeof datei !== 'string' || !datei.trim()) {
    return { ok: false, fehler: 'Dateipfad fehlt.' };
  }
  if (datei === '-' || datei.includes('\0')) {
    return { ok: false, fehler: 'Dateipfad ist nicht zulässig.' };
  }
  const basisEcht = realpathSync(resolve(projektWurzel));
  const kandidat = resolve(basisEcht, datei);
  const istDrin = (ziel) => {
    const rel = relative(basisEcht, ziel);
    return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !rel.startsWith('../') && !isAbsolute(rel));
  };
  if (!istDrin(kandidat)) {
    return { ok: false, fehler: 'Dateipfad liegt außerhalb des Projektordners.' };
  }
  let echt;
  try {
    echt = realpathSync(kandidat);
  } catch {
    try {
      if (lstatSync(kandidat).isSymbolicLink()) {
        return { ok: false, fehler: 'Dateipfad (Symlink) liegt außerhalb des Projektordners oder Ziel fehlt.' };
      }
    } catch { /* existiert nicht */ }
    return { ok: false, fehler: 'Datei im Projektordner nicht gefunden.' };
  }
  if (!istDrin(echt)) {
    return { ok: false, fehler: 'Dateipfad (nach Auflösung von Symlinks) liegt außerhalb des Projektordners.' };
  }
  try {
    if (!statSync(echt).isFile()) {
      return { ok: false, fehler: 'Pfad verweist nicht auf eine reguläre Datei.' };
    }
  } catch {
    return { ok: false, fehler: 'Datei nicht lesbar.' };
  }
  return { ok: true, pfad: echt };
}

// ── CLI ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

function jsonlOderJsonParsen(inhalt, quelleName) {
  const getrimmt = inhalt.trim();
  if (!getrimmt) return { ok: true, liste: [] };
  if (getrimmt.startsWith('[')) {
    try {
      const arr = JSON.parse(getrimmt);
      return Array.isArray(arr) ? { ok: true, liste: arr } : { ok: false, fehler: `${quelleName}: JSON-Liste erwartet.` };
    } catch (e) {
      return { ok: false, fehler: `${quelleName}: ungültiges JSON (${e.message})` };
    }
  }
  const zeilen = getrimmt.split(/\r?\n/).map((z) => z.trim()).filter(Boolean);
  const liste = [];
  for (let i = 0; i < zeilen.length; i++) {
    try {
      liste.push(JSON.parse(zeilen[i]));
    } catch (e) {
      return { ok: false, fehler: `${quelleName} Zeile ${i + 1}: ungültiges JSON (${e.message})` };
    }
  }
  return { ok: true, liste };
}

async function cli() {
  const args = process.argv.slice(2);
  let datei = null;
  let ueberDateiFlag = false;
  let netzlisteText = null;
  let aufgabenDatei = null;
  let zielText = null;
  let streng = false;
  let alsJsonl = false;
  let nurProjekt = Boolean(process.env.ENGINE_AKTION_LAUF);

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--streng') streng = true;
    else if (a === '--jsonl') alsJsonl = true;
    else if (a === '--nur-projekt') nurProjekt = true;
    else if (a === '--ziel' && i + 1 < args.length) { zielText = args[++i]; }
    else if (a === '--netzliste' && i + 1 < args.length) { netzlisteText = args[++i]; }
    else if (a === '--datei' && i + 1 < args.length) { datei = args[++i]; ueberDateiFlag = true; }
    else if (a === '--aufgaben' && i + 1 < args.length) { aufgabenDatei = args[++i]; }
    else if (!a.startsWith('-') && datei === null) datei = a;
    else if (a === '-' && datei === null) datei = a;
    else {
      console.error(`Unbekanntes Argument: ${a}`);
      process.exitCode = 2;
      return;
    }
  }

  const leseDatei = (pfad, { erzwingeProjekt = false } = {}) => {
    if (pfad === '-') {
      if (nurProjekt || erzwingeProjekt) {
        return { ok: false, fehler: 'Standardeingabe „-“ ist im geschützten Modus nicht zulässig.' };
      }
      try {
        return { ok: true, inhalt: readFileSync(0, 'utf8'), endung: '' };
      } catch (e) {
        return { ok: false, fehler: `Standardeingabe nicht lesbar: ${e.message}` };
      }
    }
    let zielPfad;
    if (nurProjekt || erzwingeProjekt) {
      const p = pfadImProjektPruefen(pfad, WURZEL);
      if (!p.ok) return { ok: false, fehler: p.fehler };
      zielPfad = p.pfad;
    } else {
      zielPfad = resolve(pfad);
    }
    try {
      return { ok: true, inhalt: readFileSync(zielPfad, 'utf8'), endung: extname(zielPfad).toLowerCase() };
    } catch (e) {
      return { ok: false, fehler: `Datei nicht lesbar: ${e.message}` };
    }
  };

  if (netzlisteText !== null && datei !== null) {
    console.log(JSON.stringify({ ok: false, fehler: 'Bitte entweder netzliste oder datei angeben, nicht beides.' }));
    process.exitCode = 2;
    return;
  }

  if (netzlisteText === null && datei === null) {
    console.error('Aufruf: node werkzeuge/pruefskript.mjs <netzliste.cir | aufgaben.jsonl | -> [--ziel \'<json>\'] [--streng] [--jsonl]');
    console.error('        node werkzeuge/pruefskript.mjs <antworten.jsonl> --aufgaben <aufgaben.jsonl> [--streng]');
    console.error('        node werkzeuge/pruefskript.mjs --netzliste \'<text>\' [--ziel \'<json>\'] [--streng]');
    process.exitCode = 2;
    return;
  }

  // Modus: Antworten gegen eine Aufgabenliste bewerten (--aufgaben)
  if (aufgabenDatei !== null) {
    if (datei === null) {
      console.log(JSON.stringify({ ok: false, fehler: 'Mit --aufgaben wird eine Antworten-Datei (.jsonl) erwartet.' }));
      process.exitCode = 2;
      return;
    }
    const aufg = leseDatei(aufgabenDatei, { erzwingeProjekt: nurProjekt });
    if (!aufg.ok) {
      console.log(JSON.stringify({ ok: false, fehler: aufg.fehler }));
      process.exitCode = 1;
      return;
    }
    const antw = leseDatei(datei, { erzwingeProjekt: nurProjekt || ueberDateiFlag });
    if (!antw.ok) {
      console.log(JSON.stringify({ ok: false, fehler: antw.fehler }));
      process.exitCode = 1;
      return;
    }
    const aufgGeparst = jsonlOderJsonParsen(aufg.inhalt, 'Aufgaben');
    if (!aufgGeparst.ok) {
      console.log(JSON.stringify({ ok: false, fehler: aufgGeparst.fehler }));
      process.exitCode = 1;
      return;
    }
    const antwGeparst = jsonlOderJsonParsen(antw.inhalt, 'Antworten');
    if (!antwGeparst.ok) {
      console.log(JSON.stringify({ ok: false, fehler: antwGeparst.fehler }));
      process.exitCode = 1;
      return;
    }
    const erg = await pruefeAufgabenListe(aufgGeparst.liste, { antworten: antwGeparst.liste, streng });
    console.log(JSON.stringify(erg, null, 2));
    process.exitCode = erg.ok ? 0 : 1;
    return;
  }

  // Modus: Netzliste direkt als Text (--netzliste)
  if (netzlisteText !== null) {
    let ziel = null;
    if (zielText) {
      try {
        ziel = JSON.parse(zielText);
      } catch (e) {
        console.log(JSON.stringify({ ok: false, fehler: `--ziel ist kein gültiges JSON: ${e.message}` }));
        process.exitCode = 2;
        return;
      }
    }
    const erg = await pruefeNetzliste(netzlisteText, {
      ...(Array.isArray(ziel) ? { ziele: ziel } : { ziel }),
      streng,
    });
    console.log(JSON.stringify(erg, null, 2));
    process.exitCode = erg.ok ? 0 : 1;
    return;
  }

  const gelesen = leseDatei(datei, { erzwingeProjekt: nurProjekt || ueberDateiFlag });
  if (!gelesen.ok) {
    console.log(JSON.stringify({ ok: false, fehler: gelesen.fehler }));
    process.exitCode = 1;
    return;
  }
  const { inhalt, endung } = gelesen;

  if (alsJsonl || endung === '.jsonl') {
    const parsed = jsonlOderJsonParsen(inhalt, 'Zeile');
    if (!parsed.ok) {
      console.log(JSON.stringify({ ok: false, fehler: parsed.fehler }));
      process.exitCode = 1;
      return;
    }
    const erg = await pruefeAufgabenListe(parsed.liste, { streng });
    console.log(JSON.stringify(erg, null, 2));
    process.exitCode = erg.ok ? 0 : 1;
    return;
  }

  if (endung === '.json') {
    let daten;
    try {
      daten = JSON.parse(inhalt);
    } catch (e) {
      console.log(JSON.stringify({ ok: false, fehler: `Ungültiges JSON: ${e.message}` }));
      process.exitCode = 1;
      return;
    }
    const erg = Array.isArray(daten)
      ? await pruefeAufgabenListe(daten, { streng })
      : await pruefeAufgabe(daten, { streng });
    console.log(JSON.stringify(erg, null, 2));
    process.exitCode = erg.ok ? 0 : 1;
    return;
  }

  let ziel = null;
  if (zielText) {
    try {
      ziel = JSON.parse(zielText);
    } catch (e) {
      console.log(JSON.stringify({ ok: false, fehler: `--ziel ist kein gültiges JSON: ${e.message}` }));
      process.exitCode = 2;
      return;
    }
  }
  const erg = await pruefeNetzliste(inhalt, {
    ...(Array.isArray(ziel) ? { ziele: ziel } : { ziel }),
    streng,
  });
  console.log(JSON.stringify(erg, null, 2));
  process.exitCode = erg.ok ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await cli();
}
