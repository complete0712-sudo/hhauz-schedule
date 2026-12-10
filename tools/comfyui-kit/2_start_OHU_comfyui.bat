@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion
title O:HU ComfyUI - 2. 연결 실행
rem  주의: ( ) 블록 안의 echo 에는 괄호를 쓰지 마세요. 블록 안 변수는 !VAR! 로.
echo.
echo ============================================================
echo   O:HU  ComfyUI + 터널 실행
echo   새로 뜨는 ComfyUI 창과 Tunnel 창을 닫으면 렌더링이 멈춥니다.
echo   작업하는 동안 그대로 두세요.
echo ============================================================
echo.

call :FINDCOMFY "%~1"
call :FINDPY

rem ---- 이미 켜진 ComfyUI 가 있으면 그대로 씁니다. 8188: 일반/포터블, 8000: Desktop 앱
set "PORT="
curl -s -m 2 http://127.0.0.1:8188/system_stats >nul 2>nul && set "PORT=8188"
if not defined PORT curl -s -m 2 http://127.0.0.1:8000/system_stats >nul 2>nul && set "PORT=8000"
if defined PORT (
  echo  - 이미 켜져 있는 ComfyUI 를 씁니다: http://127.0.0.1:!PORT!
  goto READY
)

if not defined COMFY_DIR (
  echo  [ ! ] ComfyUI 폴더를 찾지 못했습니다. 1_install_models.bat 을 먼저 실행해 주세요.
  pause
  exit /b 1
)
if not exist "%COMFY_DIR%\main.py" (
  echo  [ ! ] ComfyUI Desktop 앱을 쓰는 PC 로 보입니다.
  echo        ComfyUI 앱을 먼저 켜 두고 이 파일을 다시 실행하세요.
  pause
  exit /b 1
)
echo  ComfyUI 폴더 : %COMFY_DIR%
echo  파이썬       : %PY%
echo.

set "PORT=8188"
echo  - ComfyUI 를 켭니다 - 새 창 ...
start "O:HU ComfyUI" /D "%COMFY_DIR%" cmd /k ""%PY%" main.py --listen 127.0.0.1 --port 8188"

echo  - 준비될 때까지 기다립니다 - 처음엔 1~2분 걸릴 수 있습니다...
set /a TRY=0
:WAIT
set /a TRY+=1
curl -s -m 2 http://127.0.0.1:8188/system_stats >nul 2>nul
if not errorlevel 1 goto READY
if %TRY% GEQ 90 (
  echo  [ ! ] ComfyUI 가 3분 안에 뜨지 않았습니다. 새로 뜬 ComfyUI 창의 오류를 확인해 주세요.
  pause
  exit /b 1
)
timeout /t 2 /nobreak >nul
goto WAIT

:READY
echo  - ComfyUI 준비 완료: http://127.0.0.1:%PORT%
echo.

rem ---- 문지기: 비밀 키가 맞는 요청만 ComfyUI 로 들여보냅니다
set "GUARD=%~dp0ohu_guard.py"
set "KEYFILE=%~dp0ohu_key.txt"
set "GPORT=8189"
if not exist "%GUARD%" (
  echo  [ ! ] ohu_guard.py 가 없습니다. 키트 압축을 다시 풀어 주세요.
  pause
  exit /b 1
)
set "OHUKEY="
for /f "usebackq delims=" %%K in (`""%PY%" "%GUARD%" --init-key "%KEYFILE%""`) do set "OHUKEY=%%K"
if not defined OHUKEY (
  echo  [ ! ] 비밀 키를 만들지 못했습니다. 파이썬 경로를 확인해 주세요: %PY%
  pause
  exit /b 1
)
curl -s -m 2 http://127.0.0.1:%GPORT%/ >nul 2>nul
if errorlevel 1 (
  echo  - 문지기를 켭니다 - 새 창 ...
  start "O:HU Guard" /min cmd /k ""!PY!" "!GUARD!" --upstream !PORT! --listen !GPORT! --key-file "!KEYFILE!""
  timeout /t 2 /nobreak >nul
)
curl -s -m 2 http://127.0.0.1:%GPORT%/ >nul 2>nul
if errorlevel 1 (
  echo  [ ! ] 문지기가 켜지지 않았습니다. 최소화된 Guard 창의 오류를 확인해 주세요.
  pause
  exit /b 1
)
echo  - 문지기 준비 완료: 127.0.0.1:%GPORT%
echo.

set "CLOUDFLARED=%~dp0cloudflared.exe"
if not exist "%CLOUDFLARED%" (
  echo  - cloudflared 를 내려받습니다. 처음 한 번만...
  curl -L --fail -o "!CLOUDFLARED!" "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe"
  if errorlevel 1 (
    echo  [ ! ] cloudflared 를 내려받지 못했습니다. 인터넷을 확인해 주세요.
    if exist "!CLOUDFLARED!" del /q "!CLOUDFLARED!"
    pause
    exit /b 1
  )
)

