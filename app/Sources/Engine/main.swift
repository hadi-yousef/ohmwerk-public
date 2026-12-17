// Mac-Hülle der Engine: ein Fenster mit der Web-Oberfläche (WKWebView), Titelleiste ausgeblendet, die echten Fensterknöpfe liegen über der
// Kopfleiste der Seite (46 px). Findet den Server der Engine oder startet ihn selbst (node server.mjs) und beendet ihn beim Schließen.
//   Engine --vorschau <bereich> <bild.png> [--erscheinung hell|dunkel] [--warte <s>] [--tab <wahl>]
//     lädt die Seite in WebKit, wartet auf window.engineBereit und speichert ein Bild 1600 × 1000, dann Ende. Kein Fokus, kein Bildschirmzugriff.
//   Engine --selbsttest startet Ohmwerk mit einem leeren Testlager und WebKit ohne Fenster.
//   Umgebung ENGINE_PORT=3140: eigener Port (Probebau neben der echten App).
// Für den Agent-Chat: Bildschirmfoto des Fensters über den Antwort-Kanal „engineAntwort“ (unten,
// Bildschirmfoto) und echte Rückfragen der Seite (confirm, alert, prompt) als Mac-Dialog; ohne sie gäbe WebKit sofort „Abbrechen“ zurück.
// nimmt die Engine nur mit einem Schlüssel an. Die Hülle würfelt ihn bei jedem Start, gibt ihn dem Server über dessen Standardeingabe (eine Leitung nur
// zwischen diesen beiden Prozessen) und der eigenen Seite als window.__engineFenster (Skript beim Anlegen des Dokuments, nur Hauptrahmen, nur
// http://localhost:<Port>/app/). Er steht nie in einer Datei, in der Umgebung oder in einer Befehlszeile. Für ein Browser-Fenster zeigt
// „Ansicht › Code für den Browser“ einen Code, der einmal gilt.
import AppKit
import Security
import WebKit

let kopfHoehe: CGFloat = 46
let fensterGrund = NSColor(name: nil) { a in   // wie --fenster in tokens.css, damit vor dem Laden nichts aufblitzt
    a.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? NSColor(red: 22 / 255, green: 22 / 255, blue: 24 / 255, alpha: 1) : NSColor(red: 236 / 255, green: 236 / 255, blue: 238 / 255, alpha: 1)
}

struct Vorschau {
    let bereich: String, ziel: String
    var erscheinung: String? = nil, warte: Double = 3, tab: String? = nil
    static func lesen() -> Vorschau? {
        let a = CommandLine.arguments
        guard let i = a.firstIndex(of: "--vorschau"), i + 2 < a.count else { return nil }
        var v = Vorschau(bereich: a[i + 1], ziel: a[i + 2])
        if let j = a.firstIndex(of: "--erscheinung"), j + 1 < a.count { v.erscheinung = a[j + 1] }
        if let j = a.firstIndex(of: "--warte"), j + 1 < a.count, let w = Double(a[j + 1]) { v.warte = w }
        if let j = a.firstIndex(of: "--tab"), j + 1 < a.count { v.tab = a[j + 1] }
        return v
    }
}

/// Fenster für die Bildvorschau: darf größer als der Bildschirm sein (sonst stutzt macOS es und das Bild hat leere Ränder)
final class VorschauFenster: NSWindow { override func constrainFrameRect(_ r: NSRect, to s: NSScreen?) -> NSRect { r } }

/// Klicks auf leere Stellen der Kopfleiste ziehen das Fenster; die Seite sagt über window.engineZiehen, ob dort etwas Bedienbares liegt
final class EngineWebView: WKWebView {
    override func mouseDown(with event: NSEvent) {
        let p = convert(event.locationInWindow, from: nil), y = isFlipped ? p.y : bounds.height - p.y
        if y < kopfHoehe {
            evaluateJavaScript("window.engineZiehen ? window.engineZiehen(\(p.x), \(y)) : false") { [weak self] r, _ in
                guard (r as? Bool) == true, let f = self?.window else { return }
                if event.clickCount == 2 { f.zoom(nil) } else { f.performDrag(with: event) }
            }
        }
        super.mouseDown(with: event)
    }
}

