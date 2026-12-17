"""Prüft nur temporäre Bestände mit echten Verzeichnistauschen unter macOS."""
import importlib.util
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('intern', Path(__file__).resolve().parents[1] / 'app/intern.py')
intern = importlib.util.module_from_spec(spec)
spec.loader.exec_module(intern)


@unittest.skipUnless(sys.platform == 'darwin', 'macOS')
class Umzug(unittest.TestCase):
    def setUp(self):
        platz = tempfile.TemporaryDirectory()
        self.addCleanup(platz.cleanup)
        self.alt, self.neu = Path(platz.name) / 'Projekt', Path(platz.name) / 'Application Support'
        for name in ['lager', 'assets', 'ausgabe']:
            (self.alt / name).mkdir(parents=True)
            (self.alt / name / 'probe').write_text(name)

    def test_offene_datei_und_zweite_installation(self):
        with (self.alt / 'lager' / 'probe').open('a') as offen:
            intern.verbinden(self.alt, self.neu)
            offen.write(' weiter')
        intern.verbinden(self.alt, self.neu)
        for name in intern.ORDNER:
            self.assertTrue((self.alt / name).is_symlink())
            self.assertTrue((self.neu / name).samefile(self.alt / name))
            self.assertFalse((self.neu / name).is_symlink())
        self.assertEqual((self.neu / 'lager/probe').read_text(), 'lager weiter')

    def test_konflikt_vor_erster_aenderung(self):
        (self.neu / 'assets').mkdir(parents=True)
        with self.assertRaises(RuntimeError):
            intern.verbinden(self.alt, self.neu)
        self.assertFalse((self.alt / 'lager').is_symlink())
        self.assertFalse((self.neu / 'lager').exists())

    def test_fehler_beim_tausch_ist_wiederholbar(self):
        echt = intern.tauschen

        def unterbrochen(a, b):
            if a.name == 'assets':
                raise OSError('Probe')
            echt(a, b)
        with patch.object(intern, 'tauschen', unterbrochen), self.assertRaises(OSError):
            intern.verbinden(self.alt, self.neu)
        self.assertFalse((self.neu / 'assets').is_symlink())
        for name in ['lager', 'assets', 'ausgabe']:
            self.assertEqual((self.alt / name / 'probe').read_text(), name)
        intern.verbinden(self.alt, self.neu)
        self.assertEqual(intern.vorbereiten(self.alt, self.neu), [])

    def test_fremder_verweis(self):
        (self.alt / 'lernen').symlink_to(self.alt / 'lager')
        with self.assertRaises(RuntimeError):
            intern.verbinden(self.alt, self.neu)
        self.assertFalse(self.neu.exists())

    def test_keine_aenderung_bei_offenem_fenster_oder_dienst(self):
        app = self.alt / 'Ohmwerk.app'
        handles = f"71 {app}/Contents/MacOS/Engine\n72 /bin/node {self.alt}/werkzeuge/agent-dienst.mjs\n73 /bin/node /sonstwo/werkzeuge/web.mjs\n"
        with patch.object(intern.subprocess, 'check_output', return_value=handles):
            self.assertEqual(intern.besetzt(app, self.alt), [71, 72])
            with self.assertRaises(RuntimeError):
                intern.einsetzen(app, self.alt / 'Neu', self.alt, self.neu)
        self.assertFalse(self.neu.exists())

    def test_echter_prozess_wird_bis_zum_ende_in_ruhe_gelassen(self):
        # Nur die Testanwendung meldet sich an. Ein Leseschluss beendet sie von selbst.
        import subprocess
        import threading
        with subprocess.Popen(['/bin/cat'], stdin=subprocess.PIPE, stdout=subprocess.DEVNULL) as kind:
            t = threading.Timer(0.1, kind.stdin.close)
            t.start()
            with patch.object(intern, 'besetzt', side_effect=[[kind.pid], []]):
                intern.warten(self.alt, self.neu)
            t.join()
            self.assertEqual(kind.wait(timeout=2), 0)

    def test_installation_mit_pruefsummen_und_rueckweg(self):
        alt, neu = self.alt / 'App', self.alt / 'Neu'
        alt.write_text('bisher')
        neu.write_text('neu')
        vorher = intern.bestand(self.alt)
        with patch.object(intern, 'besetzt', return_value=[]), patch.object(intern, 'pruefen', side_effect=RuntimeError('Selbsttest')):
            with self.assertRaises(RuntimeError):
                intern.einsetzen(alt, neu, self.alt, self.neu)
        self.assertEqual(alt.read_text(), 'bisher')
        self.assertEqual(vorher, intern.bestand(self.neu))
        self.assertEqual(vorher, intern.bestand(self.alt))
        with patch.object(intern, 'besetzt', return_value=[]), patch.object(intern, 'pruefen'):
            intern.einsetzen(alt, neu, self.alt, self.neu)
        self.assertEqual(alt.read_text(), 'neu')
        self.assertEqual(vorher, intern.bestand(self.neu))

    def test_geaenderter_inhalt_bricht_vor_dem_appwechsel_ab(self):
        alt, neu = self.alt / 'App', self.alt / 'Neu'
        alt.write_text('bisher')
        neu.write_text('neu')
        verbinden = intern.verbinden
        def andere_datei(projekt, daten):
            verbinden(projekt, daten)
            (daten / 'lager' / 'probe').write_text('unerwartet')
        with patch.object(intern, 'besetzt', return_value=[]), patch.object(intern, 'verbinden', side_effect=andere_datei):
            with self.assertRaisesRegex(RuntimeError, 'Datenprüfung'):
                intern.einsetzen(alt, neu, self.alt, self.neu)
        self.assertEqual(alt.read_text(), 'bisher')

    def test_signatur_auch_nach_dem_selbsttest(self):   # die App schrieb Bildschirmfotos ins Bundle
        import plistlib
        app = self.alt / 'Ohmwerk.app'
        (app / 'Contents/Resources').mkdir(parents=True)
        (app / 'Contents/Resources/AppIcon.icns').write_bytes(b'icns')
        (app / 'Contents/Info.plist').write_bytes(plistlib.dumps({'CFBundleIdentifier': 'local.engine.probe'}))
        aufrufe = []
        with patch.object(intern.subprocess, 'run', side_effect=lambda befehl, **k: aufrufe.append(Path(str(befehl[0])).name)):
            intern.pruefen(app)
        self.assertEqual(aufrufe, ['codesign', 'Engine', 'codesign'])


if __name__ == '__main__':
    unittest.main()
