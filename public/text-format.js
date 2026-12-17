//). Kleines, sicheres Markdown: Text wird zuerst maskiert, dann formatiert – eingetippte HTML-Zeichen bleiben Text. Ohne fremde Bibliothek.
//   Zeilen:  # ## ### Überschriften · - * • Liste · 1. Nummern · - [ ] / - [x] Aufgaben · > Zitat · ``` Code ``` · --- Linie · | Tabelle |
//   Im Text: **fett** __fett__ · *kursiv* _kursiv_ · ~~durchgestrichen~~ · ==markiert== · `Code` · [Text](https://…) · $$C = \frac{ε_0 ε_r A}{l}$$ Formel
//![Titel](ausgabe/…) oder![Titel](assets/…): Bild, Video, Ton oder PDF
// (![…](anhaenge/…)), Seitensprünge ins Skript, Bearbeiten im Blatt.

const maske = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// ── Formeln: kleiner Satz wie LaTeX, ohne fremde Bibliothek: \frac{a}{b} · \sqrt{x} · x^{2} · ε_r · \cdot \approx \Omega … ──
const GRIECH = { alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ϵ', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'ϑ', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', phi: 'ϕ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω' };
const ZEICHEN = { cdot: '·', times: '×', div: '÷', pm: '±', mp: '∓', approx: '≈', neq: '≠', ne: '≠', leq: '≤', le: '≤', geq: '≥', ge: '≥', to: '→', rightarrow: '→', Rightarrow: '⇒', leftrightarrow: '↔',
  infty: '∞', sum: '∑', int: '∫', partial: '∂', degree: '°', circ: '°', angle: '∠', parallel: '∥', perp: '⊥', sim: '∼', propto: '∝', ldots: '…', cdots: '⋯', quad: ' ', ',': ' ', ';': ' ', ' ': ' ', '%': '%', '{': '{', '}': '}', '\\': ' ' };
const FUNKTION = new Set(['sin', 'cos', 'tan', 'cot', 'arcsin', 'arccos', 'arctan', 'sinh', 'cosh', 'tanh', 'ln', 'lg', 'log', 'exp', 'min', 'max', 'lim']);
export function formelHtml(quelle) {
  const s = String(quelle); let i = 0;
  const buchstabe = (c) => /[A-Za-z]/.test(c), griechisch = (c) => /[Ͱ-Ͽ]/.test(c);
  function befehl() {
    i++; let n = ''; while (i < s.length && buchstabe(s[i])) n += s[i++];
    if (!n && i < s.length) n = s[i++];
    if (n === 'frac' || n === 'dfrac' || n === 'tfrac') { const a = gruppe(), b = gruppe(); return `<span class="fb"><span>${a}</span><span>${b}</span></span>`; }
    if (n === 'sqrt') return `<span class="fw">√<span>${gruppe()}</span></span>`;
    if (n === 'text' || n === 'mathrm' || n === 'operatorname') { while (s[i] === ' ') i++; if (s[i] !== '{') return ''; const e = s.indexOf('}', i); const t = s.slice(i + 1, e < 0 ? s.length : e); i = e < 0 ? s.length : e + 1; return `<span class="ft">${maske(t)}</span>`; }
    if (n === 'left' || n === 'right') { const c = s[i++] ?? ''; return c === '.' ? '' : maske(c); }
    if (FUNKTION.has(n)) return `<span class="ft">${n}</span> `;   // \cos φ, \ln x … aufrecht wie im Druck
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

// ── Medien aus ausgabe/ und assets/ ──
// ![Titel](ausgabe/…) bzw. ![Titel](assets/…): Bild (Antippen öffnet groß), Video und Ton mit Steuerung, PDF mit der ersten Seite als Bild
// (Server: /api/app/medien/pdfseite in werkzeuge/medien.mjs, Antippen öffnet das PDF groß, public/medien.js). Nur diese zwei Ordner, nie „..“, nie Adressen von außen;
// was nicht passt, bleibt Text. Titel und Pfad kommen schon maskiert an (maske), darum sicher in Attributen.
const BILD = /^(png|jpe?g|webp|gif)$/, VIDEO = /^(mp4|mov|m4v|webm)$/, TON = /^(wav|mp3|m4a|aac|ogg|flac)$/;
const MEDIUM = /!\[([^\]\n]*)\]\(((?:ausgabe|assets)\/[^\s)]+?\.(png|jpe?g|webp|gif|mp4|mov|m4v|webm|wav|mp3|m4a|aac|ogg|flac|pdf))\)/gi;
const entmaske = (t) => String(t).replace(/&quot;/g, '"').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&');
const NOTE = '<svg class="i" viewBox="0 0 24 24"><path d="M21 16V3a1 1 0 0 0-1.28-.96l-10 2.917a1 1 0 0 0-.72.96V19" /> <circle cx="18" cy="16" r="3" /> <circle cx="6" cy="19" r="3" /></svg>';   // Lucide „music“ (ISC)
export function medienHtml(titel, pfad, endung) {
  const roh = entmaske(pfad), teile = roh.split('/');
  if (teile.some((t) => t === '..' || t === '.' || t === '')) return null;
  const url = teile[0] === 'assets' ? `/datei/assets/e/${pfad.slice('assets/'.length)}` : `/datei/${pfad}`, e = String(endung).toLowerCase(), name = maske(teile.at(-1));
  if (BILD.test(e)) return `<img class="vl-chatbild" src="${url}" alt="${titel}" title="${titel || 'Groß ansehen'}" loading="lazy">`;
  if (VIDEO.test(e)) return `<video class="vl-video" src="${url}" controls preload="metadata" playsinline title="${titel || name}"></video>`;
  if (TON.test(e)) return `<div class="vl-ton"><div class="vl-ton-titel">${NOTE}<span>${titel || name}</span></div><audio src="${url}" controls preload="metadata"></audio></div>`;
  if (e === 'pdf') return `<a class="vl-pdf" href="${url}" data-pdf="${url}" data-titel="${titel || name}" title="${titel || name} · Antippen öffnet groß"><img src="/api/app/medien/pdfseite?pfad=${encodeURIComponent(roh)}&amp;breite=900" alt="" loading="lazy"><span class="vl-pdf-fuss"><b>PDF</b><span>${titel || name}</span></span></a>`;
  return null;
}

