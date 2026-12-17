@echo off
rem Laufende Engine hoeflich beenden. Nur ASCII in dieser Datei.
rem Der Web-Server endet, arbeitende Chats machen fertig. Anderer Port: stopp-windows.cmd --port 3105
setlocal
cd /d "%~dp0"
node werkzeuge\stopp.mjs %*
