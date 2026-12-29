#define Version GetStringFileInfo("target\portable\Anicode\Anicode.exe", "ProductVersion")
#define Identity "Anicode.Desktop"

[Setup]
AppId={#Identity}
AppName=Anicode
AppVersion={#Version}
AppPublisher=Anicode
AppVerName=Anicode {#Version}
VersionInfoVersion={#Version}.0
DefaultDirName={localappdata}\Programs\Anicode
DefaultGroupName=Anicode
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
DisableProgramGroupPage=yes
AllowNoIcons=yes
WizardStyle=modern dynamic
SetupIconFile=brand\anicode.ico
UninstallDisplayIcon={app}\Anicode.exe
OutputDir=target
OutputBaseFilename=Anicode-Setup-x64
Compression=lzma2/fast
SolidCompression=yes
CloseApplications=no
RestartApplications=no
SetupLogging=no
UsePreviousAppDir=yes
ChangesAssociations=no

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
Source: "target\MicrosoftEdgeWebview2Setup.exe"; Flags: dontcopy
Source: "target\portable\Anicode\*"; DestDir: "{app}"; Excludes: "\runtime\dist\client\.vite"; Flags: ignoreversion recursesubdirs createallsubdirs
; Wine marks dot directories hidden, which excludes the Vite asset manifest from wildcards.
Source: "target\portable\Anicode\runtime\dist\client\.vite\manifest.json"; DestDir: "{app}\runtime\dist\client\.vite"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\Anicode"; Filename: "{app}\Anicode.exe"; WorkingDir: "{app}"; AppUserModelID: "{#Identity}"
Name: "{autodesktop}\Anicode"; Filename: "{app}\Anicode.exe"; WorkingDir: "{app}"; AppUserModelID: "{#Identity}"; Tasks: desktopicon

[Run]
Filename: "{app}\Anicode.exe"; Description: "{cm:LaunchProgram,Anicode}"; Flags: nowait postinstall skipifsilent unchecked

[Code]
function HasRuntime: Boolean;
var
  Version: String;
  Key: String;
begin
  Key := 'Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}';
  Result := (RegQueryStringValue(HKLM32, Key, 'pv', Version) and (Version <> '') and (Version <> '0.0.0.0'))
    or (RegQueryStringValue(HKCU, Key, 'pv', Version) and (Version <> '') and (Version <> '0.0.0.0'));
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Status: Integer;
begin
  Result := '';
  if not HasRuntime then
  begin
    ExtractTemporaryFile('MicrosoftEdgeWebview2Setup.exe');
    if not Exec(ExpandConstant('{tmp}\MicrosoftEdgeWebview2Setup.exe'), '/silent /install', '',
      SW_HIDE, ewWaitUntilTerminated, Status) or not HasRuntime then
      Result := 'Anicode needs Microsoft Edge WebView2. Check your internet connection or install the WebView2 Runtime, then retry.';
  end;
end;
