// Symbol der Referenz-Engine erkennen, in der App (app/icon.swift) und im Browser-Tab (public/favicon.png). Regel 7 der Pflichtprüfung.
// app/icon.swift. Vorher prüfte die Pflichtprüfung nur app/icon.swift, und neue Engines zeigten im Tab weiter die Stimmgabel.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// SHA-256 von public/favicon.png der Referenz-Engine (Stimmgabel, 64 px, aus app/icon.swift; neu gezeichnet byte-gleich, gemessen am 13.11.2026).
// Ändert sich das Symbol der Referenz-Engine, meldet der Baukasten (tests/baukasten.test.mjs), dass dieser Wert nachgezogen werden muss.
export const STIMMGABEL_TAB = '3d440e4f2709f72adb1dccec5a95d7f57087511e3c2b176c0a81c30cf51ddd71';

export const stimmgabelInApp = (wurzel) => { const f = join(wurzel, 'app', 'icon.swift'); return existsSync(f) && readFileSync(f, 'utf8').includes('„Referenz Engine“'); };
export const stimmgabelImTab = (wurzel, sha = STIMMGABEL_TAB) => { const f = join(wurzel, 'public', 'favicon.png'); return existsSync(f) && createHash('sha256').update(readFileSync(f)).digest('hex') === sha; };
