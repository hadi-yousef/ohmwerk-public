"""Ohmwerk intern aktualisieren. Mac-App und Projekt teilen ein einziges Lager."""
import argparse
import ctypes
from contextlib import closing
import hashlib
import select
import shutil
import json
import os
from pathlib import Path
import plistlib
import subprocess
import sys
import tempfile
import time

PROJEKT = Path(__file__).resolve().parents[1]
ORDNER = ("lager", "assets", "ausgabe", "lernen")


def tauschen(a, b):
    # macOS tauscht beide Namen in einem Dateisystemschritt, auch bei offenen Dateien.
    lib = ctypes.CDLL(None, use_errno=True)
    if lib.renamex_np(os.fsencode(a), os.fsencode(b), 2):  # RENAME_SWAP
        e = ctypes.get_errno()
        raise OSError(e, os.strerror(e), str(a))


def vorbereiten(projekt, daten):
    if daten.is_symlink() or (daten.exists() and not daten.is_dir()):
        raise RuntimeError(f"Unerwarteter Datenort {daten}")
    if projekt.stat().st_dev != (daten if daten.exists() else daten.parent).stat().st_dev:
        raise RuntimeError("Die Daten liegen auf einem anderen Volume.")
    plan = []
    for name in ORDNER:
        alt, neu = projekt / name, daten / name
        if neu.is_symlink() or (neu.exists() and not neu.is_dir()):
            raise RuntimeError(f"Kein regulärer Zielordner {neu}")
        if alt.is_symlink():
            if not neu.is_dir() or not alt.samefile(neu):
                raise RuntimeError(f"Anderer Verweis bei {alt}")
            continue
        if alt.exists() and (not alt.is_dir() or neu.exists()):
            raise RuntimeError(f"Zwei Bestände oder falscher Dateityp bei {name}. Beide bleiben erhalten.")
        plan.append((alt, neu))
    return plan


def verbinden(projekt, daten):
    plan = vorbereiten(projekt, daten)
    daten.mkdir(mode=0o700, exist_ok=True)
    for alt, neu in plan:
        if not alt.exists():
            neu.mkdir(mode=0o700, exist_ok=True)
            alt.symlink_to(neu, target_is_directory=True)
            continue
        # Der Verweis liegt vor dem Tausch am künftigen Ziel. Danach zeigt der alte Pfad direkt auf denselben Ordner.
        vorher = alt.stat()
        neu.symlink_to(neu, target_is_directory=True)
        try:
            tauschen(alt, neu)
        except OSError:
            if neu.is_symlink() and os.readlink(neu) == str(neu):
                neu.unlink()
            raise
        if not os.path.samestat(vorher, neu.stat()) or not alt.samefile(neu):
            raise RuntimeError(f"Identität von {alt} prüfen")
    if vorbereiten(projekt, daten):
        raise RuntimeError("Datenverknüpfung unvollständig")


def pruefen(app):
    subprocess.run(["/usr/bin/codesign", "--verify", "--deep", "--strict", app], check=True)
    info = plistlib.loads((app / "Contents/Info.plist").read_bytes())
    if "EngineOrdner" in info or not (app / "Contents/Resources/AppIcon.icns").is_file():
        raise RuntimeError("Paket ohne Icon oder mit externer Engine")
    subprocess.run([app / "Contents/MacOS/Engine", "--selbsttest"], cwd="/", check=True)
    # Der Selbsttest darf nichts ins Bundle schreiben. Am 16.12.2026 legte die App Bildschirmfotos ins Bundle, die Signatur brach,
    # und jedes weitere Update brach ab. Danach noch einmal prüfen, sonst bleibt die bisherige App.
    subprocess.run(["/usr/bin/codesign", "--verify", "--deep", "--strict", app], check=True)
    return info


def bestand(wurzel):
    """Prüft reguläre Dateien und Verweise, ohne einem Verweis aus dem Bestand zu folgen."""
    pruefung = {}
    for name in ORDNER:
        ordner = wurzel / name
        if not ordner.is_dir():
            continue
        for p in ordner.rglob("*"):
            if p.is_symlink():
                wert = ("Verweis", os.readlink(p))
            elif p.is_file():
                h = hashlib.sha256()
                with p.open("rb") as f:
                    for block in iter(lambda: f.read(1024 * 1024), b""):
                        h.update(block)
                wert = ("Datei", h.hexdigest())
            else:
                continue
            pruefung[str(p.relative_to(wurzel))] = wert
    return pruefung


