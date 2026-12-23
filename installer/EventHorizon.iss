; Installs for the person who runs it, so it never asks for an administrator. Nothing is set to start with Windows.
#ifndef Version
  #define Version "1.2.0"
#endif

[Setup]
AppId={{7E3C0B52-6C0D-4B52-9D0E-2B7C7B1E6A41}
AppName=Event Horizon
AppVersion={#Version}
AppVerName=Event Horizon
AppPublisher=Event Horizon
DefaultDirName={autopf}\Event Horizon
PrivilegesRequired=lowest
DisableProgramGroupPage=yes
DisableDirPage=auto
DisableWelcomePage=yes
; the app holds this for as long as it is open
AppMutex=EventHorizon.Running
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
OutputBaseFilename=Event Horizon Setup
SetupIconFile=..\src\EventHorizon\app.ico
UninstallDisplayIcon={app}\EventHorizon.exe
UninstallDisplayName=Event Horizon
WizardStyle=modern dark
WizardBackColor=#000000
WizardSmallImageBackColor=#000000
WizardSmallImageFile=icon.png
Compression=lzma2/max
SolidCompression=yes
#ifdef Signed
SignTool=event
SignedUninstaller=yes
#endif

[Tasks]
Name: desktop; Description: "Put a shortcut on the desktop"; Flags: unchecked

[InstallDelete]
; an update leaves nothing of the old version behind
Type: filesandordirs; Name: "{app}\*.dll"

[Files]
Source: "..\dist\app\*"; DestDir: "{app}"; Excludes: "*.xml"; Flags: ignoreversion recursesubdirs

[Icons]
Name: "{autoprograms}\Event Horizon"; Filename: "{app}\EventHorizon.exe"
Name: "{autodesktop}\Event Horizon"; Filename: "{app}\EventHorizon.exe"; Tasks: desktop

[Registry]
; only turned on inside the app, but it has to go when the app goes
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueName: "Event Horizon"; ValueType: none; Flags: uninsdeletevalue dontcreatekey

[Run]
Filename: "{app}\EventHorizon.exe"; Description: "Open Event Horizon"; Flags: nowait postinstall skipifsilent
; after "Update now" the app comes back by itself
Filename: "{app}\EventHorizon.exe"; Flags: nowait; Check: Reopen

[UninstallDelete]
; the app's own settings and its list of what was scanned, never anybody's files
Type: filesandordirs; Name: "{localappdata}\EventHorizon"

[Code]
function Reopen: Boolean;
begin
  Result := ExpandConstant('{param:reopen|no}') = 'yes';
end;

{ an update asks nothing, so its window is small and only says what happens }
procedure CurPageChanged(CurPageID: Integer);
begin
  if not Reopen or (CurPageID <> wpInstalling) then exit;
  WizardForm.PageNameLabel.Caption := 'Updating to {#Version}';
  WizardForm.PageDescriptionLabel.Caption := 'Event Horizon opens again by itself in a moment.';
  WizardForm.StatusLabel.Visible := False;
  WizardForm.FilenameLabel.Visible := False;
  WizardForm.CancelButton.Visible := False;
  WizardForm.Bevel.Visible := False;
  WizardForm.ProgressGauge.Top := ScaleY(8);
  WizardForm.ProgressGauge.Height := ScaleY(6);
  WizardForm.ClientHeight := ScaleY(150);
end;