set "TMPLOG=%TEMP%\ohu-comfy-tunnel.log"
set "TMPBAT=%TEMP%\ohu-comfy-tunnel.bat"
if exist "%TMPLOG%" del /q "%TMPLOG%" >nul 2>nul
echo  - 외부 주소, 터널을 만듭니다...
rem  경로에 한글 사용자명이 있어도 깨지지 않도록 임시 배치에도 chcp 65001 을 넣습니다.
> "%TMPBAT%" echo @echo off
>> "%TMPBAT%" echo chcp 65001 ^>nul
>> "%TMPBAT%" echo "%CLOUDFLARED%" tunnel --url http://127.0.0.1:%GPORT% --no-autoupdate ^> "%TMPLOG%" 2^>^&1
start "O:HU Tunnel" /min "%TMPBAT%"

set "URL="
set /a TRY=0
:WAITURL
set /a TRY+=1
for /f "tokens=*" %%L in ('findstr /C:".trycloudflare.com" "%TMPLOG%" 2^>nul') do (
  for %%W in (%%L) do (
    echo %%W| findstr /B /C:"https://" | findstr /V /C:"api.trycloudflare" >nul && set "URL=%%W"
  )
)
if defined URL goto SHOWURL
if %TRY% GEQ 45 (
  echo  [ ! ] 터널 주소를 만들지 못했습니다. 최소화된 Tunnel 창을 확인해 주세요.
  echo        사무실·회사 네트워크에서 막혀 있으면 휴대폰 핫스팟으로 바꿔 다시 실행해 보세요.
  pause
  exit /b 1
)
timeout /t 2 /nobreak >nul
goto WAITURL

:SHOWURL
set "FULL=%URL%/k/%OHUKEY%"
echo %FULL%| clip
echo.
echo ============================================================
echo.
echo    ComfyUI 주소 - 비밀 키 포함, 클립보드에 복사해 두었습니다
echo.
echo         !FULL!
echo.
echo    O:HU 앱  ^>  이미지 렌더링  ^>  ComfyUI 엔진 칸에
echo    붙여 넣고  [저장]  ^>  [연결 테스트]  를 누르세요.
echo.
echo    * ComfyUI / Guard / Tunnel 창 중 하나라도 닫으면 렌더링이 멈춥니다.
echo    * 주소는 켤 때마다 새로 나옵니다 - 바뀌면 앱에 다시 넣으면 됩니다.
echo    * 주소 끝의 /k/... 가 비밀 키입니다. 키가 없거나 틀린 요청은 막힙니다.
echo      키는 ohu_key.txt 에 있고 바뀌지 않습니다. 새 키가 필요하면 그 파일을 지우세요.
echo.
echo ============================================================
echo.
pause
exit /b 0

rem ==================================================================
:FINDCOMFY
set "COMFY_DIR="
set "HERE=%~dp0"
set "HERE=%HERE:~0,-1%"
if not "%~1"=="" set "COMFY_DIR=%~1"
if not defined COMFY_DIR if exist "%HERE%\main.py" set "COMFY_DIR=%HERE%"
if not defined COMFY_DIR if exist "%HERE%\ComfyUI\main.py" set "COMFY_DIR=%HERE%\ComfyUI"
if not defined COMFY_DIR if exist "%HERE%\ComfyUI_windows_portable\ComfyUI\main.py" set "COMFY_DIR=%HERE%\ComfyUI_windows_portable\ComfyUI"
if not defined COMFY_DIR if defined COMFY_HOME set "COMFY_DIR=%COMFY_HOME%"
if not defined COMFY_DIR if exist "%USERPROFILE%\Documents\ComfyUI\models" set "COMFY_DIR=%USERPROFILE%\Documents\ComfyUI"
if not defined COMFY_DIR if exist "%USERPROFILE%\ComfyUI\main.py" set "COMFY_DIR=%USERPROFILE%\ComfyUI"
if not defined COMFY_DIR if exist "C:\ComfyUI_windows_portable\ComfyUI\main.py" set "COMFY_DIR=C:\ComfyUI_windows_portable\ComfyUI"
if not defined COMFY_DIR if exist "C:\ComfyUI\main.py" set "COMFY_DIR=C:\ComfyUI"
if defined COMFY_DIR if "%COMFY_DIR:~-1%"=="\" set "COMFY_DIR=%COMFY_DIR:~0,-1%"
if defined COMFY_DIR if not exist "%COMFY_DIR%\main.py" if not exist "%COMFY_DIR%\models" set "COMFY_DIR="
exit /b 0

:FINDPY
set "PY="
if exist "%COMFY_DIR%\..\python_embeded\python.exe" set "PY=%COMFY_DIR%\..\python_embeded\python.exe"
if not defined PY if exist "%COMFY_DIR%\.venv\Scripts\python.exe" set "PY=%COMFY_DIR%\.venv\Scripts\python.exe"
if not defined PY if exist "%COMFY_DIR%\venv\Scripts\python.exe" set "PY=%COMFY_DIR%\venv\Scripts\python.exe"
if not defined PY set "PY=python"
exit /b 0
