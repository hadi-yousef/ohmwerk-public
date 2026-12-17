// Was diese Engine mitbringt, für die Tests. Tests nehmen es von hier und setzen nichts davon fest voraus:
//  - beispiele: Ordner der erfundenen Beispiele. Die Referenz-Engine hat sie oben in beispiele/, eine neue Engine verschiebt sie nach tests/beispiele/
//    (LIESMICH, „Eine neue Engine daraus machen“, Schritt 2). Gestarteten Servern und Werkzeugen als ENGINE_BEISPIELE_ORDNER mitgeben.
//  - mit3dRender: Baustein 3D-Render an (engine.json → Bereich render, wie in werkzeuge/check.mjs). Ein Test, der ihn braucht, bekommt
//    { skip: !mit3dRender && 'Baustein 3D-Render aus' }; tests/stufen*.test.mjs lässt die Pflichtprüfung ohne ihn ganz weg.
// Sonnet, Mittel); Tests vergleichen mit diesem Wert, nie fest mit „opus, xhigh“.
// - mitLager, mitAssets, erster, zweiter: welche Bereiche engine.json einbaut. Eine Engine darf Lager
//    und Assets abwählen; Tests, die ihre Oberfläche brauchen, bekommen { skip: !mitLager && '…' } oder prüfen nur den Teil, der ohne sie geht.
//    erster ist der Bereich, den die App ohne ?bereich= öffnet (in der Referenz-Engine „lager“), zweiter ein anderer (dort „assets“).
// Fest vorausgesetzt war das nur in der Referenz-Engine grün; neue Engines fanden 5 (GabrielleEngine) und 4 rote Tests, 12.11.2026.
// Der Baukasten der Referenz-Engine prüft das bei jedem npm test an frischen Kopien (tests/neue-engine.test.mjs dort).
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..'), engine = JSON.parse(readFileSync(join(wurzel, 'engine.json'), 'utf8'));
export const beispiele = existsSync(join(wurzel, 'beispiele')) ? join(wurzel, 'beispiele') : join(wurzel, 'tests', 'beispiele');
export const mit3dRender = engine.bereiche?.some((b) => b.id === 'render') ?? false;
const bereiche = engine.bereiche ?? [];
export const mitLager = bereiche.some((b) => b.id === 'lager'), mitAssets = bereiche.some((b) => b.id === 'assets');
export const erster = bereiche[0], zweiter = bereiche.find((b) => b.id !== erster?.id);   // je { id, name, … }
export const vorgabe = { modell: engine.agent?.modell, denken: engine.agent?.denken ?? '' };
