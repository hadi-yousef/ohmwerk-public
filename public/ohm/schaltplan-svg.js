// Schaltplan als SVG: aus dem Datenmodell von schaltplan-modell.js. Läuft im Browser und in Node (PDF über Chrome ohne Fenster).
// Die Zeichen sind selbst gezeichnet, angelehnt an die Form nach IEC 60617; die Datenbank der Norm war für die Prüfung nicht zugänglich, Symbolnummern
// stehen darum nicht dabei. Abgleich je Zeichen mit Quelle: docs/SCHALTPLAN-NORMEN.md. Linien in currentColor: Die Oberfläche färbt über CSS (design-glas.css), das PDF bleibt schwarz.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const z = (n) => String(Math.round(n * 100) / 100);
const linie = (x1, y1, x2, y2) => `<line x1="${z(x1)}" y1="${z(y1)}" x2="${z(x2)}" y2="${z(y2)}"/>`;
const pfeil = (x1, y1, x2, y2, k = 3) => {   // kleine offene Pfeilspitze am Ende
  const w = Math.atan2(y2 - y1, x2 - x1), a = [x2 - k * Math.cos(w - 0.5), y2 - k * Math.sin(w - 0.5)], b = [x2 - k * Math.cos(w + 0.5), y2 - k * Math.sin(w + 0.5)];
  return `${linie(x1, y1, x2, y2)}<polyline points="${z(a[0])},${z(a[1])} ${z(x2)},${z(y2)} ${z(b[0])},${z(b[1])}"/>`;
};
// Zeichen bei Drehung 0, Mitte im Ursprung, Anschlüsse wie in form() (schaltplan-modell.js)
function zeichen(s) {
  const f = s.form, l = f.anschluesse;
  switch (s.art) {
    case 'widerstand': return linie(-30, 0, -15, 0) + '<rect x="-15" y="-5" width="30" height="10"/>' + linie(15, 0, 30, 0);
    case 'sicherung': return linie(-30, 0, 30, 0) + '<rect x="-15" y="-5" width="30" height="10"/>';
    // Spule: vier Bögen. Das schwarz gefüllte Rechteck ist nach DIN EN 60617-4 nicht mehr gültig (Sekundärquelle, docs/SCHALTPLAN-NORMEN.md)
    case 'spule': return '<path d="M -30 0 H -20 A 5 5 0 0 1 -10 0 A 5 5 0 0 1 0 0 A 5 5 0 0 1 10 0 A 5 5 0 0 1 20 0 H 30"/>';
    case 'kondensator': return linie(-20, 0, -3, 0) + linie(-3, -9, -3, 9) + linie(3, -9, 3, 9) + linie(3, 0, 20, 0);
    // Gepolter Kondensator: zwei Platten wie der Kondensator, der Pluspol mit „+“; die Form mit hohler und gefüllter Platte ist die alte (docs/SCHALTPLAN-NORMEN.md)
    case 'elko': return linie(-20, 0, -3, 0) + linie(-3, -9, -3, 9) + linie(3, -9, 3, 9) + linie(3, 0, 20, 0) + '<text x="-11" y="-5" class="sp-pol">+</text>';
    case 'diode': case 'led': case 'zenerdiode': {
      let t = linie(-20, 0, -6, 0) + '<polygon points="-6,-7 -6,7 6,0"/>' + linie(6, 0, 20, 0);
      t += s.art === 'zenerdiode' ? '<polyline points="2,7 6,7 6,-7"/>' : linie(6, -7, 6, 7);   // Z-Diode: Strich mit einer Fahne an einem Ende
      if (s.art === 'led') t += pfeil(1, -9, 7, -15) + pfeil(5, -7, 11, -13);
      return t;
    }
    case 'lampe': return linie(-20, 0, -8, 0) + '<circle r="8"/>' + linie(-5.7, -5.7, 5.7, 5.7) + linie(-5.7, 5.7, 5.7, -5.7) + linie(8, 0, 20, 0);
    case 'quelle': return linie(-20, 0, -3, 0) + linie(-3, -11, -3, 11) + '<rect x="2" y="-6" width="3" height="12" class="sp-voll"/>' + linie(5, 0, 20, 0)
      + '<text x="-12" y="-6" class="sp-pol">+</text>';
    case 'stromquelle': return linie(-20, 0, -9, 0) + '<circle r="9"/>' + linie(0, -9, 0, 9) + linie(9, 0, 20, 0);
    case 'schalter': case 'taster': {
      let t = linie(-20, 0, -9, 0) + linie(-9, 0, 9, -8) + linie(9, 0, 20, 0);   // Schließer, stromlos offen
      if (s.art === 'taster') t += '<line x1="0" y1="-4" x2="0" y2="-14" class="sp-wirk"/>' + linie(-4, -14, 4, -14) + linie(-4, -14, -4, -11) + linie(4, -14, 4, -11);
      return t;
    }
    case 'umschalter': return linie(-20, 0, -9, 0) + linie(-9, 0, 9, -9) + linie(9, -10, 20, -10) + linie(9, 10, 20, 10) + linie(9, 10, 9, 7);
    case 'potentiometer': return linie(-30, 0, -15, 0) + '<rect x="-15" y="-5" width="30" height="10"/>' + linie(15, 0, 30, 0) + pfeil(0, -20, 0, -5.5, 4);
    case 'npn': case 'pnp': {
      let t = '<circle cx="3" cy="0" r="13"/>' + linie(-20, 0, -4, 0) + linie(-4, -8, -4, 8) + linie(-4, -4, 10, -12) + linie(10, -12, 10, -20) + linie(-4, 4, 10, 12) + linie(10, 12, 10, 20);
      t += s.art === 'npn' ? '<polygon points="10,12 4.2,11.6 6.6,7.6" class="sp-voll"/>' : '<polygon points="-4,4 1.8,4.4 -0.6,8.4" class="sp-voll"/>';
      return t;
    }
    case 'leiste': {
      const ys = l.map((p) => p.y), o = Math.min(...ys) - 6, u = Math.max(...ys) + 6;
      return `<rect x="-10" y="${z(o)}" width="14" height="${z(u - o)}"/>` + l.map((p) => linie(-20, p.y, -10, p.y) + `<circle cx="-6" cy="${z(p.y)}" r="1.6" class="sp-voll"/><text x="7" y="${z(p.y + 3)}" class="sp-pin">${esc(p.name)}</text>`).join('');
    }
    default: {   // Kasten: ICs und Module ohne eigenes Zeichen
      const o = f.oben ?? -f.hoehe / 2, u = f.unten ?? f.hoehe / 2, h = (f.breite ?? 60) / 2;
      return `<rect x="${z(-h)}" y="${z(o)}" width="${z(2 * h)}" height="${z(u - o)}"/>` + l.map((p) => {
        const r = p.x > 0, x0 = r ? h : -h;
        return linie(x0, p.y, p.x, p.y) + `<text x="${z(r ? h + 4 : -h - 4)}" y="${z(p.y - 2)}" class="sp-pin" text-anchor="${r ? 'start' : 'end'}">${esc(p.name)}</text>`
          + (p.titel ? `<text x="${z(r ? h - 4 : -h + 4)}" y="${z(p.y + 3)}" class="sp-pintitel" text-anchor="${r ? 'end' : 'start'}">${esc(p.titel)}</text>` : '');
      }).join('');
    }
  }
}
// Lage der Beschriftung: links neben senkrechten Zeichen (Fachkunde 2, S. 152, Regel 3), über waagrechten Zeichen und über Kästen
function beschriftung(s) {
  const kz = s.kennzeichen ?? s.kennung, offen = !s.kennzeichen, zeilen = [[kz, 'sp-kz' + (offen ? ' sp-offen' : '')], [s.wert, 'sp-wert']].filter((t) => t[0]);
  const kasten = s.art === 'kasten' || s.art === 'leiste', senkrecht = (s.drehung === 90 || s.drehung === 270) && !kasten;
  const text = (x, y, anker, [t, k]) => `<text x="${z(x)}" y="${z(y)}" text-anchor="${anker}" class="${k}">${esc(t)}</text>`;
  if (senkrecht) { const r = s.art === 'npn' || s.art === 'pnp' ? 18 : 14; return zeilen.map((t, i) => text(s.x - r, s.y - 2 + i * 12, 'end', t)).join(''); }
  const halb = s.drehung === 90 || s.drehung === 270 ? s.form.breite / 2 : (kasten ? -(s.form.oben ?? -s.form.hoehe / 2) : 14);
  const oben = s.y - halb - 6;
  return zeilen.map((t, i) => text(s.x, oben - (zeilen.length - 1 - i) * 12, 'middle', t)).join('');
}
// m: Datenmodell. opt: { auswahl: Teil-Kennung, titel, druck: true (feste Farben und Schrift für Chrome ohne Fenster) }
export function schaltplanSvg(m, opt = {}) {
  const g = m.grenzen ?? { x: 0, y: 0, breite: 200, hoehe: 120 }, druck = !!opt.druck;
  const stil = `<style>
    .sp-linie, .sp-zeichen { fill: none; stroke: currentColor; stroke-width: 1.4; stroke-linecap: round; stroke-linejoin: round; }
    .sp-zeichen .sp-voll { fill: currentColor; } .sp-zeichen polygon { fill: none; } .sp-zeichen polygon.sp-voll { fill: currentColor; }
    .sp-zeichen .sp-wirk { stroke-dasharray: 2 2; }
    .sp-zeichen text { stroke: none; fill: currentColor; }
    text { font-family: ${druck ? 'Helvetica, Arial, sans-serif' : 'inherit'}; font-size: 10px; fill: currentColor; }
    .sp-kz { font-weight: 600; font-size: 11px; } .sp-offen { font-weight: 500; font-style: italic; } .sp-wert { opacity: .78; }
    .sp-pin { font-size: 8px; } .sp-pintitel { font-size: 7px; opacity: .78; } .sp-pol { font-size: 9px; }
    .sp-knoten { fill: currentColor; stroke: none; }
    .sp-schiene-text { font-size: 10px; font-weight: 600; }
    .sp-veraltet { stroke-dasharray: 4 3; }
    .sp-griff { fill: transparent; stroke: none; }
  </style>`;
  const leitungen = (m.leitungen ?? []).map((l) => `<polyline class="sp-linie${l.veraltet || l.quer ? ' sp-veraltet' : ''}" data-netz="${esc(l.netz)}" points="${l.weg.map(([x, y]) => `${z(x)},${z(y)}`).join(' ')}"/>`).join('');
  const knoten = (m.knoten ?? []).map(([x, y]) => `<circle class="sp-knoten" cx="${z(x)}" cy="${z(y)}" r="2.2"/>`).join('');
  const schienen = (m.leitungen ?? []).filter((l) => l.schiene).map((l) => {
    const q = m.symbole.find((s) => s.modell === 'spannungsquelle' && s.pins.some((p) => p.netz === l.netz));
    const t = l.schiene === 'plus' ? `+${q?.wert && q.wert !== '–' ? ` ${q.wert}` : ''}` : '−';
    return `<text class="sp-schiene-text" x="${z(l.weg[0][0] - 8)}" y="${z(l.weg[0][1] + 3.5)}" text-anchor="end">${esc(t)}</text>`;
  }).join('');
  const symbole = m.symbole.map((s) => {
    const r = Math.max(s.form.breite, s.form.hoehe) / 2 + 6;
    return `<g class="sp-symbol${opt.auswahl === s.teil ? ' on' : ''}" data-teil="${esc(s.teil)}"><title>${esc(`${s.kennzeichen ?? s.kennung} · ${s.name}${s.wert ? ` · ${s.wert}` : ''}${s.vergleich ? ` · Vergleich ${s.vergleich.quelle} ${s.vergleich.id} (${s.vergleich.stand})` : ''}`)}</title>`
      + `<g class="sp-zeichen" transform="translate(${z(s.x)} ${z(s.y)}) rotate(${s.drehung})">${zeichen(s)}</g>${beschriftung(s)}`
      + `<rect class="sp-griff" x="${z(s.x - r)}" y="${z(s.y - r)}" width="${z(2 * r)}" height="${z(2 * r)}"/></g>`;
  }).join('');
  const farbe = druck ? ' color="#111" style="background:#fff"' : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" class="sp-plan" viewBox="${z(g.x)} ${z(g.y)} ${z(g.breite)} ${z(g.hoehe)}" width="${z(g.breite)}" height="${z(g.hoehe)}"${farbe} role="img" aria-label="${esc(opt.titel ?? 'Schaltplan')}">${stil}`
    + `<g class="sp-leitungen">${leitungen}${knoten}${schienen}</g><g class="sp-symbole">${symbole}</g></svg>`;
}

