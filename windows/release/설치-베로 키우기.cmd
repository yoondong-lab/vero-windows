@echo off
chcp 65001 >nul
setlocal

set "SRC=%~dp0Vero.exe"
set "DEST_DIR=%LOCALAPPDATA%\Verish\Vero"
set "DEST=%DEST_DIR%\Vero.exe"

echo.
echo   베로 키우기를 설치할게요.
echo.

if not exist "%SRC%" (
  echo   Vero.exe 파일을 찾지 못했어요.
  echo   압축 파일을 우클릭해서 모두 압축 풀기를 한 뒤, 풀린 폴더에서 다시 실행해 주세요.
  echo.
  pause
  exit /b 1
)

rem 이미 켜져 있는 베로가 있으면 파일을 덮어쓸 수 없어서 먼저 닫아요.
taskkill /im Vero.exe /f >nul 2>&1
ping 127.0.0.1 -n 2 >nul

if not exist "%DEST_DIR%" mkdir "%DEST_DIR%"
copy /y "%SRC%" "%DEST%" >nul
if errorlevel 1 (
  echo   베로를 복사하지 못했어요. 회사 보안 프로그램이 막고 있는지 확인해 주세요.
  echo.
  pause
  exit /b 1
)

rem 인터넷에서 받은 파일 표시를 풀어서, 켤 때마다 윈도우 경고가 뜨지 않게 해요.
powershell -NoProfile -Command "Unblock-File -LiteralPath (Join-Path $env:LOCALAPPDATA 'Verish\Vero\Vero.exe')" >nul 2>&1

rem 시작 메뉴에 "베로 키우기" 바로가기를 만들어, 다음부터는 시작 메뉴에서 바로 켤 수 있게 해요.
powershell -NoProfile -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\베로 키우기.lnk')); $s.TargetPath=(Join-Path $env:LOCALAPPDATA 'Verish\Vero\Vero.exe'); $s.WorkingDirectory=(Join-Path $env:LOCALAPPDATA 'Verish\Vero'); $s.Save()" >nul 2>&1

start "" "%DEST%"

echo.
echo   설치가 끝났어요. 화면에 베로가 나타났을 거예요.
echo   다음부터는 시작 메뉴에서 "베로 키우기"를 검색해 실행하면 돼요.
echo.
pause
