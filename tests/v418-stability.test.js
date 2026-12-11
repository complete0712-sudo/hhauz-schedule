// v41.8 — 전면 점검 지시서 2단계(저장·인증 안정성)에서 실제로 재현한 문제의 회귀 테스트.
//   ① 동시 저장이 부딪혀 다시 합칠 때 홈 화면 설정(homeLayout)·홈 대표 이미지가 사라지던 것
//   ② 공용 홈 대표 이미지(homeHeroImage)가 다음 읽기에서 빠지던 것
//   ③ 인증 장애 대응은 tests/v418-auth-outage.test.js (저장소 주소를 모듈 읽기 전에 정해야 해서 따로)
import test from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './helpers/app-server.mjs';

/* 저장소 주소는 모듈을 처음 읽을 때 정해지므로 이 파일은 앱 하나를 같이 쓴다. */
const app = await startApp({ env: { EDIT_PIN: '7015' } });
test.after(() => app.close());

async function client() {
  const H = { 'Content-Type': 'application/json' };
  const login = await (await fetch(app.url + '/api/schedule', { method: 'POST', headers: H, body: JSON.stringify({ action: 'login', pin: '7015' }) })).json();
  const A = Object.assign({ Authorization: 'Bearer ' + login.token }, H);
  return {
    post: async (body) => (await fetch(app.url + '/api/schedule', { method: 'POST', headers: A, body: JSON.stringify(body) })).json(),
    get: async () => (await fetch(app.url + '/api/schedule', { headers: { Authorization: A.Authorization } })).json()
  };
}

test('동시 저장 — 홈 화면 설정과 견적이 둘 다 남는다(병합에서 빠지지 않음)', async () => {
  {
    const c = await client();
    for (let i = 0; i < 6; i++) {
      const [a, b] = await Promise.all([
        c.post({ action: 'save-home-layout', homeLayout: { cats: [{ id: 'c' + i, title: '카테고리' + i, tiles: [] }] } }),
        c.post({ action: 'save-estimate', estimate: { id: 'est_s' + i, siteName: 's' + i, items: [] } })
      ]);
      assert.ok(a.ok !== false && b.ok !== false);
      const doc = await c.get();
      assert.equal(doc.homeLayout && doc.homeLayout.cats[0].id, 'c' + i, i + '번째: 홈 화면 설정이 사라졌습니다');
      assert.ok(doc.estimates.some((e) => e.id === 'est_s' + i), i + '번째: 견적이 사라졌습니다');
    }
  }
});

test('공용 홈 대표 이미지 — 다른 저장을 해도 그대로 남는다', async () => {
  {
    const c = await client();
    const r = await c.post({ action: 'set-home-hero', imageId: '0f3a9c2e-7b14-4d55-9a61-2c8e5f0b7d13' });
    assert.equal(r.homeHeroImage, '0f3a9c2e-7b14-4d55-9a61-2c8e5f0b7d13');
    await c.post({ action: 'save-estimate', estimate: { id: 'est_h1', siteName: 'h', items: [] } });
    await c.post({ action: 'save-home-layout', homeLayout: { cats: [{ id: 'x', title: 'x', tiles: [] }] } });
    const doc = await c.get();
    assert.equal(doc.homeHeroImage, '0f3a9c2e-7b14-4d55-9a61-2c8e5f0b7d13', '다음 저장 뒤 홈 대표 이미지가 사라졌습니다');
  }
});

