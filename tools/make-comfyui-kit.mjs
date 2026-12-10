// 대표님 PC 용 ComfyUI 원클릭 설치·실행 키트 만들기 (v40.80)
//
//   node tools/make-comfyui-kit.mjs
//   → /workspace/downloads/OHU-comfyui-pc-kit/  (파일 그대로)
//   → /workspace/downloads/OHU-comfyui-pc-kit.zip (대표님께 드리는 압축 파일)
//   → public/dl/OHU-comfyui-pc-kit.zip           (앱 화면의 `PC 설치 안내` 내려받기 링크)
//
// 워크플로우 JSON 은 lib/samdo/comfyui.js 의 buildWorkflow 로 만든다 — 앱이 실제로 보내는 것과 같은 그래프.
// (앱은 화질·자재 사진에 따라 매번 새로 만든다. 이 파일은 같은 그래프를 눈으로 확인·수동 시험하는 원본이다.)
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { buildWorkflow, COMFY_MODELS } from '../lib/samdo/comfyui.js';

const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const OUT = '/workspace/downloads/OHU-comfyui-pc-kit';
const ZIP = '/workspace/downloads/OHU-comfyui-pc-kit.zip';
const PUB = path.join(REPO, 'public/dl/OHU-comfyui-pc-kit.zip');

/* ---------- 워크플로우 원본 ---------- */

const built = buildWorkflow({
  quality: 'high',
  srcWidth: 4000,
  srcHeight: 3000,
  positive: 'photorealistic architectural interior photograph, finished Korean apartment interior after remodeling, natural light, realistic surface texture',
  negative: 'cartoon, cgi, 3d render, illustration, lowres, blurry, text, watermark, logo, extra furniture, changed layout',
  sourceName: 'ohau-source.png',
  materialName: 'ohau-material-01.png',
  seed: 123456789,
  tag: 'kit-sample'
});
const WORKFLOW = built.workflow;

/* ---------- 1) 모델·노드 설치 ---------- */

