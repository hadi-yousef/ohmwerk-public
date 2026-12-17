// Der Testserver darf erst Kinder starten, wenn Windows ihn dem Job zugeordnet hat.
import { spawn } from 'node:child_process';
import { readSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// Die ganze erste Zeile lesen (Startzeichen des Jobs samt Zeilenende, auch mit Bytemarke davor): Was danach kommt, ist der
// Fenster-Schlüssel der Probe für den Server und bleibt für ihn in der Standardeingabe.
{ const b = Buffer.alloc(1); let n = 0; do { if (readSync(0, b, 0, 1, null) !== 1) process.exit(1); n++; } while (b[0] !== 10 && n < 64); }
if (process.argv[2] === '--prueflauf') {
  const argumente = JSON.parse(process.env.PROBENJOB_ARGUMENTE);
  delete process.env.PROBENJOB_ARGUMENTE;
  const lauf = spawn(process.execPath, argumente, { stdio: ['ignore', 'inherit', 'inherit'] });
  lauf.once('exit', (code) => { process.exitCode = code ?? 1; });
} else {
  process.argv.splice(1, 1);
  await import(pathToFileURL(process.argv[1]).href);
}
