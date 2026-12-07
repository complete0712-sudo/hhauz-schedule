// 회사 고유값(brand.json) — 서버용. 화면은 public/js/brand.js(make-admin.py 가 만든 사본)를 쓴다.
// require 로 읽어 두면 Vercel 이 배포할 때 brand.json 을 함수 묶음에 함께 넣는다.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const raw = require('../brand.json');

export const BRAND = Object.freeze({
  name: String(raw.name || ''),
  mark: String(raw.mark || ''),
  title: String(raw.title || ''),
  appName: String(raw.appName || ''),
  adminName: String(raw.adminName || ''),
  baseUrl: String(raw.baseUrl || '').replace(/\/+$/, ''),
  app: String(raw.name || '') + ' ' + String(raw.appName || ''),
  admin: String(raw.name || '') + ' ' + String(raw.adminName || '')
});
