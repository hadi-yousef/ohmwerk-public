// @NAME@ für Windows: kleine Hülle wie die Mac-App. Baustein E-022 der Bürohengst Engine, allgemein gemacht in der Vorlage.
// Vorlage mit Platzhaltern: werkzeuge/windows-paket.mjs setzt @NAME@, @ORDNER@, @KURZ@ und @VERSION4@ aus engine.json ein und schreibt die Datei ins Bau-Set.
// Startet den Server (node\node.exe app\windows\start.mjs) unsichtbar, wartet, bis er antwortet, und zeigt die Oberfläche in einem eigenen Fenster mit
// WebView2 (dem Chromium-Fenster von Windows, wie WKWebView am Mac). Fenster zu: Server höflich beenden (Ende-Pipe aus werkzeuge/plattform.mjs),
// nach ENDE_MS hart samt Kindern. Stirbt die Hülle, endet der Server von selbst (ENGINE_ELTERN, server.mjs).
// Ohne WebView2-Laufzeit: Edge im App-Modus, sonst der Standardbrowser mit einem Fenster „@NAME@ läuft“ zum Beenden.
// Nur Seiten der eigenen Adresse (http://127.0.0.1:<Port>) bleiben im Fenster; andere http(s)-Adressen öffnet der Standardbrowser, alles andere nicht.
// Fenster-Schlüssel (werkzeuge/fenster-schluessel.mjs): Was nur der Nutzer im Fenster darf (Karten, Rechte, Starten),
// nimmt die Engine nur mit einem Schlüssel an. Die Hülle würfelt ihn bei jedem Start, gibt ihn dem Server über dessen Standardeingabe und der eigenen
// Seite als window.__engineFenster (Skript beim Anlegen des Dokuments, nur oberstes Fenster, nur http://127.0.0.1:<Port>/app/). Nie in einer Datei, in
// der Umgebung oder in einer Befehlszeile. Ohne WebView2 (Edge oder Standardbrowser) zeigt die Hülle einen Code, der einmal gilt, zum Eintippen.
// Gebaut mit dem C#-Compiler, der in Windows steckt (.NET Framework 4.8, C# 5): windows/bauen.ps1.
//   @ORDNER@.exe                 normal
//   @ORDNER@.exe /probe <datei>  Probe ohne sichtbares Fenster: Server starten, Seite im unsichtbaren Fenster laden, prüfen, beenden, Ergebnis als JSON
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Pipes;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: AssemblyTitle("@NAME@")]
[assembly: AssemblyProduct("@NAME@")]
[assembly: AssemblyDescription("@KURZ@")]
[assembly: AssemblyVersion("@VERSION4@")]
[assembly: AssemblyFileVersion("@VERSION4@")]

static class Huelle
{
    const string NAME = "@NAME@", ORDNER_NAME = "@ORDNER@", MUTEX = "@ORDNER@Huelle";
    const int START_MS = 60000;   // gewählte Grenze: so lange darf der Server zum Antworten brauchen (Start am PC nicht gemessen)
    const int ENDE_MS = 10000;    // gewählte Grenze: so lange darf das höfliche Ende dauern, danach hart
    const int PROBE_MS = 60000;   // gewählte Grenze für die unsichtbare Seite in der Probe

    static string programm = AppDomain.CurrentDomain.BaseDirectory;
    static Process server;
    static int port;
    static StreamWriter protokoll;
    static string fensterSchluessel;   // F-149: nur im Speicher
    static readonly object sperre = new object();

