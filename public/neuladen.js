// Hinweis „Neue Fassung – neu laden“. Nach `node werkzeuge/neustart.mjs`
// läuft der Web-Server mit neuem Code, die offene Oberfläche aber noch mit dem alten, bis man neu lädt (⌘R, „Ansicht › Neu laden“). Darum fragt
// die Seite alle 15 s den Stand des Neustarts ab (GET /api/app/neustart, nur lesen). Hat der Web-Server eine neue Prozessnummer, erscheint
// oben ein kleiner Hinweis mit „Neu laden“ und „Später“. „Später“ blendet ihn bis zum nächsten Neustart aus. Nichts lädt ungefragt neu.
const TAKT = 15000;
let bekannt = null, gezeigt = null;

async function webPid() {
  try { const r = await fetch('/api/app/neustart', { cache: 'no-store' }); return r.ok ? (await r.json())?.web?.pid ?? null : null; } catch { return null; }
}

function stil() {
  if (document.getElementById('vl-nl-stil')) return;
  const s = document.createElement('style'); s.id = 'vl-nl-stil';
  s.textContent = `.vl-nl{position:fixed;top:10px;left:50%;transform:translateX(-50%);z-index:80;display:flex;align-items:center;gap:8px;padding:5px 6px 5px 14px;
    border-radius:12px;background:var(--f1);color:var(--ink);border:1px solid var(--l);box-shadow:0 8px 28px rgba(0,0,0,.22);font-size:13px;white-space:nowrap}
    .vl-nl b{font-weight:600}.vl-nl button{height:26px;padding:0 11px;border-radius:8px;border:0;font:inherit;cursor:pointer}
    .vl-nl-ja{background:var(--akz);color:#fff}.vl-nl-nein{background:transparent;color:var(--ink2)}.vl-nl-nein:hover{background:var(--f2)}`;
  document.head.append(s);
}

function zeigen(pid) {
  if (document.querySelector('.vl-nl')) return;
  stil(); gezeigt = pid;
  const d = document.createElement('div'); d.className = 'vl-nl'; d.setAttribute('role', 'status');
  d.innerHTML = '<span><b>Neue Fassung der Engine.</b> Neu laden, damit die Oberfläche sie nutzt.</span><button class="vl-nl-ja" type="button">Neu laden</button><button class="vl-nl-nein" type="button">Später</button>';
  d.querySelector('.vl-nl-ja').onclick = () => location.reload();
  d.querySelector('.vl-nl-nein').onclick = () => { bekannt = gezeigt; d.remove(); };
  document.body.append(d);
}

export function neuladenBeobachten() {
  (async () => {
    bekannt = await webPid();
    setInterval(async () => { const p = await webPid(); if (!p) return; if (bekannt === null) bekannt = p; else if (p !== bekannt) zeigen(p); }, TAKT);
  })();
}
neuladenBeobachten();
