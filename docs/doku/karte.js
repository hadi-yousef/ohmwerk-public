// Systemübersicht als PDF: kleine Zeichen-Maschine für Boxen und Pfeile, ohne Abhängigkeiten.
// Kästen sind HTML (Text bricht von selbst um), die Pfeile ein SVG darunter. Nach dem Setzen misst die Seite jeden Kasten
// und legt die Pfeile an seine Seiten. Probleme der Zeichnung (Text läuft über, Kästen überlappen, Pfeil läuft durch einen
// fremden Kasten, Beschriftung liegt auf einem Kasten) sammelt window.__probleme; bau.mjs gibt sie aus.
//
// Kasten:  { id, x, y, w, h?, art, form?, icon?, nr?, titel, marke?, text?, text2?, liste?, klein?, html?, klasse? }
// Gruppe:  { id, x, y, w, h, art, titel?, icon?, rechts?, unten?, gestrichelt? }
// Pfeil:   { von, nach, s: 'rl' (Seite am Start und am Ziel: l r t b), f1?, f2? (Stelle auf der Seite, 0 bis 1),
//            stil?: 'lesen' | 'klick', farbe?, beide?, via?: [[x, y] …], mx?, my?, mitte?, text?, tpos?, tdx?, tdy? }
(function () {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const probleme = (window.__probleme = window.__probleme || []);
  const melde = (t) => { probleme.push(t); };

  const ICONS = {
    mensch: '<circle cx="12" cy="8" r="3.6"/><path d="M5 20c1.2-3.7 3.9-5.6 7-5.6s5.8 1.9 7 5.6"/>',
    agent: '<rect x="4.5" y="8" width="15" height="11" rx="3.2"/><path d="M12 4.4V8"/><circle cx="12" cy="3.6" r="1"/><circle class="voll" cx="9.3" cy="13.4" r="1.2"/><circle class="voll" cx="14.7" cy="13.4" r="1.2"/>',
    verbund: '<circle cx="12" cy="12" r="3"/><circle cx="5" cy="5.5" r="1.8"/><circle cx="19" cy="5.5" r="1.8"/><circle cx="5" cy="18.5" r="1.8"/><circle cx="19" cy="18.5" r="1.8"/><path d="M6.4 6.8l3.3 3.1M17.6 6.8l-3.3 3.1M6.4 17.2l3.3-3.1M17.6 17.2l-3.3-3.1"/>',
    server: '<rect x="4" y="4" width="16" height="6.5" rx="1.6"/><rect x="4" y="13.5" width="16" height="6.5" rx="1.6"/><path d="M7.5 7.25h.01M7.5 16.75h.01"/>',
    mac: '<rect x="5" y="5" width="14" height="10" rx="1.6"/><path d="M3 18.5h18"/>',
    pc: '<rect x="3" y="4" width="18" height="12" rx="1.6"/><path d="M9 20h6M12 16v4"/>',
    handy: '<rect x="7" y="2.8" width="10" height="18.4" rx="2.6"/><path d="M11 18h2"/>',
    nas: '<ellipse cx="12" cy="6" rx="7" ry="2.6"/><path d="M5 6v12c0 1.45 3.1 2.6 7 2.6s7-1.15 7-2.6V6"/><path d="M5 12c0 1.45 3.1 2.6 7 2.6s7-1.15 7-2.6"/>',
    engine: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/>',
    fabrik: '<path d="M3 20.5h18"/><path d="M4 20.5V11l5 3v-3l5 3V6.5h4.5v14"/>',
    vorlage: '<path d="M12 4l8 4-8 4-8-4z"/><path d="M4 12l8 4 8-4"/><path d="M4 16l8 4 8-4"/>',
    wissen: '<path d="M4 5.5c2.2-1 5-1 8 .7 3-1.7 5.8-1.7 8-.7V19c-2.2-1-5-1-8 .7-3-1.7-5.8-1.7-8-.7z"/><path d="M12 6.2v13.5"/>',
    welt: '<circle cx="12" cy="12" r="8.5"/><ellipse cx="12" cy="12" rx="3.7" ry="8.5"/><path d="M3.5 12h17"/>',
    modell: '<rect x="7" y="7" width="10" height="10" rx="2"/><path d="M10 4v3M14 4v3M10 17v3M14 17v3M4 10h3M4 14h3M17 10h3M17 14h3"/>',
    schild: '<path d="M12 3l7 3v5.2c0 4.4-3 7.9-7 9.8-4-1.9-7-5.4-7-9.8V6z"/>',
    post: '<rect x="3.5" y="6" width="17" height="12" rx="2"/><path d="M4.2 7l7.8 6 7.8-6"/>',
    tabelle: '<rect x="4" y="5" width="16" height="14" rx="1.8"/><path d="M4 10h16M4 14.5h16M10 5v14"/>',
    kalender: '<rect x="4" y="5.5" width="16" height="14" rx="2"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>',
    schloss: '<rect x="5.5" y="10.5" width="13" height="9.5" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
    git: '<circle cx="7" cy="6" r="2"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="8" r="2"/><path d="M7 8v8M17 10c0 4.2-10 2.2-10 6"/>',
    haken: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    video: '<rect x="3.5" y="6" width="17" height="12" rx="2.6"/><path d="M10.5 9.5v5l4.3-2.5z"/>',
    chat: '<path d="M5.5 4.5h13a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H11l-4.5 3.5v-3.5h-1a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z"/>',
    bote: '<path d="M20.5 4L3.5 10.8l6.3 2.4 2.4 6.3z"/><path d="M9.8 13.2L20.5 4"/>',
    uhr: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    lupe: '<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/>',
    ordner: '<path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',
    paket: '<path d="M12 3l8 4v10l-8 4-8-4V7z"/><path d="M4 7l8 4 8-4M12 11v10"/>',
    archiv: '<path d="M3 5h18v4H3z"/><path d="M5 9v10h14V9M10 13h4"/>',
    stimme: '<rect x="9" y="3.5" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5"/>',
    stern: '<path d="M12 3.8l2.5 5.2 5.6.7-4.1 3.9 1 5.6-5-2.7-5 2.7 1-5.6-4.1-3.9 5.6-.7z"/>',
    pruefung: '<rect x="5" y="3.5" width="14" height="17" rx="2"/><path d="M8.5 9l1.6 1.6 3-3M8.5 15h7"/>',
    frage: '<circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.4a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.1-2.4 3.7M12 16.6h.01"/>',
    netz: '<circle cx="6" cy="6" r="1.5"/><circle cx="12" cy="6" r="1.5"/><circle cx="18" cy="6" r="1.5"/><circle cx="6" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="18" cy="12" r="1.5"/><circle cx="6" cy="18" r="1.5"/><circle cx="12" cy="18" r="1.5"/><circle cx="18" cy="18" r="1.5"/>',
    muell: '<path d="M5 7h14M9.5 7V5h5v2M7 7l1 12.5h8L17 7"/>',
  };
  const icon = (n) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n] || ''}</svg>`;

  // Fassung: „intern“ (alles) oder „extern“ (zensiert für Dritte). In „extern“ wird geheimer Text
  // nicht verdeckt, sondern ersetzt: Im PDF steht dort kein Zeichen mehr, nur ein Balken (.zb). Regeln in zensur.js.
  const ZENSIERT = window.FASSUNG === 'extern';
  // Texte schreibe ich selbst (kein Fremdinhalt): **fett**, `code`, [Text](https://…), Zeilenumbruch \n und [[geheim]].
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const balken = (text) => String(text).trim().split(/\s+/).filter(Boolean)
    .map((w) => `<span class="zb" style="width:${Math.max(1.1, w.length * 0.5).toFixed(2)}em"></span>`).join(' ');
  function fmt(s) {
    let t = String(s ?? '');
    const ablage = [];
    const merke = (html) => { ablage.push(html); return `\u0001${ablage.length - 1}\u0002`; };
    if (ZENSIERT) {
      for (const [alt, neu] of window.ERSATZ_EXTERN || []) t = t.split(alt).join(neu);
      for (const re of window.ENTFERNEN_EXTERN || []) t = t.replace(re, '');
      t = t.replace(/\[\[([\s\S]+?)\]\]/g, (_, x) => merke(balken(x)));
      t = t.replace(/\[([^\]]+)\]\(file:\/\/[^)\s]+\)/g, (_, x) => merke(balken(x)));
      t = t.replace(/`([^`]+)`/g, (_, x) => merke(balken(x)));
      for (const re of window.SCHWARZ_EXTERN || []) t = t.replace(re, (m) => merke(balken(m)));
    } else {
      t = t.replace(/\[\[([\s\S]+?)\]\]/g, '$1');
    }
    return esc(t)
      .replace(/\[([^\]]+)\]\(((?:https?|file):\/\/[^)\s]+)\)/g, '<a href="$2">$1</a>')
      .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
      .replace(/`(.+?)`/g, '<code>$1</code>')
      .replace(/\n/g, '<br>')
      .replace(/\u0001(\d+)\u0002/g, (_, i) => ablage[Number(i)]);
  }
  // Ganze Teile eines Kastens schwärzen: jedes Wort wird ein Balken, die Gliederung (Listen, Absätze) bleibt.
  function schwaerzen(el) {
    const gang = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const texte = []; while (gang.nextNode()) texte.push(gang.currentNode);
    for (const n of texte) {
      if (!n.nodeValue.trim()) continue;
      const span = document.createElement('span'); span.innerHTML = balken(n.nodeValue);
      n.replaceWith(span);
    }
    for (const a of el.querySelectorAll('a')) a.removeAttribute('href');
  }

  function kastenHtml(k) {
    const kl = ['k', 'a-' + (k.art || 'grau')];
    if (k.form) kl.push('f-' + k.form);
    if (k.klasse) kl.push(k.klasse);
    const st = [`left:${k.x}px`, `top:${k.y}px`, `width:${k.w}px`];
    if (k.h) st.push(`height:${k.h}px`);
    const nr = k.nr != null ? `<span class="k-nr">${esc(k.nr)}</span>` : '';
    const ic = k.icon ? `<span class="k-ic">${icon(k.icon)}</span>` : '';
    const kopf = (k.titel || nr || ic) ? `<div class="k-kopf">${nr}${ic}<span class="k-titel">${fmt(k.titel || '')}</span>${k.marke ? `<span class="k-marke">${fmt(k.marke)}</span>` : ''}</div>` : '';
    const text = [k.text, k.text2].filter(Boolean).map((t) => `<div class="k-text">${fmt(t)}</div>`).join('');
    const liste = k.liste ? `<ul class="k-liste">${k.liste.map((x) => `<li>${fmt(x)}</li>`).join('')}</ul>` : '';
    const klein = k.klein ? `<div class="k-klein">${fmt(k.klein)}</div>` : '';
    const geheim = k.geheim ? ` data-geheim="${k.geheim === true ? 'ja' : esc(k.geheim)}"` : '';
    const privat = k.privat ? ' data-privat="ja"' : '';
    return `<div class="${kl.join(' ')}" data-id="${esc(k.id)}"${geheim}${privat} style="${st.join(';')}">${kopf}${text}${liste}${k.html ? `<div class="k-html">${k.html}</div>` : ''}${klein}</div>`;
  }

  function gruppeHtml(g) {
    const kl = ['g', 'a-' + (g.art || 'grau')];
    if (g.gestrichelt) kl.push('gestrichelt');
    const tk = ['g-titel']; if (g.rechts) tk.push('rechts'); if (g.unten) tk.push('unten');
    const titel = g.titel ? `<div class="${tk.join(' ')}">${g.icon ? icon(g.icon) : ''}<span>${fmt(g.titel)}</span></div>` : '';
    return `<div class="${kl.join(' ')}" data-id="${esc(g.id || '')}" style="left:${g.x}px;top:${g.y}px;width:${g.w}px;height:${g.h}px">${titel}</div>`;
  }

  // Wege
  function anker(r, seite, f) {
    const t = f == null ? 0.5 : f;
    if (seite === 'l') return [r.x, r.y + r.h * t];
    if (seite === 'r') return [r.x + r.w, r.y + r.h * t];
    if (seite === 't') return [r.x + r.w * t, r.y];
    return [r.x + r.w * t, r.y + r.h];
  }
  const waag = (s) => s === 'l' || s === 'r';
  function wegPunkte(a, sa, b, sb, k) {
    if (k.via) return [a, ...k.via, b];
    const [x1, y1] = a, [x2, y2] = b;
    const m = k.mitte != null ? k.mitte : 0.5;
    if (waag(sa) && waag(sb)) {
      if (Math.abs(y1 - y2) < 1.5) return [a, [x2, y1]];
      const mx = k.mx != null ? k.mx : x1 + (x2 - x1) * m;
      return [a, [mx, y1], [mx, y2], b];
    }
    if (!waag(sa) && !waag(sb)) {
      if (Math.abs(x1 - x2) < 1.5) return [a, [x1, y2]];
      const my = k.my != null ? k.my : y1 + (y2 - y1) * m;
      return [a, [x1, my], [x2, my], b];
    }
    if (waag(sa)) return [a, [x2, y1], b];
    return [a, [x1, y2], b];
  }
  function pfad(p, r) {
    let d = `M${p[0][0]},${p[0][1]}`;
    for (let i = 1; i < p.length - 1; i++) {
      const [x0, y0] = p[i - 1], [x1, y1] = p[i], [x2, y2] = p[i + 1];
      const l1 = Math.hypot(x1 - x0, y1 - y0), l2 = Math.hypot(x2 - x1, y2 - y1);
      const rr = Math.min(r, l1 / 2, l2 / 2);
      if (rr < 0.5 || !l1 || !l2) { d += ` L${x1},${y1}`; continue; }
      d += ` L${x1 - ((x1 - x0) / l1) * rr},${y1 - ((y1 - y0) / l1) * rr} Q${x1},${y1} ${x1 + ((x2 - x1) / l2) * rr},${y1 + ((y2 - y1) / l2) * rr}`;
    }
    const e = p[p.length - 1];
    return d + ` L${e[0]},${e[1]}`;
  }
  const laenge = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  function punktBei(p, t) {
    const gesamt = p.slice(1).reduce((s, q, i) => s + laenge(p[i], q), 0);
    let rest = gesamt * t;
    for (let i = 1; i < p.length; i++) {
      const l = laenge(p[i - 1], p[i]);
      if (rest <= l) { const f = l ? rest / l : 0; return [p[i - 1][0] + (p[i][0] - p[i - 1][0]) * f, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * f]; }
      rest -= l;
    }
    return p[p.length - 1];
  }
  function mitteLaengstes(p) {
    let best = -1, bi = 1;
    for (let i = 1; i < p.length; i++) { const l = laenge(p[i - 1], p[i]); if (l > best) { best = l; bi = i; } }
    return [(p[bi - 1][0] + p[bi][0]) / 2, (p[bi - 1][1] + p[bi][1]) / 2];
  }

  // Prüfungen
  const schneidet = (a, b, rand) => a.x + rand < b.x + b.w && b.x + rand < a.x + a.w && a.y + rand < b.y + b.h && b.y + rand < a.y + a.h;
  function segmentDurch(a, b, r, rand) {   // Liang-Barsky gegen das um „rand“ verkleinerte Rechteck
    const x0 = r.x + rand, y0 = r.y + rand, x1 = r.x + r.w - rand, y1 = r.y + r.h - rand;
    if (x1 <= x0 || y1 <= y0) return false;
    let t0 = 0, t1 = 1; const dx = b[0] - a[0], dy = b[1] - a[1];
    for (const [p, q] of [[-dx, a[0] - x0], [dx, x1 - a[0]], [-dy, a[1] - y0], [dy, y1 - a[1]]]) {
      if (p === 0) { if (q < 0) return false; continue; }
      const t = q / p;
      if (p < 0) { if (t > t1) return false; if (t > t0) t0 = t; } else { if (t < t0) return false; if (t < t1) t1 = t; }
    }
    return t1 - t0 > 1e-6;
  }

  let zaehler = 0;
  function karte(buehne, spec) {
    const nr = ++zaehler;
    const seite = buehne.closest('.seite')?.dataset.nr || '?';
    const W = buehne.clientWidth, H = buehne.clientHeight;
    buehne.insertAdjacentHTML('beforeend', (spec.gruppen || []).map(gruppeHtml).join('') + (spec.knoten || []).map(kastenHtml).join(''));
    if (ZENSIERT) {   // geheim: Text, Listen, Zusatz; geheim 'liste': nur Listen und Zusatz; geheim 'alles': auch die Marke; privat: alles samt Titel
      const TEILE = { ja: '.k-text, .k-liste, .k-html, .k-klein', liste: '.k-liste, .k-html', alles: '.k-text, .k-liste, .k-html, .k-klein, .k-marke' };
      for (const el of buehne.querySelectorAll('[data-geheim]')) el.querySelectorAll(TEILE[el.dataset.geheim] || TEILE.ja).forEach(schwaerzen);
      for (const el of buehne.querySelectorAll('[data-privat]')) el.querySelectorAll('.k-titel, .k-marke, .k-text, .k-liste, .k-html, .k-klein').forEach(schwaerzen);
    }
    const rechteck = new Map();
    for (const el of buehne.querySelectorAll('[data-id]')) {
      if (!el.dataset.id) continue;
      if (rechteck.has(el.dataset.id)) melde(`Seite ${seite}: Kennung ${el.dataset.id} doppelt`);
      rechteck.set(el.dataset.id, { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight, el, gruppe: el.classList.contains('g') });
    }
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'kanten'); svg.setAttribute('width', W); svg.setAttribute('height', H); svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const farben = ['grau', 'orange', 'blau', 'gruen', 'lila', 'rot', 'pink', 'tuerkis'];
    svg.innerHTML = '<defs>' + farben.map((f) => `<marker id="m${nr}-${f}" viewBox="0 0 10 10" refX="8.6" refY="5" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto-start-reverse"><path d="M1.2,1.3 L9,5 L1.2,8.7 Z" class="spitze s-${f}"/></marker>`).join('') + '</defs>';
    buehne.prepend(svg);

    const wege = [];
    for (const k of spec.kanten || []) {
      const A = rechteck.get(k.von), B = rechteck.get(k.nach);
      if (!A || !B) { melde(`Seite ${seite}: Pfeil ${k.von} → ${k.nach}: Kasten fehlt`); continue; }
      const s = k.s || 'rl';
      const a = anker(A, s[0], k.f1), b = anker(B, s[1], k.f2);
      const p = wegPunkte(a, s[0], b, s[1], k);
      const farbe = k.stil === 'klick' ? 'orange' : (k.farbe || 'grau');
      const el = document.createElementNS(NS, 'path');
      el.setAttribute('d', pfad(p, k.radius != null ? k.radius : 8));
      el.setAttribute('class', ['kante', k.stil || '', 'c-' + farbe, k.dick ? 'dick' : ''].filter(Boolean).join(' '));
      if (k.pfeil !== false) el.setAttribute('marker-end', `url(#m${nr}-${farbe})`);
      if (k.beide) el.setAttribute('marker-start', `url(#m${nr}-${farbe})`);
      svg.appendChild(el);
      wege.push({ k, p });
      if (k.text) {
        const pos = k.tpos != null ? punktBei(p, k.tpos) : mitteLaengstes(p);
        const t = document.createElement('div');
        t.className = 'kt' + (k.stil === 'klick' ? ' kt-klick' : '');
        t.innerHTML = fmt(k.text);
        t.style.left = (pos[0] + (k.tdx || 0)) + 'px';
        t.style.top = (pos[1] + (k.tdy || 0)) + 'px';
        buehne.appendChild(t);
      }
    }

    // Prüfen
    const kaesten = [...rechteck.entries()].filter(([, r]) => !r.gruppe);
    for (const [id, r] of rechteck) {
      if (r.x < -0.5 || r.y < -0.5 || r.x + r.w > W + 0.5 || r.y + r.h > H + 0.5) melde(`Seite ${seite}: ${id} ragt aus der Bühne (${r.x}, ${r.y}, ${r.w} × ${r.h})`);
      if (r.el.scrollHeight > r.el.clientHeight + 1 || r.el.scrollWidth > r.el.clientWidth + 1) melde(`Seite ${seite}: Text in ${id} läuft über (${r.el.scrollWidth} × ${r.el.scrollHeight} statt ${r.el.clientWidth} × ${r.el.clientHeight})`);
    }
    for (let i = 0; i < kaesten.length; i++) for (let j = i + 1; j < kaesten.length; j++) {
      if (schneidet(kaesten[i][1], kaesten[j][1], 1)) melde(`Seite ${seite}: ${kaesten[i][0]} und ${kaesten[j][0]} überlappen`);
    }
    for (const { k, p } of wege) {
      for (const [id, r] of kaesten) {
        if (id === k.von || id === k.nach) continue;
        for (let i = 1; i < p.length; i++) if (segmentDurch(p[i - 1], p[i], r, 2)) { melde(`Seite ${seite}: Pfeil ${k.von} → ${k.nach} läuft durch ${id}`); break; }
      }
    }
    for (const el of buehne.querySelectorAll('.kt')) {
      const r = { x: el.offsetLeft - el.offsetWidth / 2, y: el.offsetTop - el.offsetHeight / 2, w: el.offsetWidth, h: el.offsetHeight };
      for (const [id, b] of kaesten) if (schneidet(r, b, 0.5)) melde(`Seite ${seite}: Beschriftung „${el.textContent}“ liegt auf ${id}`);
    }
  }

  const linie = (stil) => {
    const farbe = stil === 'klick' ? 'orange' : 'grau';
    return `<svg width="34" height="10" viewBox="0 0 34 10"><path d="M2 5H28" class="kante ${stil || ''} c-${farbe}"/><path d="M27 1.6L33.5 5L27 8.4Z" class="spitze s-${farbe}"/></svg>`;
  };
  const LINIEN = [['', 'liefert, schickt'], ['lesen', 'liest nur'], ['klick', ZENSIERT ? 'nur auf Klick oder Anweisung des Nutzers' : 'nur auf deinen Klick oder dein Wort']];
  const legende = () => `<div class="legende">${LINIEN.map(([s, t]) => `<span>${linie(s)}${t}</span>`).join('')}</div>`;

  // Seiten mit nurIntern fehlen in „extern“, nurExtern fehlen intern; s.extern ersetzt Felder in „extern“
  const seitenFiltern = (alle) => alle.filter((s) => (ZENSIERT ? !s.nurIntern : !s.nurExtern)).map((s) => (ZENSIERT && s.extern ? { ...s, ...s.extern } : s));
  // start, gesamt: mehrere Teile in einem PDF fortlaufend zählen (externe Fassung); dok: Fußzeile des Teils
  function seitenBauen(alle, { start = 0, gesamt = null, dok = window.DOK } = {}) {
    const seiten = seitenFiltern(alle);
    seiten.forEach((s, i) => { s.__nr = start + i + 1; });
    const fussText = ZENSIERT ? (dok?.fussExtern || 'Vertraulich · extern') : (dok?.fussIntern || 'Stand 20.11.2026 · intern');
    const summe = gesamt || start + seiten.length;
    seiten.forEach((s) => {
      const nr = s.__nr;
      const sec = document.createElement('section');
      sec.className = 'seite' + (s.klasse ? ' ' + s.klasse : '');
      sec.id = 's' + nr; sec.dataset.nr = String(nr);
      const kopf = s.titel && !s.ohneKopf ? `<header class="kopf"><div><h1>${fmt(s.titel)}</h1>${s.untertitel ? `<p>${fmt(s.untertitel)}</p>` : ''}</div>${s.kapitel ? `<span class="kapitel">${fmt(s.kapitel)}</span>` : ''}</header>` : '';
      const fuss = `<footer class="fuss"><span>${fmt(fussText)}</span>${s.legende === false ? '<span></span>' : legende()}<span>Seite ${nr} von ${summe}</span></footer>`;
      sec.innerHTML = `${kopf}<div class="buehne"></div>${fuss}`;
      document.body.appendChild(sec);
      const b = sec.querySelector('.buehne');
      if (s.html) b.insertAdjacentHTML('beforeend', typeof s.html === 'function' ? s.html(seiten) : s.html);
      if (s.knoten || s.kanten || s.gruppen) karte(b, s);
      for (const el of b.querySelectorAll('.pruefe')) {   // freie HTML-Teile (Tabellen): dürfen nicht unten aus der Bühne ragen
        if (el.getBoundingClientRect().bottom > b.getBoundingClientRect().bottom + 1) melde(`Seite ${nr}: Inhalt ragt unten aus der Bühne (${Math.round(el.getBoundingClientRect().bottom - b.getBoundingClientRect().bottom)} px)`);
      }
      for (const el of b.querySelectorAll('.projekte, .quellen')) {
        if (el.scrollWidth > el.clientWidth + 1) melde(`Seite ${nr}: Spalten laufen über (${el.scrollWidth} statt ${el.clientWidth} breit)`);
      }
    });
    return seiten.length;
  }

  Object.assign(window, { icon, fmt, esc, karte, legende, linie, seitenBauen, seitenFiltern, balken, schwaerzen, ZENSIERT });
})();
