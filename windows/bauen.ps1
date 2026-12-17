# Baut den Windows-Installer einer Engine (Baustein E-022 der Buerohengst Engine; allgemein in der Vorlage).
# Laeuft am PC, nur in Temp-Ordnern. Eingang: der entpackte Bau-Satz aus "node werkzeuge/windows-paket.mjs" (Mac: Engine aus Git, Namen aus
# engine.json in windows\paket-name.json, huelle.cs und installer.iss mit eingesetzten Namen) und die drei Downloads aus windows\werkzeuge.json.
# Jede Datei wird vor dem Benutzen gegen die Pruefsumme des Herstellers geprueft.
# Ausgang: <Ziel>\<Ordner>-Setup-<Version>.exe, daneben .sha256 und paket.json.
#   powershell -NoProfile -ExecutionPolicy Bypass -File bauen.ps1 -Quelle <ordner> -Downloads <ordner> -Iscc <ISCC.exe> -Ziel <ordner> [-Version 0.1.0]
# Nur ASCII in dieser Datei: Windows PowerShell 5.1 liest Skripte ohne BOM in der Codepage des Systems.
param(
  [Parameter(Mandatory = $true)][string]$Quelle,
  [Parameter(Mandatory = $true)][string]$Downloads,
  [Parameter(Mandatory = $true)][string]$Iscc,
  [Parameter(Mandatory = $true)][string]$Ziel,
  [string]$Version = '0.1.0'
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2
Add-Type -AssemblyName System.IO.Compression.FileSystem

function Schritt([string]$t) { Write-Host "-- $t" }
function Stopp([string]$t) { Write-Host "FEHLER: $t"; exit 1 }
function Sha256([string]$p) { (Get-FileHash -Algorithm SHA256 -LiteralPath $p).Hash.ToLower() }

$Quelle = (Resolve-Path -LiteralPath $Quelle).Path
$W = Join-Path $Quelle 'windows'
if (-not (Test-Path -LiteralPath (Join-Path $W 'paket-name.json'))) { Stopp "kein Bau-Satz von windows-paket.mjs: $W\paket-name.json fehlt" }
$namen = Get-Content -LiteralPath (Join-Path $W 'paket-name.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$Ordner = $namen.ordner
if ($Ordner -notmatch '^[A-Za-z0-9]+$') { Stopp "Ordnername ungueltig: $Ordner" }
if (-not $PSBoundParameters.ContainsKey('Version') -and $namen.version) { $Version = $namen.version }
$liste = Get-Content -LiteralPath (Join-Path $W 'werkzeuge.json') -Raw -Encoding UTF8 | ConvertFrom-Json
New-Item -ItemType Directory -Force -Path $Ziel | Out-Null
$Ziel = (Resolve-Path -LiteralPath $Ziel).Path
$arbeit = Join-Path $Ziel 'bau'
if (Test-Path -LiteralPath $arbeit) { Remove-Item -LiteralPath $arbeit -Recurse -Force }
$stufe = Join-Path $arbeit 'stufe'
New-Item -ItemType Directory -Force -Path $stufe, (Join-Path $stufe 'node'), (Join-Path $stufe 'lizenzen') | Out-Null

Schritt '1. Downloads pruefen'
$nodeZip = Join-Path $Downloads $liste.node.datei
$nupkg = Join-Path $Downloads $liste.webview2.datei
foreach ($f in @($nodeZip, $nupkg)) { if (-not (Test-Path -LiteralPath $f)) { Stopp "fehlt: $f" } }
if ((Sha256 $nodeZip) -ne $liste.node.sha256) { Stopp "SHA-256 von $nodeZip stimmt nicht" }
if ((Get-Item -LiteralPath $nodeZip).Length -ne $liste.node.bytes) { Stopp "Groesse von $nodeZip stimmt nicht" }
$sha512 = [Convert]::ToBase64String((New-Object System.Security.Cryptography.SHA512Managed).ComputeHash([IO.File]::ReadAllBytes($nupkg)))
if ($sha512 -ne $liste.webview2.sha512_base64) { Stopp "SHA-512 von $nupkg stimmt nicht" }
Write-Host "   Node $($liste.node.version) und WebView2 $($liste.webview2.version): Pruefsummen stimmen"

Schritt '2. Engine nach stufe\app'
$app = Join-Path $stufe 'app'
Copy-Item -LiteralPath $Quelle -Destination $app -Recurse
# Bauteile der Huelle gehoeren nicht ins Paket, nur windows\start.mjs
foreach ($n in @('huelle.cs', 'installer.iss', 'bauen.ps1', 'probe.ps1', 'werkzeuge.json', 'symbol.ico', 'stand.txt', 'paket-name.json')) {
  $p = Join-Path (Join-Path $app 'windows') $n; if (Test-Path -LiteralPath $p) { Remove-Item -LiteralPath $p -Force }
}
$rest = @(Get-ChildItem -LiteralPath (Join-Path $app 'windows') -File | ForEach-Object { $_.Name })
if (($rest -join ',') -ne 'start.mjs') { Stopp "app\windows enthaelt mehr als start.mjs: $($rest -join ', ')" }

Schritt '3. node.exe aus dem offiziellen ZIP'
$z = [IO.Compression.ZipFile]::OpenRead($nodeZip)
try {
  $basis = [IO.Path]::GetFileNameWithoutExtension($liste.node.datei)
  foreach ($e in $z.Entries) {
    if ($e.FullName -eq "$basis/node.exe") { [IO.Compression.ZipFileExtensions]::ExtractToFile($e, (Join-Path $stufe 'node\node.exe')) }
    if ($e.FullName -eq "$basis/LICENSE") { [IO.Compression.ZipFileExtensions]::ExtractToFile($e, (Join-Path $stufe 'lizenzen\Node.js-LICENSE.txt')) }
  }
} finally { $z.Dispose() }
if (-not (Test-Path -LiteralPath (Join-Path $stufe 'node\node.exe'))) { Stopp 'node.exe nicht im ZIP gefunden' }
$nv = & (Join-Path $stufe 'node\node.exe') --version
if ($nv -ne "v$($liste.node.version)") { Stopp "node.exe meldet $nv" }
Write-Host "   node.exe $nv"

Schritt '4. WebView2-Teile aus dem NuGet-Paket'
$z = [IO.Compression.ZipFile]::OpenRead($nupkg)
try {
  $will = @{ 'lib/net462/Microsoft.Web.WebView2.Core.dll' = 'Microsoft.Web.WebView2.Core.dll'; 'lib/net462/Microsoft.Web.WebView2.WinForms.dll' = 'Microsoft.Web.WebView2.WinForms.dll';
             'runtimes/win-x64/native/WebView2Loader.dll' = 'WebView2Loader.dll'; 'LICENSE.txt' = 'lizenzen\WebView2-LICENSE.txt' }
  foreach ($e in $z.Entries) { if ($will.ContainsKey($e.FullName)) { [IO.Compression.ZipFileExtensions]::ExtractToFile($e, (Join-Path $stufe $will[$e.FullName])) } }
} finally { $z.Dispose() }
foreach ($v in $will.Values) { if (-not (Test-Path -LiteralPath (Join-Path $stufe $v))) { Stopp "fehlt im NuGet-Paket: $v" } }

Schritt '5. Huelle mit dem C#-Compiler von Windows (.NET Framework 4.8)'
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path -LiteralPath $csc)) { Stopp "csc.exe fehlt: $csc" }
# Symbol nur, wenn der Bau-Satz eins hat (aus app/icon.swift); sonst das Standard-Symbol von Windows
$ico = Join-Path $W 'symbol.ico'; $icoArg = @(); if (Test-Path -LiteralPath $ico) { $icoArg = @("/win32icon:$ico") }
$out = & $csc /nologo /codepage:65001 /target:winexe /platform:x64 /optimize+ @icoArg `
  /r:System.Windows.Forms.dll /r:System.Drawing.dll "/r:$(Join-Path $stufe 'Microsoft.Web.WebView2.Core.dll')" "/r:$(Join-Path $stufe 'Microsoft.Web.WebView2.WinForms.dll')" `
  "/out:$(Join-Path $stufe "$Ordner.exe")" (Join-Path $W 'huelle.cs') 2>&1