def besetzt(app, projekt):
    """Keine Fenster schließen. Auch nachlaufende Chats und der Webdienst müssen fertig sein."""
    engine = str(app / "Contents/MacOS/Engine")
    wege = [str(ort / "werkzeuge" / f) for ort in (projekt, app / "Contents/Resources/engine")
            for f in ("agent-dienst.mjs", "web.mjs")]
    liste = subprocess.check_output(["/bin/ps", "-U", str(os.getuid()), "-xww", "-o", "pid=,command="],
                                    text=True, errors="replace")
    pids = []
    for zeile in liste.splitlines():
        zeile = zeile.strip().split(None, 1)
        if len(zeile) != 2 or not zeile[0].isdigit():
            continue
        pid, cmd = zeile
        if cmd == engine or cmd.startswith(engine + " ") or any(cmd.endswith(" " + w) for w in wege):
            pids.append(int(pid))
    return pids


def warten(app, projekt):
    # kqueue schläft bis zum Ende eines Prozesses.
    while True:
        aktiv = besetzt(app, projekt)
        if not aktiv:
            return
        with closing(select.kqueue()) as k:
            ev = select.kevent(aktiv[0], filter=select.KQ_FILTER_PROC,
                               flags=select.KQ_EV_ADD | select.KQ_EV_ONESHOT, fflags=select.KQ_NOTE_EXIT)
            try:
                k.control([ev], 1, None)
            except ProcessLookupError:
                continue


def einsetzen(app, neu, projekt, daten):
    if besetzt(app, projekt):
        raise RuntimeError("Die App oder ihr Dienst ist noch offen.")
    alt = app.exists()
    vorher = bestand(projekt)
    if besetzt(app, projekt):
        raise RuntimeError("Die App wurde während der Prüfung geöffnet.")
    verbinden(projekt, daten)
    nachher = bestand(daten)
    if any(nachher.get(p) != w for p, w in vorher.items()):
        raise RuntimeError("Datenprüfung fehlgeschlagen. Die bisherige App bleibt eingebaut.")
    print(f"SHA-256 geprüft, {len(vorher)} Einträge vor und nach dem Wechsel gleich.", flush=True)
    if besetzt(app, projekt):
        raise RuntimeError("App wieder geöffnet. Daten über denselben Ordner erreichbar.")
    if alt:
        tauschen(app, neu)
    else:
        neu.rename(app)
    try:
        pruefen(app)
    except BaseException:
        if alt:
            tauschen(app, neu)
        else:
            app.rename(neu)
        raise


def paket_pruefen(app, neu, projekt):
    info = pruefen(neu)
    if app.is_symlink():
        raise RuntimeError("Am Installationsort liegt ein Verweis.")
    if app.exists():
        bisher = plistlib.loads((app / "Contents/Info.plist").read_bytes())
        if bisher.get("CFBundleIdentifier") != info["CFBundleIdentifier"]:
            raise RuntimeError("Abweichende App-Kennung, Installation abgebrochen.")
        if "EngineOrdner" in bisher and Path(bisher["EngineOrdner"]).resolve() != projekt:
            raise RuntimeError("Diese App gehört zu einem anderen Projekt.")
        subprocess.run(["/usr/bin/codesign", "--verify", "--deep", "--strict", app], check=True)


def vormerken(archiv, sha, commit, app):
    # Einmaliger Auftrag mit dem geprüften Paket. Beim Schließen wird kein Projekt mehr gebaut.
    home = Path.home()
    label = "local.ohmwerk.einmal-" + sha[:16]
    ordner = home / "Library/Caches" / label
    plist = home / "Library/LaunchAgents" / (label + ".plist")
    log = home / "Library/Logs/Ohmwerk-Einbau.log"
    plist.parent.mkdir(exist_ok=True)
    log.parent.mkdir(exist_ok=True)
    if any(plist.parent.glob("local.ohmwerk.einmal-*.plist")):
        raise RuntimeError("Ein Paket ist bereits vorgemerkt.")
    ordner.mkdir(mode=0o700)
    try:
        shutil.copyfile(archiv, ordner / "paket.zip")
        shutil.copyfile(Path(__file__), ordner / "einbauen.py")
        befehl = ["/usr/bin/python3", "-B", str(ordner / "einbauen.py"), "--uebernehmen",
                  str(PROJEKT), sha, commit, str(app.stat().st_ino)]
        with plist.open("xb") as datei:
            plistlib.dump({"Label": label, "ProgramArguments": befehl, "RunAtLoad": True,
                           "StandardOutPath": str(log), "StandardErrorPath": str(log)}, datei)
        subprocess.run(["/bin/launchctl", "bootstrap", f"gui/{os.getuid()}", plist], check=True)
    except BaseException:
        if plist.exists():
            plist.unlink()
        shutil.rmtree(ordner)
        raise
    print(f"Einbau nach dem Schließen vorgemerkt. {label} · {log}")


