// Adresse des Agenten-Dienstes (aus server.mjs herausgezogen): Server und Tests nehmen dieselbe Regel.
// Socket im Ordner der Gespräche; ist der Pfad zu lang für einen Socket (macOS: 104 Byte, hier gilt 100), im Temp-Ordner, ist auch der zu
// lang (TMPDIR in einem tiefen Ordner), in /tmp; Windows: Pipe. Der Name im Temp-Ordner hängt vom Ordner der Gespräche ab (zwei Engines stoßen sich nicht).
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export function adresse(ordner) {
  const name = `engine-dienst-${createHash('sha256').update(ordner).digest('hex').slice(0, 16)}`;
  if (process.platform === 'win32') return `\\\\.\\pipe\\${name}`;
  return [join(ordner, 'dienst.sock'), join(tmpdir(), `${name}.sock`), `/tmp/${name}.sock`].find((p) => Buffer.byteLength(p) <= 100);
}
