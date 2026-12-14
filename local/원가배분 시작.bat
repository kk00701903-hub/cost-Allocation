@echo off
chcp 65001 >nul
cd /d "%~dp0"
title 공동물류 원가배분 (로컬 서버)
set PY=
python -c "import sys" >nul 2>nul && set PY=python
if not defined PY py -3 -c "import sys" >nul 2>nul && set PY=py -3
if not defined PY if exist "%LOCALAPPDATA%\Programs\Python" for /d %%D in ("%LOCALAPPDATA%\Programs\Python\Python3*") do if exist "%%D\python.exe" set PY="%%D\python.exe"
if not defined PY (echo 파이썬을 찾지 못했습니다. https://www.python.org 에서 설치한 뒤 다시 실행하세요. & pause & exit /b 1)
if not exist "tools\cs_auto\.deps_ok" (
  echo 종합정보 자동 실행용 파이썬 패키지 설치 중... (처음 한 번)
  %PY% -m pip install -q -r tools\cs_auto\requirements.txt && echo ok> "tools\cs_auto\.deps_ok"
)
echo.
echo  화면: http://localhost:3100   (팀원은 http://이PC의IP:3100)
echo  처음 한 번: 열린 창 오른쪽 위 [앱으로 설치] 또는 주소창의 설치 아이콘을 누르면
echo              바탕화면·시작 메뉴에 「공동물류 원가배분」 앱이 생깁니다.
echo  이 창을 닫으면 서버가 꺼집니다.
echo.
start "" http://localhost:3100
%PY% server.py %*
pause
