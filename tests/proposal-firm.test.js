// v40.40 — 고객제안서 최상단 상호명(proposal.firmName).
//   · 관리자가 저장하면 그대로 남고(현장마다 따로), 30자로 자른다.
//   · 비우면 빈 값으로 남아 화면이 기본 브랜드 표기를 쓴다.
//   · 화면 코드는 이 값을 `data-prop="firm"` 입력 칸으로만 고친다.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startApp } from './helpers/app-server.mjs';

const app = await startApp({ env: { EDIT_PIN: '7015' } });

async function call(path, body) {
  const res = await fetch(app.url + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return res.json();
}

after(() => app.close());

const token = (await call('/api/schedule', { action: 'login', pin: '7015' })).token;
const created = await call('/api/schedule', { token, action: 'create-site', site: { name: '상호명검증', start: '2026-12-10', end: '2026-12-20' } });
const site = created.sites.find((s) => s.name === '상호명검증');

const save = (proposal) => call('/api/schedule', { token, action: 'save-proposal', siteId: site.id, proposal });
const read = async () => {
  const body = await (await fetch(app.url + '/api/schedule', { headers: { Authorization: 'Bearer ' + token } })).json();
  return body.sites.find((s) => s.id === site.id);
};

test('상호명을 저장하면 그 현장 제안서에 그대로 남는다', async () => {
  await save({ firmName: '하우즈(주)' });
  const s = await read();
  assert.equal(s.proposal.firmName, '하우즈(주)');
});

test('상호명은 30자로 자르고 앞뒤 공백·줄바꿈을 정리한다', async () => {
  await save({ firmName: '  ' + '가'.repeat(40) + '\n' });
  const s = await read();
  assert.equal(s.proposal.firmName, '가'.repeat(30));
});

test('상호명을 비우면 빈 값으로 저장된다(화면이 기본 표기를 쓴다)', async () => {
  await save({ firmName: '' });
  const s = await read();
  assert.equal(s.proposal.firmName, '');
});

test('상호명이 없던 예전 저장도 그대로 읽힌다', async () => {
  await save({ slots: { 'living.wallpaper': { brand: 'LX', name: '베스띠' } } });
  const s = await read();
  assert.equal(s.proposal.firmName, '');
  assert.equal(s.proposal.slots['living.wallpaper'].brand, 'LX');
});

test('화면 코드: 상호명 칸은 data-prop="firm" 하나로 저장하고 제안서 로고를 그 자리에서 다시 칠한다', () => {
  const core = readFileSync(new URL('../public/js/app-core.js', import.meta.url), 'utf8');
  const events = readFileSync(new URL('../public/js/app-events.js', import.meta.url), 'utf8');
  assert.match(core, /data-prop="firm"/);
  assert.match(core, /function propSetFirm\(/);
  assert.match(core, /function propFirmPaint\(/);
  assert.match(events, /getAttribute\('data-prop'\) === 'firm'/);
});