def uebernehmen(projekt, sha, commit, inode):
    ordner = Path(__file__).resolve().parent
    if ordner != Path.home() / "Library/Caches" / ("local.ohmwerk.einmal-" + sha[:16]):
        raise RuntimeError("Kein vorgemerktes Paket")
    plist = Path.home() / "Library/LaunchAgents" / (ordner.name + ".plist")
    app = Path.home() / "Applications/Ohmwerk.app"
    daten = Path.home() / "Library/Application Support/Ohmwerk"
    print(time.strftime("%Y-%m-%d %H:%M:%S"), "Warte auf geschlossene App.", commit, flush=True)
    warten(app, projekt)
    archiv = ordner / "paket.zip"
    if hashlib.sha256(archiv.read_bytes()).hexdigest() != sha:
        raise RuntimeError("Geändertes Paket")
    with tempfile.TemporaryDirectory(prefix=".ohmwerk-", dir=app.parent) as temp:
        subprocess.run(["/usr/bin/ditto", "-x", "-k", archiv, temp], check=True)
        neu = Path(temp) / app.name
        paket_pruefen(app, neu, projekt)
        warten(app, projekt)
        if str(app.stat().st_ino) != inode:
            raise RuntimeError("Die bisherige Installation hat sich inzwischen geändert.")
        einsetzen(app, neu, projekt, daten)
    print(time.strftime("%Y-%m-%d %H:%M:%S"), "Eingebaut und geprüft", commit, sha, flush=True)
    plist.unlink()
    archiv.unlink()
    Path(__file__).unlink()
    ordner.rmdir()


def installieren(archiv, summen, probe, bei_ende=False):
    if sys.platform != "darwin":
        raise RuntimeError("Diese Installation braucht macOS.")
    name = json.loads((PROJEKT / "engine.json").read_text())["name"]
    appl = Path.home() / "Applications"
    app = appl / (name + ".app")
    daten = Path.home() / "Library/Application Support" / name
    appl.mkdir(exist_ok=True)
    vorbereiten(PROJEKT, daten)
    with tempfile.TemporaryDirectory(prefix=".ohmwerk-", dir=appl) as temp:
        ort = Path(temp)
        subprocess.run(["node", "werkzeuge/mac-paket.mjs", "--intern", "--ohne-signatur",
                        "--node", archiv, "--shasums", summen, "--ziel", ort], cwd=PROJEKT, check=True)
        paket = json.loads((ort / "paket.json").read_text())
        zipdatei = ort / paket["zip"]
        if hashlib.sha256(zipdatei.read_bytes()).hexdigest() != paket["sha256"]:
            raise RuntimeError("Archiv unvollständig")
        subprocess.run(["/usr/bin/ditto", "-x", "-k", zipdatei, ort], check=True)
        neu = ort / app.name
        paket_pruefen(app, neu, PROJEKT)
        if probe:
            print("Probe abgeschlossen. App und Nutzerdaten unverändert.")
            return
        if bei_ende and app.exists() and besetzt(app, PROJEKT):
            vormerken(zipdatei, paket["sha256"], paket["commit"], app)
            return
        einsetzen(app, neu, PROJEKT, daten)
        print(f'{app} · {paket["version"]} · {paket["commit"]} · {paket["sha256"]}')
        print(f"Gemeinsame Daten in {daten}")


if __name__ == "__main__":
    if len(sys.argv) == 6 and sys.argv[1] == "--uebernehmen":
        uebernehmen(Path(sys.argv[2]), sys.argv[3], sys.argv[4], sys.argv[5])
        sys.exit(0)
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--node", required=True, type=Path, help="Offizielles Node-Archiv für macOS")
    cli.add_argument("--shasums", required=True, type=Path, help="Zugehörige SHASUMS256.txt")
    cli.add_argument("--probe", action="store_true", help="Paket und Selbsttest ohne Installation")
    cli.add_argument("--bei-ende", action="store_true", help="Bei offener App den geprüften Einbau für das Schließen vormerken")
    args = cli.parse_args()
    installieren(args.node.resolve(), args.shasums.resolve(), args.probe, args.bei_ende)
