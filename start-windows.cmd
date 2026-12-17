@echo off
rem Engine unter Windows starten. Nur ASCII in dieser Datei.
rem Braucht nur Node.js 22 oder neuer. Kein Git, kein npm install, kein Netz, keine Anmeldung.
rem Lauscht nur auf 127.0.0.1: keine Frage der Windows-Firewall. Port: PORT oder der Port aus engine.json.
rem Beenden: Strg+C in diesem Fenster oder stopp-windows.cmd.
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 goto keinnode
set NODEMAJOR=0
for /f "tokens=1 delims=." %%v in ('node -p "process.versions.node"') do set NODEMAJOR=%%v
if %NODEMAJOR% LSS 22 goto altnode
if not exist server.mjs goto keinserver
echo Die Engine startet. Im Browser oeffnen: http://localhost:PORT/app/  (der Port steht gleich unten)
echo Beenden: Strg+C in diesem Fenster oder stopp-windows.cmd
node server.mjs %*
exit /b %errorlevel%
:keinnode
echo Node.js fehlt. Bitte Node.js 22 oder neuer von https://nodejs.org installieren (LTS, Haken bei "Add to PATH"),
echo dann ein neues Fenster oeffnen und diese Datei noch einmal starten.
if not defined ENGINE_OHNE_PAUSE pause
exit /b 1
:altnode
echo Node.js ist zu alt (gefunden: Fassung %NODEMAJOR%). Die Engine braucht Node.js 22 oder neuer: https://nodejs.org
if not defined ENGINE_OHNE_PAUSE pause
exit /b 1
:keinserver
echo server.mjs fehlt neben dieser Datei. Bitte den ganzen Ordner der Engine entpacken und start-windows.cmd darin starten.
if not defined ENGINE_OHNE_PAUSE pause
exit /b 1
