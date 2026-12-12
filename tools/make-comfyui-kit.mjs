// 대표님 PC 용 ComfyUI 설치·실행 키트 묶기 (v40.83 — 3_install_qwen_engine.bat 추가)
//
//   node tools/make-comfyui-kit.mjs
//   → /workspace/downloads/OHU-comfyui-pc-kit/    (파일 그대로 · 확인용)
//   → /workspace/downloads/OHU-comfyui-pc-kit.zip (대표님께 드리는 압축 파일)
//   → public/dl/OHU-comfyui-pc-kit.zip            (앱 화면의 `PC 설치 안내` 내려받기 링크)
//
// 원본은 `tools/comfyui-kit/` 에 있다 — 대표님이 #42811 로 주신 `OHU-comfyui-pc-kit-5` 의 내용 그대로이고,
// 파일 이름만 영문으로 바꿨다(이전 zip 은 한글 파일명이 Windows 에서 깨졌다).
//   1_install_models.bat · 2_start_OHU_comfyui.bat · README_3steps.txt · ohu_guard.py · examples/*.json
// v40.82 — `OHU-comfyui-pc-kit-6`(v4): ohu_nodes/__init__.py(O:HU 영역 마스크 노드) 추가,
//   예시 JSON 은 이 스크립트가 앱의 buildWorkflow 로 다시 만든다(앱이 보내는 그래프와 항상 같게).
//
// 압축은 파이썬 zipfile 로 만든다 — 모든 이름이 ASCII 라 어느 Windows/압축 프로그램에서도 그대로 보인다.
// (한글 본문은 UTF-8 이고 .bat 은 chcp 65001 로 읽는다.)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { buildWorkflow, buildEngineWorkflow } from '../lib/samdo/comfyui.js';

const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const SRC = path.join(REPO, 'tools/comfyui-kit');
/* 확인용 출력 위치 — 기본은 대표님 작업 폴더. 다른 기계에서는 OHU_KIT_OUT/OHU_KIT_ZIP 으로 바꾼다. */
const OUT = process.env.OHU_KIT_OUT || '/workspace/downloads/OHU-comfyui-pc-kit';
const ZIP = process.env.OHU_KIT_ZIP || '/workspace/downloads/OHU-comfyui-pc-kit.zip';
const PUB = path.join(REPO, 'public/dl/OHU-comfyui-pc-kit.zip');

/* ---------- 1) 파일 복사 (.bat · .txt 는 CRLF, .py · .json 은 LF) ---------- */

const FILES = [
  ['1_install_models.bat', 'crlf'],
  ['2_start_OHU_comfyui.bat', 'crlf'],
  ['3_install_qwen_engine.bat', 'crlf'],
  ['4_install_ultra_real.bat', 'crlf'],
  ['5_install_pro_pack.bat', 'crlf'],
  ['README_3steps.txt', 'crlf'],
  ['ohu_guard.py', 'lf'],
  ['verify_models.py', 'lf'],
  ['ohu_nodes/__init__.py', 'lf'],
  ['examples/workflow_photo_high.json', 'lf'],
  ['examples/workflow_structure_high.json', 'lf'],
  ['examples/workflow_qwen_high.json', 'lf'],
  ['examples/workflow_eye_downlight.json', 'lf']
];

/* 예시 JSON — 앱이 실제로 보내는 그래프로 다시 쓴다(자재 3개 · 고화질). */
for (const mode of ['photo', 'structure']) {
  const ex = buildWorkflow({
    quality: 'high', mode, srcWidth: 4000, srcHeight: 3000, sourceName: 'ohau-source.png', seed: 123456789, lineClean: true,
    materials: [
      { image: 'ohau-material-01.png', title: '오크 헤링본 강마루', label: '바닥', category: '바닥재' },
      { image: 'ohau-material-02.png', title: '실크벽지 웜그레이', label: '벽', category: '벽지' },
      { image: 'ohau-material-03.png', title: '무광 화이트 하부장', label: '주방가구', category: '주방가구' }
    ]
  });
  fs.writeFileSync(path.join(SRC, 'examples/workflow_' + mode + '_high.json'), JSON.stringify(ex.workflow, null, 1) + '\n', 'utf8');
}

/* v40.83 — 고사양 실사 엔진(Qwen) 예시: GGUF · 고화질 · 자재 2장 */
{
  const qx = buildEngineWorkflow({
    engine: 'qwen', variant: 'gguf', quality: 'high', srcWidth: 4000, srcHeight: 3000, sourceName: 'ohau-source.png', seed: 123456789, lineClean: true,
    materials: [
      { image: 'ohau-material-01.png', title: '포세린 600각 그레이', label: '바닥', category: '바닥재' },
      { image: 'ohau-material-02.png', title: '그레이 모자이크 벽타일', label: '벽', category: '벽타일' }
    ]
  });
  fs.writeFileSync(path.join(SRC, 'examples/workflow_qwen_high.json'), JSON.stringify(qx.workflow, null, 1) + '\n', 'utf8');
}

