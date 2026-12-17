; Installer für @NAME@ unter Windows (Baustein E-022, allgemein gemacht in der Vorlage):
; werkzeuge/windows-paket.mjs setzt @NAME@, @ORDNER@, @APPID@ und @KURZ@ aus engine.json ein. Gebaut mit Inno Setup 7 von windows/bauen.ps1:
;   ISCC.exe /DVersion=0.1.0 /DStufe=<Ordner mit @ORDNER@.exe, node\, app\> /DAusgabe=<Ziel> installer.iss
; Je Benutzer, ohne Adminrechte: Programm nach %LOCALAPPDATA%\Programs\@ORDNER@, Daten nach %APPDATA%\@ORDNER@ (schreibt die App, nicht der
; Installer), Zwischenspeicher des Fensters nach %LOCALAPPDATA%\@ORDNER@. Deinstallieren entfernt Programm, Startmenü, Desktop-Symbol,
; Zwischenspeicher und den Eintrag in „Apps“. Die Daten (alles, was die Engine schreibt) bleiben, außer du sagst beim Deinstallieren „Ja“ (still: /ALLESWEG).
; Daten- und Zwischenspeicher-Ort kommen aus der Umgebung ({%APPDATA}, {%LOCALAPPDATA}), wie in der App: Die Probe setzt dafür einen Ordner unter Temp.
#ifndef Version
  #define Version "0.1.0"
#endif
#ifndef Stufe
  #error Stufe fehlt (/DStufe=<Ordner>)
#endif
#ifndef Ausgabe
  #define Ausgabe "."
#endif

[Setup]
AppId={{@APPID@}
AppName=@NAME@
AppVersion={#Version}
AppVerName=@NAME@ {#Version}
VersionInfoVersion={#Version}.0
VersionInfoProductName=@NAME@
VersionInfoDescription=@NAME@ Setup
DefaultDirName={autopf}\@ORDNER@
DefaultGroupName=@NAME@
DisableProgramGroupPage=yes
DisableDirPage=yes
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
OutputDir={#Ausgabe}
OutputBaseFilename=@ORDNER@-Setup-{#Version}
SetupIconFile=symbol.ico
UninstallDisplayIcon={app}\@ORDNER@.exe
UninstallDisplayName=@NAME@
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
AppMutex=@ORDNER@Huelle
CloseApplications=no
ChangesAssociations=no
ChangesEnvironment=no

[Languages]
Name: "de"; MessagesFile: "compiler:Languages\German.isl"

[Tasks]
Name: "desktop"; Description: "Symbol auf dem Desktop"; Flags: unchecked

[Files]
Source: "{#Stufe}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\@NAME@"; Filename: "{app}\@ORDNER@.exe"; WorkingDir: "{app}"; Comment: "@KURZ@"
Name: "{autodesktop}\@NAME@"; Filename: "{app}\@ORDNER@.exe"; WorkingDir: "{app}"; Tasks: desktop

[Run]
Filename: "{app}\@ORDNER@.exe"; Description: "@NAME@ starten"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
; Zwischenspeicher des Fensters (WebView2, Edge). Den Programmordner räumt Inno selbst (nur was es installiert hat, dann den leeren Ordner);
; bewusst kein Löschen des ganzen {app}: Die Probe prüft, dass die App dort nichts anlegt.
; Nur die eigenen Unterordner, der Ordner selbst nur, wenn er dann leer ist (am PC lag dort schon ein fremder Ordner mit Ablage)
Type: filesandordirs; Name: "{%LOCALAPPDATA}\@ORDNER@\WebView2"
Type: filesandordirs; Name: "{%LOCALAPPDATA}\@ORDNER@\Edge"
Type: dirifempty; Name: "{%LOCALAPPDATA}\@ORDNER@"

[Code]
function AllesWeg(): Boolean;
var
  i: Integer;
begin
  Result := False;
  for i := 1 to ParamCount do
    if CompareText(ParamStr(i), '/ALLESWEG') = 0 then Result := True;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  Daten: String;
begin
  if CurUninstallStep <> usPostUninstall then Exit;
  Daten := ExpandConstant('{%APPDATA}\@ORDNER@');
  if not DirExists(Daten) then Exit;
  if AllesWeg() then
    DelTree(Daten, True, True, True)
  else if not UninstallSilent() then
    if MsgBox('Auch deine Daten löschen?' #13#10 #13#10 + Daten + #13#10 #13#10 +
              'Dort liegt alles, was @NAME@ gespeichert hat. Mit „Nein“ bleibt es für eine spätere Installation.',
              mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES then
      DelTree(Daten, True, True, True);
end;
