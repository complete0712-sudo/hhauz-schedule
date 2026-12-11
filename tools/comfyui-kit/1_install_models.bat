@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion
title O:HU ComfyUI - 1. 모델·노드 설치
rem ------------------------------------------------------------------
rem  주의: ( ) 블록 안의 echo 에는 괄호를 쓰지 마세요.
rem        cmd 는 블록 안의 ')' 를 블록의 끝으로 읽습니다.
rem        블록 안에서 변수는 %VAR% 대신 !VAR! 로 씁니다.
rem ------------------------------------------------------------------
echo.
echo ============================================================
echo   O:HU  ComfyUI  모델·노드 자동 설치 - 한 번만 실행
echo ============================================================
echo.
echo  * ComfyUI 폴더를 찾습니다. 아래에 경로가 나오면 맞는지 보세요.
echo.

call :FINDCOMFY "%~1"
if not defined COMFY_DIR (
  echo  [ ! ] ComfyUI 폴더를 찾지 못했습니다.
  echo.
  echo        이 파일을 ComfyUI 폴더 '안'에 넣고 다시 실행하거나,
  echo        아래처럼 경로를 직접 넘겨 주세요.
  echo.
  echo         1_install_models.bat  "D:\AI\ComfyUI"
  echo.
  pause
  exit /b 1
)
call :FINDPY
echo  ComfyUI 폴더 : %COMFY_DIR%
echo  파이썬       : %PY%
echo.

