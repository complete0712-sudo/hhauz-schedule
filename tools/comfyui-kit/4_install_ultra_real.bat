@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion
title O:HU ComfyUI - 4. 울트라 실사 단계 설치
rem ------------------------------------------------------------------
rem  선택 설치. 3_install_qwen_engine.bat 으로 고사양 엔진을 깐 PC 에서 씁니다.
rem  깔린 단계만 앱이 알아서 켭니다 - 하나씩 따로 깔아도 됩니다.
rem  주의: ( ) 블록 안의 echo 에는 괄호를 쓰지 마세요. 블록 안 변수는 !VAR! 로.
rem
rem    4_install_ultra_real.bat              → 전부
rem    4_install_ultra_real.bat "D:\AI\ComfyUI"
rem ------------------------------------------------------------------
echo.
echo ============================================================
echo   울트라 실사 단계 설치 - 실제 주거 사진처럼
echo     1. 실사 LoRA        Anything2Real 2601 A   - 0.6GB
echo     2. 사진 질감 다듬기  Z-Image-Turbo + ControlNet - 약 20GB
echo     3. 확대             SeedVR2 3B int8        - 약 4GB
echo     4. 카메라 마감       전용 노드 - 내려받기 없음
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

for %%D in (diffusion_models text_encoders vae loras model_patches) do (
  if not exist "%COMFY_DIR%\models\%%D" mkdir "%COMFY_DIR%\models\%%D"
)

echo ------------------------------------------------------------
echo  [1/3] 전용 노드 5종 - 영역 마스크 · 다운라이트 · 조명 보정 · 각도 재투영 · 카메라 마감 : 복사
echo ------------------------------------------------------------
if not exist "%COMFY_DIR%\custom_nodes\ohu_nodes" mkdir "%COMFY_DIR%\custom_nodes\ohu_nodes"
copy /y "%~dp0ohu_nodes\__init__.py" "%COMFY_DIR%\custom_nodes\ohu_nodes\__init__.py" >nul
echo  - 완료
echo.
echo  Z-Image 와 SeedVR2 노드는 ComfyUI 본체에 들어 있습니다 - 2026년 판 이후.
echo  [연결 테스트]에 노드가 없다고 나오면 ComfyUI 를 업데이트하세요.
echo    포터블판: ComfyUI_windows_portable\update\update_comfyui.bat
echo.

echo ------------------------------------------------------------
echo  [2/3] 모델 내려받기 - 합계 약 25GB
echo ------------------------------------------------------------
call :GET "https://huggingface.co/lrzjason/Anything2Real/resolve/main/anything2real_2601_A_final_patched.safetensors" "%COMFY_DIR%\models\loras\anything2real_2601_A_final_patched.safetensors" "1. 실사 LoRA Anything2Real 2601 A"
call :GET "https://huggingface.co/Comfy-Org/z_image_turbo/resolve/main/split_files/diffusion_models/z_image_turbo_bf16.safetensors" "%COMFY_DIR%\models\diffusion_models\z_image_turbo_bf16.safetensors" "2. Z-Image-Turbo 본체"
call :GET "https://huggingface.co/Comfy-Org/z_image_turbo/resolve/main/split_files/text_encoders/qwen_3_4b.safetensors" "%COMFY_DIR%\models\text_encoders\qwen_3_4b.safetensors" "2. Qwen3 4B 텍스트 인코더"
call :GET "https://huggingface.co/Comfy-Org/z_image_turbo/resolve/main/split_files/vae/ae.safetensors" "%COMFY_DIR%\models\vae\ae.safetensors" "2. Z-Image VAE"
call :GET "https://huggingface.co/alibaba-pai/Z-Image-Turbo-Fun-Controlnet-Union/resolve/main/Z-Image-Turbo-Fun-Controlnet-Union.safetensors" "%COMFY_DIR%\models\model_patches\Z-Image-Turbo-Fun-Controlnet-Union.safetensors" "2. Fun Union ControlNet"
call :GET "https://huggingface.co/Comfy-Org/SeedVR2/resolve/main/diffusion_models/seedvr2_3b_int8_convrot.safetensors" "%COMFY_DIR%\models\diffusion_models\seedvr2_3b_int8_convrot.safetensors" "3. SeedVR2 3B int8 - 3.5GB"
call :GET "https://huggingface.co/Comfy-Org/SeedVR2/resolve/main/vae/seedvr2_ema_vae_fp16.safetensors" "%COMFY_DIR%\models\vae\seedvr2_ema_vae_fp16.safetensors" "3. SeedVR2 VAE - 0.5GB"

echo.
echo ------------------------------------------------------------
echo  [3/3] 확인
echo ------------------------------------------------------------
set MISS=0
for %%F in (
  "custom_nodes\ohu_nodes\__init__.py"
  "models\loras\anything2real_2601_A_final_patched.safetensors"
  "models\diffusion_models\z_image_turbo_bf16.safetensors"
  "models\text_encoders\qwen_3_4b.safetensors"
  "models\vae\ae.safetensors"
  "models\model_patches\Z-Image-Turbo-Fun-Controlnet-Union.safetensors"
  "models\diffusion_models\seedvr2_3b_int8_convrot.safetensors"
  "models\vae\seedvr2_ema_vae_fp16.safetensors"
) do (
  if exist "!COMFY_DIR!\%%~F" (
    echo   [O] %%~F
  ) else (
    echo   [X] %%~F   ^<-- 없습니다
    set MISS=1
  )
)
echo.
if "%MISS%"=="1" (
  echo  일부 파일이 없습니다. 다시 실행하면 받은 파일은 건너뛰고 없는 것만 받습니다.
  echo  빠진 단계는 앱이 건너뛰고 나머지 단계로 그립니다.
) else (
  echo  울트라 실사 단계 준비 끝. ComfyUI 창을 닫았다가 2_start_OHU_comfyui.bat 으로 다시 켜고
  echo  앱 [연결 테스트]에서 단계 4개가 모두 준비됐는지 확인하세요.
)
echo.
pause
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
