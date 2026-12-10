; 공동물류 원가배분 설치 파일 (Inno Setup 6). installer\build_exe.py 가 부름.
;   ISCC /DSrc=<stage 폴더> /DVer=<버전> /DOutDir=<출력 폴더> cost-alloc.iss
; 관리자 권한 없이 사용자 폴더(%LOCALAPPDATA%\공동물류원가배분)에 설치. 데이터(storage·업로드·보고서)는 지우지 않음.

#ifndef Src
  #define Src "..\dist-exe\stage"
#endif
#ifndef Ver
  #define Ver "0.1.0"
#endif
#ifndef OutDir
  #define OutDir "..\dist-exe"
#endif
#define AppName "공동물류 원가배분"
#define Exe "CostAlloc.exe"

[Setup]
AppId={{6E3B7C2A-9F1D-4C8B-A2E5-5D7F0C1B3A90}
AppName={#AppName}
AppVersion={#Ver}
AppVerName={#AppName} {#Ver}
AppPublisher=(주)제때 정보전략팀
DefaultDirName={localappdata}\공동물류원가배분
DefaultGroupName={#AppName}
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
OutputDir={#OutDir}
OutputBaseFilename=공동물류원가배분_설치_{#Ver}
SetupIconFile={#Src}\app.ico
UninstallDisplayIcon={app}\{#Exe}
UninstallDisplayName={#AppName}
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
CloseApplications=force
RestartApplications=no

[Languages]
#if FileExists(AddBackslash(CompilerPath) + "Languages\Korean.isl")
Name: "ko"; MessagesFile: "compiler:Languages\Korean.isl"
#else
Name: "en"; MessagesFile: "compiler:Default.isl"
#endif

[Tasks]
Name: "desktop"; Description: "바탕화면에 바로가기 만들기"; GroupDescription: "바로가기:"
Name: "startup"; Description: "윈도우 시작 때 서버 자동 실행(브라우저는 안 염)"; GroupDescription: "자동 실행:"; Flags: unchecked

[Dirs]
Name: "{app}\storage"; Flags: uninsneveruninstall
Name: "{app}\업로드"; Flags: uninsneveruninstall
Name: "{app}\보고서"; Flags: uninsneveruninstall
Name: "{app}\보고서\틀"; Flags: uninsneveruninstall

[Files]
Source: "{#Src}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[InstallDelete]
; 예전 버전의 화면 파일이 남지 않게(데이터 폴더는 건드리지 않음)
Type: filesandordirs; Name: "{app}\app"
Type: filesandordirs; Name: "{app}\_internal"

[Icons]
Name: "{group}\{#AppName}"; Filename: "{app}\{#Exe}"; WorkingDir: "{app}"; IconFilename: "{app}\app.ico"
Name: "{group}\데이터 폴더 열기"; Filename: "{app}\storage"
Name: "{group}\보고서 폴더 열기"; Filename: "{app}\보고서"
Name: "{group}\사용법"; Filename: "{app}\사용법.txt"
Name: "{group}\{#AppName} 제거"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\{#Exe}"; WorkingDir: "{app}"; IconFilename: "{app}\app.ico"; Tasks: desktop
Name: "{userstartup}\{#AppName} 서버"; Filename: "{app}\{#Exe}"; Parameters: "--no-browser"; WorkingDir: "{app}"; IconFilename: "{app}\app.ico"; Flags: runminimized; Tasks: startup

[Run]
Filename: "{app}\{#Exe}"; Description: "지금 실행"; WorkingDir: "{app}"; Flags: nowait postinstall skipifsilent

[UninstallRun]
Filename: "{sys}\taskkill.exe"; Parameters: "/f /im {#Exe}"; Flags: runhidden; RunOnceId: "StopServer"

[Code]
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Code: Integer;
begin
  { 켜져 있는 서버를 끄고 덮어씀 }
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/f /im {#Exe}', '', SW_HIDE, ewWaitUntilTerminated, Code);
  Result := '';
end;