where git >nul 2>nul || (echo  [ ! ] git 이 없습니다. https://git-scm.com/download/win 에서 먼저 설치해 주세요. & pause & exit /b 1)
where curl >nul 2>nul || (echo  [ ! ] curl 이 없습니다. Windows 10 이상이면 기본으로 있습니다. & pause & exit /b 1)

echo ------------------------------------------------------------
echo  [1/3] 노드 팩 - ControlNet 보조 + IP-Adapter
echo ------------------------------------------------------------
if not exist "%COMFY_DIR%\custom_nodes" mkdir "%COMFY_DIR%\custom_nodes"

if exist "%COMFY_DIR%\custom_nodes\comfyui_controlnet_aux" (
  echo  - comfyui_controlnet_aux : 이미 있음, 건너뜀
) else (
  git clone --depth 1 https://github.com/Fannovel16/comfyui_controlnet_aux.git "!COMFY_DIR!\custom_nodes\comfyui_controlnet_aux"
)
if exist "%COMFY_DIR%\custom_nodes\ComfyUI_IPAdapter_plus" (
  echo  - ComfyUI_IPAdapter_plus : 이미 있음, 건너뜀
) else (
  git clone --depth 1 https://github.com/cubiq/ComfyUI_IPAdapter_plus.git "!COMFY_DIR!\custom_nodes\ComfyUI_IPAdapter_plus"
)

echo  - O:HU 전용 노드 - 영역 마스크 : 복사
if not exist "%COMFY_DIR%\custom_nodes\ohu_nodes" mkdir "%COMFY_DIR%\custom_nodes\ohu_nodes"
copy /y "%~dp0ohu_nodes\__init__.py" "%COMFY_DIR%\custom_nodes\ohu_nodes\__init__.py" >nul

echo.
echo  노드 팩이 요구하는 파이썬 패키지를 ComfyUI 의 파이썬에 설치합니다 - 몇 분 걸립니다...
if exist "%COMFY_DIR%\custom_nodes\comfyui_controlnet_aux\requirements.txt" (
  "!PY!" -m pip install -r "!COMFY_DIR!\custom_nodes\comfyui_controlnet_aux\requirements.txt"
)

echo.
echo ------------------------------------------------------------
echo  [2/3] 모델 파일 내려받기 - 합계 약 15GB, 시간이 걸립니다
echo ------------------------------------------------------------
for %%D in (checkpoints controlnet ipadapter clip_vision upscale_models) do (
  if not exist "%COMFY_DIR%\models\%%D" mkdir "%COMFY_DIR%\models\%%D"
)
rem Depth Anything 은 controlnet_aux 가 찾는 자리(ckpts\허깅페이스 저장소 경로)에 둡니다.
rem v41.0 — Small(vits)로 교체: Large(vitl)는 CC BY-NC(비상업) 라이선스이고 Small은 Apache-2.0 입니다.
set "DA_DIR=%COMFY_DIR%\custom_nodes\comfyui_controlnet_aux\ckpts\depth-anything\Depth-Anything-V2-Small"
if not exist "%DA_DIR%" mkdir "%DA_DIR%"
rem 예전 키트가 ckpts 바로 아래에 받아 둔 파일이 있으면 옮겨서 다시 받지 않게 합니다.
set "DA_OLD=%COMFY_DIR%\custom_nodes\comfyui_controlnet_aux\ckpts\depth_anything_v2_vits.pth"
if exist "%DA_OLD%" if not exist "%DA_DIR%\depth_anything_v2_vits.pth" move /y "!DA_OLD!" "!DA_DIR!\depth_anything_v2_vits.pth" >nul

call :GET "https://huggingface.co/RunDiffusion/Juggernaut-XL-v9/resolve/main/Juggernaut-XL_v9_RunDiffusionPhoto_v2.safetensors" "%COMFY_DIR%\models\checkpoints\juggernautXL_v9.safetensors" "SDXL 인테리어 체크포인트 - 6.5GB"
call :GET "https://huggingface.co/xinsir/controlnet-union-sdxl-1.0/resolve/main/diffusion_pytorch_model_promax.safetensors" "%COMFY_DIR%\models\controlnet\controlnet-union-sdxl-1.0-promax.safetensors" "ControlNet Union ProMax SDXL - 2.5GB"
call :GET "https://huggingface.co/depth-anything/Depth-Anything-V2-Small/resolve/main/depth_anything_v2_vits.pth" "%DA_DIR%\depth_anything_v2_vits.pth" "Depth Anything V2 Small - 약 100MB"
rem OneFormer ADE20K: 사진을 바닥/벽/천장/가구 영역으로 나눠 자재를 제자리에만 입힙니다.
set "OF_DIR=%COMFY_DIR%\custom_nodes\comfyui_controlnet_aux\ckpts\lllyasviel\Annotators"
if not exist "%OF_DIR%" mkdir "%OF_DIR%"
call :GET "https://huggingface.co/lllyasviel/Annotators/resolve/main/250_16_swin_l_oneformer_ade20k_160k.pth" "%OF_DIR%\250_16_swin_l_oneformer_ade20k_160k.pth" "OneFormer ADE20K 영역 인식 - 약 1GB"
call :GET "https://huggingface.co/h94/IP-Adapter/resolve/main/sdxl_models/ip-adapter-plus_sdxl_vit-h.safetensors" "%COMFY_DIR%\models\ipadapter\ip-adapter-plus_sdxl_vit-h.safetensors" "IP-Adapter Plus SDXL - 850MB"
call :GET "https://huggingface.co/h94/IP-Adapter/resolve/main/models/image_encoder/model.safetensors" "%COMFY_DIR%\models\clip_vision\CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors" "CLIP Vision ViT-H - 2.5GB"
call :GET "https://github.com/xinntao/Real-ESRGAN/releases/download/v0.1.0/RealESRGAN_x4plus.pth" "%COMFY_DIR%\models\upscale_models\RealESRGAN_x4plus.pth" "RealESRGAN_x4plus 업스케일러 - 64MB"

echo.
echo ------------------------------------------------------------
echo  [3/3] 확인
echo ------------------------------------------------------------
set MISS=0
for %%F in (
  "custom_nodes\comfyui_controlnet_aux\__init__.py"
  "custom_nodes\ComfyUI_IPAdapter_plus\__init__.py"
  "custom_nodes\ohu_nodes\__init__.py"
  "models\checkpoints\juggernautXL_v9.safetensors"
  "models\controlnet\controlnet-union-sdxl-1.0-promax.safetensors"
  "custom_nodes\comfyui_controlnet_aux\ckpts\depth-anything\Depth-Anything-V2-Small\depth_anything_v2_vits.pth"
  "custom_nodes\comfyui_controlnet_aux\ckpts\lllyasviel\Annotators\250_16_swin_l_oneformer_ade20k_160k.pth"
  "models\ipadapter\ip-adapter-plus_sdxl_vit-h.safetensors"
  "models\clip_vision\CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors"
  "models\upscale_models\RealESRGAN_x4plus.pth"
) do (
  if exist "!COMFY_DIR!\%%~F" (
    echo   [O] %%~F
  ) else (
    echo   [X] %%~F   ^<-- 없습니다
    set MISS=1
  )
)
rem v41.1 - 모델 파일 크기 검사: 다운로드가 끊겨 잘린 파일을 잡는다(verify_models.py)
"%PY%" "%~dp0verify_models.py" "%COMFY_DIR%" sdxl
if errorlevel 1 set MISS=1
if "%MISS%"=="1" (
  echo.
  echo  일부 파일이 없거나 크기가 맞지 않습니다. 인터넷을 확인하고 이 파일을 다시 실행하면
  echo  이미 받은 파일은 건너뛰고 없는 것만 받습니다. 크기가 다른 파일은 지우고 다시 실행하세요.
) else (
  echo.
  echo  모두 준비되었습니다. [O] 10개. 이제 2_start_OHU_comfyui.bat 을 켜세요.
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
rem  ComfyUI 폴더 찾기: 인자 / 이 파일 옆 / 포터블 / Desktop 앱 / 흔한 위치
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

rem  ComfyUI 가 실제로 쓰는 파이썬 찾기: 포터블 / Desktop 앱 / venv / 시스템
:FINDPY
set "PY="
if exist "%COMFY_DIR%\..\python_embeded\python.exe" set "PY=%COMFY_DIR%\..\python_embeded\python.exe"
if not defined PY if exist "%COMFY_DIR%\.venv\Scripts\python.exe" set "PY=%COMFY_DIR%\.venv\Scripts\python.exe"
if not defined PY if exist "%COMFY_DIR%\venv\Scripts\python.exe" set "PY=%COMFY_DIR%\venv\Scripts\python.exe"
if not defined PY set "PY=python"
exit /b 0
