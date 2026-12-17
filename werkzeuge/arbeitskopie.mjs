// Arbeitskopie (git worktree) und Hauptordner (Meldung „Pflichtprüfung überspringt Python-Tests ohne .venv“, 18.11.2026).
// In einer Arbeitskopie fehlt, was nicht im Git liegt: die Python-Umgebung (.venv), node_modules. Tests, die danach suchen, überspringen dann, und die
// Pflichtprüfung war trotzdem grün. Jetzt:
//   · umgebungsPfad(wurzel, '.venv/bin/python3') nimmt die Umgebung der Arbeitskopie, sonst die des Hauptordners. Tests und Werkzeuge einer Engine fragen
//     ihre Umgebung so ab; dann prüft die Arbeitskopie dasselbe wie der Hauptordner.
//   · Die Pflichtprüfung ist rot, wenn ein Test wegen einer Umgebung übersprungen wurde, die auch über umgebungsPfad fehlt (werkzeuge/check-tests.mjs).
// Kein git-Aufruf: In einer Arbeitskopie ist .git eine Datei („gitdir: <haupt>/.git/worktrees/<name>“), dort steht in commondir der Weg zum gemeinsamen .git.
//   hauptOrdner(wurzel)                  → derselbe Ordner im Hauptordner des Repos, oder null (wurzel ist keine Arbeitskopie)
//   fehlendeUmgebungen(wurzel, weitere)  → [{ name, haupt }] Umgebungen, die es im Hauptordner gibt und hier nicht
//   umgebungsPfad(wurzel, rel)           → Pfad hier, sonst im Hauptordner (gibt es ihn nirgends: der Pfad hier)
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';

export function hauptOrdner(wurzel) {
  let d = resolve(wurzel);
  for (let i = 0; i < 40; i++) {
    const g = join(d, '.git');
    if (existsSync(g)) {
      try {
        if (statSync(g).isDirectory()) return null;   // der Hauptordner selbst
        const m = /^gitdir:\s*(.+?)\s*$/m.exec(readFileSync(g, 'utf8')); if (!m) return null;
        const gitdir = resolve(d, m[1]), zeiger = join(gitdir, 'commondir');
        if (!existsSync(zeiger)) return null;   // Untermodul, keine Arbeitskopie
        const gemeinsam = resolve(gitdir, readFileSync(zeiger, 'utf8').trim());
        return basename(gemeinsam) === '.git' ? join(dirname(gemeinsam), relative(d, resolve(wurzel))) : null;
      } catch { return null; }
    }
    const o = dirname(d); if (o === d) return null; d = o;
  }
  return null;
}
// Ordner mit Programmen und Paketen, die nicht im Git liegen. Eigene einer Engine: engine.json → pflicht.umgebungen (Liste von Pfaden im Projekt)
export const UMGEBUNGEN = ['.venv', 'venv', 'node_modules', 'werkzeuge/.venv', '3d/.venv'];
export function fehlendeUmgebungen(wurzel, weitere = []) {
  const h = hauptOrdner(wurzel); if (!h) return [];
  const namen = [...new Set([...UMGEBUNGEN, ...(Array.isArray(weitere) ? weitere.filter((x) => typeof x === 'string' && x) : [])])];
  return namen.filter((n) => existsSync(join(h, n)) && !existsSync(join(wurzel, n))).map((n) => ({ name: n, haupt: join(h, n) }));
}
export function umgebungsPfad(wurzel, rel) {
  const hier = join(wurzel, rel); if (existsSync(hier)) return hier;
  const h = hauptOrdner(wurzel);
  return h && existsSync(join(h, rel)) ? join(h, rel) : hier;
}
