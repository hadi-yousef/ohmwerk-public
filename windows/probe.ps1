# Probe des Windows-Installers einer Engine (Baustein E-022 der Buerohengst Engine; allgemein in der Vorlage).
# Laeuft am PC, ohne sichtbares Fenster. Namen aus paket-name.json neben diesem Skript (schreibt werkzeuge/windows-paket.mjs).
# Test-Benutzerordner unter Temp: APPDATA und LOCALAPPDATA zeigen fuer Installer, App und Deinstaller dorthin, das Programm kommt nach
# <Arbeit>\benutzer\Programme\<Ordner>. Was Windows trotzdem im echten Konto anlegt (Startmenue-Eintrag, Eintrag in "Apps" unter HKCU),
# wird vorher und nachher verglichen und muss nach dem Deinstallieren wieder weg sein.
#   1. Installieren still, ohne Adminrechte          5. Deinstallieren ohne /ALLESWEG: Daten bleiben
#   2. Programmordner merken (Dateien + SHA-256)      6. noch einmal installieren, Daten sind wieder da
#   3. <Ordner>.exe /probe (Server, Seite, POST)     7. Deinstallieren mit /ALLESWEG: nichts bleibt
#   3b. Absturz der Huelle: Server endet von selbst
#   4. Programmordner unveraendert, Daten in APPDATA  8. Test-Ordner weg, keine eigenen Prozesse
#   powershell -NoProfile -ExecutionPolicy Bypass -File probe.ps1 -Setup <Ordner-Setup.exe> -Arbeit <neuer Temp-Ordner>
# Nur ASCII (Windows PowerShell 5.1 liest ohne BOM in der Codepage des Systems).
param(
  [Parameter(Mandatory = $true)][string]$Setup,
  [Parameter(Mandatory = $true)][string]$Arbeit
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2
$namen = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'paket-name.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$Ordner = $namen.ordner; $AppId = $namen.appId
if ($Ordner -notmatch '^[A-Za-z0-9]+$') { throw "Ordnername ungueltig: $Ordner" }
$ergebnis = [ordered]@{ ok = $false; schritte = @() }
$fehler = New-Object System.Collections.ArrayList
function Notiz([string]$name, [bool]$gut, [string]$text) {
  $script:ergebnis.schritte += [ordered]@{ schritt = $name; ok = $gut; text = $text }
  Write-Host ("{0} {1}: {2}" -f $(if ($gut) { 'OK  ' } else { 'ROT ' }), $name, $text)
  if (-not $gut) { [void]$script:fehler.Add("$name - $text") }
}
function LeseHash([string]$datei) {
  # geteilter Lesezugriff: auch Dateien, die ein laufender Prozess offen hat (Astra am PC)
  $f = [IO.File]::Open($datei, [IO.FileMode]::Open, [IO.FileAccess]::Read, ([IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete))
  $sha = [Security.Cryptography.SHA256]::Create()
  try { [BitConverter]::ToString($sha.ComputeHash($f)).Replace('-', '') }
  finally { $sha.Dispose(); $f.Dispose() }
}
function Liste([string]$ordner) {
  if (-not (Test-Path -LiteralPath $ordner)) { return @() }
  $n = $ordner.Length
  @(Get-ChildItem -LiteralPath $ordner -Recurse -File -Force | Sort-Object FullName | ForEach-Object { $_.FullName.Substring($n) + ' ' + (LeseHash $_.FullName) })
}
function Eintraege() { @(Get-ChildItem 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall' -ErrorAction SilentlyContinue | ForEach-Object { $_.PSChildName }) }
function Startmenue() { $p = [Environment]::GetFolderPath('Programs'); @(Get-ChildItem -LiteralPath $p -Filter "$($namen.name)*" -Force -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName }) }
function Desktop() { $p = [Environment]::GetFolderPath('Desktop'); @(Get-ChildItem -LiteralPath $p -Filter "$($namen.name)*" -Force -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName }) }
function Eigene([string]$ordner) { @(Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($ordner, [StringComparison]::OrdinalIgnoreCase) }) }
function Warte([scriptblock]$bed, [int]$ms) { $u = [Diagnostics.Stopwatch]::StartNew(); while ($u.ElapsedMilliseconds -lt $ms) { if (& $bed) { return $true }; Start-Sleep -Milliseconds 200 }; return (& $bed) }

if (Test-Path -LiteralPath $Arbeit) { throw "Arbeit gibt es schon: $Arbeit (bitte einen neuen Ordner)" }
New-Item -ItemType Directory -Force -Path $Arbeit | Out-Null
$Arbeit = (Resolve-Path -LiteralPath $Arbeit).Path
$T = Join-Path $Arbeit 'benutzer'
$roaming = Join-Path $T 'AppData\Roaming'; $lokal = Join-Path $T 'AppData\Local'; $dir = Join-Path $T "Programme\$Ordner"
New-Item -ItemType Directory -Force -Path $roaming, $lokal | Out-Null
$echtAppdata = $env:APPDATA; $echtLokal = $env:LOCALAPPDATA
$env:APPDATA = $roaming; $env:LOCALAPPDATA = $lokal
$daten = Join-Path $roaming $Ordner; $cache = Join-Path $lokal $Ordner
$vorher = @{ eintraege = Eintraege; start = Startmenue; desktop = Desktop }
# Echte Ordner gleichen Namens (kann es schon geben, z. B. von anderen Laeufen): duerfen sich durch die Probe nicht aendern
$echtVorher = @(Liste (Join-Path $echtAppdata $Ordner)) + @(Liste (Join-Path $echtLokal $Ordner))
$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
$ergebnis.erhoeht = $admin
$ergebnis.setup = (Split-Path $Setup -Leaf); $ergebnis.setup_sha256 = (Get-FileHash -Algorithm SHA256 -LiteralPath $Setup).Hash.ToLower()

function Installieren([string]$log) {
  $u = [Diagnostics.Stopwatch]::StartNew()
  $p = Start-Process -FilePath $Setup -ArgumentList @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/CURRENTUSER', "/DIR=`"$dir`"", "/LOG=`"$log`"") -Wait -PassThru
  return @{ code = $p.ExitCode; ms = $u.ElapsedMilliseconds }
}
function Deinstallieren([string[]]$extra) {
  $u = [Diagnostics.Stopwatch]::StartNew()
  $unins = Join-Path $dir 'unins000.exe'
  if (-not (Test-Path -LiteralPath $unins)) { return @{ code = -1; ms = 0 } }
  $p = Start-Process -FilePath $unins -ArgumentList (@('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART') + $extra) -Wait -PassThru
  # Der Deinstaller startet eine Kopie von sich aus Temp und endet: auf das Verschwinden des Programmordners warten
  $weg = Warte { -not (Test-Path -LiteralPath $dir) } 60000
  return @{ code = $p.ExitCode; ms = $u.ElapsedMilliseconds; weg = $weg }
}

try {
  # 1
  $i = Installieren (Join-Path $Arbeit 'install-1.log')
  $da = (Test-Path -LiteralPath (Join-Path $dir "$Ordner.exe")) -and (Test-Path -LiteralPath (Join-Path $dir 'node\node.exe')) -and (Test-Path -LiteralPath (Join-Path $dir 'app\windows\start.mjs'))
  Notiz 'installieren' ($i.code -eq 0 -and $da) "Code $($i.code), $($i.ms) ms, Prozess erhoeht: $admin"
  $ergebnis.install_ms = $i.ms
  $neuEintrag = @(Eintraege | Where-Object { $vorher.eintraege -notcontains $_ })
  Notiz 'eintrag-apps' ($neuEintrag.Count -eq 1) "HKCU neu: $($neuEintrag -join ', ')"
  $startNeu = @(Startmenue | Where-Object { $vorher.start -notcontains $_ })
  Notiz 'startmenue' ($startNeu.Count -eq 1) "neu: $($startNeu -join ', ')"
  $groesse = (Get-ChildItem -LiteralPath $dir -Recurse -File -Force | Measure-Object -Property Length -Sum).Sum
  $ergebnis.installiert_bytes = $groesse
  # 2
  $liste1 = Liste $dir
  # 3
  $pj = Join-Path $Arbeit 'probe-1.json'
  $u = [Diagnostics.Stopwatch]::StartNew()
  $p = Start-Process -FilePath (Join-Path $dir "$Ordner.exe") -ArgumentList @('/probe', "`"$pj`"") -Wait -PassThru
  $ergebnis.probe_ms = $u.ElapsedMilliseconds
  $pr = if (Test-Path -LiteralPath $pj) { Get-Content -LiteralPath $pj -Raw -Encoding UTF8 | ConvertFrom-Json } else { $null }
  $ergebnis.probe = $pr
  $gut = $p.ExitCode -eq 0 -and $pr -and $pr.ok -and $pr.seite -eq 'geladen'
  Notiz 'starten' $gut "Code $($p.ExitCode), $($u.ElapsedMilliseconds) ms, $(if ($pr) { "Server $($pr.server_ms) ms, WebView2 $($pr.webview2), Seite $($pr.seite), Fehler '$($pr.fehler)'" } else { 'kein Ergebnis' })"
  if ($pr -and $pr.PSObject.Properties['pruefung']) {
    $q = $pr.pruefung | ConvertFrom-Json
    Notiz 'oberflaeche' ($q.name -eq $namen.name -and $q.bereiche -and $q.knoepfe -ge 3) "Name $($q.name), Bereiche $($q.bereiche), Knoepfe $($q.knoepfe)"
    # Speichern geht wirklich: Die Seite speichert ein anderes Modell als Vorgabe, liest es zurueck und stellt den alten Stand her
    # (Skript in huelle.cs). Bis 0.3.0 schickte sie "{}", und jede Antwort ausser 403 und 5xx galt als bestanden, auch 400.
    $gelesen = $q.PSObject.Properties['zurueckgelesen'] -and $q.zurueckgelesen -eq $true
    $zurueck = $q.PSObject.Properties['zurueckgesetzt'] -and $q.zurueckgesetzt -eq $true
    Notiz 'post-aus-dem-fenster' ($q.post -eq 200 -and $gelesen -and $zurueck) "POST /api/app/einstellungen aus dem Fenster: HTTP $($q.post), zurueckgelesen: $gelesen, alter Stand wieder da: $zurueck"
  } else { Notiz 'oberflaeche' $false 'keine Pruefung aus der Seite' }
  Notiz 'prozesse-nach-ende' ((Warte { @(Eigene $dir).Count -eq 0 } 15000)) "laufend: $((Eigene $dir | ForEach-Object { "$($_.ProcessId) $($_.Name)" }) -join ', ')"
  # 3b: Huelle stirbt ohne Aufraeumen (Absturz): der Server muss von selbst enden (ENGINE_ELTERN, server.mjs prueft unter Windows, ob es den Prozess noch gibt)
  $stell = Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoProfile', '-Command', 'Start-Sleep -Seconds 120') -WindowStyle Hidden -PassThru
  $sp = (Get-Random -Minimum 20000 -Maximum 40000)
  $si = New-Object Diagnostics.ProcessStartInfo((Join-Path $dir 'node\node.exe'), "`"$(Join-Path $dir 'app\windows\start.mjs')`"")
  $si.UseShellExecute = $false; $si.CreateNoWindow = $true; $si.WorkingDirectory = (Join-Path $dir 'app')
  $si.EnvironmentVariables['PORT'] = "$sp"; $si.EnvironmentVariables['ENGINE_ELTERN'] = "$($stell.Id)"; $si.EnvironmentVariables['ENGINE_DATEN'] = $daten
  $srv = [Diagnostics.Process]::Start($si)
  $bereit = Warte { try { (Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 "http://127.0.0.1:$sp/api/engine").StatusCode -eq 200 } catch { $false } } 60000
  Stop-Process -Id $stell.Id -Force
  $u = [Diagnostics.Stopwatch]::StartNew()
  $endet = Warte { $srv.HasExited } 20000
  if (-not $endet) { & taskkill /pid $srv.Id /T /F | Out-Null }
  Notiz 'huelle-absturz' ($bereit -and $endet) "Server bereit: $bereit, endete nach dem Tod der Huelle: $endet ($($u.ElapsedMilliseconds) ms)"
  # 4
  $liste2 = Liste $dir
  $neuImProgramm = @(Compare-Object $liste1 $liste2 | ForEach-Object { "$($_.SideIndicator) $($_.InputObject)" })
  Notiz 'programmordner-unveraendert' ($neuImProgramm.Count -eq 0) "$($liste1.Count) Dateien; Unterschiede: $($neuImProgramm -join ' | ')"
  $ablage = $daten
  Notiz 'daten-in-appdata' (Test-Path -LiteralPath (Join-Path $daten 'ausgabe\huelle.log')) "$daten (huelle.log: $(Test-Path -LiteralPath (Join-Path $daten 'ausgabe\huelle.log')))"
  $echtNachher = @(Liste (Join-Path $echtAppdata $Ordner)) + @(Liste (Join-Path $echtLokal $Ordner))
  $echtAnders = @(Compare-Object $echtVorher $echtNachher)
  Notiz 'nichts-im-echten-appdata' ($echtAnders.Count -eq 0) "echtes %APPDATA%\$Ordner und %LOCALAPPDATA%\$Ordner unveraendert ($($echtVorher.Count) Dateien vorher)"
  # 5
  $marke = Join-Path $ablage 'probe-marke.txt'; Set-Content -LiteralPath $marke -Value 'bleibt' -Encoding ASCII
  $d = Deinstallieren @()
  Notiz 'deinstallieren-daten-bleiben' ($d.weg -and (Test-Path -LiteralPath $marke) -and -not (Test-Path -LiteralPath $cache)) "Code $($d.code), $($d.ms) ms, Programm weg: $($d.weg), Daten da: $(Test-Path -LiteralPath $marke), Zwischenspeicher weg: $(-not (Test-Path -LiteralPath $cache))"
  # 6
  $i = Installieren (Join-Path $Arbeit 'install-2.log')
  Notiz 'neu-installieren' ($i.code -eq 0 -and (Test-Path -LiteralPath $marke)) "Code $($i.code), $($i.ms) ms, alte Daten da: $(Test-Path -LiteralPath $marke)"
  # 7
  $d = Deinstallieren @('/ALLESWEG')
  $ergebnis.deinstall_ms = $d.ms
  Notiz 'deinstallieren-alles' ($d.weg -and -not (Test-Path -LiteralPath $daten) -and -not (Test-Path -LiteralPath $cache)) "Code $($d.code), $($d.ms) ms, Programm weg: $($d.weg), Daten weg: $(-not (Test-Path -LiteralPath $daten))"
  $restEintrag = @(Eintraege | Where-Object { $vorher.eintraege -notcontains $_ })
  $restStart = @(Startmenue | Where-Object { $vorher.start -notcontains $_ })
  $restDesk = @(Desktop | Where-Object { $vorher.desktop -notcontains $_ })
  Notiz 'rueckstandsfrei-konto' ($restEintrag.Count -eq 0 -and $restStart.Count -eq 0 -and $restDesk.Count -eq 0) "HKCU: $($restEintrag -join ', '); Startmenue: $($restStart -join ', '); Desktop: $($restDesk -join ', ')"
  $restT = @(Get-ChildItem -LiteralPath $T -Recurse -Force -File -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName.Substring($T.Length) })
  Notiz 'rueckstandsfrei-ordner' ($restT.Count -eq 0) "Dateien im Test-Benutzerordner: $($restT.Count) $($restT -join ', ')"
}
catch { Notiz 'abbruch' $false $_.Exception.Message }
finally {
  # 8: Aufraeumen, auch nach einem Fehler: eigene Prozesse, Programm (Deinstaller), Test-Ordner, Eintraege im echten Konto
  foreach ($x in (Eigene $T)) { try { & taskkill /pid $x.ProcessId /T /F | Out-Null } catch { } }
  if (Test-Path -LiteralPath (Join-Path $dir 'unins000.exe')) { try { Deinstallieren @('/ALLESWEG') | Out-Null } catch { } }
  foreach ($k in @(Eintraege | Where-Object { $vorher.eintraege -notcontains $_ })) { if ($k -like "{$AppId}*") { Remove-Item -LiteralPath "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\$k" -Recurse -Force } }
  foreach ($s in @(Startmenue | Where-Object { $vorher.start -notcontains $_ })) { Remove-Item -LiteralPath $s -Recurse -Force }
  $env:APPDATA = $echtAppdata; $env:LOCALAPPDATA = $echtLokal
  if (Test-Path -LiteralPath $T) { Remove-Item -LiteralPath $T -Recurse -Force }
  Notiz 'aufgeraeumt' (-not (Test-Path -LiteralPath $T) -and @(Eigene $Arbeit).Count -eq 0) "Test-Benutzerordner weg: $(-not (Test-Path -LiteralPath $T))"
  $ergebnis.ok = $fehler.Count -eq 0
  $ergebnis.fehler = @($fehler)
  [IO.File]::WriteAllText((Join-Path $Arbeit 'probe-ergebnis.json'), ($ergebnis | ConvertTo-Json -Depth 6), (New-Object Text.UTF8Encoding($false)))
  Write-Host "Ergebnis: $(Join-Path $Arbeit 'probe-ergebnis.json') - $(if ($ergebnis.ok) { 'GRUEN' } else { 'ROT' })"
}
if ($ergebnis.ok) { exit 0 } else { exit 1 }