$out | ForEach-Object { Write-Host "   $_" }
if ($LASTEXITCODE -ne 0) { Stopp 'csc meldet Fehler' }
# csc warnt, dass es nur C# 5 kann: das ist gewollt. Andere Warnungen sind Fehler.
$warn = @($out | Where-Object { "$_" -match 'warning' -and "$_" -notmatch 'C# 5|language versions up to' })
if ($warn.Count) { Stopp "csc warnt: $($warn -join ' | ')" }

Schritt '6. Lizenzen'
$three = Get-ChildItem -LiteralPath (Join-Path $app 'three') -Filter 'LICENSE*' -File -ErrorAction SilentlyContinue | Select-Object -First 1
if ($three) { Copy-Item -LiteralPath $three.FullName -Destination (Join-Path $stufe 'lizenzen\three.js-LICENSE.txt') }
$dritte = @(
  "$Ordner enthaelt diese fremden Teile, jeweils unveraendert:",
  '',
  "Node.js $($liste.node.version) (node\node.exe), Lizenz MIT: lizenzen\Node.js-LICENSE.txt, $($liste.node.url)",
  "Microsoft WebView2 SDK $($liste.webview2.version) (Microsoft.Web.WebView2.*.dll, WebView2Loader.dll): lizenzen\WebView2-LICENSE.txt, $($liste.webview2.url)",
  'three.js (app\three), Lizenz MIT: lizenzen\three.js-LICENSE.txt',
  '',
  "Der Installer ist mit Inno Setup $($liste.inno.version) gebaut (https://jrsoftware.org/isinfo.php)."
)
[IO.File]::WriteAllLines((Join-Path $stufe 'lizenzen\DRITTE.txt'), $dritte, (New-Object Text.UTF8Encoding($false)))

