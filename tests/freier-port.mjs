// Freier Port für den Server eines Tests: Das System vergibt ihn (Port 0), darum bekommt jede Testdatei ihren eigenen.
// Vorher würfelte jede Datei in einem festen Bereich, und die Bereiche überlappten sich (bestand 3290–3349 mit agent, agent-codex und agent-sicht).
// node --test lässt die Dateien gleichzeitig laufen: Traf ein Test den Port eines anderen, sprach er mit dessen Server und fand seine Daten nicht.
import { createServer } from 'node:net';

export const freierPort = () => new Promise((ok, fehler) => {
  const s = createServer(); s.on('error', fehler);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); });
});