const BAT1 = String.raw`@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion
title O:HU ComfyUI - 1. 모델·노드 설치
echo.
echo ============================================================
echo   O:HU  ComfyUI  모델·노드 자동 설치 (한 번만 실행)
echo ============================================================
echo.
echo  * ComfyUI 폴더를 찾습니다. 아래에 경로가 나오면 맞는지 보세요.
echo.

if not "%~1"=="" set "COMFY_DIR=%~1"
if not defined COMFY_DIR if exist "%~dp0ComfyUI\main.py" set "COMFY_DIR=%~dp0ComfyUI"
if not defined COMFY_DIR if defined COMFY_HOME set "COMFY_DIR=%COMFY_HOME%"
if not defined COMFY_DIR if exist "%USERPROFILE%\Documents\ComfyUI\main.py" set "COMFY_DIR=%USERPROFILE%\Documents\ComfyUI"
if not defined COMFY_DIR if exist "%USERPROFILE%\ComfyUI\main.py" set "COMFY_DIR=%USERPROFILE%\ComfyUI"
if not defined COMFY_DIR if exist "C:\ComfyUI\main.py" set "COMFY_DIR=C:\ComfyUI"

if not defined COMFY_DIR (
  echo  [ ! ] ComfyUI 폴더를 찾지 못했습니다.
  echo.
  echo        이 파일을 ComfyUI 폴더 '안'에 넣고 다시 실행하거나,
  echo        아래처럼 경로를 직접 넘겨 주세요.
  echo.
  echo         1_모델_노드_설치.bat  "D:\AI\ComfyUI"
  echo.
  pause
  exit /b 1
)
if not exist "%COMFY_DIR%\main.py" (
  echo  [ ! ] %COMFY_DIR% 안에 main.py 가 없습니다. ComfyUI 폴더가 맞는지 확인해 주세요.
  pause
  exit /b 1
)
echo  ComfyUI 폴더: %COMFY_DIR%
echo.

where git >nul 2>nul || (echo  [ ! ] git 이 없습니다. https://git-scm.com/download/win 에서 먼저 설치해 주세요. & pause & exit /b 1)
where curl >nul 2>nul || (echo  [ ! ] curl 이 없습니다. Windows 10 이상이면 기본으로 있습니다. & pause & exit /b 1)

echo ------------------------------------------------------------
echo  [1/3] 노드 팩 (ControlNet 보조 + IP-Adapter)
echo ------------------------------------------------------------
if not exist "%COMFY_DIR%\custom_nodes" mkdir "%COMFY_DIR%\custom_nodes"

if exist "%COMFY_DIR%\custom_nodes\comfyui_controlnet_aux\.git" (
  echo  - comfyui_controlnet_aux : 이미 있음 (건너뜀)
) else (
  git clone --depth 1 https://github.com/Fannovel16/comfyui_controlnet_aux.git "%COMFY_DIR%\custom_nodes\comfyui_controlnet_aux"
)
if exist "%COMFY_DIR%\custom_nodes\ComfyUI_IPAdapter_plus\.git" (
  echo  - ComfyUI_IPAdapter_plus : 이미 있음 (건너뜀)
) else (
  git clone --depth 1 https://github.com/cubiq/ComfyUI_IPAdapter_plus.git "%COMFY_DIR%\custom_nodes\ComfyUI_IPAdapter_plus"
)

echo.
echo  노드 팩이 요구하는 파이썬 패키지를 설치합니다(몇 분 걸립니다)...
pushd "%COMFY_DIR%"
if exist "custom_nodes\comfyui_controlnet_aux\requirements.txt" python -m pip install -r "custom_nodes\comfyui_controlnet_aux\requirements.txt"
popd

echo.
echo ------------------------------------------------------------
echo  [2/3] 모델 파일 내려받기 (합계 약 14GB - 시간이 걸립니다)
echo ------------------------------------------------------------
for %%D in (checkpoints controlnet ipadapter clip_vision upscale_models) do (
  if not exist "%COMFY_DIR%\models\%%D" mkdir "%COMFY_DIR%\models\%%D"
)
if not exist "%COMFY_DIR%\custom_nodes\comfyui_controlnet_aux\ckpts" mkdir "%COMFY_DIR%\custom_nodes\comfyui_controlnet_aux\ckpts"

call :GET "https://huggingface.co/RunDiffusion/Juggernaut-XL-v9/resolve/main/Juggernaut-XL_v9_RunDiffusionPhoto_v2.safetensors" "%COMFY_DIR%\models\checkpoints\juggernautXL_v9.safetensors" "SDXL 인테리어 체크포인트 (6.5GB)"
call :GET "https://huggingface.co/xinsir/controlnet-union-sdxl-1.0/resolve/main/diffusion_pytorch_model_promax.safetensors" "%COMFY_DIR%\models\controlnet\controlnet-union-sdxl-1.0-promax.safetensors" "ControlNet Union ProMax SDXL (2.5GB)"
call :GET "https://huggingface.co/depth-anything/Depth-Anything-V2-Large/resolve/main/depth_anything_v2_vitl.pth" "%COMFY_DIR%\custom_nodes\comfyui_controlnet_aux\ckpts\depth_anything_v2_vitl.pth" "Depth Anything V2 Large (1.3GB)"
call :GET "https://huggingface.co/h94/IP-Adapter/resolve/main/sdxl_models/ip-adapter-plus_sdxl_vit-h.safetensors" "%COMFY_DIR%\models\ipadapter\ip-adapter-plus_sdxl_vit-h.safetensors" "IP-Adapter Plus SDXL (850MB)"
call :GET "https://huggingface.co/h94/IP-Adapter/resolve/main/models/image_encoder/model.safetensors" "%COMFY_DIR%\models\clip_vision\CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors" "CLIP Vision ViT-H (2.5GB)"
call :GET "https://huggingface.co/uwg/upscaler/resolve/main/ESRGAN/4x-UltraSharp.pth" "%COMFY_DIR%\models\upscale_models\4x-UltraSharp.pth" "4x-UltraSharp 업스케일러 (67MB)"

echo.
echo ------------------------------------------------------------
echo  [3/3] 확인
echo ------------------------------------------------------------
set MISS=0
for %%F in (
  "models\checkpoints\juggernautXL_v9.safetensors"
  "models\controlnet\controlnet-union-sdxl-1.0-promax.safetensors"
  "custom_nodes\comfyui_controlnet_aux\ckpts\depth_anything_v2_vitl.pth"
  "models\ipadapter\ip-adapter-plus_sdxl_vit-h.safetensors"
  "models\clip_vision\CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors"
  "models\upscale_models\4x-UltraSharp.pth"
) do (
  if exist "%COMFY_DIR%\%%~F" (
    echo   [O] %%~nxF
  ) else (
    echo   [X] %%~nxF   ^<-- 내려받지 못했습니다
    set MISS=1
  )
)
if "%MISS%"=="1" (
  echo.
  echo  일부 파일이 없습니다. 인터넷을 확인하고 이 파일을 다시 실행하면
  echo  이미 받은 파일은 건너뛰고 없는 것만 받습니다.
) else (
  echo.
  echo  모두 준비되었습니다. 이제 2_OHU_연결_실행.bat 을 켜세요.
)
echo.
pause
exit /b 0

:GET
set "URL=%~1"
set "DEST=%~2"
set "LABEL=%~3"
if exist "%DEST%" (
  echo  - %LABEL% : 이미 있음 (건너뜀)
  exit /b 0
)
echo  - %LABEL% 내려받는 중...
curl -L --fail --retry 3 --retry-delay 3 -C - -o "%DEST%.part" "%URL%"
if errorlevel 1 (
  echo    [X] 실패: %LABEL%
  if exist "%DEST%.part" del /q "%DEST%.part"
  exit /b 1
)
move /y "%DEST%.part" "%DEST%" >nul
echo    [O] 완료
exit /b 0
`;

