// Schutz fremder und privater Arbeiten: Fremdes Material ohne Lizenz und Privates verlässt den Mac
// nie über die Engine – nicht in den Codex-Eingang (tools/ablage.mjs) und nicht in einen Upload (tools/posten.mjs). Bisher hielt das nur
// der Zufall auf (die Arbeit stand in keiner Lieferliste). Erkannt wird nur an festen Zeichen, nie an freiem Text:
//   · Kennung beginnt mit „fremd-“ (auch „3d-fremd-…“): so heißen fremde Modelle (3d/blender/bauteile/fremd-*) und ihre Arbeiten
//     (ausgabe/aufnahmen/fremd-*), .gitignore schließt sie aus;
//   · Titel endet auf „ · privat“: so kennzeichnen Werkstatt-Arbeiten ihren Schutz in film/stand.json;
//   · privat: true in den Daten.
// Ein Film über Privatsphäre („Privatsphäre im Netz“) oder Fremdwörter („fremdwoerter“) ist damit nicht betroffen.
export function schutzGrund({ id, titel, privat } = {}) {
  if (privat === true) return 'privat, nur für den eigenen Gebrauch';
  if (/^(?:3d-)?fremd-/.test(String(id ?? ''))) return 'fremdes Material ohne Lizenz (Kennung „fremd-…“)';
  if (/\s·\s*privat\s*$/i.test(String(titel ?? ''))) return 'als privat gekennzeichnet („· privat“)';
  return null;
}

// Ordner der Ablage und des Postens heißen „NNN – <kennung> – <Titel>“
export function schutzVonOrdner(name) {
  const t = String(name ?? '').split(' – ');
  return schutzGrund({ id: (t[1] ?? '').trim() }) ?? schutzGrund({ titel: t.slice(2).join(' – ') });
}