/* v40.85 — 다른 각도(눈높이) + 천장 다운라이트 + 전구색 예시 */
{
  const ex = buildWorkflow({
    quality: 'high', mode: 'structure', srcWidth: 4000, srcHeight: 3000, sourceName: 'ohau-source.png', seed: 123456789, lineClean: true,
    viewAngle: 'eye', lightTempK: 2700, lightBrightness: 1.2, downlight: true,
    materials: [
      { image: 'ohau-material-01.png', title: '오크 헤링본 강마루', label: '바닥', category: '바닥재' },
      { image: 'ohau-material-02.png', title: '실크벽지 웜그레이', label: '벽', category: '벽지' }
    ]
  });
  fs.writeFileSync(path.join(SRC, 'examples/workflow_eye_downlight.json'), JSON.stringify(ex.workflow, null, 1) + '\n', 'utf8');
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
for (const [name, eol] of FILES) {
  const text = fs.readFileSync(path.join(SRC, name), 'utf8').replace(/\r\n/g, '\n');
  const body = eol === 'crlf' ? text.replace(/\n/g, '\r\n') : text;
  const dest = path.join(OUT, name);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, body, 'utf8');
}

/* ---------- 2) 확인 — 예시 JSON 이 앱이 보내는 v3 그래프와 같은 모양인지 ---------- */

const app = buildWorkflow({
  quality: 'high', mode: 'structure', srcWidth: 4000, srcHeight: 3000,
  sourceName: 'ohau-source.png', seed: 123456789,
  materials: [
    { image: 'ohau-mat-floor.png', title: '오크 강마루', label: '바닥', category: '바닥재' },
    { image: 'ohau-mat-wall.png', title: '실크벽지', label: '벽', category: '벽지' },
    { image: 'ohau-mat-cab.png', title: '무광 화이트', label: '주방가구', category: '주방가구' }
  ]
});
const sample = JSON.parse(fs.readFileSync(path.join(SRC, 'examples/workflow_structure_high.json'), 'utf8'));
const sampleNodes = Object.values(sample).map((n) => n && n.class_type).filter(Boolean);
const mustHave = ['OneFormer-ADE20K-SemSegPreprocessor', 'OHURegionMask', 'InpaintModelConditioning', 'OHUCompositeGuard', 'IPAdapterAdvanced', 'SaveImage', 'OHUDownlight', 'OHULightAdjust', 'OHUCameraFinish'];
const missing = mustHave.filter((n) => sampleNodes.indexOf(n) < 0);
if (missing.length) throw new Error('예시 그래프에 v4 노드가 없습니다: ' + missing.join(', '));
const sampleTypes = Array.from(new Set(sampleNodes)).sort().join(',');
const appTypes = Array.from(new Set(app.nodesUsed)).sort().join(',');
if (sampleTypes !== appTypes) {
  console.warn('! 예시 그래프 노드 구성이 앱과 다릅니다');
  console.warn('  예시:', sampleTypes);
  console.warn('  앱  :', appTypes);
}

/* ---------- 3) 압축 (ASCII 이름 · UTF-8 내용) ---------- */

fs.mkdirSync(path.join(REPO, 'public/dl'), { recursive: true });
const zipPy = `
import zipfile, os
root = ${JSON.stringify(OUT)}
out = ${JSON.stringify(ZIP)}
pub = ${JSON.stringify(PUB)}
if os.path.exists(out): os.remove(out)
names = []
with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
    for base, _, files in os.walk(root):
        for f in sorted(files):
            p = os.path.join(base, f)
            rel = os.path.relpath(p, root).replace(os.sep, '/')
            names.append('OHU-comfyui-pc-kit/' + rel)
            z.write(p, names[-1])
os.makedirs(os.path.dirname(pub), exist_ok=True)
with open(out, 'rb') as s, open(pub, 'wb') as d:
    d.write(s.read())
print(os.path.getsize(out))
print(len(names))
print('\\n'.join(names))
`;
const res = execFileSync('python3', ['-c', zipPy], { encoding: 'utf8' }).trim().split('\n');
const size = Number(res[0]);
const entries = res.slice(2);

console.log('kit →', OUT);
console.log('zip →', ZIP, '(' + Math.round(size / 1024) + 'KB)');
console.log('app →', PUB);
console.log('files', entries.length, entries.join(' · '));
console.log('v4 sample nodes', app.nodesUsed.length, '· size', app.size.width + 'x' + app.size.height, '→', app.output.width + 'x' + app.output.height);