/* ---------- 2) 연결·실행 ---------- */

const BAT2 = String.raw`@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion
title O:HU ComfyUI - 2. 연결 실행
echo.
echo ============================================================
echo   O:HU  ComfyUI + 터널 실행
echo   창을 닫으면 렌더링이 멈춥니다. 작업하는 동안 그대로 두세요.
echo ============================================================
echo.

if not "%~1"=="" set "COMFY_DIR=%~1"
if not defined COMFY_DIR if exist "%~dp0ComfyUI\main.py" set "COMFY_DIR=%~dp0ComfyUI"
if not defined COMFY_DIR if defined COMFY_HOME set "COMFY_DIR=%COMFY_HOME%"
if not defined COMFY_DIR if exist "%USERPROFILE%\Documents\ComfyUI\main.py" set "COMFY_DIR=%USERPROFILE%\Documents\ComfyUI"
if not defined COMFY_DIR if exist "%USERPROFILE%\ComfyUI\main.py" set "COMFY_DIR=%USERPROFILE%\ComfyUI"
if not defined COMFY_DIR if exist "C:\ComfyUI\main.py" set "COMFY_DIR=C:\ComfyUI"
if not defined COMFY_DIR (
  echo  [ ! ] ComfyUI 폴더를 찾지 못했습니다. 1_모델_노드_설치.bat 을 먼저 실행해 주세요.
  pause
  exit /b 1
)
echo  ComfyUI 폴더: %COMFY_DIR%
echo.

set "CLOUDFLARED=%~dp0cloudflared.exe"
if not exist "%CLOUDFLARED%" (
  echo  - cloudflared 를 내려받습니다(처음 한 번만)...
  curl -L --fail -o "%CLOUDFLARED%" "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe"
  if errorlevel 1 (
    echo  [ ! ] cloudflared 를 내려받지 못했습니다. 인터넷을 확인해 주세요.
    pause
    exit /b 1
  )
)

echo  - ComfyUI 를 켭니다 (새 창) ...
start "O:HU ComfyUI" /D "%COMFY_DIR%" cmd /k python main.py --listen 127.0.0.1 --port 8188

echo  - 준비될 때까지 기다립니다...
set /a TRY=0
:WAIT
set /a TRY+=1
curl -s -m 2 http://127.0.0.1:8188/system_stats >nul 2>nul
if not errorlevel 1 goto READY
if %TRY% GEQ 60 (
  echo  [ ! ] ComfyUI 가 60초 안에 뜨지 않았습니다. 새로 뜬 검정 창의 오류를 확인해 주세요.
  pause
  exit /b 1
)
timeout /t 2 /nobreak >nul
goto WAIT
:READY
echo  - ComfyUI 준비 완료 (http://127.0.0.1:8188)
echo.

set "TMPLOG=%TEMP%\ohu-comfy-tunnel.log"
set "TMPBAT=%TEMP%\ohu-comfy-tunnel.bat"
if exist "%TMPLOG%" del /q "%TMPLOG%" >nul 2>nul
echo  - 외부 주소(터널)를 만듭니다...
> "%TMPBAT%" echo @echo off
>> "%TMPBAT%" echo "%CLOUDFLARED%" tunnel --url http://127.0.0.1:8188 --no-autoupdate ^> "%TMPLOG%" 2^>^&1
start "O:HU Tunnel" /min "%TMPBAT%"

set "URL="
set /a TRY=0
:WAITURL
set /a TRY+=1
for /f "tokens=*" %%L in ('findstr /C:"trycloudflare.com" "%TMPLOG%" 2^>nul') do (
  for %%W in (%%L) do (
    echo %%W | findstr /C:"https://" >nul && set "URL=%%W"
  )
)
if defined URL goto SHOWURL
if %TRY% GEQ 45 (
  echo  [ ! ] 터널 주소를 만들지 못했습니다. 새로 뜬 Tunnel 창을 확인해 주세요.
  echo        사무실·회사 네트워크에서 막혀 있으면 휴대폰 핫스팟으로 바꿔 다시 실행해 보세요.
  pause
  exit /b 1
)
timeout /t 2 /nobreak >nul
goto WAITURL

:SHOWURL
echo.
echo ============================================================
echo.
echo    ComfyUI 주소
echo.
echo         !URL!
echo.
echo    위 주소를 O:HU 앱  ^>  이미지 렌더링  ^>  ComfyUI 엔진 칸에
echo    붙여 넣고  [저장]  ^>  [연결 테스트]  를 누르세요.
echo.
echo    * 이 창을 닫으면 주소가 바뀌고 렌더링도 멈춥니다.
echo    * 주소는 켤 때마다 새로 나옵니다 - 바뀌면 앱에 다시 넣으면 됩니다.
echo.
echo ============================================================
echo.
start "" notepad "%TMPLOG%"
pause
`;