// Blatt nach dem Vorbild Codex Micro (für die Doku je Aufbau): Rahmen mit Zonen (Zahlen oben und unten, Buchstaben an
// den Seiten), oben links Titel und Zeile, unten rechts das Schriftfeld mit Titel, Dokumentart, Sachnummer, Datum, Blatt, Erstellt, Geprüft, Status.
// Der Plan selbst (schaltplanSvg) sitzt maßstäblich im Zeichenfeld. kopf: { titel, unterzeile, dokumentart, sachnummer, datum, blatt, erstellt,
// geprueft, status, hinweis }. Angelehnt an EN 61082-1 und ISO 7200 (Schriftfeld), ohne Konformitätsnachweis: so steht es auch im Hinweis.
export function blattSvg(m, kopf = {}, opt = {}) {
  const B = 840, H = 594, rand = 16, innen = { x: rand + 14, y: rand + 14, b: B - 2 * rand - 28, h: H - 2 * rand - 28 };
  const zonenX = 8, zonenY = 6, sf = { b: 330, h: 74 }, sfx = innen.x + innen.b - sf.b, sfy = innen.y + innen.h - sf.h;
  const plan = schaltplanSvg(m, { ...opt, druck: opt.druck }).replace(/^<svg /, '<svg x="0" y="0" ');
  const g = m.grenzen ?? { x: 0, y: 0, breite: 200, hoehe: 120 };
  // Zeichenfeld: unter der Titelzeile, über Hinweis und Schriftfeld
  const feld = { x: innen.x + 12, y: innen.y + 48, b: innen.b - 24, h: innen.h - 48 - sf.h - 30 };
  const k = Math.min(feld.b / g.breite, feld.h / g.hoehe, 3.2), pb = g.breite * k, ph = g.hoehe * k;
  const px = feld.x + (feld.b - pb) / 2, py = feld.y + (feld.h - ph) / 2;
  const zahl = (i, y) => `<text x="${z(innen.x + (i + 0.5) * innen.b / zonenX)}" y="${z(y)}" text-anchor="middle" class="bl-zone">${i + 1}</text>`;
  const buch = (i, x) => `<text x="${z(x)}" y="${z(innen.y + (i + 0.5) * innen.h / zonenY + 3)}" text-anchor="middle" class="bl-zone">${'ABCDEFGH'[i]}</text>`;
  const striche = [...Array(zonenX - 1)].map((_, i) => { const x = innen.x + (i + 1) * innen.b / zonenX; return linie(x, rand, x, innen.y) + linie(x, innen.y + innen.h, x, H - rand); }).join('')
    + [...Array(zonenY - 1)].map((_, i) => { const y = innen.y + (i + 1) * innen.h / zonenY; return linie(rand, y, innen.x, y) + linie(innen.x + innen.b, y, B - rand, y); }).join('');
  const feldText = (x, y, w, titel, wert, fett = false) => `<text x="${z(x + 4)}" y="${z(y + 9)}" class="bl-klein">${esc(titel)}</text><text x="${z(x + 4)}" y="${z(y + 21)}" class="${fett ? 'bl-fett' : 'bl-wert'}">${esc(wert ?? '–')}</text>`;
  const c1 = sfx, c2 = sfx + 200, c3 = sfx + 262;
  const schriftfeld = `<g class="bl-sf"><rect x="${z(sfx)}" y="${z(sfy)}" width="${sf.b}" height="${sf.h}"/>${linie(sfx, sfy + 26, sfx + sf.b, sfy + 26)}${linie(sfx, sfy + 50, sfx + sf.b, sfy + 50)}${linie(c2, sfy, c2, sfy + sf.h)}${linie(c3, sfy + 26, c3, sfy + sf.h)}</g>`
    + feldText(c1, sfy + 1, 196, 'Titel', kopf.titel, true) + feldText(c2, sfy + 1, 128, 'Dokumentart', kopf.dokumentart ?? 'Stromlaufplan', true)
    + feldText(c1, sfy + 26, 196, 'Sachnummer', kopf.sachnummer) + feldText(c2, sfy + 26, 62, 'Datum', kopf.datum) + feldText(c3, sfy + 26, 66, 'Blatt', kopf.blatt ?? '1 / 1')
    + feldText(c1, sfy + 50, 196, 'Erstellt', kopf.erstellt ?? 'Ohmwerk, aus dem Aufbau') + feldText(c2, sfy + 50, 62, 'Geprüft', kopf.geprueft) + feldText(c3, sfy + 50, 66, 'Status', kopf.status ?? 'Entwurf');
  const farbe = opt.druck ? ' color="#111" style="background:#fff"' : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" class="bl-blatt" viewBox="0 0 ${B} ${H}"${farbe} role="img" aria-label="${esc(kopf.titel ?? 'Schaltplan')}">`
    + `<style>.bl-rahmen, .bl-sf rect, .bl-sf line, .bl-striche line { fill: none; stroke: currentColor; } .bl-rahmen { stroke-width: 1.6; } .bl-sf rect, .bl-sf line { stroke-width: 1.1; }
      .bl-striche line { stroke-width: .8; } text.bl-zone { font-size: 9px; } text.bl-titel { font-size: 15px; font-weight: 700; } text.bl-unter, text.bl-hinweis { font-size: 9px; }
      text.bl-klein { font-size: 7px; opacity: .8; } text.bl-wert { font-size: 10px; } text.bl-fett { font-size: 11px; font-weight: 700; } .bl-blatt text { fill: currentColor; font-family: ${opt.druck ? 'Helvetica, Arial, sans-serif' : 'inherit'}; }</style>`
    + `<rect class="bl-rahmen" x="${z(innen.x)}" y="${z(innen.y)}" width="${z(innen.b)}" height="${z(innen.h)}"/><g class="bl-striche">${striche}</g>`
    + [...Array(zonenX)].map((_, i) => zahl(i, rand + 10) + zahl(i, H - rand - 3)).join('') + [...Array(zonenY)].map((_, i) => buch(i, rand + 7) + buch(i, B - rand - 7)).join('')
    + `<text x="${z(innen.x + 14)}" y="${z(innen.y + 22)}" class="bl-titel">${esc(kopf.titel ?? '')}</text><text x="${z(innen.x + 14)}" y="${z(innen.y + 36)}" class="bl-unter">${esc(kopf.unterzeile ?? '')}</text>`
    + `<g transform="translate(${z(px)} ${z(py)}) scale(${z(k)})">${plan.replace(/ width="[^"]*" height="[^"]*"/, ` width="${z(g.breite)}" height="${z(g.hoehe)}"`)}</g>`
    + `<text x="${z(innen.x + 14)}" y="${z(sfy - 12)}" class="bl-hinweis">${esc(kopf.hinweis ?? 'Punkte verbinden Leitungen. Kreuzungen ohne Punkt sind getrennt. Darstellung angelehnt an ÖVE/ÖNORM EN 61082-1:2015-11, Schaltzeichen an IEC 60617, Kennbuchstaben an OVE EN IEC 81346-2:2020-11, Aderfarben an IEC 60757; kein Konformitätsnachweis.')}</text>`
    + schriftfeld + '</svg>';
}
