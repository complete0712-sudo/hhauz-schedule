@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion
title O:HU ComfyUI - 3. 고화질 엔진 설치 - Qwen-Image-Edit 2511
rem ------------------------------------------------------------------
rem  선택 설치. 1_install_models.bat 을 먼저 한 번 실행한 PC 에서 씁니다.
rem  주의: ( ) 블록 안의 echo 에는 괄호를 쓰지 마세요. 블록 안 변수는 !VAR! 로.
rem
rem    3_install_qwen_engine.bat            → 번호를 물어봅니다
rem    3_install_qwen_engine.bat 1          → GGUF  - VRAM 12~16GB
rem    3_install_qwen_engine.bat 2          → FP8   - VRAM 24GB 이상
rem    3_install_qwen_engine.bat 1 "D:\AI\ComfyUI"
rem ------------------------------------------------------------------
echo.
echo ============================================================
echo   고화질 엔진 설치 - Qwen-Image-Edit 2511
echo   스케치업 이미지를 실제 사진처럼 바꾸는 최신 편집 모델입니다.
echo ============================================================
echo.

call :FINDCOMFY "%~2"
if not defined COMFY_DIR (
  echo  [ ! ] ComfyUI 폴더를 찾지 못했습니다. 1_install_models.bat 을 먼저 실행해 주세요.
  pause
  exit /b 1
)
call :FINDPY
echo  ComfyUI 폴더 : %COMFY_DIR%
echo  파이썬       : %PY%
echo.

set "VARIANT=%~1"
rem v41.22 - 그래픽카드 메모리를 읽어 맞는 번호를 추천한다. 블록 밖에서 처리.
set "VRAM_MB="
for /f "tokens=1" %%V in ('nvidia-smi --query-gpu^=memory.total --format^=csv^,noheader^,nounits 2^>nul') do if not defined VRAM_MB set "VRAM_MB=%%V"
set "REC=1"
if defined VRAM_MB if %VRAM_MB% GEQ 22000 set "REC=2"
if defined VRAM_MB echo  이 PC 그래픽카드 메모리: %VRAM_MB% MB  →  추천 번호 %REC%
if not defined VRAM_MB echo  그래픽카드 메모리를 읽지 못했습니다. 모르면 1번을 고르세요.
echo.
if "%VARIANT%"=="" (
  echo  이 PC 그래픽카드 메모리 - VRAM 에 맞는 번호를 고르세요.
  echo    1  VRAM 12~16GB   - GGUF 4비트 본체 12.8GB · ComfyUI-GGUF 노드
  echo    2  VRAM 24GB 이상 - FP8 본체 약 20GB
  echo.
  choice /c 12 /n /m "  번호 1 또는 2 : "
  if errorlevel 2 (set "VARIANT=2") else (set "VARIANT=1")
)
if not "%VARIANT%"=="1" if not "%VARIANT%"=="2" set "VARIANT=1"
echo.
echo  선택: %VARIANT%
echo.