@MainActor
final class Hülle: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
    let ordner: URL
    let vorschau = Vorschau.lesen()
    let pruefen = CommandLine.arguments.contains("--selbsttest")
    private var testDaten: URL?
    var pruefcode: Int32 = 1
    var fenster: NSWindow!
    var web: EngineWebView!
    var server: Process?
    var port = 3100
    var bereiche: [(name: String, taste: Int)] = []   // Bereiche aus engine.json mit ihrer Taste, für das Menü (⌘1 bis ⌘9 wie auf der Seite)
    var name = "Engine"
    // Mac-Paket: Engine und Node im Bundle (Contents/Resources/engine, Contents/Resources/node/bin/node), Daten unter
    // ~/Library/Application Support/<Name> (ENGINE_DATEN), nie im Bundle. Ohne eingebaute Engine bleibt alles wie bisher (Projektordner, Node von Homebrew).
    let eingebaut: Bool
    // Schlüssel dieses Fensters (F-149): 32 Zufallsbytes, nur im Speicher. selbstGestartet: Nur ein Server, den diese Hülle gestartet hat, kennt ihn.
    let fensterSchluessel: String = {
        var b = [UInt8](repeating: 0, count: 32)
        guard SecRandomCopyBytes(kSecRandomDefault, b.count, &b) == errSecSuccess else { return "" }
        return b.map { String(format: "%02x", $0) }.joined()
    }()
    var selbstGestartet = false
    // Ordner des Agent-Chats: werkzeuge/agent.mjs sucht Bildschirmfotos nur in <Ordner>/sicht (ENGINE_AGENT_ORDNER, sonst Datenordner/ausgabe/agent).
    // Beim Start des Servers aus dessen Umgebung gesetzt. Im Mac-Paket ist das der Datenordner, nie das Bundle: Fotos im Bundle brachen die Signatur,
    // und der Chat fand sie nicht (16.12.2026). Ohne eigenen Server (lief schon) derselbe Ort wie beim Start ohne Vorgaben.
    var agentOrdner: URL?
    var standardAgentOrdner: URL {
        guard eingebaut else { return ordner.appendingPathComponent("ausgabe/agent") }
        return FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent(name).appendingPathComponent("ausgabe/agent")
    }

    override init() {
        // Projektordner: eingebaute Engine im Bundle, sonst Info.plist (EngineOrdner, beim Bauen eingetragen), sonst ENGINE_ORDNER, sonst der Ordner über app/
        let drin = Bundle.main.resourceURL?.appendingPathComponent("engine")
        eingebaut = drin.map { FileManager.default.fileExists(atPath: $0.appendingPathComponent("server.mjs").path) } ?? false
        let plist = Bundle.main.object(forInfoDictionaryKey: "EngineOrdner") as? String
        ordner = eingebaut ? drin! : URL(fileURLWithPath: plist ?? ProcessInfo.processInfo.environment["ENGINE_ORDNER"] ?? FileManager.default.currentDirectoryPath + "/..")
        super.init()
        if let d = try? Data(contentsOf: ordner.appendingPathComponent("engine.json")), let j = try? JSONSerialization.jsonObject(with: d) as? [String: Any] {
            if let p = j["port"] as? Int { port = p }
            if let n = j["name"] as? String { name = n }
            bereiche = (j["bereiche"] as? [[String: Any]] ?? []).enumerated().compactMap { i, b in (b["name"] as? String).map { ($0, b["taste"] as? Int ?? i + 1) } }
        }
        if let p = ProcessInfo.processInfo.environment["ENGINE_PORT"].flatMap(Int.init) { port = p }
    }

    func applicationDidFinishLaunching(_ n: Notification) {
        if pruefen {
            Task { @MainActor in
                do { try await selbsttest(); pruefcode = 0 }
                catch { FileHandle.standardError.write(Data("Ohmwerk · \(error.localizedDescription)\n".utf8)) }
                NSApp.stop(nil)
                NSApp.postEvent(NSEvent.otherEvent(with: .applicationDefined, location: .zero, modifierFlags: [], timestamp: 0, windowNumber: 0, context: nil, subtype: 0, data1: 0, data2: 0)!, atStart: false)
            }
            return
        }
        menueBauen()
        let still = vorschau != nil
        let w: NSWindow = still
            ? VorschauFenster(contentRect: NSRect(x: 40, y: 40, width: 1600, height: 1000), styleMask: [.borderless], backing: .buffered, defer: false)
            : NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1440, height: 900), styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered, defer: false)
        w.titlebarAppearsTransparent = true; w.titleVisibility = .hidden; w.backgroundColor = fensterGrund; w.isReleasedWhenClosed = false
        w.title = name
        if let e = vorschau?.erscheinung { w.appearance = NSAppearance(named: e == "hell" ? .aqua : .darkAqua) }   // nur dieses Fenster, die Mac-Einstellung bleibt
        let k = WKWebViewConfiguration()
        k.userContentController.add(self, name: "engine")   // daran erkennt die Seite die App (Klasse in-app, 84 px Platz für die Fensterknöpfe)
        k.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "engineAntwort")   // Fragen mit Antwort: Bildschirmfoto für den Agent-Chat
        web = EngineWebView(frame: NSRect(origin: .zero, size: w.contentLayoutRect.size), configuration: k)
        web.navigationDelegate = self; web.uiDelegate = self; web.autoresizingMask = [.width, .height]; web.setValue(false, forKey: "drawsBackground")
        w.contentView = web
        fenster = w
        // Bildvorschau unsichtbar:
        // durchsichtig und ohne Maus, das Bild kommt trotzdem aus WebKit (takeSnapshot malt die Ebenen der Seite, nicht den Bildschirm)
        if still { w.alphaValue = 0; w.ignoresMouseEvents = true; w.hasShadow = false; w.orderBack(nil) } else { if !w.setFrameUsingName("EngineFenster") { w.center() }; w.setFrameAutosaveName("EngineFenster"); w.makeKeyAndOrderFront(nil); NSApp.activate(ignoringOtherApps: true) }
        ampel()
        for n in [NSWindow.didResizeNotification, NSWindow.didBecomeKeyNotification, NSWindow.didExitFullScreenNotification] {
            NotificationCenter.default.addObserver(forName: n, object: w, queue: .main) { [weak self] _ in MainActor.assumeIsolated { self?.ampel() } }
        }
        Task { @MainActor in
            await serverStarten()
            schluesselEinsetzen()
            var u = URLComponents(string: "http://localhost:\(port)/app/")!
            if let b = vorschau?.bereich { u.queryItems = [URLQueryItem(name: "bereich", value: b)] + (vorschau?.tab.map { [URLQueryItem(name: "tab", value: $0)] } ?? []) }
            web.load(URLRequest(url: u.url!))
            if let v = vorschau { await bild(v) }
        }
    }
    private func schluesselEinsetzen() {
        // Schlüssel nur für die eigene Seite der Engine: Hauptrahmen, eigene Herkunft (eine Seite in der Sandbox hat keine), Pfad /app/
        if selbstGestartet, !fensterSchluessel.isEmpty {
            let quelle = "if (window.top === window && self.origin === 'http://localhost:\(port)' && location.pathname.indexOf('/app/') === 0) window.__engineFenster = '\(fensterSchluessel)';"
            web.configuration.userContentController.addUserScript(WKUserScript(source: quelle, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
    }

    /// Die installierte App prüfen, ohne ein Fenster, ein Benutzerprofil oder einen laufenden Dienst zu benutzen.
    private func selbsttest() async throws {
        func fehler(_ text: String) -> NSError {
            NSError(domain: "Ohmwerk", code: 1, userInfo: [NSLocalizedDescriptionKey: text])
        }
        guard let frei = freierPort() else { throw fehler("Kein freier Anschluss.") }
        port = frei
        let fm = FileManager.default
        let ort = fm.temporaryDirectory.appendingPathComponent("ohmwerk-" + UUID().uuidString)
        try fm.createDirectory(at: ort, withIntermediateDirectories: false)
        testDaten = ort
        defer {
            if let p = server, p.isRunning { p.terminate(); p.waitUntilExit() }
            server = nil
            try? fm.removeItem(at: ort)
        }
        let k = WKWebViewConfiguration()
        k.websiteDataStore = .nonPersistent()
        k.userContentController.add(self, name: "engine")
        web = EngineWebView(frame: NSRect(x: 0, y: 0, width: 1440, height: 900), configuration: k)
        await serverStarten()
        guard selbstGestartet, await laeuft() else { throw fehler("Eigene Engine startet nicht.") }
        schluesselEinsetzen()
        web.load(URLRequest(url: URL(string: "http://localhost:\(port)/app/?bereich=werkbank")!))
        for _ in 0..<120 {
            try await Task.sleep(nanoseconds: 250_000_000)
            if let bereit = try? await web.evaluateJavaScript("window.engineBereit === true") as? Bool, bereit { break }
        }
        let pruefung = """
        const fordere = (ok, text) => { if (!ok) throw new Error(text); };
        fordere(window.engineBereit && document.querySelector('.ow-buehne canvas'), '3D-Werkbank fehlt');
        const w = await import('/app/bereiche/werkbank.js');
        const { st } = w.default.pruefhilfe();
        fordere(st.ergebnis && st.id, st.fehler || 'Rechenkern nicht bereit');
        const { post } = await import('/app/gemeinsam.js');
        // Simulation: Ein Paket mit altem Rechenkern ohne „simulieren“ darf nicht eingebaut werden (16.12.2026).
        // Eigener RC-Kreis statt des ersten Aufbaus: Der ist beim Selbsttest leer (frischer Datenordner). u_C(τ) = 5 V · (1 − 1/e).
        const w0 = (x) => ({ wert: x, quelle: 'annahme' });
        const rc = { ohmwerk: 1, traeger: [], leitungen: [], messungen: [], bauteile: [
          { id: 'B1', modell: 'spannungsquelle', pins: {}, werte: { U: w0(0) }, signal: { art: 'puls', u1: 0, u2: 5, td: 0, tr: 1e-9, tf: 1e-9, pw: 1, per: 2 } },
          { id: 'R1', modell: 'widerstand', pins: { 1: 'B1.+' }, werte: { R: w0(1000) } },
          { id: 'C1', modell: 'kondensator', pins: { 1: 'R1.2', 2: 'B1.-' }, werte: { C: w0(1e-6) } }] };
        const sim = (await post('/api/app/ohm/simulieren', { aufbau: rc, analyse: { art: 'tran', t_stop: 0.002, t_schritt: 0.0001 } })).ergebnis;
        const uC = sim?.netze?.[sim?.bauteile?.find((b) => b.id === 'C1')?.pins?.['1']]?.[sim.zeit.findIndex((t) => Math.abs(t - 0.001) < 1e-9)];
        fordere(sim?.zustand === 'geloest' && Math.abs(uC - 5 * (1 - Math.exp(-1))) < 0.01, 'Simulation fehlt oder falsch: ' + (sim?.zustand ?? 'keine Antwort') + ' ' + uC);
        const { zeigeBereich } = await import('/app/engine.js');
        await zeigeBereich('doku', { aufbau: st.id, teil: 'stand' });
        fordere(document.querySelector('.fb-form [name=projekt]'), 'Doku leer');
        const pfad = '/api/app/ohm/aufbau/' + encodeURIComponent(st.id) + '/feldbuch';
        const r = await post(pfad, { basis: st.aufbau.basis, projekt: 'Probelauf' });
        await zeigeBereich('werkbank', { aufbau: st.id });
        fordere(w.default.zustand().basis === r.aufbau.basis && document.querySelector('.fb-projekt b').textContent === 'Probelauf', 'Stand fehlt');
        let zusatz = '';
        if (paket) {
            const { katalog, modelle } = await (await fetch('/api/app/ohm/bauteile?nur=katalog')).json();
            const { modellFuer, modelleSetzen } = await import('/app/ohm/modelle3d.js');
            modelleSetzen(modelle);
            const e = katalog.bauteile.find(e => e.typ === 'poti-16mm-b10k');
            const m = await modellFuer(e.typ, e);
            fordere(m?.userData.modell?.glb?.endsWith('potentiometer_l15.glb'), 'B10K-Modell im Paket fehlt');
            const { vorschau } = await import('/app/ohm/vorschau.js');
            const png = await vorschau(e, new Map([[e.typ, e]]));
            fordere(png.startsWith('data:image/png;base64,'), 'WebKit-Vorschau fehlt');
            zusatz = ' · B10K aus dem Paket · Vorschaubild';
        }
        return 'WebKit · 3D · Rechenkern · Simulation · Doku · Speichern und Wiederöffnen' + zusatz;
        """
        let stand = try await web.callAsyncJavaScript(pruefung, arguments: ["paket": eingebaut], in: nil, contentWorld: .page)
        guard let text = stand as? String else { throw fehler("Keine Rückmeldung der Werkbank.") }
        print("Ohmwerk OK · " + text)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ s: NSApplication) -> Bool { true }
    func applicationWillTerminate(_ n: Notification) { server?.terminate() }

    /// Fensterknöpfe senkrecht mittig in die 46 px hohe Kopfleiste (nur die Höhe zu ändern reicht nicht, gemessen saßen sie sonst zu tief)
    func ampel() {
        guard let w = fenster, let zu = w.standardWindowButton(.closeButton), let leiste = zu.superview?.superview else { return }
        var f = leiste.frame; f.size.height = kopfHoehe; f.origin.y = (leiste.superview?.bounds.height ?? w.frame.height) - kopfHoehe; leiste.frame = f
        if let a = zu.superview { var r = a.frame; r.size.height = kopfHoehe; r.origin.y = 0; a.frame = r }
        for art in [NSWindow.ButtonType.closeButton, .miniaturizeButton, .zoomButton] {
            guard let k = w.standardWindowButton(art), let o = k.superview else { continue }
            k.setFrameOrigin(NSPoint(x: k.frame.origin.x, y: ((o.bounds.height - k.frame.height) / 2).rounded()))
        }
    }

    // ── Server: läuft schon einer, wird er genommen; sonst startet die Hülle node server.mjs und beendet ihn beim Schließen ──
    func laeuft() async -> Bool {
        guard let u = URL(string: "http://localhost:\(port)/api/engine") else { return false }
        var r = URLRequest(url: u); r.timeoutInterval = 1
        return ((try? await URLSession.shared.data(for: r))?.1 as? HTTPURLResponse)?.statusCode == 200
    }
    func serverStarten() async {
        // Mac-Paket: nie einen fremden Server nehmen (auf dem Port kann eine andere Engine laufen), dann einen freien Port vom System
        if eingebaut, await laeuft(), let frei = freierPort() { port = frei }
        if await laeuft() { return }
        // Aus dem Finder gestartet hat die App nur den kurzen PATH: Node an den üblichen Orten suchen (im Mac-Paket zuerst das eigene)
        let eigen = Bundle.main.resourceURL?.appendingPathComponent("node/bin/node").path
        let orte = (eingebaut ? [eigen].compactMap { $0 } : []) + ["/opt/homebrew/bin/node", "/usr/local/bin/node", NSHomeDirectory() + "/.local/bin/node"]
        guard let node = orte.first(where: { FileManager.default.isExecutableFile(atPath: $0) }) else { return }
        let p = Process(); p.executableURL = URL(fileURLWithPath: node); p.arguments = ["server.mjs"]; p.currentDirectoryURL = ordner
        var env = ProcessInfo.processInfo.environment; env["PORT"] = String(port)
        env["ENGINE_ELTERN"] = String(ProcessInfo.processInfo.processIdentifier) // F-029: Server endet auch nach einem App-Absturz
        env["PATH"] = "/opt/homebrew/bin:/usr/local/bin:" + NSHomeDirectory() + "/.local/bin:" + (env["PATH"] ?? "/usr/bin:/bin")   // damit der Agent-Chat claude findet
        // Aus einer anderen Engine geöffnet: open gibt deren Umgebung mit, darin ihr Datenordner. ENGINE_HEIMAT_DATEN sagt, dass er
        // von einem Wächter stammt, nicht bewusst gesetzt ist: dann der eigene (für die eigene Engine ist es derselbe Ordner)
        let pfad = { (s: String) in URL(fileURLWithPath: s).standardizedFileURL.path }
        if eingebaut, let fremd = env["ENGINE_HEIMAT_DATEN"], let d = env["ENGINE_DATEN"], pfad(fremd) == pfad(d) { env.removeValue(forKey: "ENGINE_DATEN") }
        if eingebaut, testDaten == nil, env["ENGINE_DATEN"] == nil {
            let d = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent(name)
            try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true); env["ENGINE_DATEN"] = d.path
        }
        if eingebaut { env.removeValue(forKey: "ENGINE_SCHLUESSEL_ORDNER"); env.removeValue(forKey: "NODE_OPTIONS") }
        if let ort = testDaten {
            for name in ["ENGINE_LAGER_ORDNER", "ENGINE_ASSETS_ORDNER", "ENGINE_AGENT_ORDNER", "ENGINE_STAND_ORDNER",
                         "ENGINE_AGENTEN_WURZELN", "ENGINE_EINSTELLUNGEN", "ENGINE_PAPIERKORB", "ENGINE_BEISPIELE_ORDNER",
                         "OHMWERK_EINSTELLUNGEN", "ENGINE_DATEN", "ENGINE_LERNEN_ORDNER", "ENGINE_FRAGEN_ORDNER"] {
                env[name] = ort.appendingPathComponent(name).path
            }
            if eingebaut { env.removeValue(forKey: "ENGINE_BEISPIELE_ORDNER") }
            env["ENGINE_NICHT_OEFFNEN"] = "1"
        }
        // Bildschirmfotos dorthin, wo der Server sie sucht: dieselbe Umgebung wie für den Server, mit Prüf-Ordnern beim Selbsttest
        agentOrdner = env["ENGINE_AGENT_ORDNER"].map { URL(fileURLWithPath: $0) }
            ?? URL(fileURLWithPath: env["ENGINE_DATEN"] ?? ordner.path).appendingPathComponent("ausgabe/agent")
        // Fenster-Schlüssel über die Standardeingabe (F-149). Die Umgebung sagt nur, dass dort einer kommt.
        let leitung = Pipe()
        if !fensterSchluessel.isEmpty { p.standardInput = leitung; env["ENGINE_FENSTER_LEITUNG"] = "1" }
        p.environment = env
        do {
            try p.run(); server = p
            if !fensterSchluessel.isEmpty {
                try leitung.fileHandleForWriting.write(contentsOf: Data((fensterSchluessel + "\n").utf8))
                try leitung.fileHandleForWriting.close()
                selbstGestartet = true
            }
        } catch { FileHandle.standardError.write(Data("Server oder Fenster-Schlüssel: \(error.localizedDescription)\n".utf8)) }
        for _ in 0..<50 { if await laeuft() { return }; try? await Task.sleep(nanoseconds: 100_000_000) }
    }

    /// Freier Port auf 127.0.0.1, vom System vergeben (Port 0)
    func freierPort() -> Int? {
        let s = socket(AF_INET, SOCK_STREAM, 0); guard s >= 0 else { return nil }; defer { close(s) }
        var a = sockaddr_in(); a.sin_len = UInt8(MemoryLayout<sockaddr_in>.size); a.sin_family = sa_family_t(AF_INET); a.sin_port = 0; a.sin_addr.s_addr = inet_addr("127.0.0.1")
        var l = socklen_t(MemoryLayout<sockaddr_in>.size)
        let ok = withUnsafeMutablePointer(to: &a) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { Darwin.bind(s, $0, l) == 0 && getsockname(s, $0, &l) == 0 } }
        return ok ? Int(UInt16(bigEndian: a.sin_port)) : nil
    }

    // ── Menü: ⌘1 bis ⌘9 gehen an die Seite ──
    func menueBauen() {
        let haupt = NSMenu()
        func menue(_ t: String, _ f: (NSMenu) -> Void) { let i = NSMenuItem(); let m = NSMenu(title: t); f(m); i.submenu = m; haupt.addItem(i) }
        func e(_ m: NSMenu, _ t: String, _ a: Selector?, _ k: String = "", _ mod: NSEvent.ModifierFlags = .command, ziel: AnyObject? = nil) -> NSMenuItem {
            let x = NSMenuItem(title: t, action: a, keyEquivalent: k); x.keyEquivalentModifierMask = mod; x.target = ziel; m.addItem(x); return x
        }
        menue("Engine") { m in _ = e(m, "Ausblenden", #selector(NSApplication.hide(_:)), "h"); _ = e(m, "Beenden", #selector(NSApplication.terminate(_:)), "q") }
        menue("Bearbeiten") { m in
            _ = e(m, "Widerrufen", Selector(("undo:")), "z"); _ = e(m, "Wiederholen", Selector(("redo:")), "z", [.command, .shift])
            _ = e(m, "Ausschneiden", #selector(NSText.cut(_:)), "x"); _ = e(m, "Kopieren", #selector(NSText.copy(_:)), "c"); _ = e(m, "Einsetzen", #selector(NSText.paste(_:)), "v"); _ = e(m, "Alles auswählen", #selector(NSText.selectAll(_:)), "a")
        }
        menue("Bereich") { m in for b in bereiche where (1...9).contains(b.taste) { e(m, b.name, #selector(bereich(_:)), String(b.taste), ziel: self).tag = b.taste } }
        menue("Ansicht") { m in
            _ = e(m, "Neu laden", #selector(neuLaden), "r", ziel: self); _ = e(m, "Im Browser öffnen", #selector(imBrowser), "o", [.command, .shift], ziel: self)
            _ = e(m, "Code für den Browser …", #selector(browserCode), ziel: self)
        }
        NSApp.mainMenu = haupt
    }
    @objc func bereich(_ s: NSMenuItem) { web.evaluateJavaScript("window.engineBereich && window.engineBereich(\(s.tag))", completionHandler: nil) }
    @objc func neuLaden() { web.reload() }
    @objc func imBrowser() { if let u = web.url { NSWorkspace.shared.open(u) } }
    @objc func browserCode() {
        func zeige(_ titel: String, _ text: String) { let a = NSAlert(); a.messageText = titel; a.informativeText = text; a.addButton(withTitle: "OK"); a.runModal() }
        guard selbstGestartet, let u = URL(string: "http://localhost:\(port)/api/app/fenster/code") else {
            zeige("Kein Code", "Diese App hat die Engine nicht selbst gestartet. Der Code steht im Terminal, in dem die Engine läuft."); return
        }
        var r = URLRequest(url: u); r.httpMethod = "POST"; r.timeoutInterval = 5; r.httpBody = Data("{}".utf8)
        r.setValue("application/json", forHTTPHeaderField: "Content-Type"); r.setValue(fensterSchluessel, forHTTPHeaderField: "X-Engine-Fenster")
        Task { @MainActor in
            let d = (try? await URLSession.shared.data(for: r))?.0
            let j = d.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
            if let c = j?["code"] as? String { zeige("Code für den Browser: \(c)", "Im Browser eingeben, sobald er danach fragt. Der Code gilt einmal und 5 Minuten.") }
            else { zeige("Kein Code", (j?["fehler"] as? String) ?? "Die Engine antwortet nicht.") }
        }
    }

    /// Öffnet eine Adresse im Standardprogramm des Mac, aber nur Web und Dateien: keine anderen Schemas wie x-apple.systempreferences oder mailto
    ///.
    func nachAussen(_ u: URL) {
        guard ["http", "https", "file"].contains(u.scheme?.lowercased() ?? "") else { return }
        NSWorkspace.shared.open(u)
    }

    // Links nach außen öffnet der Standardbrowser, nicht die App
    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void) {
        if let u = a.request.url, u.host != "localhost", u.host != "127.0.0.1", u.scheme?.hasPrefix("http") == true { nachAussen(u); decisionHandler(.cancel); return }
        decisionHandler(.allow)
    }
    // Neues Fenster (target=_blank, window.open): WebKit fragt hier nach einem Fenster und verwirft den Aufruf, wenn es keins bekommt. Darum tat
    // „In neuem Fenster“ unter großen PDFs im Chat und window.open für Notiz-Anhänge in der App nichts ( der
    func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures f: WKWindowFeatures) -> WKWebView? {
        if let u = a.request.url { nachAussen(u) }
        return nil
    }
    // Nachrichten der Seite an die App (window.webkit.messageHandlers.engine.postMessage), nur von der eigenen Seite (vorher verwarf die
    // Hülle alles). extern → Standardprogramm (nur Web und Dateien, nachAussen); fenster → Adresse der eigenen Engine im Standardbrowser (ein zweites
    // App-Fenster gibt es hier nicht). Eigene Nachrichten einer Engine (etwa aufnahme in der Content Engine) hier weiter unten anhängen.
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
        guard let d = m.body as? [String: Any], herkunftEigen(m.frameInfo) else { return }
        if let s = d["extern"] as? String, let u = URL(string: s) { nachAussen(u); return }
        if let s = d["fenster"] as? String, let b = URL(string: "http://localhost:\(port)/"), let u = URL(string: s, relativeTo: b)?.absoluteURL, u.host == "localhost" || u.host == "127.0.0.1", u.port == port { NSWorkspace.shared.open(u); return }
    }

    /// Kommt eine Frage von der eigenen Seite (http://localhost:<Port der Engine>)?
    func herkunftEigen(_ f: WKFrameInfo) -> Bool {
        let o = f.securityOrigin
        return o.protocol.lowercased() == "http" && (o.host == "localhost" || o.host == "127.0.0.1") && o.port == port
    }

    // ── Dateiauswahl der Seite (<input type="file">, etwa Anhänge im Agent-Chat): ohne diese Methode öffnet WKWebView nichts.
    nonisolated func webView(_ w: WKWebView, runOpenPanelWith p: WKOpenPanelParameters, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping @MainActor @Sendable ([URL]?) -> Void) {
        Task { @MainActor in
            let panel = NSOpenPanel(); panel.allowsMultipleSelection = p.allowsMultipleSelection; panel.canChooseDirectories = false
            completionHandler(panel.runModal() == .OK ? panel.urls : nil)
        }
    }
    // ── Rückfragen der Seite als Mac-Dialog, z. B. „Dieses Gespräch in den Papierkorb legen?“ im Chat ──
    nonisolated func webView(_ w: WKWebView, runJavaScriptAlertPanelWithMessage m: String, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping @MainActor @Sendable () -> Void) {
        Task { @MainActor in
            let a = NSAlert(); a.messageText = m; a.addButton(withTitle: "OK"); a.runModal(); completionHandler()
        }
    }
    nonisolated func webView(_ w: WKWebView, runJavaScriptConfirmPanelWithMessage m: String, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping @MainActor @Sendable (Bool) -> Void) {
        Task { @MainActor in
            let a = NSAlert(); a.messageText = m; a.addButton(withTitle: "OK"); a.addButton(withTitle: "Abbrechen")
            completionHandler(a.runModal() == .alertFirstButtonReturn)
        }
    }
    nonisolated func webView(_ w: WKWebView, runJavaScriptTextInputPanelWithPrompt p: String, defaultText t: String?, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping @MainActor @Sendable (String?) -> Void) {
        Task { @MainActor in
            let a = NSAlert(); a.messageText = p; a.addButton(withTitle: "OK"); a.addButton(withTitle: "Abbrechen")
            let feld = NSTextField(string: t ?? ""); feld.frame = NSRect(x: 0, y: 0, width: 300, height: 24); a.accessoryView = feld; a.window.initialFirstResponder = feld
            completionHandler(a.runModal() == .alertFirstButtonReturn ? feld.stringValue : nil)
        }
    }

    // ── Bild der Seite aus WebKit (Prüfen der Gestaltung ohne Bildschirmzugriff, kein screencapture) ──
    func bild(_ v: Vorschau) async {
        for _ in 0..<120 { try? await Task.sleep(nanoseconds: 250_000_000); if let r = try? await web.evaluateJavaScript("window.engineBereit === true") as? Bool, r { break } }
        try? await Task.sleep(nanoseconds: UInt64(v.warte * 1_000_000_000))
        // Danach warten, bis Schriften und die sichtbaren Bilder der Seite geladen sind, höchstens 10 s (unter Last waren nach der
        let fertig = "document.fonts.status === 'loaded' && [...document.images].filter((i) => { const r = i.getBoundingClientRect(); return r.width > 0 && r.top < 1000 && r.bottom > 0; }).every((i) => i.complete)"
        for _ in 0..<40 { if let r = try? await web.evaluateJavaScript(fertig) as? Bool, r { break }; try? await Task.sleep(nanoseconds: 250_000_000) }
        try? await Task.sleep(nanoseconds: 200_000_000)   // ein paar Bilder Zeit zum Zeichnen
        let k = WKSnapshotConfiguration(); k.rect = CGRect(x: 0, y: 0, width: 1600, height: 1000)
        if let b = try? await web.takeSnapshot(configuration: k), let t = b.tiffRepresentation, let rep = NSBitmapImageRep(data: t), let png = rep.representation(using: .png, properties: [:]) {
            try? png.write(to: URL(fileURLWithPath: v.ziel)); FileHandle.standardError.write(Data("geschrieben: \(v.ziel)\n".utf8))
        }
        NSApp.terminate(nil)
    }
}

// ── Bildschirmfoto für den Agent-Chat ──
// Die Seite fragt über den Antwort-Kanal (public/agent-chat.js):
//   const pfad = await window.webkit.messageHandlers.engineAntwort.postMessage({ bildschirmfoto: true })
// Die App fotografiert das Fenster, aus dem die Frage kam (WKWebView.takeSnapshot), höchstens 1440 px breit, JPEG Qualität 0,6, nach
// <Agent-Ordner>/sicht/<zeit>.jpg (agentOrdner oben: Datenordner, im Mac-Paket nie im Bundle), und gibt den Pfad zurück. Nur die neuesten 30 Fotos bleiben. Nach 1 s ohne Bild antwortet
// sie mit einem Fehler; die Seite schickt dann nur den Text. Das Chat-Fenster bleibt auf dem Foto (es auszublenden, würde sichtbar flackern).
extension Hülle: WKScriptMessageHandlerWithReply {
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage, replyHandler: @escaping @MainActor @Sendable (Any?, String?) -> Void) {
        guard (m.body as? [String: Any])?["bildschirmfoto"] as? Bool == true else { replyHandler(nil, "unbekannte Frage"); return }
        guard herkunftEigen(m.frameInfo) else { replyHandler(nil, "fremde Seite"); return }
        guard let web = m.webView else { replyHandler(nil, "kein Fenster"); return }
        Bildschirmfoto.machen(web, ordner: (agentOrdner ?? standardAgentOrdner).appendingPathComponent("sicht")) { pfad, fehler in replyHandler(pfad, fehler) }
    }
}

@MainActor
enum Bildschirmfoto {
    static let breite = 1440, qualitaet = 0.6, behalten = 30

    static func machen(_ web: WKWebView, ordner: URL, fertig: @escaping @MainActor (String?, String?) -> Void) {
        final class Einmal { var erledigt = false }
        let einmal = Einmal()
        let antwort: @MainActor (String?, String?) -> Void = { p, f in
            guard !einmal.erledigt else { return }
            einmal.erledigt = true; fertig(p, f)
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.0) { MainActor.assumeIsolated { antwort(nil, "Bildschirmfoto dauerte zu lange") } }
        let massstab = web.window?.backingScaleFactor ?? 2
        let ziel = min(breite, Int((web.bounds.width * massstab).rounded()))
        web.takeSnapshot(with: WKSnapshotConfiguration()) { bild, fehler in
            MainActor.assumeIsolated {
                guard !einmal.erledigt else { return }
                guard let bild, ziel > 0, let daten = jpeg(bild, breite: ziel) else { antwort(nil, fehler?.localizedDescription ?? "kein Bild"); return }
                do {
                    try FileManager.default.createDirectory(at: ordner, withIntermediateDirectories: true)
                    let datei = ordner.appendingPathComponent(name()).standardizedFileURL
                    try daten.write(to: datei, options: .atomic)
                    aufraeumen(ordner)
                    antwort(datei.path, nil)
                } catch { antwort(nil, error.localizedDescription) }
            }
        }
    }

    /// Zeitstempel, der sich nach Namen richtig sortiert
    private static func name() -> String {
        let f = DateFormatter(); f.locale = Locale(identifier: "en_US_POSIX"); f.dateFormat = "yyyy-MM-dd-HH-mm-ss-SSS"
        return "\(f.string(from: Date())).jpg"
    }

    /// Auf Zielbreite verkleinern (Fenster-Hintergrund statt Schwarz, falls die Seite durchsichtig ist) und als JPEG
    static func jpeg(_ bild: NSImage, breite: Int) -> Data? {
        guard bild.size.width > 0, bild.size.height > 0 else { return nil }
        let hoehe = max(1, Int((Double(breite) * bild.size.height / bild.size.width).rounded()))
        guard let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: breite, pixelsHigh: hoehe, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true,
                                         isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0),
              let kontext = NSGraphicsContext(bitmapImageRep: rep) else { return nil }
        rep.size = NSSize(width: breite, height: hoehe)
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = kontext
        kontext.imageInterpolation = .high
        let flaeche = NSRect(x: 0, y: 0, width: breite, height: hoehe)
        NSColor.windowBackgroundColor.setFill(); flaeche.fill()
        bild.draw(in: flaeche, from: .zero, operation: .sourceOver, fraction: 1)
        NSGraphicsContext.restoreGraphicsState()
        return rep.representation(using: .jpeg, properties: [.compressionFactor: qualitaet])
    }

    /// Nur die neuesten Fotos behalten (die Namen sortieren nach Zeit)
    private static func aufraeumen(_ ordner: URL) {
        let fm = FileManager.default
        guard let alle = try? fm.contentsOfDirectory(atPath: ordner.path) else { return }
        let fotos = alle.filter { $0.hasSuffix(".jpg") }.sorted()
        for n in fotos.dropLast(behalten) { try? fm.removeItem(at: ordner.appendingPathComponent(n)) }
    }
}

signal(SIGPIPE, SIG_IGN)   // endet der Server, bevor er den Fenster-Schlüssel liest, soll das Schreiben in die Leitung die App nicht beenden
let app = NSApplication.shared
let huelle = MainActor.assumeIsolated { Hülle() }
app.delegate = huelle
app.setActivationPolicy(huelle.pruefen ? .prohibited : (Vorschau.lesen() != nil ? .accessory : .regular))   // Bildvorschau: kein Dock-Symbol, kein Fokus
app.run()
MainActor.assumeIsolated { if huelle.pruefen { exit(huelle.pruefcode) } }
