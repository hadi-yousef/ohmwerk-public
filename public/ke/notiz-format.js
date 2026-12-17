// Formatierung der Notizen.
// Kleines, sicheres Markdown: Text wird zuerst maskiert, dann formatiert – eingetippte HTML-Zeichen bleiben Text. Ohne fremde Bibliothek.
//   Zeilen:  # ## ### Überschriften · - * • Liste · 1. Nummern · - [ ] / - [x] Aufgaben · > Zitat · ``` Code ``` · --- Linie · | Tabelle |
//   Im Text: **fett** __fett__ · *kursiv* _kursiv_ · ~~durchgestrichen~~ · ==markiert== · `Code` · [Text](https://…) · Zeilenumbruch bleibt Umbruch
//   Dazu (Entwurf C): ![Titel](anhaenge/<kurs>/datei.pdf|.png|.jpg) bettet PDF oder Bild ein · $$C = \frac{ε_0 ε_r A}{l}$$ Formel ·
//   „S. 82“ springt im Blatt zur Seite im Skript des Fachs (tools/notiz-anhang.mjs). Tabellen stehen im Blatt als Raster.
// Läuft im Browser und in Node (Test tools/tests/notiz-format.test.mjs).

const maske = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const entmaske = (t) => String(t).replace(/&quot;/g, '"').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&');