Schritt '7. Installer mit Inno Setup'
if (-not (Test-Path -LiteralPath $Iscc)) { Stopp "ISCC.exe fehlt: $Iscc" }
# Inno liest .iss ohne BOM in der Codepage des Systems: mit BOM neu schreiben (Umlaute im Namen und in den Texten)
$iss = Join-Path $arbeit 'installer.iss'
[IO.File]::WriteAllText($iss, [IO.File]::ReadAllText((Join-Path $W 'installer.iss'), [Text.Encoding]::UTF8), (New-Object Text.UTF8Encoding($true)))
if (Test-Path -LiteralPath $ico) { Copy-Item -LiteralPath $ico -Destination (Join-Path $arbeit 'symbol.ico') }
$uhr = [Diagnostics.Stopwatch]::StartNew()
& $Iscc /Q "/DVersion=$Version" "/DStufe=$stufe" "/DAusgabe=$Ziel" $iss
if ($LASTEXITCODE -ne 0) { Stopp "ISCC endete mit $LASTEXITCODE" }
$setup = Join-Path $Ziel "$Ordner-Setup-$Version.exe"
if (-not (Test-Path -LiteralPath $setup)) { Stopp "kein Installer: $setup" }
Write-Host "   ISCC $([int]$uhr.Elapsed.TotalSeconds) s"

Schritt '8. Pruefsumme und paket.json'
$sha = Sha256 $setup
[IO.File]::WriteAllText("$setup.sha256", "$sha  $Ordner-Setup-$Version.exe`n", (New-Object Text.UTF8Encoding($false)))
$stufeBytes = (Get-ChildItem -LiteralPath $stufe -Recurse -File | Measure-Object -Property Length -Sum).Sum
$exeSha = Sha256 (Join-Path $stufe "$Ordner.exe")
$quelleSha = if (Test-Path -LiteralPath (Join-Path $W 'stand.txt')) { (Get-Content -LiteralPath (Join-Path $W 'stand.txt') -Raw).Trim() } else { '' }
$paket = [ordered]@{
  version = $Version; gebaut = (Get-Date).ToString('o'); setup = (Split-Path $setup -Leaf); bytes = (Get-Item -LiteralPath $setup).Length; sha256 = $sha
  installiert_bytes = $stufeBytes; huelle_sha256 = $exeSha; stand = $quelleSha
  node = $liste.node.version; webview2 = $liste.webview2.version; inno = $liste.inno.version; signiert = $false
}
[IO.File]::WriteAllText((Join-Path $Ziel 'paket.json'), ($paket | ConvertTo-Json), (New-Object Text.UTF8Encoding($false)))
Write-Host "   $setup"
Write-Host "   $((Get-Item -LiteralPath $setup).Length) Bytes, SHA-256 $sha, installiert $stufeBytes Bytes"
Write-Host 'Fertig.'
