// Quelle eines Pakets (Mac-Paket E-023, Windows-Paket E-022): der committete Stand der Engine aus Git (git archive HEAD), nie der
// Arbeitsordner. So kommt nur hinein, was in Git steht: keine Daten aus ausgabe/, lager/, assets/, keine Bau-Reste, nichts Uncommittetes.
// Ohne Hülle und Tests (das Paket braucht sie nicht zum Laufen), ohne docs/. Was sonst noch fehlen soll: engine.json → paket.ohne (Liste von Pfaden).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

// public/uebergang.js: alte Namen der Brücke zur Mac-Hülle, nur für schon eingebaute Apps am eigenen Rechner (ein Paket bringt seine neue Hülle mit)
export const IMMER_OHNE = ['app', 'tests', 'docs', 'ausgabe', 'public/uebergang.js', 'windows/huelle.cs', 'windows/installer.iss', 'windows/bauen.ps1', 'windows/probe.ps1', 'windows/werkzeuge.json'];

// Schreibt den Stand von HEAD nach ziel/ und gibt { commit, dateien } zurück; wirft bei Fehlern (kein Git, nichts committet)
export function quelleAusGit(wurzel, ziel, { ohne = [] } = {}) {
  const git = (a, o = {}) => spawnSync('git', a, { cwd: wurzel, maxBuffer: 1 << 30, ...o });
  const commit = git(['rev-parse', 'HEAD'], { encoding: 'utf8' });
  if (commit.status !== 0) throw new Error(`kein Git-Stand in ${wurzel}: ${String(commit.stderr).trim()}`);
  const prefix = git(['rev-parse', '--show-prefix'], { encoding: 'utf8' }).stdout.trim();   // die Engine kann ein Unterordner sein (Referenz-Engine: vorlage/)
  // von der Wurzel des Repos aus: Im Unterordner nimmt git archive nur Pfade unter diesem Unterordner des Baums (vorlage/vorlage/…), das Archiv war leer
  const oben = git(['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).stdout.trim();
  const tar = git(['archive', '--format=tar', `HEAD:${prefix}`], { cwd: oben });
  if (tar.status !== 0) throw new Error(`git archive: ${String(tar.stderr).trim()}`);
  mkdirSync(ziel, { recursive: true });
  const x = spawnSync('tar', ['-x', '-f', '-', '-C', ziel], { input: tar.stdout, maxBuffer: 1 << 30 });
  if (x.status !== 0) throw new Error(`tar: ${String(x.stderr).trim()}`);
  let eigene = []; try { eigene = JSON.parse(readFileSync(join(ziel, 'engine.json'), 'utf8')).paket?.ohne ?? []; } catch { /* ohne engine.json prüft der Aufrufer */ }
  for (const p of [...IMMER_OHNE, ...eigene, ...ohne]) if (typeof p === 'string' && p && !p.includes('..') && existsSync(join(ziel, p))) rmSync(join(ziel, p), { recursive: true, force: true });
  return { commit: commit.stdout.trim() };
}