    [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr wert);
    [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool SetProcessDPIAware();

    [STAThread]
    static int Main(string[] args)
    {
        // Scharf auf Bildschirmen mit Skalierung: je Bildschirm (Windows 10 ab 1703), sonst für das ganze System
        try { if (!SetProcessDpiAwarenessContext(new IntPtr(-4))) SetProcessDPIAware(); } catch (Exception) { try { SetProcessDPIAware(); } catch (Exception) { } }
        bool probe = args.Length >= 2 && args[0] == "/probe";
        bool neu;
        using (var m = new Mutex(true, MUTEX, out neu))
        {
            if (!neu && !probe) { MessageBox.Show(NAME + " läuft schon.", NAME, MessageBoxButtons.OK, MessageBoxIcon.Information); return 0; }
            try { return probe ? Probe(args[1]) : Normal(); }
            finally { ServerBeenden(); if (protokoll != null) protokoll.Dispose(); }
        }
    }

    // Ordner aus der Umgebung (nicht aus den bekannten Ordnern von Windows): So kann die Probe einen Test-Benutzerordner unter Temp setzen.
    static string Daten() { return Path.Combine(Umgebung("APPDATA"), ORDNER_NAME); }
    static string Lokal() { return Path.Combine(Umgebung("LOCALAPPDATA"), ORDNER_NAME); }
    static string Umgebung(string n)
    {
        string v = Environment.GetEnvironmentVariable(n);
        if (string.IsNullOrEmpty(v)) throw new InvalidOperationException(n + " ist nicht gesetzt");
        return v;
    }
    static string Adresse() { return "http://127.0.0.1:" + port; }

    static void Log(string t)
    {
        lock (sperre) { if (protokoll != null) { protokoll.WriteLine(DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + " " + t); protokoll.Flush(); } }
    }

    static int Normal()
    {
        Application.EnableVisualStyles();
        string fehler = ServerStarten();
        if (fehler != null) { MessageBox.Show(fehler, NAME, MessageBoxButtons.OK, MessageBoxIcon.Error); return 1; }
        string version = null;
        try { version = CoreWebView2Environment.GetAvailableBrowserVersionString(); } catch (Exception e) { Log("WebView2 fehlt: " + e.Message); }
        if (version != null) { Log("WebView2 " + version); Application.Run(new Fenster(false, null)); return 0; }
        return OhneWebView2();
    }

    // 32 Zufallsbytes als Hex
    static string Zufall()
    {
        var b = new byte[32];
        using (var r = new System.Security.Cryptography.RNGCryptoServiceProvider()) r.GetBytes(b);
        var s = new StringBuilder();
        foreach (byte x in b) s.Append(x.ToString("x2"));
        return s.ToString();
    }

    // Code für ein Browser-Fenster (F-149): Die Engine gibt ihn nur gegen den Schlüssel der Hülle heraus. null, wenn es keinen gibt.
    static string BrowserCode()
    {
        if (fensterSchluessel == null) return null;
        try
        {
            var r = (HttpWebRequest)WebRequest.Create(Adresse() + "/api/app/fenster/code");
            r.Method = "POST"; r.ContentType = "application/json"; r.Timeout = 5000; r.Proxy = null;
            r.Headers["X-Engine-Fenster"] = fensterSchluessel;
            byte[] k = Encoding.UTF8.GetBytes("{}");
            using (var s = r.GetRequestStream()) s.Write(k, 0, k.Length);
            using (var a = (HttpWebResponse)r.GetResponse())
            using (var l = new StreamReader(a.GetResponseStream(), Encoding.UTF8))
            {
                var m = System.Text.RegularExpressions.Regex.Match(l.ReadToEnd(), "\"code\"\\s*:\\s*\"([^\"]+)\"");
                return m.Success ? m.Groups[1].Value : null;
            }
        }
        catch (Exception e) { Log("Browser-Code: " + e.Message); return null; }
    }
    static string CodeText()
    {
        string c = BrowserCode();
        return c == null ? "" : "\n\nCode zum Freischalten: " + c + "\nDer Browser fragt einmal danach, sobald Sie etwas ändern. Der Code gilt einmal und 5 Minuten.";
    }

    // Edge im App-Modus mit eigenem Profil (ein eigener Prozess, auf dessen Ende die Hülle wartet), sonst der Standardbrowser
    static int OhneWebView2()
    {
        string pf86 = Environment.GetEnvironmentVariable("ProgramFiles(x86)") ?? @"C:\Program Files (x86)";
        string pf = Environment.GetEnvironmentVariable("ProgramFiles") ?? @"C:\Program Files";
        foreach (string edge in new[] { Path.Combine(pf86, @"Microsoft\Edge\Application\msedge.exe"), Path.Combine(pf, @"Microsoft\Edge\Application\msedge.exe") })
        {
            if (!File.Exists(edge)) continue;
            var si = new ProcessStartInfo(edge, "--app=" + Adresse() + "/app/ --user-data-dir=\"" + Path.Combine(Lokal(), "Edge") + "\" --no-first-run --no-default-browser-check");
            si.UseShellExecute = false;
            Log("Edge im App-Modus: " + edge);
            using (var p = Process.Start(si))
            {
                string code = CodeText();
                if (code != "") MessageBox.Show(NAME + " läuft in einem Edge-Fenster." + code, NAME, MessageBoxButtons.OK, MessageBoxIcon.Information);
                p.WaitForExit();
            }
            return 0;
        }
        Log("kein Edge: Standardbrowser");
        Process.Start(new ProcessStartInfo(Adresse() + "/app/") { UseShellExecute = true });
        MessageBox.Show(NAME + " läuft im Browser unter " + Adresse() + "/app/" + CodeText() + "\n\nOK beendet " + NAME + ".", NAME, MessageBoxButtons.OK, MessageBoxIcon.Information);
        return 0;
    }

    // Freier Port: der aus engine.json, sonst einer, den Windows vergibt
    static int PortWaehlen()
    {
        int wunsch = 3600;
        try
        {
            string j = File.ReadAllText(Path.Combine(programm, @"app\engine.json"), Encoding.UTF8);
            var m = System.Text.RegularExpressions.Regex.Match(j, "\"port\"\\s*:\\s*(\\d+)");
            if (m.Success) wunsch = int.Parse(m.Groups[1].Value);
        }
        catch (Exception) { }
        foreach (int p in new[] { wunsch, 0 })
        {
            try { var l = new TcpListener(IPAddress.Loopback, p); l.Start(); int frei = ((IPEndPoint)l.LocalEndpoint).Port; l.Stop(); return frei; }
            catch (SocketException) { }
        }
        throw new InvalidOperationException("kein freier Port");
    }

    // null = läuft; sonst Fehlertext für Nutzer
    static string ServerStarten()
    {
        string daten = Daten();
        Directory.CreateDirectory(Path.Combine(daten, "ausgabe"));
        string logDatei = Path.Combine(daten, "ausgabe", "huelle.log");
        try { if (File.Exists(logDatei) && new FileInfo(logDatei).Length > 2000000) File.Copy(logDatei, logDatei + ".alt", true); File.Delete(logDatei); } catch (Exception) { }
        protokoll = new StreamWriter(logDatei, true, new UTF8Encoding(false));
        string node = Path.Combine(programm, @"node\node.exe"), start = Path.Combine(programm, @"app\windows\start.mjs");
        if (!File.Exists(node) || !File.Exists(start)) return "Die Installation ist unvollständig (node.exe oder app fehlt). Bitte neu installieren.";
        port = PortWaehlen();
        var si = new ProcessStartInfo(node, "\"" + start + "\"");
        si.UseShellExecute = false; si.CreateNoWindow = true; si.WorkingDirectory = Path.Combine(programm, "app");
        si.RedirectStandardOutput = true; si.RedirectStandardError = true;
        si.RedirectStandardInput = true;   // Fenster-Schlüssel (F-149)
        si.StandardOutputEncoding = Encoding.UTF8; si.StandardErrorEncoding = Encoding.UTF8;
        si.EnvironmentVariables["PORT"] = port.ToString();
        si.EnvironmentVariables["ENGINE_ELTERN"] = Process.GetCurrentProcess().Id.ToString();
        si.EnvironmentVariables["ENGINE_DATEN"] = daten;
        si.EnvironmentVariables["ENGINE_FENSTER_LEITUNG"] = "1";   // sagt nur, dass der Schlüssel über die Standardeingabe kommt
        si.EnvironmentVariables.Remove("NODE_OPTIONS");   // fremde Node-Optionen nicht erben
        Log("Start " + node + " auf Port " + port);
        server = Process.Start(si);
        try { string s = Zufall(); server.StandardInput.WriteLine(s); server.StandardInput.Close(); fensterSchluessel = s; }
        catch (Exception e) { Log("Fenster-Schlüssel: " + e.Message); }
        server.OutputDataReceived += (s, e) => { if (e.Data != null) Log("[server] " + e.Data); };
        server.ErrorDataReceived += (s, e) => { if (e.Data != null) Log("[server] " + e.Data); };
        server.BeginOutputReadLine(); server.BeginErrorReadLine();
        var uhr = Stopwatch.StartNew();
        while (uhr.ElapsedMilliseconds < START_MS)
        {
            if (server.HasExited) return NAME + " konnte nicht starten (Code " + server.ExitCode + ").\n\nProtokoll: " + logDatei;
            if (Antwortet()) { Log("bereit nach " + uhr.ElapsedMilliseconds + " ms"); return null; }
            Thread.Sleep(150);
        }
        return NAME + " antwortet nicht.\n\nProtokoll: " + logDatei;
    }

    static bool Antwortet()
    {
        try
        {
            var r = (HttpWebRequest)WebRequest.Create(Adresse() + "/api/engine");
            r.Timeout = 1500; r.Proxy = null;
            using (var a = (HttpWebResponse)r.GetResponse()) return a.StatusCode == HttpStatusCode.OK;
        }
        catch (Exception) { return false; }
    }

    // Höflich über die Ende-Pipe (werkzeuge/plattform.mjs, endeHorchen), dann hart samt Kindern
    static void ServerBeenden()
    {
        if (server == null) return;
        try
        {
            if (!server.HasExited)
            {
                try { using (var c = new NamedPipeClientStream(".", "engine-ende-" + server.Id)) { c.Connect(2000); } Log("Ende über die Pipe gesendet"); }
                catch (Exception e) { Log("Ende-Pipe: " + e.Message); }
                if (!server.WaitForExit(ENDE_MS))
                {
                    Log("hart beenden");
                    var k = new ProcessStartInfo("taskkill", "/pid " + server.Id + " /T /F"); k.UseShellExecute = false; k.CreateNoWindow = true;
                    using (var p = Process.Start(k)) p.WaitForExit(5000);
                }
            }
            Log("Server beendet");
        }
        catch (Exception e) { Log("Beenden: " + e.Message); }
        server = null;
    }

    // ── Probe: alles wie im Normalfall, das Fenster aber unsichtbar (durchsichtig, außerhalb des Bildschirms, nicht in der Taskleiste) ──
    static int Probe(string ergebnisDatei)
    {
        var e = new Dictionary<string, string>();
        var uhr = Stopwatch.StartNew();
        string fehler = null;
        try { fehler = ServerStarten(); } catch (Exception x) { fehler = x.Message; }
        e["server_ms"] = uhr.ElapsedMilliseconds.ToString();
        e["port"] = port.ToString();
        if (fehler == null)
        {
            try { e["webview2"] = CoreWebView2Environment.GetAvailableBrowserVersionString(); } catch (Exception x) { e["webview2"] = ""; fehler = "WebView2: " + x.Message; }
        }
        if (fehler == null)
        {
            var f = new Fenster(true, e);
            Application.Run(f);
            if (f.Fehler != null) fehler = f.Fehler;
        }
        ServerBeenden();
        e["ok"] = fehler == null ? "true" : "false";
        e["fehler"] = fehler ?? "";
        var sb = new StringBuilder("{");
        bool erst = true;
        foreach (var kv in e) { sb.Append(erst ? "" : ",").Append("\"").Append(kv.Key).Append("\":").Append(kv.Key == "ok" ? kv.Value : Json(kv.Value)); erst = false; }
        File.WriteAllText(ergebnisDatei, sb.Append("}").ToString(), new UTF8Encoding(false));
        return fehler == null ? 0 : 1;
    }
    static string Json(string s)
    {
        var b = new StringBuilder("\"");
        foreach (char c in s) { if (c == '"' || c == '\\') b.Append('\\').Append(c); else if (c < ' ') b.Append("\\u").Append(((int)c).ToString("x4")); else b.Append(c); }
        return b.Append("\"").ToString();
    }

    public static string App() { return Adresse() + "/app/"; }
    public static bool Eigen(string u)
    {
        Uri x; return Uri.TryCreate(u, UriKind.Absolute, out x) && x.Scheme == "http" && x.Host == "127.0.0.1" && x.Port == port;
    }
    public static void Draussen(string u)
    {
        Uri x;
        if (Uri.TryCreate(u, UriKind.Absolute, out x) && (x.Scheme == "https" || x.Scheme == "http")) { Log("im Browser: " + x.Host); Process.Start(new ProcessStartInfo(x.AbsoluteUri) { UseShellExecute = true }); }
        else Log("gesperrt: " + (x != null ? x.Scheme : "ungültig"));
    }
    public static string WebView2Ordner() { return Path.Combine(Lokal(), "WebView2"); }
    // Skript für das Fenster (F-149): setzt den Schlüssel nur im obersten Fenster der eigenen Seite /app/; null, wenn es keinen gibt
    public static string FensterSkript()
    {
        if (fensterSchluessel == null) return null;
        return "if (window.top === window && self.origin === '" + Adresse() + "' && location.pathname.indexOf('/app/') === 0) window.__engineFenster = '" + fensterSchluessel + "';";
    }
    public static void Protokoll(string t) { Log(t); }

    class Fenster : Form
    {
        readonly WebView2 web = new WebView2();
        readonly bool probe;
        readonly Dictionary<string, string> ergebnis;
        public string Fehler;

        public Fenster(bool probe, Dictionary<string, string> ergebnis)
        {
            this.probe = probe; this.ergebnis = ergebnis;
            Text = NAME;
            try { Icon = Icon.ExtractAssociatedIcon(Assembly.GetExecutingAssembly().Location); } catch (Exception) { }
            Size = new Size(1280, 840); MinimumSize = new Size(720, 480); StartPosition = FormStartPosition.CenterScreen;
            if (probe) { ShowInTaskbar = false; Opacity = 0; StartPosition = FormStartPosition.Manual; Location = new Point(-32000, -32000); }
            web.Dock = DockStyle.Fill; web.DefaultBackgroundColor = Color.FromArgb(245, 245, 247);
            Controls.Add(web);
            Load += async (s, a) => await Anfangen();
        }

        async Task Anfangen()
        {
            try
            {
                var opt = new CoreWebView2EnvironmentOptions();
                var env = await CoreWebView2Environment.CreateAsync(null, WebView2Ordner(), opt);
                await web.EnsureCoreWebView2Async(env);
                var c = web.CoreWebView2;
                c.Settings.AreDevToolsEnabled = false;
                c.Settings.IsStatusBarEnabled = false;
                c.Settings.AreBrowserAcceleratorKeysEnabled = true;
                c.NavigationStarting += (s, a) => { if (!Eigen(a.Uri)) { a.Cancel = true; Draussen(a.Uri); } };
                c.NewWindowRequested += (s, a) => { a.Handled = true; if (Eigen(a.Uri)) web.CoreWebView2.Navigate(a.Uri); else Draussen(a.Uri); };
                c.DocumentTitleChanged += (s, a) => { if (!string.IsNullOrEmpty(c.DocumentTitle)) Text = c.DocumentTitle; };
                c.PermissionRequested += (s, a) => { a.State = CoreWebView2PermissionState.Deny; Protokoll("Berechtigung abgelehnt: " + a.PermissionKind); };
                string fensterSkript = FensterSkript();
                if (fensterSkript != null) await c.AddScriptToExecuteOnDocumentCreatedAsync(fensterSkript);
                if (probe) c.NavigationCompleted += async (s, a) => await ProbePruefen(a.IsSuccess, a.WebErrorStatus.ToString());
                c.Navigate(App());
                if (probe) { var t = new System.Windows.Forms.Timer(); t.Interval = PROBE_MS; t.Tick += (s, a) => { t.Stop(); if (Fehler == null && !ergebnis.ContainsKey("seite")) Fehler = "Seite lud nicht in " + PROBE_MS + " ms"; Close(); }; t.Start(); }
            }
            catch (Exception e)
            {
                Protokoll("Fenster: " + e);
                if (probe) { Fehler = "Fenster: " + e.Message; Close(); return; }
                MessageBox.Show("Das Fenster konnte nicht starten: " + e.Message, NAME, MessageBoxButtons.OK, MessageBoxIcon.Error);
                Close();
            }
        }

        // Probe: Seite geladen? Bereiche da? Eine Anfrage aus dem Fenster geht durch (Origin und Sec-Fetch-Site wie im Browser und der Fenster-Schlüssel, den
        // public/fenster.js an jede schreibende Anfrage hängt; werkzeuge/fenster.mjs)?
        async Task ProbePruefen(bool ok, string status)
        {
            if (ergebnis.ContainsKey("seite")) return;
            ergebnis["seite"] = ok ? "geladen" : status;
            if (!ok) { Fehler = "Seite: " + status; Close(); return; }
            try
            {
                string titel = await web.CoreWebView2.ExecuteScriptAsync("document.title");
                ergebnis["titel"] = titel.Trim('"');
                // ExecuteScriptAsync wartet nicht auf Promises: Das Ergebnis kommt als Nachricht an die Hülle (chrome.webview.postMessage)
                // Speichern wirklich prüfen (bis 0.3.0 ging "{}" hinaus, und 400 galt in probe.ps1 als bestanden): ein anderes Modell als
                // Vorgabe speichern, zurücklesen, dann den Stand von vorher wiederherstellen. Dasselbe Skript prüft am Mac tests/notizen-oberflaeche.test.mjs in Chrome.
                string js = "(async () => { const warte = (ms) => new Promise((r) => setTimeout(r, ms));"
                    + " for (let i = 0; i < 100 && document.querySelectorAll('button').length < 3; i++) await warte(100);"
                    + " const e = await (await fetch('/api/engine')).json();"
                    + " const ort = '/api/app/einstellungen', lies = async () => (await (await fetch(ort, { cache: 'no-store' })).json()).agent.vorgabe;"
                    + " const schreib = (agent) => fetch(ort, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ agent }) });"
                    + " const v = await lies(), probe = v.modell === 'haiku' ? 'sonnet' : 'haiku';"
                    + " const p = await schreib({ modell: probe, denken: '' }), z = await lies();"
                    + " const r = await schreib(v.quelle === 'einstellungen' ? { modell: v.modell, denken: v.denken, konto: v.konto, modus: v.modus } : { modell: '' }), d = await lies();"
                    + " window.chrome.webview.postMessage(JSON.stringify({ name: e.name, bereiche: e.bereiche.map((b) => b.id).join(','), knoepfe: document.querySelectorAll('button').length, post: p.status,"
                    + " zurueckgelesen: z.modell === probe && z.quelle === 'einstellungen', zurueckgesetzt: r.status === 200 && d.modell === v.modell && d.quelle === v.quelle })); })()";
                var fertig = new TaskCompletionSource<string>();
                EventHandler<CoreWebView2WebMessageReceivedEventArgs> h = (s, a) => fertig.TrySetResult(a.TryGetWebMessageAsString());
                web.CoreWebView2.WebMessageReceived += h;
                await web.CoreWebView2.ExecuteScriptAsync(js);
                var w = await Task.WhenAny(fertig.Task, Task.Delay(20000));
                web.CoreWebView2.WebMessageReceived -= h;
                if (w != fertig.Task) Fehler = "Prüfung in der Seite: keine Antwort";
                else ergebnis["pruefung"] = fertig.Task.Result;
            }
            catch (Exception e) { Fehler = "Prüfung: " + e.Message; }
            Close();
        }
    }
}