// ── Anhänge: Pfad „<wurzel>/…“ (anhaenge oder ausgabe, dazu eigene Wurzeln der Engine), Leerzeichen als %20 ──
const ANHANG_GRUND = /!\[([^\]\n]*)\]\(((?:anhaenge|ausgabe)\/[^\s)]+)\)/g;
// Eigene Wurzeln einer Engine (ihre Einstellung): <html data-anhang-wurzeln="name …">, Namen mit Leerzeichen getrennt; ohne Eintrag keine.
// Die Muster ANHANG_RE und LIVE (unten) entstehen daraus beim ersten Gebrauch neu, wenn sich der Eintrag geändert hat.
const eigeneWurzeln = () => String(globalThis.document?.documentElement?.dataset?.anhangWurzeln ?? '').split(/\s+/).filter((w) => /^[a-z][a-z0-9-]*$/.test(w));
let ANHANG_RE = ANHANG_GRUND, LIVE, wurzelnStand = '';
function wurzelnAnwenden() {
  const w = eigeneWurzeln(), k = w.join('|');
  if (k === wurzelnStand && LIVE) return;
  const mit = (re) => (k ? new RegExp(re.source.replace('(?:anhaenge', `(?:anhaenge|${k}`), re.flags) : re);
  wurzelnStand = k; ANHANG_RE = mit(ANHANG_GRUND); LIVE = mit(LIVE_GRUND);
}
const pfadRoh = (p) => { try { return decodeURIComponent(p); } catch { return p; } };
// „ausgabe/…“ (Bilder des Agenten im Chat) kommt über die Nur-lesen-Route /datei/, alles andere über den Anhang-Weg der Notizen
export const anhangUrl = (p) => { const r = pfadRoh(p); return /^ausgabe\//.test(r) && !r.split('/').includes('..') ? `/datei/${r.split('/').map(encodeURIComponent).join('/')}` : `/api/app/education/anhang?pfad=${encodeURIComponent(r)}`; };
export const seiteUrl = (p, seite = 1, breite = 1200) => `/api/app/education/pdfseite?pfad=${encodeURIComponent(pfadRoh(p))}&seite=${seite}&breite=${breite}`;
const istPdf = (p) => /\.pdf$/i.test(p);
// Ansicht in der Liste: Bild klein, PDF als Marke mit Namen
const anhangAnsicht = (pfad, titel) => (istPdf(pfad) ? `<span class="nchip">PDF · ${titel || 'Anhang'}</span>` : `<img class="nbild" src="${maske(anhangUrl(pfad))}" alt="${titel}">`);
// Im Blatt: ohne Text im DOM (nur <img>, Beschriftung über CSS aus data-…), darum bleibt textContent je Zeile = Quelltext
const anhangWidget = (pfad, titel) => (istPdf(pfad)
  ? `<span class="nb-anhang" contenteditable="false" data-pfad="${maske(pfad)}" data-titel="${maske(titel)}" title="Daneben öffnen"><img src="${maske(seiteUrl(pfad, 1, 160))}" alt="" draggable="false"><span class="k-t" data-t="${maske(titel || 'PDF')}"></span><span class="k-u"></span></span>`
  : `<span class="nb-bild" contenteditable="false" data-pfad="${maske(pfad)}" data-titel="${maske(titel)}" title="Groß daneben"><img src="${maske(anhangUrl(pfad))}" alt="" draggable="false"></span>`);

// ── Formeln: kleiner Satz wie LaTeX, ohne fremde Bibliothek: \frac{a}{b} · \sqrt{x} · x^{2} · ε_r · \cdot \approx \Omega … ──
const GRIECH = { alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ϵ', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'ϑ', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', phi: 'ϕ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω' };
const ZEICHEN = { cdot: '·', times: '×', div: '÷', pm: '±', mp: '∓', approx: '≈', neq: '≠', ne: '≠', leq: '≤', le: '≤', geq: '≥', ge: '≥', to: '→', rightarrow: '→', Rightarrow: '⇒', leftrightarrow: '↔',
  infty: '∞', sum: '∑', int: '∫', partial: '∂', degree: '°', circ: '°', angle: '∠', parallel: '∥', perp: '⊥', sim: '∼', propto: '∝', ldots: '…', cdots: '⋯', quad: '\u2003', ',': '\u2009', ';': '\u2005', ' ': ' ', '%': '%', '{': '{', '}': '}', '\\': ' ' };
const FUNKTION = new Set(['sin', 'cos', 'tan', 'cot', 'arcsin', 'arccos', 'arctan', 'sinh', 'cosh', 'tanh', 'ln', 'lg', 'log', 'exp', 'min', 'max', 'lim']);
export function formelHtml(quelle) {
  const s = String(quelle); let i = 0;
  const buchstabe = (c) => /[A-Za-z]/.test(c), griechisch = (c) => /[\u0370-\u03ff]/.test(c);
  function befehl() {
    i++; let n = ''; while (i < s.length && buchstabe(s[i])) n += s[i++];
    if (!n && i < s.length) n = s[i++];
    if (n === 'frac' || n === 'dfrac' || n === 'tfrac') { const a = gruppe(), b = gruppe(); return `<span class="fb"><span>${a}</span><span>${b}</span></span>`; }
    if (n === 'sqrt') return `<span class="fw">√<span>${gruppe()}</span></span>`;
    if (n === 'text' || n === 'mathrm' || n === 'mathrm' || n === 'operatorname') { while (s[i] === ' ') i++; if (s[i] !== '{') return ''; const e = s.indexOf('}', i); const t = s.slice(i + 1, e < 0 ? s.length : e); i = e < 0 ? s.length : e + 1; return `<span class="ft">${maske(t)}</span>`; }
    if (n === 'left' || n === 'right') { const c = s[i++] ?? ''; return c === '.' ? '' : maske(c); }
    if (FUNKTION.has(n)) return `<span class="ft">${n}</span> `;   // \cos φ, \ln x … aufrecht wie im Druck
    if (GRIECH[n]) return `<i>${GRIECH[n]}</i>`;
    if (n in ZEICHEN) return ZEICHEN[n];
    return maske('\\' + n);
  }
  function gruppe() {
    while (s[i] === ' ') i++;
    if (s[i] === '{') { i++; const h = folge('}'); i++; return h; }
    if (s[i] === '\\') return befehl();
    const c = s[i++] ?? ''; return buchstabe(c) || griechisch(c) ? `<i>${maske(c)}</i>` : maske(c);
  }
  function folge(ende) {
    let aus = '';
    while (i < s.length && s[i] !== ende) {
      const c = s[i];
      if (c === '^' || c === '_') { i++; const g = gruppe(); aus += c === '^' ? `<sup>${g}</sup>` : `<sub>${g}</sub>`; continue; }
      if (c === '{') { i++; aus += folge('}'); i++; continue; }
      if (c === '\\') { aus += befehl(); continue; }
      if (buchstabe(c)) { let w = ''; while (i < s.length && buchstabe(s[i])) w += s[i++]; aus += w.length === 1 ? `<i>${w}</i>` : `<span class="ft">${w}</span>`; continue; }
      if (griechisch(c)) { aus += `<i>${c}</i>`; i++; continue; }
      if (c === '*') { aus += '·'; i++; continue; }
      aus += maske(c); i++;
    }
    return aus;
  }
  return `<span class="nformel">${folge(undefined)}</span>`;
}
// Für das Blatt: Formeln stehen dort im Schatten-DOM (ohne Text in der Zeile), darum braucht es die Gestaltung mit hinein
export const FORMEL_CSS = '<style>:host{display:block;margin:2px 0 6px}.nformel{display:inline-block;font:1.2em "Times New Roman","STIX Two Text",serif;white-space:nowrap;padding:6px 12px;border-radius:8px;background:var(--f2,rgba(127,127,127,.12));color:var(--ink,inherit)}.nformel i{font-style:italic}.nformel .ft{font-style:normal}.nformel sup,.nformel sub{font-size:.68em}.fb{display:inline-flex;flex-direction:column;vertical-align:middle;text-align:center;margin:0 .2em}.fb>span:first-child{border-bottom:1px solid currentColor;padding:0 .25em .08em}.fb>span:last-child{padding:.08em .25em 0}.fw>span{border-top:1px solid currentColor;padding-left:.12em}</style>';

// Im Text: Code zuerst herausnehmen, damit darin nichts formatiert wird
export function zeile(t) {
  wurzelnAnwenden();
  const fest = [], weg = (html) => `\u0000${fest.push(html) - 1}\u0000`;
  let s = String(t).replace(/\$\$(.+?)\$\$/g, (_, f) => weg(formelHtml(f)));
  s = maske(s).replace(/`([^`\n]+)`/g, (_, c) => weg(`<code>${c}</code>`)).replace(ANHANG_RE, (_, titel, pfad) => weg(anhangAnsicht(entmaske(pfad), titel)));
  s = s.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, text, href) => `<a href="${weg(href)}" target="_blank" rel="noopener noreferrer">${text}</a>`)   // Adresse geschützt: Unterstriche und Sterne darin bleiben
    .replace(/\*\*(?=\S)((?:(?!\*\*)[^\n])*?\S)\*\*/g, '<strong>$1</strong>').replace(/__(?=\S)((?:(?!__)[^\n])*?\S)__/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*(?=\S)([^*\n]*?\S)\*(?!\*)/g, '$1<em>$2</em>').replace(/(^|[^_\w])_(?=\S)([^_\n]*?\S)_(?![_\w])/g, '$1<em>$2</em>')
    .replace(/~~(?=\S)((?:(?!~~)[^\n])*?\S)~~/g, '<del>$1</del>').replace(/==(?=\S)((?:(?!==)[^\n])*?\S)==/g, '<mark>$1</mark>');   // Formeln mit = oder * darin gehen
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => fest[+i]);
}

const LISTE = /^(\s*)([-*•+]|\d{1,3}[.)])\s+(.*)$/, AUFGABE = /^\[( |x|X)\]\s+(.*)$/;
export const TRENN = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const zellen = (z) => z.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

// Ganzer Text → HTML. aufgaben: true macht Kästchen antippbar (data-aufgabe = Zeilennummer im Quelltext)
export function notizHtml(text, { aufgaben = false } = {}) {
  const Z = String(text ?? '').replace(/\r\n?/g, '\n').split('\n'), aus = [];
  let i = 0;
  while (i < Z.length) {
    const z = Z[i];
    if (/^\s*```/.test(z)) { const roh = []; i++; while (i < Z.length && !/^\s*```/.test(Z[i])) roh.push(Z[i++]); i++; aus.push(`<pre><code>${maske(roh.join('\n'))}</code></pre>`); continue; }
    if (!z.trim()) { i++; continue; }
    const h = z.match(/^(#{1,3})\s+(.*)$/);
    if (h) { aus.push(`<h${h[1].length + 2}>${zeile(h[2])}</h${h[1].length + 2}>`); i++; continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(z)) { aus.push('<hr>'); i++; continue; }
    if (/^\s*>/.test(z)) { const q = []; while (i < Z.length && /^\s*>/.test(Z[i])) q.push(Z[i++].replace(/^\s*>\s?/, '')); aus.push(`<blockquote>${notizHtml(q.join('\n'))}</blockquote>`); continue; }
    if (z.includes('|') && i + 1 < Z.length && TRENN.test(Z[i + 1]) && zellen(z).length > 1) {
      const kopf = zellen(z), reihen = []; i += 2;
      while (i < Z.length && Z[i].includes('|') && Z[i].trim()) reihen.push(zellen(Z[i++]));
      aus.push(`<table><thead><tr>${kopf.map((c) => `<th>${zeile(c)}</th>`).join('')}</tr></thead><tbody>${reihen.map((r) => `<tr>${kopf.map((_, k) => `<td>${zeile(r[k] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
      continue;
    }
    if (LISTE.test(z)) {
      const nummer = /^\s*\d/.test(z), punkte = [];
      while (i < Z.length && LISTE.test(Z[i]) && /^\s*\d/.test(Z[i]) === nummer) {
        const [, einzug, , inhalt] = Z[i].match(LISTE), a = inhalt.match(AUFGABE), tief = Math.min(3, Math.floor(einzug.replace(/\t/g, '  ').length / 2));
        punkte.push(a ? `<li class="aufgabe${a[1] !== ' ' ? ' erledigt' : ''}"${tief ? ` style="margin-left:${tief * 18}px"` : ''}><input type="checkbox"${a[1] !== ' ' ? ' checked' : ''}${aufgaben ? ` data-aufgabe="${i}"` : ' disabled'}><span>${zeile(a[2])}</span></li>`
          : `<li${tief ? ` style="margin-left:${tief * 18}px"` : ''}>${zeile(inhalt)}</li>`);
        i++;
      }
      aus.push(nummer ? `<ol>${punkte.join('')}</ol>` : `<ul${punkte.every((p) => p.startsWith('<li class="aufgabe')) ? ' class="aufgaben"' : ''}>${punkte.join('')}</ul>`);
      continue;
    }
    const absatz = [];
    const tabelleBeginnt = (k) => Z[k].includes('|') && k + 1 < Z.length && TRENN.test(Z[k + 1]) && zellen(Z[k]).length > 1;   // Tabelle direkt unter einer Zeile ohne Leerzeile
    while (i < Z.length && Z[i].trim() && !/^(#{1,3})\s|^\s*```|^\s*>/.test(Z[i]) && !LISTE.test(Z[i]) && !/^\s*([-*_])(\s*\1){2,}\s*$/.test(Z[i]) && !(absatz.length && tabelleBeginnt(i))) absatz.push(zeile(Z[i++]));
    aus.push(`<p>${absatz.join('<br>')}</p>`);
  }
  return aus.join('');
}

// Kästchen umschalten: Zeile nr im Quelltext von [ ] auf [x] oder zurück
export function aufgabeUmschalten(text, nr) {
  const Z = String(text).split('\n'), z = Z[nr];
  if (z === undefined) return text;
  Z[nr] = z.replace(/^(\s*(?:[-*•+]|\d{1,3}[.)])\s+)\[( |x|X)\]/, (_, a, b) => `${a}[${b === ' ' ? 'x' : ' '}]`);
  return Z.join('\n');
}

// Kurzfassung für die Tabelle: nur Text, ohne Zeichen der Formatierung
export const notizKurz = (text, n = 160) => { const t = String(text ?? '').replace(/```[\s\S]*?```/g, ' ').replace(/^\s*(#{1,3}|>|[-*•+]|\d{1,3}[.)])\s+(\[[ xX]\]\s+)?/gm, '').replace(/\*\*|__|~~|==|`/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };

// ── Live im Blatt ──
// Wie notizHtml, aber jedes Zeichen bleibt sichtbar: Die Zeichen der Formatierung stehen blass in <span class="mk">, der Text dazwischen
// ist formatiert. So hat die Anzeige genau den Text der Notiz (textContent je Zeile = Quelltext), und die Schreibmarke bleibt an ihrer Stelle.
const LIVE_GRUND = /(!\[)([^\]\n]*)(\]\((?:anhaenge)\/[^\s)]+\))|(\$\$)(?=\S)(.+?)(\$\$)|(`)([^`]+)(`)|(\*\*)(?=\S)((?:(?!\*\*).)*?\S)(\*\*)|(__)(?=\S)((?:(?!__).)*?\S)(__)|(~~)(?=\S)((?:(?!~~).)*?\S)(~~)|(==)(?=\S)((?:(?!==).)*?\S)(==)|(\[)([^\]]+)(\]\(https?:\/\/[^\s)]+\))|(?<![*\w])(\*)(?=[^\s*])([^*]*?[^\s*])(\*)(?!\*)|(?<![_\w])(_)(?=[^\s_])([^_]*?[^\s_])(_)(?![_\w])/g;
const ART = ['anhang', 'formel', 'code', 'strong', 'strong', 'del', 'mark', 'a', 'em', 'em'];
const mk = (t) => `<span class="mk">${maske(t)}</span>`;
// „S. 82“ oder „Seite 82“ wird antippbar (Text bleibt gleich): springt im Blatt zur Seite im Skript des Fachs
const klar = (t) => maske(t).replace(/(^|[^\p{L}\p{N}-])((?:S\.|Seite)\s?)(\d{1,4})(?!\d)/gu, '$1<span class="nb-seite" data-seite="$3">$2$3</span>');
export function liveZeile(t) {
  wurzelnAnwenden();
  let aus = '', rest = 0; LIVE.lastIndex = 0;
  for (const m of String(t).matchAll(LIVE)) {
    const g = m.slice(1), k = Math.floor(g.findIndex((x) => x !== undefined) / 3), [auf, innen, zu] = g.slice(k * 3, k * 3 + 3), tag = ART[k];
    aus += klar(t.slice(rest, m.index));
    if (tag === 'anhang') aus += `${mk(auf)}<span class="ntitel">${maske(innen)}</span><span class="mk mkpfad">${maske(zu)}</span>${anhangWidget(zu.slice(2, -1), innen)}`;   // der lange Pfad klein und blass
    else if (tag === 'formel') aus += `${mk(auf)}<span class="nfq">${maske(innen)}</span>${mk(zu)}<span class="nb-formel" contenteditable="false" data-f="${maske(innen)}"></span>`;
    else aus += tag === 'code' ? `${mk(auf)}<code>${maske(innen)}</code>${mk(zu)}` : tag === 'a' ? `${mk(auf)}<a class="lk">${liveZeile(innen)}</a>${mk(zu)}` : `${mk(auf)}<${tag}>${liveZeile(innen)}</${tag}>${mk(zu)}`;
    rest = m.index + m[0].length;
  }
  return aus + klar(t.slice(rest));
}
// Tabellenzeile im Blatt: Raster aus Zellen, die Striche | bleiben im Text (unsichtbar), darum gilt weiter textContent = Quelltext.
// Die letzte Zeile trägt die Knöpfe „Zeile dazu“ und „Spalte dazu“ (ohne Text, nur Bild).
export const TABELLE_ZEILE = /^\s*\|.*\|\s*$/;
const PLUS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
function tabellenZeile(z, i, Z) {
  if (TRENN.test(z)) return `<div class="z ztabelle ztrenn">${maske(z)}</div>`;
  const teile = z.split('|'), n = teile.length - 2, kopf = TRENN.test(Z[i + 1] ?? ''), letzte = !TABELLE_ZEILE.test(Z[i + 1] ?? '');
  let h = teile[0] ? `<span class="nzs">${maske(teile[0])}</span>` : '';
  for (let k = 1; k < teile.length; k++) { h += '<span class="nzs">|</span>'; if (k < teile.length - 1) h += `<span class="nzc">${liveZeile(teile[k])}</span>`; else if (teile[k]) h += `<span class="nzs">${maske(teile[k])}</span>`; }
  const knoepfe = letzte ? `<span class="nb-tplus" contenteditable="false"><button type="button" data-tab="zeile" data-zeile="${i}" title="Zeile dazu">${PLUS}</button><button type="button" data-tab="spalte" data-zeile="${i}" title="Spalte dazu">${PLUS}</button></span>` : '';
  return `<div class="z ztabelle${kopf ? ' zkopf' : ''}${letzte ? ' zletzte' : ''}" style="--n:${Math.max(1, n)}">${h}${knoepfe}</div>`;
}
// Ganzer Text → eine <div class="z …"> je Zeile (leere Zeile mit <br>, damit sie Höhe hat und die Schreibmarke hineinkann)
export function liveHtml(text) {
  let code = false;
  return String(text ?? '').split('\n').map((z, i, Z) => {
    const leer = (h) => h || '<br>';
    if (/^\s*```/.test(z)) { code = !code; return `<div class="z zcode zzaun">${mk(z) || '<br>'}</div>`; }
    if (code) return `<div class="z zcode">${leer(maske(z))}</div>`;
    let m;
    if ((m = z.match(/^(#{1,3})(\s+)(.*)$/))) return `<div class="z zh${m[1].length}">${mk(m[1] + m[2])}${leer(liveZeile(m[3]))}</div>`;
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(z)) return `<div class="z zlinie">${mk(z)}</div>`;
    if ((m = z.match(/^(\s*>\s?)(.*)$/))) return `<div class="z zzitat">${mk(m[1])}${liveZeile(m[2])}</div>`;
    if ((m = z.match(/^(\s*(?:[-*•+]|\d{1,3}[.)])\s+)(\[( |x|X)\])(\s+.*)?$/))) return `<div class="z zaufgabe${m[3] !== ' ' ? ' erledigt' : ''}">${mk(m[1])}<span class="mk nb-kasten" data-zeile="${i}">${m[2]}</span><span class="atext">${liveZeile(m[4] ?? '')}</span></div>`;
    if ((m = z.match(/^(\s*(?:[-*•+]|\d{1,3}[.)])\s+)(.*)$/))) return `<div class="z zliste">${mk(m[1])}${liveZeile(m[2])}</div>`;
    if (TABELLE_ZEILE.test(z)) return tabellenZeile(z, i, Z);
    return `<div class="z">${leer(liveZeile(z))}</div>`;
  }).join('');
}
