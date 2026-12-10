; 공동물류 원가배분 설치 파일 (NSIS 3, zlib 라이선스). installer\build_exe.py 가 부름.
;   makensis /DSRC=<stage 폴더> /DVER=<버전> /DDISTDIR=<출력 폴더> cost-alloc.nsi
; 관리자 권한 없이 사용자 폴더(%LOCALAPPDATA%\공동물류원가배분)에 설치. 데이터(storage·업로드·보고서)는 지우지 않음.
Unicode true
!include "MUI2.nsh"

!define APPNAME "공동물류 원가배분"
!define EXE "CostAlloc.exe"
!define UNKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\CostAlloc"

Name "${APPNAME}"
OutFile "${DISTDIR}\공동물류원가배분_설치_${VER}.exe"
InstallDir "$LOCALAPPDATA\공동물류원가배분"
InstallDirRegKey HKCU "${UNKEY}" "InstallLocation"
RequestExecutionLevel user
SetCompressor /SOLID lzma
BrandingText "(주)제때 정보전략팀"

!define MUI_ICON "${SRC}\app.ico"
!define MUI_UNICON "${SRC}\app.ico"
!define MUI_ABORTWARNING
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "지금 실행"
!define MUI_FINISHPAGE_SHOWREADME "$INSTDIR\사용법.txt"
!define MUI_FINISHPAGE_SHOWREADME_TEXT "사용법 보기"
!define MUI_FINISHPAGE_SHOWREADME_NOTCHECKED
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Korean"

Section "프로그램 (필수)" SecMain
  SectionIn RO
  nsExec::Exec 'taskkill /f /im ${EXE}'   ; 켜져 있는 서버를 끄고 덮어씀
  Sleep 500
  RMDir /r "$INSTDIR\app"                 ; 예전 화면 파일이 남지 않게(데이터 폴더는 그대로)
  RMDir /r "$INSTDIR\_internal"
  SetOutPath "$INSTDIR"
  File /r "${SRC}\*.*"
  CreateDirectory "$INSTDIR\storage"
  CreateDirectory "$INSTDIR\업로드"
  CreateDirectory "$INSTDIR\보고서\틀"
  WriteUninstaller "$INSTDIR\제거.exe"

  SetOutPath "$INSTDIR"
  CreateDirectory "$SMPROGRAMS\${APPNAME}"
  CreateShortcut "$SMPROGRAMS\${APPNAME}\${APPNAME}.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\app.ico"
  CreateShortcut "$SMPROGRAMS\${APPNAME}\데이터 폴더 열기.lnk" "$INSTDIR\storage"
  CreateShortcut "$SMPROGRAMS\${APPNAME}\보고서 폴더 열기.lnk" "$INSTDIR\보고서"
  CreateShortcut "$SMPROGRAMS\${APPNAME}\사용법.lnk" "$INSTDIR\사용법.txt"
  CreateShortcut "$SMPROGRAMS\${APPNAME}\${APPNAME} 제거.lnk" "$INSTDIR\제거.exe"

  WriteRegStr HKCU "${UNKEY}" "DisplayName" "${APPNAME}"
  WriteRegStr HKCU "${UNKEY}" "DisplayVersion" "${VER}"
  WriteRegStr HKCU "${UNKEY}" "Publisher" "(주)제때 정보전략팀"
  WriteRegStr HKCU "${UNKEY}" "DisplayIcon" "$INSTDIR\app.ico"
  WriteRegStr HKCU "${UNKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNKEY}" "UninstallString" '"$INSTDIR\제거.exe"'
  WriteRegDWORD HKCU "${UNKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNKEY}" "NoRepair" 1
SectionEnd

Section "바탕화면 바로가기" SecDesk
  SetOutPath "$INSTDIR"
  CreateShortcut "$DESKTOP\${APPNAME}.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\app.ico"
SectionEnd

Section /o "윈도우 시작 때 서버 자동 실행 (브라우저는 안 염)" SecStart
  SetOutPath "$INSTDIR"
  CreateShortcut "$SMSTARTUP\${APPNAME} 서버.lnk" "$INSTDIR\${EXE}" "--no-browser" "$INSTDIR\app.ico" 0 SW_SHOWMINIMIZED
SectionEnd

Section "Uninstall"
  nsExec::Exec 'taskkill /f /im ${EXE}'
  Sleep 500
  RMDir /r "$INSTDIR\app"
  RMDir /r "$INSTDIR\_internal"
  RMDir /r "$INSTDIR\tools"
  Delete "$INSTDIR\${EXE}"
  Delete "$INSTDIR\app.ico"
  Delete "$INSTDIR\knowledge.txt"
  Delete "$INSTDIR\사용법.txt"
  Delete "$INSTDIR\VERSION.txt"
  Delete "$INSTDIR\제거.exe"
  RMDir "$INSTDIR"                         ; storage·업로드·보고서가 남아 있으면 폴더도 남음
  RMDir /r "$SMPROGRAMS\${APPNAME}"
  Delete "$DESKTOP\${APPNAME}.lnk"
  Delete "$SMSTARTUP\${APPNAME} 서버.lnk"
  DeleteRegKey HKCU "${UNKEY}"
SectionEnd