/* ---------- 3) 사용방법 ---------- */

const GUIDE = `O:HU 이미지 렌더링 — ComfyUI PC 키트 (3단계)

이 키트는 대표님 PC(GPU 8~12GB)에서 ComfyUI 를 켜 두고,
O:HU 앱의 [3D 렌더링 실행]이 그 PC에서 그림을 그리게 하는 묶음입니다.
OpenAI 크레딧을 쓰지 않고, 제안서에 고른 마감재 사진까지 그대로 참조합니다.

준비물
  - Windows 10/11 PC + NVIDIA 그래픽카드 (VRAM 8GB 이상 권장)
  - ComfyUI 최신판 (SetUnionControlNetType 노드가 들어 있는 0.3.30 이상. 모르면 본체를 한 번 업데이트)
  - git (https://git-scm.com/download/win), 인터넷 연결, 디스크 여유 25GB 이상

1단계 — 모델·노드 설치 (처음 한 번, 약 20~40분)
   1_모델_노드_설치.bat 을 ComfyUI 폴더에 넣고 실행하세요.
   (ComfyUI 폴더가 다른 곳이면:  1_모델_노드_설치.bat "D:\\AI\\ComfyUI")
   · ControlNet 보조(comfyui_controlnet_aux), IP-Adapter(cubiq) 노드를 받습니다.
   · SDXL 체크포인트 · ControlNet Union ProMax · Depth Anything V2 Large · IP-Adapter Plus · CLIP Vision · 4x-UltraSharp 를 받습니다.
   · 이미 받은 파일은 건너뜁니다. 중간에 끊기면 다시 실행하세요.
   · 마지막에 [O] 6개가 나오면 준비 끝입니다.

2단계 — 연결 실행 (작업할 때마다)
   2_OHU_연결_실행.bat 을 실행하세요.
   · ComfyUI 창과 터널 창이 따로 뜨고, 검정 창에 주소가 크게 나옵니다.
        예)  https://apple-tree-1234.trycloudflare.com
   · 이 주소를 O:HU 앱 > 이미지 렌더링 > ComfyUI 엔진 칸에 붙여 넣고 [저장] → [연결 테스트].
   · "연결됨" 이 뜨면 그때부터 [3D 렌더링 실행]이 대표님 PC에서 돌아갑니다.
   · 주소는 켤 때마다 바뀝니다. 바뀌면 앱에 새 주소를 다시 넣으면 됩니다.
   · 이 창을 닫으면 렌더링이 멈춥니다.

3단계 — 렌더링
   제안서에서 공간 사진을 눌러 [이미지 렌더링 설정]을 열고
   조명·분위기 / 제거·교체 / 추가 요청을 적은 뒤 화질(기본·고화질·초고화질)을 고르고
   [3D 렌더링 실행]을 누르세요.
   · 기본   1MP · 30스텝 → 4x → 1배 · 12스텝       (빠른 확인)
   · 고화질 1MP · 30스텝 → 4x → 1.5배 · 20스텝    (제안서용, 2~4분)
   · 초고화질 1MP · 30스텝 → 4x → 1.75배 디테일 → 최종 3072px (인쇄용, 4~7분)
   · 공간에 마감재를 골라 두었으면 그 자재 사진이 IP-Adapter Advanced(style transfer) 로 들어가 색·질감을 잡고,
     ControlNet Union 이 Depth 로 덩어리를, Canny 로 가구 위치·선을 잠금니다.
   · 화면을 닫아도 작업은 PC에서 계속되고, O:HU 는 결과를 받아 제안서 사진으로 넣습니다.

문제가 생기면
   · [연결 테스트]가 "오프라인"        → 2번 파일이 켜져 있는지, PC가 잠들지 않았는지 확인
   · "설치 확인 필요"                  → 어떤 모델·노드가 빠졌는지 화면에 나옵니다. 1번 파일을 다시 실행
   · "CUDA out of memory"              → 화질을 기본으로 낮추거나, 다른 프로그램(게임·영상편집)을 끄세요
   · 첫 실행이 느림                    → 모델을 메모리에 올리는 시간입니다. 두 번째부터 빨라집니다

참고
   · 워크플로우(v2): 원본을 1MP 로 맞춰 img2img(denoise 0.9) → Depth+Canny(Union ProMax) → IP-Adapter(자재)
     → 1차 샘플링 → 4x-UltraSharp 업스케일 → 2차 디테일(denoise 0.35). 샘플링은 긴 변 2048px 이하에서만 돕니다.
   · workflow_OHU_interior_sdxl.json 은 앱이 ComfyUI 에 보내는 워크플로우 원본(API 형식)입니다.
     화질·자재 사진에 따라 앱이 매번 조금씩 바꿔 보내므로, 이 파일은 같은 그래프를 확인·수동 시험할 때 씁니다.
   · 주소를 저장하면 서버(Redis 설정)에만 남고, 고객·시공자 링크에는 나오지 않습니다.
   · PC를 끄면 앱은 실패 이유를 그대로 보여 줍니다. OpenAI 키가 있으면 그쪽으로 이어서 만들 수도 있습니다.
`;

