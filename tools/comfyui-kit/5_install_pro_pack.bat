@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion
title O:HU ComfyUI - 5. 프로 단계 노드팩 설치
rem ------------------------------------------------------------------
rem  선택 설치. 1번(SDXL)·3번(Qwen)을 깐 PC 에서 씁니다.
rem  깔린 것만 앱이 알아서 켭니다 - 하나씩 따로 깔아도 됩니다.
rem  주의: ( ) 블록 안의 echo 에는 괄호를 쓰지 마세요. 블록 안 변수는 !VAR! 로.
rem
rem    5_install_pro_pack.bat              → 전부
rem    5_install_pro_pack.bat "D:\AI\ComfyUI"
rem ------------------------------------------------------------------
echo.
echo ============================================================
echo   프로 단계 설치 - 영역 인식 · 깊이 · 톤 · 조명 고도화
echo     1. 텍스트 검출+SAM2   ComfyUI-Grounding 팩 - 모델은 첫 실행 때 자동
echo     2. 깊이 DA3           ComfyUI-DepthAnythingV3 팩 - 모델은 첫 실행 때 자동
echo     3. 원본 톤 맞춤       ComfyUI-KJNodes 팩 - ColorMatchV2
echo     4. 조명 다시 입히기   dx8152 Relight LoRA - 약 0.24GB
echo ============================================================
echo.

call :FINDCOMFY "%~1"
if not defined COMFY_DIR (
  echo  [ ! ] ComfyUI 폴더를 찾지 못했습니다. 1_install_models.bat 을 먼저 실행해 주세요.
  pause
  exit /b 1
)
call :FINDPY
echo  ComfyUI 폴더 : %COMFY_DIR%
echo.
where curl >nul 2>nul || (echo  [ ! ] curl 이 없습니다. & pause & exit /b 1)
where git >nul 2>nul || (echo  [ ! ] git 이 없습니다. ComfyUI Manager 로 세 팩을 설치해도 됩니다. & pause & exit /b 1)

if not exist "%COMFY_DIR%\custom_nodes" mkdir "%COMFY_DIR%\custom_nodes"
if not exist "%COMFY_DIR%\models\loras" mkdir "%COMFY_DIR%\models\loras"

echo ------------------------------------------------------------
echo  [1/4] 노드팩 3종 - clone + pip
echo ------------------------------------------------------------
call :PACK "https://github.com/PozzettiAndrea/ComfyUI-Grounding.git" "ComfyUI-Grounding" "텍스트 검출+SAM2"
call :PACK "https://github.com/PozzettiAndrea/ComfyUI-DepthAnythingV3.git" "ComfyUI-DepthAnythingV3" "깊이 DA3"
call :PACK "https://github.com/kijai/ComfyUI-KJNodes.git" "ComfyUI-KJNodes" "원본 톤 맞춤"
if exist "%COMFY_DIR%\custom_nodes\ComfyUI-DepthAnythingV3\install.py" (
  echo  - 깊이 DA3 전용 설치 스크립트 실행 중...
  pushd "%COMFY_DIR%\custom_nodes\ComfyUI-DepthAnythingV3"
  "!PY!" install.py
  popd
)
echo.

echo ------------------------------------------------------------
echo  [2/4] 조명 다시 입히기 LoRA 2종 - 합계 약 0.5GB
echo ------------------------------------------------------------
call :GET "https://huggingface.co/dx8152/Qwen-Image-Edit-2509-Relight/resolve/main/Qwen-Edit-Relight.safetensors" "%COMFY_DIR%\models\loras\dx8152_qwen_relight.safetensors" "조명 다시 입히기 LoRA"
call :GET "https://huggingface.co/dx8152/Qwen-Edit-2509-Light-Migration/resolve/main/%E5%8F%82%E8%80%83%E8%89%B2%E8%B0%83.safetensors" "%COMFY_DIR%\models\loras\dx8152_qwen_light_migration.safetensors" "빛·톤 이전 LoRA"
echo.

echo ------------------------------------------------------------
echo  [3/4] 확인
echo ------------------------------------------------------------
set MISS=0
for %%F in (
  "custom_nodes\ComfyUI-Grounding\__init__.py"
  "custom_nodes\ComfyUI-DepthAnythingV3\__init__.py"
  "custom_nodes\ComfyUI-KJNodes\__init__.py"
  "models\loras\dx8152_qwen_relight.safetensors"
  "models\loras\dx8152_qwen_light_migration.safetensors"
) do (
  if exist "!COMFY_DIR!\%%~F" (
    echo   [O] %%~F
  ) else (
    echo   [X] %%~F   ^<-- 없습니다
    set MISS=1
  )
)
echo.
"!PY!" "%~dp0verify_models.py" "%COMFY_DIR%" pro
echo.
if "%MISS%"=="1" (
  echo  일부가 없습니다. 다시 실행하면 있는 것은 건너뜁니다.
  echo  빠진 단계는 앱이 건너뛰고 나머지로 그립니다.
) else (
  echo  프로 단계 준비 끝. ComfyUI 창을 닫았다가 2_start_OHU_comfyui.bat 으로 다시 켜고
  echo  앱 [연결 테스트]에서 프로 단계가 켜졌는지 확인하세요.
  echo  검출·깊이 모델은 첫 렌더 때 자동으로 내려받습니다 - 첫 장만 조금 느립니다.
)
echo.
pause
exit /b 0

rem ==================================================================
:PACK
set "PURL=%~1"
set "PDIR=%~2"
set "PLABEL=%~3"
if exist "%COMFY_DIR%\custom_nodes\%PDIR%\__init__.py" (
  echo  - !PLABEL! 팩 : 이미 있음, 건너뜀
  exit /b 0
)
echo  - !PLABEL! 팩 받는 중...
git clone --depth 1 "%PURL%" "%COMFY_DIR%\custom_nodes\%PDIR%"
if errorlevel 1 (
  echo    [X] 실패: !PLABEL! 팩 - ComfyUI Manager 에서 설치해도 됩니다
  exit /b 1
)
if exist "%COMFY_DIR%\custom_nodes\%PDIR%\requirements.txt" (
  "!PY!" -m pip install -r "%COMFY_DIR%\custom_nodes\%PDIR%\requirements.txt"
)
echo    [O] 완료
exit /b 0

rem ==================================================================
:GET
set "URL=%~1"
set "DEST=%~2"
set "LABEL=%~3"
if exist "%DEST%" (
  echo  - !LABEL! : 이미 있음, 건너뜀
  exit /b 0
)
echo  - !LABEL! 내려받는 중...
curl -L --fail --retry 3 --retry-delay 3 -C - -o "%DEST%.part" "%URL%"
if errorlevel 1 (
  echo    [X] 실패: !LABEL!  - 다시 실행하면 이어서 받습니다
  exit /b 1
)
move /y "%DEST%.part" "%DEST%" >nul
echo    [O] 완료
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
