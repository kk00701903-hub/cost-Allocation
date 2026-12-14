@echo off
chcp 65001 >nul
set PYTHONUTF8=1
cd /d "%~dp0"
python -m pip install -q -r requirements.txt
set /p MONTH=기준월(예: 2026-11): 
set /p FILE=간선비 업로드 파일 경로(그냥 Enter = 업로드 폴더의 %MONTH:-=%_간선비업로드.xlsx): 
if "%FILE%"=="" if exist "%~dp0..\..\업로드\%MONTH:-=%_간선비업로드.xlsx" set FILE=%~dp0..\..\업로드\%MONTH:-=%_간선비업로드.xlsx
if "%FILE%"=="" set FILE=C:\dev\cost\간선비_%MONTH:-=%\%MONTH:-=%_간선비업로드.xlsx
echo.
echo [점검] 화면을 열고 버튼을 찾기만 합니다. 아무것도 누르지 않습니다.
python cs_auto.py --month %MONTH% --upload "%FILE%" --check
pause