/* ---------- 파일 쓰기 ---------- */

fs.mkdirSync(OUT, { recursive: true });
const crlf = (s) => s.replace(/\r?\n/g, '\r\n');
fs.writeFileSync(path.join(OUT, '1_모델_노드_설치.bat'), crlf(BAT1), 'utf8');
fs.writeFileSync(path.join(OUT, '2_OHU_연결_실행.bat'), crlf(BAT2), 'utf8');
fs.writeFileSync(path.join(OUT, 'workflow_OHU_interior_sdxl.json'), JSON.stringify({
  _readme: 'O:HU 앱이 ComfyUI /prompt 로 보내는 워크플로우(API 형식) 원본. 화질·자재 사진에 따라 앱이 매번 새로 만든다.',
  _models: COMFY_MODELS,
  _preset: built.preset,
  _size: built.size,
  prompt: WORKFLOW
}, null, 2) + '\n', 'utf8');
fs.writeFileSync(path.join(OUT, '사용방법_3단계.txt'), crlf(GUIDE), 'utf8');

/* ---------- 압축 ---------- */

fs.mkdirSync(path.join(REPO, 'public/dl'), { recursive: true });
const zipPy = `
import zipfile, os, sys
root = ${JSON.stringify(OUT)}
out = ${JSON.stringify(ZIP)}
pub = ${JSON.stringify(PUB)}
if os.path.exists(out): os.remove(out)
with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
    for name in sorted(os.listdir(root)):
        p = os.path.join(root, name)
        if os.path.isfile(p):
            z.write(p, 'OHU-comfyui-pc-kit/' + name)
os.makedirs(os.path.dirname(pub), exist_ok=True)
with open(out, 'rb') as s, open(pub, 'wb') as d:
    d.write(s.read())
print(os.path.getsize(out))
`;
const size = execFileSync('python3', ['-c', zipPy], { encoding: 'utf8' }).trim();
console.log('kit →', OUT);
console.log('zip →', ZIP, '(' + Math.round(Number(size) / 1024) + 'KB)');
console.log('app →', PUB);
console.log('workflow nodes:', Object.keys(WORKFLOW).length, '· size', built_size(built));
function built_size(b) { return b.size.width + 'x' + b.size.height; }
