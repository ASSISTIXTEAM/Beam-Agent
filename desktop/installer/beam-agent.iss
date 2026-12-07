; Beam Agent — Windows installer
; SourceDir / OutDir / IconFile can be overridden via ISCC /D flags (packager uses short SUBST paths).
#define MyAppName "Beam Agent"
#ifndef MyAppVersion
  #define MyAppVersion "0.1.32"
#endif
; Numeric VERSIONINFO (Windows rejects prerelease tags like 0.1.23-beta)
#ifndef MyVersionInfo
  #define MyVersionInfo "0.1.32.0"
#endif
#define MyAppPublisher "ASSISTIX"
#define MyAppURL "https://agent.assistix.org/download/"
#define MyAppExeName "Start Beam Agent.vbs"
#ifndef SourceDir
  #define SourceDir "..\..\dist\Beam-Agent"
#endif
#ifndef OutDir
  #define OutDir "..\..\dist\installers"
#endif
#ifndef IconFile
  ; Forward slashes — ISPP treats \r \n \t as escapes inside #define strings
  #define IconFile "..\..\dist\Beam-Agent/resources/app.ico"
#endif

[Setup]
AppId={{A7C3E2B1-9F44-4D6A-8E21-BEAMAGENT0001}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppName} {#MyAppVersion}
AppPublisher={#MyAppPublisher}
AppPublisherURL=https://assistix.org
AppSupportURL=https://agent.assistix.org
AppUpdatesURL={#MyAppURL}
DefaultDirName={localappdata}\Programs\Beam-Agent
DefaultGroupName=Beam Agent
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
OutputDir={#OutDir}
OutputBaseFilename=Beam-Agent-{#MyAppVersion}-Setup
SetupIconFile={#IconFile}
UninstallDisplayIcon={app}\resources\app.ico
; Zip: lzma solid/fast was OOM-killed with ~2–3GB free (Figma/Chrome). Zip keeps RAM low.
Compression=zip
SolidCompression=no
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
CloseApplications=yes
RestartApplications=no
VersionInfoVersion={#MyVersionInfo}
VersionInfoCompany=ASSISTIX
VersionInfoDescription=Beam Agent Setup
VersionInfoProductName=Beam Agent
VersionInfoProductVersion={#MyVersionInfo}
InfoBeforeFile=info-before.txt
LicenseFile=LICENSE.txt

[Languages]
Name: "russian"; MessagesFile: "compiler:Languages\Russian.isl"
Name: "english"; MessagesFile: "compiler:Default.isl"

[Files]
Source: "{#SourceDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs; Excludes: "*.log,.env,.env.*,*.map,*.test.ts,*.test.js,*.spec.ts,*\tests\*,*\__tests__\*,*\issues_manager\descriptions\*"

[Icons]
Name: "{group}\Beam Agent (Early Alpha)"; Filename: "{app}\{#MyAppExeName}"; WorkingDir: "{app}"; IconFilename: "{app}\resources\app.ico"
Name: "{group}\Удалить Beam Agent"; Filename: "{uninstallexe}"
Name: "{autodesktop}\Beam Agent"; Filename: "{app}\{#MyAppExeName}"; WorkingDir: "{app}"; IconFilename: "{app}\resources\app.ico"; Tasks: desktopicon

[Tasks]
Name: "desktopicon"; Description: "Create a desktop icon"; GroupDescription: "Additional icons:"; Flags: unchecked

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "Запустить Beam Agent / Launch Beam Agent"; Flags: nowait postinstall skipifsilent shellexec
Filename: "{app}\{#MyAppExeName}"; Flags: nowait postinstall skipifnotsilent shellexec

