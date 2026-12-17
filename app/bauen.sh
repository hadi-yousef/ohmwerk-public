#!/bin/sh
# Baut die Mac-Hülle als App: app/build/<Name>.app, lokal signiert (ad hoc). Name aus engine.json, Symbol aus app/icon.swift (im Code
# gezeichnet, wird nur neu gezeichnet, wenn sich icon.swift ändert; ohne icon.swift bekommt die App das Standard-Symbol). Dabei entsteht auch
# GabrielleEngine). Für die Stimmgabel der Referenz-Engine ist das neu gezeichnete favicon.png byte-gleich (werkzeuge/symbol.mjs).
#   sh app/bauen.sh              → nur bauen (app/build/)
#   sh app/bauen.sh --einbauen   → danach nach ~/Applications kopieren (Spotlight, Dock)
#   sh app/bauen.sh --einbauen --neue-kennung   → auch, wenn die eingebaute App eine andere Kennung hat (sie verliert dann ihre Daten)
# Einen Probebau neben der echten App startet man mit eigenem Port: open -n --env ENGINE_PORT=3140 "app/build/<Name>.app"
set -e
cd "$(dirname "$0")"
ORDNER="$(cd .. && pwd)"
NAME="$(node -p 'require("../engine.json").name' 2>/dev/null || echo Engine)"
EINBAUEN=0; NEUE_KENNUNG=0
for a in "$@"; do case "$a" in --einbauen) EINBAUEN=1 ;; --neue-kennung) NEUE_KENNUNG=1 ;; esac; done
# Kennung: Anfang (tests/kennung.test.mjs führt diesen Block aus)
# Eine neue Kennung ist für macOS eine neue App (Dock, WebKit-Daten unter ~/Library/WebKit/<Kennung>, Einträge im Schlüsselbund).
# Umlaute vorher umschreiben (ü → ue), sonst fallen sie aus der Kennung: tr arbeitet mit Bytes (Lösung Bürohengst Engine f16fba6).
ENDE="$(echo "$NAME" | sed 's/ä/ae/g; s/Ä/ae/g; s/ö/oe/g; s/Ö/oe/g; s/ü/ue/g; s/Ü/ue/g; s/ß/ss/g' | tr 'A-Z' 'a-z' | tr -cd 'a-z0-9')"
# Vorsilbe: engine.json → app.vorsilbe (etwa "org.beispiel"), sonst die Kennung der schon eingebauten App aus diesem Ordner (~/Applications/<Name>.app
# mit EngineOrdner = dieser Ordner; so behält sie ihre Daten), sonst local.engine. Pakete für andere Leute haben ihre eigene (engine.json → paket.kennung).
VORSILBE="$(node -e 'let v; try { v = require("../engine.json").app?.vorsilbe; } catch { v = undefined; }
if (v === undefined || v === null) process.exit(0);
if (typeof v !== "string" || !/^[a-z0-9]+(-[a-z0-9]+)*(\.[a-z0-9]+(-[a-z0-9]+)*)*$/.test(v)) { console.error("engine.json: app.vorsilbe muss etwa \"org.beispiel\" sein (klein, Punkte)"); process.exit(1); }
process.stdout.write(v);')" || exit 1
PLIST_DA="$HOME/Applications/$NAME.app/Contents/Info.plist"; INSTALLIERT=""; EIGEN=""
if [ -f "$PLIST_DA" ]; then
  INSTALLIERT="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$PLIST_DA" 2>/dev/null || true)"
  [ "$(/usr/libexec/PlistBuddy -c 'Print :EngineOrdner' "$PLIST_DA" 2>/dev/null || true)" = "$ORDNER" ] && EIGEN="$INSTALLIERT"
fi
if [ -z "$VORSILBE" ] && [ -n "$EIGEN" ]; then KENNUNG="$EIGEN"; else KENNUNG="${VORSILBE:-local.engine}.$ENDE"; fi
# Einbauen ersetzt die App unter diesem Namen: mit anderer Kennung verlöre sie ihre Daten. Nur mit --neue-kennung bewusst.
if [ "$EINBAUEN" = 1 ] && [ -n "$INSTALLIERT" ] && [ "$INSTALLIERT" != "$KENNUNG" ] && [ "$NEUE_KENNUNG" != 1 ]; then
  echo "Die eingebaute App ~/Applications/$NAME.app hat die Kennung $INSTALLIERT, dieser Bau hätte $KENNUNG." >&2
  echo "Eine neue Kennung trennt sie von ihren WebKit-Daten und dem Schlüsselbund. Vorsilbe in engine.json → app.vorsilbe eintragen oder bewusst mit --neue-kennung bauen." >&2
  exit 3
fi
# Kennung: Ende
if [ "$EINBAUEN" = 1 ] && [ -f "$HOME/Applications/$NAME.app/Contents/Resources/engine/server.mjs" ]; then
  echo "Die eigenständige App mit app/intern.py aktualisieren. Die Hülle allein würde den Projektordner benötigen." >&2
  exit 1
fi
swift build -c release --product Engine >build.log 2>&1 || { tail -30 build.log; exit 1; }
APP="build/$NAME.app"
rm -rf "$APP"; mkdir -p "$APP/Contents/MacOS"
cp "$(swift build -c release --show-bin-path)/Engine" "$APP/Contents/MacOS/Engine"
SYMBOL=""
if [ -f icon.swift ]; then
  ICNS=build/AppIcon.icns
  if [ ! -f "$ICNS" ] || [ icon.swift -nt "$ICNS" ]; then
    SET=build/AppIcon.iconset; rm -rf "$SET"; mkdir -p "$SET"
    swift icon.swift build/icon-1024.png
    for s in 16 32 128 256 512; do
      sips -z $s $s build/icon-1024.png --out "$SET/icon_${s}x${s}.png" >/dev/null
      sips -z $((s * 2)) $((s * 2)) build/icon-1024.png --out "$SET/icon_${s}x${s}@2x.png" >/dev/null
    done
    iconutil -c icns "$SET" -o "$ICNS"
  fi
  # Browser-Tab bei jedem Bau aus demselben Bild, auch wenn das Symbol schon gezeichnet war (sonst bliebe eine alte Stimmgabel stehen)
  if [ -f build/icon-1024.png ]; then sips -z 64 64 build/icon-1024.png --out ../public/favicon.png >/dev/null; fi
  mkdir -p "$APP/Contents/Resources"; cp "$ICNS" "$APP/Contents/Resources/AppIcon.icns"
  SYMBOL="<key>CFBundleIconFile</key><string>AppIcon</string>"
fi
cat >"$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>$NAME</string>
  <key>CFBundleIdentifier</key><string>$KENNUNG</string>
  <key>CFBundleExecutable</key><string>Engine</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  $SYMBOL
  <key>LSMinimumSystemVersion</key><string>14.0</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
  <key>EngineOrdner</key><string>$ORDNER</string>
</dict></plist>
PLIST
codesign --force --sign - "$APP" >/dev/null 2>&1
echo "gebaut: app/$APP"
if [ "$EINBAUEN" = 1 ]; then mkdir -p "$HOME/Applications"; rm -rf "$HOME/Applications/$NAME.app"; cp -R "$APP" "$HOME/Applications/"; echo "eingebaut: ~/Applications/$NAME.app"; fi
