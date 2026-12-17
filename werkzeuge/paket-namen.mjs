// Namen eines Pakets aus engine.json (Mac-Paket E-023, Windows-Paket E-022). Eine Stelle für alle, damit Hülle, Installer, Start und
// Proben dieselben Namen nehmen:
//   name     Anzeigename wie in engine.json („Bürohengst Engine“)
//   ordner   nur A-Z, a-z, 0-9, Umlaute umgeschrieben („BuerohengstEngine“): Ordner unter %APPDATA%, Programmname der Windows-Hülle
// kennung Kennung der Mac-App für andere Leute: io.github.kaiser-hadi.<ordner klein>; die Werkstatt-App
//            am eigenen Mac hat ihre eigene aus app/bauen.sh (app.vorsilbe, die der eingebauten App oder local.engine.<…>), beide lassen sich
//            nebeneinander installieren. engine.json → paket.kennung geht vor.
//   appId    feste GUID des Windows-Installers, aus der Kennung abgeleitet (gleich bei jedem Bau, anders für jede Engine; Inno erkennt daran Updates)
//   version  aus engine.json (Pflicht für ein Paket)
import { createHash } from 'node:crypto';

const UMLAUT = { ä: 'ae', ö: 'oe', ü: 'ue', Ä: 'Ae', Ö: 'Oe', Ü: 'Ue', ß: 'ss' };
export const ascii = (t) => String(t ?? '').replace(/[äöüÄÖÜß]/g, (c) => UMLAUT[c]).normalize('NFKD').replace(/[^A-Za-z0-9]/g, '');

export function paketNamen(e = {}) {
  const name = String(e.name ?? '').trim() || 'Engine', ordner = ascii(name) || 'Engine';
  const kennung = e.paket?.kennung || `io.github.kaiser-hadi.${ordner.toLowerCase()}`;
  const h = createHash('sha1').update(`engine-paket:${kennung}`).digest('hex');
  // Form einer GUID (Version 5, Variante RFC 4122), groß geschrieben wie bei Inno üblich
  const appId = `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${((parseInt(h[16], 16) & 3) | 8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`.toUpperCase();
  return { name, ordner, kennung, appId, version: e.version ? String(e.version) : null, kurz: String(e.kurz ?? '').split(/(?<=\.)\s/)[0].slice(0, 120) };
}
