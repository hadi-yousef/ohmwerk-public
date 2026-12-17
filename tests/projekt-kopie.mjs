// Kopie des Projekts für Tests, die einen eigenen Server aus einer Kopie starten (server-eltern, bremse, neustart).
// Kopiert werden alle Dateien, die Git kennt (auch neue, noch nicht committete, aber nichts, was .gitignore ausschließt), ohne die Testdateien selbst.
// Vorher kopierten die Tests eine feste Liste (server.mjs, package.json, werkzeuge/, public/): Band ein Werkzeug eine Datei aus einem anderen Ordner
// ein, startete die Kopie nicht (6 Tests rot in der Probe der Content Engine); und eine Python-Umgebung unter werkzeuge/ (1,6 GB, nicht in Git) wurde
// in jeden Test mitkopiert (Pflichtprüfung 5:45 statt 1:31 min, gemessen in der neuen Content Engine).
// Ohne Git (entpacktes ZIP eines Pakets) gilt eine feste Liste von Ordnern, die nie hineingehören.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';

const NIE = /^(ausgabe|\.build|build|dist|lager|assets|lernen|app\/\.build|app\/build)(\/|$)|(^|\/)(node_modules|\.git|\.venv|venv|__pycache__|\.DS_Store)(\/|$)/;
const OHNE_TESTS = /^tests\/.*\.test\.mjs$/;

// Liste der Dateien relativ zur Wurzel, mit „/“ (auch unter Windows)
export function projektDateien(wurzel) {
  const g = spawnSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: wurzel, encoding: 'utf8' });
  if (g.status === 0) return g.stdout.split('\0').filter(Boolean).filter((f) => existsSync(join(wurzel, f)));
  const aus = [], gehe = (d) => {
    for (const n of readdirSync(join(wurzel, d), { withFileTypes: true })) {
      const r = d ? `${d}/${n.name}` : n.name;
      if (NIE.test(r)) continue;
      if (n.isDirectory()) gehe(r); else if (n.isFile()) aus.push(r);
    }
  };
  gehe(''); return aus;
}

// ziel bekommt die Dateien; ohne: weiterer Ausdruck für Pfade, die wegbleiben sollen. Gibt die Zahl der Dateien zurück.
export function projektKopie(wurzel, ziel, { ohne } = {}) {
  let n = 0;
  for (const f of projektDateien(wurzel)) {
    if (OHNE_TESTS.test(f) || NIE.test(f) || (ohne && ohne.test(f))) continue;
    const q = join(wurzel, f); if (!statSync(q).isFile()) continue;
    mkdirSync(dirname(join(ziel, f)), { recursive: true }); cpSync(q, join(ziel, f)); n++;
  }
  return n;
}