// Im Text: Code und Formeln zuerst herausnehmen, damit darin nichts formatiert wird
export function zeile(t) {
  const fest = [], weg = (html) => `\u0000${fest.push(html) - 1}\u0000`;
  let s = String(t).replace(/\$\$(.+?)\$\$/g, (_, f) => weg(formelHtml(f)));
  s = maske(s).replace(/`([^`\n]+)`/g, (_, c) => weg(`<code>${c}</code>`));
  // Medien aus ausgabe/ und assets/: Bild, Video, Ton, PDF; Antippen öffnet Bilder und PDFs groß (public/medien.js)
  s = s.replace(MEDIUM, (ganz, titel, pfad, endung) => { const h = medienHtml(titel, pfad, endung); return h ? weg(h) : ganz; });
  s = s.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, text, href) => `<a href="${weg(href)}" target="_blank" rel="noopener noreferrer">${text}</a>`)   // Adresse geschützt: Unterstriche und Sterne darin bleiben
    .replace(/\*\*(?=\S)((?:(?!\*\*)[^\n])*?\S)\*\*/g, '<strong>$1</strong>').replace(/__(?=\S)((?:(?!__)[^\n])*?\S)__/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*(?=\S)([^*\n]*?\S)\*(?!\*)/g, '$1<em>$2</em>').replace(/(^|[^_\w])_(?=\S)([^_\n]*?\S)_(?![_\w])/g, '$1<em>$2</em>')
    .replace(/~~(?=\S)((?:(?!~~)[^\n])*?\S)~~/g, '<del>$1</del>').replace(/==(?=\S)((?:(?!==)[^\n])*?\S)==/g, '<mark>$1</mark>');   // Formeln mit = oder * darin gehen
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => fest[+i]);
}

const LISTE = /^(\s*)([-*•+]|\d{1,3}[.)])\s+(.*)$/, AUFGABE = /^\[( |x|X)\]\s+(.*)$/;
const TRENN = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const zellen = (z) => z.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

// Ganzer Text → HTML (in einem Element mit der Klasse nblatt-ansicht zeigen)
export function textHtml(text) {
  const Z = String(text ?? '').replace(/\r\n?/g, '\n').split('\n'), aus = [];
  let i = 0;
  while (i < Z.length) {
    const z = Z[i];
    if (/^\s*```/.test(z)) { const roh = []; i++; while (i < Z.length && !/^\s*```/.test(Z[i])) roh.push(Z[i++]); i++; aus.push(`<pre><code>${maske(roh.join('\n'))}</code></pre>`); continue; }
    if (!z.trim()) { i++; continue; }
    const h = z.match(/^(#{1,3})\s+(.*)$/);
    if (h) { aus.push(`<h${h[1].length + 2}>${zeile(h[2])}</h${h[1].length + 2}>`); i++; continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(z)) { aus.push('<hr>'); i++; continue; }
    if (/^\s*>/.test(z)) { const q = []; while (i < Z.length && /^\s*>/.test(Z[i])) q.push(Z[i++].replace(/^\s*>\s?/, '')); aus.push(`<blockquote>${textHtml(q.join('\n'))}</blockquote>`); continue; }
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
        punkte.push(a ? `<li class="aufgabe${a[1] !== ' ' ? ' erledigt' : ''}"${tief ? ` style="margin-left:${tief * 18}px"` : ''}><input type="checkbox"${a[1] !== ' ' ? ' checked' : ''} disabled><span>${zeile(a[2])}</span></li>`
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