where git >nul 2>nul || (echo  [ ! ] git 이 없습니다. https://git-scm.com/download/win 에서 먼저 설치해 주세요. & pause & exit /b 1)
where curl >nul 2>nul || (echo  [ ! ] curl 이 없습니다. & pause & exit /b 1)

for %%D in (diffusion_models unet text_encoders vae loras upscale_models) do (
  if not exist "%COMFY_DIR%\models\%%D" mkdir "%COMFY_DIR%\models\%%D"
)

echo ------------------------------------------------------------
echo  [1/3] ComfyUI 본체 업데이트 확인
echo ------------------------------------------------------------
echo  Qwen 편집 노드 TextEncodeQwenImageEditPlus 는 2025년 말 이후 ComfyUI 에 들어 있습니다.
echo  설치 뒤 앱의 [연결 테스트]에서 이 노드가 없다고 나오면 ComfyUI 를 최신판으로 업데이트하세요.
echo    포터블판: ComfyUI_windows_portable\update\update_comfyui.bat · Desktop 앱: 앱이 알아서 업데이트
echo    이 파일은 다른 노드를 건드리지 않도록 ComfyUI 본체를 직접 업데이트하지 않습니다.
if "%VARIANT%"=="1" (
  if exist "%COMFY_DIR%\custom_nodes\ComfyUI-GGUF" (
    echo  - ComfyUI-GGUF : 이미 있음, 건너뜀
  ) else (
    git clone --depth 1 https://github.com/city96/ComfyUI-GGUF.git "!COMFY_DIR!\custom_nodes\ComfyUI-GGUF"
  )
  if exist "%COMFY_DIR%\custom_nodes\ComfyUI-GGUF\requirements.txt" (
    "!PY!" -m pip install -r "!COMFY_DIR!\custom_nodes\ComfyUI-GGUF\requirements.txt"
  )
)

echo.
echo ------------------------------------------------------------
echo  [2/3] 모델 내려받기 - 합계 약 25~32GB, 시간이 오래 걸립니다
echo ------------------------------------------------------------
if "%VARIANT%"=="2" (
  call :GET "https://huggingface.co/Comfy-Org/Qwen-Image-Edit_ComfyUI/resolve/main/split_files/diffusion_models/qwen_image_edit_2511_fp8mixed.safetensors" "!COMFY_DIR!\models\diffusion_models\qwen_image_edit_2511_fp8mixed.safetensors" "Qwen-Image-Edit 2511 FP8 본체 - 약 20GB"
) else (
  call :GET "https://huggingface.co/unsloth/Qwen-Image-Edit-2511-GGUF/resolve/main/qwen-image-edit-2511-Q4_K_M.gguf" "!COMFY_DIR!\models\unet\qwen-image-edit-2511-Q4_K_M.gguf" "Qwen-Image-Edit 2511 GGUF Q4_K_M 본체 - 12.8GB"
)
call :GET "https://huggingface.co/Comfy-Org/HunyuanVideo_1.5_repackaged/resolve/main/split_files/text_encoders/qwen_2.5_vl_7b_fp8_scaled.safetensors" "%COMFY_DIR%\models\text_encoders\qwen_2.5_vl_7b_fp8_scaled.safetensors" "Qwen2.5-VL 텍스트 인코더 - 약 9GB"
call :GET "https://huggingface.co/Comfy-Org/Qwen-Image_ComfyUI/resolve/main/split_files/vae/qwen_image_vae.safetensors" "%COMFY_DIR%\models\vae\qwen_image_vae.safetensors" "Qwen VAE"
call :GET "https://huggingface.co/lightx2v/Qwen-Image-Edit-2511-Lightning/resolve/main/Qwen-Image-Edit-2511-Lightning-4steps-V1.0-bf16.safetensors" "%COMFY_DIR%\models\loras\Qwen-Image-Edit-2511-Lightning-4steps-V1.0-bf16.safetensors" "Lightning 4스텝 LoRA"
call :GET "https://github.com/xinntao/Real-ESRGAN/releases/download/v0.1.0/RealESRGAN_x4plus.pth" "%COMFY_DIR%\models\upscale_models\RealESRGAN_x4plus.pth" "RealESRGAN_x4plus 업스케일러"

echo.
echo ------------------------------------------------------------
echo  [3/3] 확인
echo ------------------------------------------------------------
set MISS=0
if "%VARIANT%"=="2" (set "BODY=models\diffusion_models\qwen_image_edit_2511_fp8mixed.safetensors") else (set "BODY=models\unet\qwen-image-edit-2511-Q4_K_M.gguf")
for %%F in (
  "!BODY!"
  "models\text_encoders\qwen_2.5_vl_7b_fp8_scaled.safetensors"
  "models\vae\qwen_image_vae.safetensors"
  "models\loras\Qwen-Image-Edit-2511-Lightning-4steps-V1.0-bf16.safetensors"
  "models\upscale_models\RealESRGAN_x4plus.pth"
) do (
  if exist "!COMFY_DIR!\%%~F" (
    echo   [O] %%~F
  ) else (
    echo   [X] %%~F   ^<-- 없습니다
    set MISS=1
  )
)
if "%VARIANT%"=="1" (
  if exist "%COMFY_DIR%\custom_nodes\ComfyUI-GGUF" (echo   [O] custom_nodes\ComfyUI-GGUF) else (echo   [X] custom_nodes\ComfyUI-GGUF & set MISS=1)
)
rem v41.1 - 모델 파일 크기 검사: 다운로드가 끊겨 잘린 파일을 잡는다(verify_models.py)
"%PY%" "%~dp0verify_models.py" "%COMFY_DIR%" qwen%VARIANT%
if errorlevel 1 set MISS=1
echo.
if "%MISS%"=="1" (
  echo  일부 파일이 없거나 크기가 맞지 않습니다. 인터넷을 확인하고 같은 번호로 다시 실행하면 받은 파일은 건너뜁니다. 크기가 다른 파일은 지우고 다시 실행하세요.
) else (
  echo  고화질 엔진 준비 끝. 2_start_OHU_comfyui.bat 을 켜고 - 이미 켜져 있으면 ComfyUI 창을 닫았다가 다시 -
  echo  앱의 [연결 테스트]에서 "고화질 엔진도 준비되었습니다" 를 확인하세요. 엔진이 [자동]이면 이 엔진으로 그립니다.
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
