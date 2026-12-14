@echo off
chcp 65001 >nul
rem 윈도우 시작할 때 원가배분 서버를 자동으로 켜려면 이 파일을 한 번 실행 (시작프로그램 폴더에 바로가기를 만듦)
set TARGET=%~dp0원가배분 시작.bat
set LNK=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\공동물류 원가배분 서버.lnk
powershell -NoProfile -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut($env:LNK); $s.TargetPath=$env:TARGET; $s.WorkingDirectory='%~dp0'; $s.WindowStyle=7; $s.Save()"
if exist "%LNK%" (echo 등록함: %LNK%) else (echo 등록 못 함)
pause
