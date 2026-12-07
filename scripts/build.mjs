// 배포용 압축 — Vercel 이 배포할 때만 돌린다(vercel.json buildCommand).
//
// 저장소의 public/js/*.js · public/css/app.css 는 지금처럼 읽기 좋은 원본 그대로 두고,
// Vercel 빌드 환경(새로 받은 사본) 안에서만 그 자리에 압축본을 덮어쓴다.
// 주석·공백을 지우고 함수 안쪽 이름만 줄인다. 파일끼리 함께 쓰는 맨 바깥 이름(var·function)은
// 그대로 두므로 9개 스크립트가 서로를 부르는 방식은 바뀌지 않는다.
//
//   node scripts/build.mjs            → public/ 안에서 압축(배포용)
//   node scripts/build.mjs --out DIR  → public/ 을 DIR 로 복사한 뒤 거기서 압축(로컬 확인용)
//
// esbuild 는 설치하지 않고 npx 로 고정 판을 받아 쓴다(package-lock 을 건드리지 않게).
// 로컬에 esbuild 가 있으면 ESBUILD_BIN=/경로/esbuild 로 지정할 수 있다.

import { execFileSync } from 'node:child_process';
import { readdirSync, statSync, cpSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ESBUILD_VERSION = '0.28.2';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');

let base = join(root, 'public');
const outIdx = process.argv.indexOf('--out');
if (outIdx > 0 && process.argv[outIdx + 1]) {
  const out = process.argv[outIdx + 1];
  rmSync(out, { recursive: true, force: true });
  cpSync(base, out, { recursive: true });
  base = out;
}

function esbuild(args) {
  const bin = process.env.ESBUILD_BIN;
  if (bin) return execFileSync(bin, args, { stdio: 'inherit' });
  return execFileSync('npx', ['--yes', 'esbuild@' + ESBUILD_VERSION, ...args], { stdio: 'inherit' });
}

function size(files) { return files.reduce((n, f) => n + statSync(f).size, 0); }

const jsDir = join(base, 'js');
const js = readdirSync(jsDir).filter((f) => f.endsWith('.js')).map((f) => join(jsDir, f));
const css = [join(base, 'css', 'app.css')];
const before = size(js) + size(css);

/* --log-level=error: 경고로 빌드를 멈추지 않는다(경고는 npm test 의 압축 검사가 잡는다). */
esbuild([...js, '--minify', '--outdir=' + jsDir, '--allow-overwrite', '--log-level=error']);
esbuild([css[0], '--minify', '--outfile=' + css[0], '--allow-overwrite', '--log-level=error']);

const after = size(js) + size(css);
console.log('압축 완료: ' + (before / 1024).toFixed(0) + 'KB → ' + (after / 1024).toFixed(0) + 'KB (' + Math.round((1 - after / before) * 100) + '% 감소)');
