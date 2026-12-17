// keine Änderung: Sie rufen fetch wie bisher.
// Woher der Schlüssel kommt:
//   App (Mac, Windows): Die Hülle setzt window.__engineFenster, bevor die Seite lädt (nur für die eigene Seite /app/). Hier gelesen und sofort entfernt.
//   Browser:            Die Engine antwortet 403 mit dem Kopf „X-Engine-Fenster: fehlt“. Dann fragt die Seite in einem Blatt einmal nach dem Code (Terminal der Engine
//                       oder in der App: Ansicht › Code für den Browser) und tauscht ihn gegen einen eigenen Schlüssel. Er bleibt im Speicher dieses
//                       Tabs (sessionStorage gilt je Adresse mit Port, nicht für andere Engines) bis der Tab schließt oder die Engine neu startet.
(() => {
  if (window.__engineFensterDa) return; window.__engineFensterDa = true;
  const KOPF = 'X-Engine-Fenster', ORT = 'engine-fenster';
  let schluessel = '';
  try { if (typeof window.__engineFenster === 'string') schluessel = window.__engineFenster; delete window.__engineFenster; } catch { /* nicht gesetzt */ }
  const ausHuelle = !!schluessel;
  if (!schluessel) try { schluessel = sessionStorage.getItem(ORT) || ''; } catch { /* kein Speicher */ }
  const echt = window.fetch.bind(window);
  const eigen = (u) => { try { return new URL(u, location.href).origin === location.origin; } catch { return false; } };

  let abgelehnt = false, laeuft = null;
  // Laden, Sichern einer Notiz), öffnen keinen Dialog. Browser ohne diese Auskunft fragen immer.
  const selbstGetan = () => (navigator.userActivation ? navigator.userActivation.isActive : true);
  // Code gegen Schlüssel tauschen, in einem Blatt statt prompt und alert. Aussehen wie
  // blatt.js (dieselben Klassen aus websites.css und vorlage.css), aber ein eigenes kleines Blatt: Dieses Skript lädt vor allen Modulen, und die
  // erste schreibende Anfrage kommt oft aus einem schon offenen Blatt (etwa „Neuer Eintrag“). Über dem muss es stehen, ohne es zu schließen.
  // Ein falscher Code bleibt im Blatt stehen und lässt sich gleich noch einmal eingeben. Abbrechen, Esc oder ein Klick auf den Schleier:
  // Das Fenster bleibt zum Ansehen, neu laden fragt wieder. Gibt den Schlüssel zurück oder '' (abgebrochen).
  function codeBlatt() {
    return new Promise((fertig) => {
      const vorher = document.activeElement, schleier = document.createElement('div'), b = document.createElement('div');
      schleier.className = 'web-schleier vl-schleier'; b.className = 'web-blatt vl-blatt';
      b.setAttribute('role', 'dialog'); b.setAttribute('aria-modal', 'true'); b.setAttribute('aria-labelledby', 'fenster-code-titel');
      b.innerHTML = '<h2 id="fenster-code-titel">Browser-Fenster freischalten</h2>'
        + '<p>Dieses Fenster darf noch nichts ändern. Den Code zeigt das Terminal der Engine, in der App steht er unter Ansicht › Code für den Browser. Ohne Code bleibt das Fenster zum Ansehen.</p>'
        + '<div class="web-feld"><label for="fenster-code">Code</label><input class="web-ein" id="fenster-code" autocomplete="off" spellcheck="false"></div>'
        + '<p class="vl-blatt-fehler" hidden></p>'
        + '<div class="web-knoepfe"><button type="button" class="kn" data-zu>Abbrechen</button><button type="button" class="kn haupt" data-ok>Freischalten</button></div>';
      document.body.append(schleier, b);
      const ein = b.querySelector('input'), fehler = b.querySelector('.vl-blatt-fehler'), ok = b.querySelector('[data-ok]');
      let offen = true;
      const zu = (s) => { if (!offen) return; offen = false; removeEventListener('keydown', taste, true); schleier.remove(); b.remove(); try { vorher?.focus?.(); } catch { /* weg */ } fertig(s); };
      const zeige = (t) => { fehler.textContent = t; fehler.hidden = false; ok.disabled = false; ein.focus(); ein.select(); };
      async function los() {
        const code = ein.value.trim();
        if (!code) return zeige('Gib den Code ein.');
        ok.disabled = true; fehler.hidden = true;
        let r, d;
        try { r = await echt('/api/app/fenster/koppeln', { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) }); d = await r.json().catch(() => ({})); }
        catch { if (offen) zeige('Die Engine antwortet nicht. Läuft sie noch?'); return; }
        if (!offen) return;
        if (!r.ok || !d.schluessel) return zeige(d.fehler || 'Der Code stimmt nicht.');
        zu(d.schluessel);
      }
      // Enter und Esc gehören diesem Blatt: auf window und vor allen anderen, damit ein offenes Blatt darunter (blatt.js hört auf document) sie nicht bekommt
      function taste(e) {
        if (e.key !== 'Escape' && e.key !== 'Enter') return;
        e.preventDefault(); e.stopImmediatePropagation();
        if (e.key === 'Escape') zu(''); else if (!ok.disabled) los();
      }
      addEventListener('keydown', taste, true);
      schleier.onclick = () => zu(''); b.querySelector('[data-zu]').onclick = () => zu(''); ok.onclick = los;
      ein.focus();
    });
  }
  function koppeln() {
    if (abgelehnt || ausHuelle) return Promise.resolve(false);
    laeuft ??= codeBlatt().then((s) => {
      if (!s) { abgelehnt = true; return false; }
      schluessel = s; try { sessionStorage.setItem(ORT, schluessel); } catch { /* bleibt nur im Speicher der Seite */ }
      return true;
    }).catch(() => false).finally(() => { laeuft = null; });
    return laeuft;
  }

  window.fetch = async (ein, opt) => {
    const anfrage = typeof Request !== 'undefined' && ein instanceof Request ? ein : null;
    const methode = String(opt?.method ?? anfrage?.method ?? 'GET').toUpperCase();
    if (methode === 'GET' || methode === 'HEAD' || !eigen(anfrage ? anfrage.url : String(ein))) return echt(ein, opt);
    const senden = () => {
      const kopf = new Headers(opt?.headers ?? anfrage?.headers ?? {});
      if (schluessel) kopf.set(KOPF, schluessel);
      return echt(anfrage ? anfrage.clone() : ein, { ...opt, headers: kopf });
    };
    let r = await senden();
    if (r.status === 403 && r.headers.get(KOPF) === 'fehlt' && !opt?.keepalive && document.visibilityState !== 'hidden' && (laeuft || selbstGetan()) && await koppeln()) r = await senden();
    return r;
  };
})();
