# 브랜드 로고 전수 점검 · 공식 로고 수집 보고서

작성: 2026-12-09 · 작업 디렉터리 `repo-hhauz` (커밋·푸시·배포 없음, 파일만 준비)

## 1. 요약

| 구분 | 브랜드 수 | 공식 로고 확보 | 미확보(이니셜 배지 유지) |
|---|---:|---:|---:|
| 지금 앱 카탈로그(`public/data/materials-catalog.json`, 9,651종) | 40 | 35 | 5 |
| 병합 예정 카탈로그에만 있는 브랜드(`work/materials-official`, 14,247종) | 128 | 44 | 84 |

- 로고 파일 **60개**(PNG 35 · SVG 25)를 `public/data/brand-logos/` 에 저장했습니다. 전부 각 제조사 공식 홈페이지에서 받았고, 세 곳(개나리벽지·진흥전기·한솔홈데코)은 이미지 직접 다운로드가 막혀 공식 사이트 화면에서 로고 부분만 떠 왔습니다.
- 매핑 데이터 `public/data/brand-logos.json`(브랜드·별칭·출처·흰로고 여부)과 코드 매핑(`public/js/brand-logos.js` 안 `OFFICIAL`)을 만들었습니다. 별칭 117개(예 `계림(계림바스)`→`계림요업`, `LX하우시스(베니프)`→`LX하우시스`, `동화마루`→`동화자연마루`)가 모두 한 로고로 붙습니다.
- 흰색 로고 6종(가와준·파나소닉·아카라·로얄앤컴퍼니·이건마루·윤현상재)은 흰 카드에서 안 보이므로 CSS로 어두운 칩 위에 올려 표시합니다(로고 원본은 손대지 않음).

## 2. 적용 방식

1. `mpBrandLogo(브랜드명)` 이 **공식 로고 이미지 → (없으면) 기존 인라인 SVG → (없으면) 이니셜 심볼** 순으로 그립니다.
2. `public/js/brand-logos.js` 안 `OFFICIAL`/`OFFICIAL_ALIAS` 는 `public/data/brand-logos.json` 에서 자동 생성한 블록입니다(직접 고치지 말고 JSON을 고친 뒤 다시 생성).
3. `public/css/app.css` 에 로고 이미지 크기 규칙(`.mpf2-logo img.bl-img`, `.mp-blogo img.bl-img`)과 흰 로고용 어두운 칩(`.bl-light`)을 추가했습니다.
4. `public/js/app-events.js` 의 `mpBrandLogoHTML()` 이 공식 로고 유무를 먼저 보고 카드형 로고로 그리도록 고쳤습니다.

## 3. 지금 앱 카탈로그 브랜드 (제품 수 많은 순)

| # | 브랜드 | 제품 수 | 상태 | 로고 파일 | 출처 |
|---:|---|---:|---|---|---|
| 1 | 윤현상재(수입) | 1,020 | 공식 로고 | younhyun.png | https://www.younhyunmall.com |
| 2 | LX하우시스(베니프) | 936 | 공식 로고 | lxhausys.png | https://www.lxhausys.co.kr |
| 3 | 영림 | 751 | 공식 로고 | younglim.png | https://www.yl.co.kr |
| 4 | 코스모스벽지 | 695 | 공식 로고 | cosmos.png | https://www.cosmoswa.co.kr |
| 5 | 서울벽지 | 672 | 공식 로고 | seoulwall.svg | https://www.seoulwallpaper.co.kr |
| 6 | 현대L&C | 589 | 공식 로고 | hyundailnc.png | https://www.hyundailnc.com |
| 7 | 신한벽지(KCC) | 555 | 공식 로고 | shinhanwall.png | https://www.shinhanwall.co.kr |
| 8 | 티앤피세라믹 | 458 | 공식 로고 | tnp.png | http://www.tileplan.co.kr |
| 9 | 계림(계림바스) | 401 | 공식 로고 | kelim.svg | https://www.kelim.net |
| 10 | 제일일렉트릭 | 361 | 공식 로고 | jeil.png | https://www.cheilelec.com |
| 11 | 예림 | 354 | 공식 로고 | yerim.png | https://www.yerim.net |
| 12 | LX하우시스 | 302 | 공식 로고 | lxhausys.png | https://www.lxhausys.co.kr |
| 13 | 대림바스 | 298 | 공식 로고 | daelimbath.png | https://www.daelimbath.com |
| 14 | 유송타일 | 280 | 공식 로고 | usong.png | https://www.usong.co.kr/views/res/imgs/common/logo_img_footer_v2.png |
| 15 | 롯데케미칼 | 235 | 공식 로고 | lottechem.png | https://www.lottechem.com |
| 16 | 개나리벽지 | 209 | 공식 로고 | gaenari.png | https://www.gniwallpaper.com/main/main.php |
| 17 | 하나바스 | 195 | 미확보(이니셜) | - | - |
| 18 | 한솔키친 | 189 | 공식 로고 | hansolhome.png | browser:hansol-header |
| 19 | 레드밴스(LEDVANCE) | 188 | 공식 로고 | ledvance.svg | https://www.ledvance.com |
| 20 | 하츠 | 164 | 공식 로고 | haatz.png | https://www.haatzmall.com |
| 21 | 삼성전자 | 148 | 공식 로고 | samsung.svg | https://commons.wikimedia.org/wiki/File:Samsung_wordmark.svg |
| 22 | 구정마루 | 133 | 공식 로고 | kujung.svg | https://www.kujungmaru.com |
| 23 | 융(JUNG) | 98 | 공식 로고 | jung.png | https://www.jung-korea.com |
| 24 | 마페이(MAPEI) | 58 | 공식 로고 | mapei.svg | https://commons.wikimedia.org/wiki/File:Mapei_logo.svg |
| 25 | 아덱스(ARDEX) | 54 | 공식 로고 | ardex.png | https://www.ardex.co.kr |
| 26 | 아티잔(ARTISAN) | 49 | 공식 로고 | artisan.svg | https://www.artisan-sinks.com |
| 27 | 한솔홈데코 | 47 | 공식 로고 | hansolhomedeco.png | browser:hansol-header |
| 28 | 가와준(KAWAJUN) | 46 | 공식 로고 | kawajun.svg | https://www.kawajun.biz |
| 29 | 레놀릿 | 42 | 공식 로고 | renolit.svg | https://www.renolit.com/_assets/3d715547ee2c897c0d08830482316348/Svg/RENOLIT_Rely_on_it.svg |
| 30 | 신한벽지 | 40 | 공식 로고 | shinhanwall.png | https://www.shinhanwall.co.kr |
| 31 | 영앤썬 | 32 | 공식 로고 | youngnsun.png | https://www.youngnsun.com |
| 32 | 쌍곰(SSANGKOM) | 10 | 미확보(이니셜) | - | - |
| 33 | 카티파티(KATY PATY) | 8 | 공식 로고 | katypaty.svg | https://www.katypaty.com/images/logo.svg |
| 34 | 베코(VEKO) | 8 | 공식 로고 | veko.png | https://www.veko.co.kr |
| 35 | 진흥전기 | 8 | 공식 로고 | jinheung.png | https://www.jinheungele.co.kr |
| 36 | LG전자 | 7 | 공식 로고 | lg.svg | https://www.lge.co.kr |
| 37 | 공통 | 4 | 미확보(이니셜) | - | - |
| 38 | 게이트맨 | 4 | 미확보(이니셜) | - | - |
| 39 | 솔리티 | 2 | 미확보(이니셜) | - | - |
| 40 | KCC | 1 | 공식 로고 | kcc.svg | https://commons.wikimedia.org/wiki/File:KCC_logo.svg |

## 4. 병합 예정 카탈로그에만 있는 브랜드

| 브랜드 | 제품 수 | 상태 | 로고 파일 |
|---|---:|---|---|
| 디아이디 | 432 | 미확보(이니셜) | - |
| 아메리칸스탠다드 | 200 | 공식 로고 | americanstandard.png |
| 동화자연마루 | 194 | 공식 로고 | dongwha.svg |
| 홈씨씨 | 159 | 미확보(이니셜) | - |
| 라우체(RAUCHE) | 136 | 공식 로고 | lauche.png |
| 예림LUX | 116 | 공식 로고 | yerim.png |
| 이건마루 | 111 | 공식 로고 | eagon.png |
| 라미남(Laminam) | 104 | 공식 로고 | laminam.png |
| 녹수 | 95 | 미확보(이니셜) | - |
| 밀레도어 | 94 | 공식 로고 | miele.png |
| 비반트(VIVANT) | 82 | 미확보(이니셜) | - |
| 아틀라스플랜(Atlas Plan) | 79 | 미확보(이니셜) | - |
| 노바마루 | 77 | 미확보(이니셜) | - |
| 3M | 64 | 공식 로고 | 3m.svg |
| 디앤메종 | 63 | 미확보(이니셜) | - |
| LG | 63 | 공식 로고 | lg.svg |
| 올고다 | 59 | 미확보(이니셜) | - |
| 도무스 | 57 | 미확보(이니셜) | - |
| 로얄앤컴퍼니 | 49 | 공식 로고 | royal.png |
| 백상타일 | 44 | 공식 로고 | baeksang.png |
| 르그랑 | 43 | 공식 로고 | legrand.png |
| 폰도발레(Fondovalle) | 38 | 미확보(이니셜) | - |
| 한샘 | 36 | 미확보(이니셜) | - |
| KCC글라스 | 36 | 공식 로고 | kcc.svg |
| RENOLIT(레놀릿) | 35 | 공식 로고 | renolit.svg |
| 나노전기 | 32 | 미확보(이니셜) | - |
| 비츠온(VITZRO) | 31 | 공식 로고 | vitzro.png |
| 마페이(Mapei) | 29 | 공식 로고 | mapei.svg |
| 파나리아(Panaria) | 28 | 미확보(이니셜) | - |
| 계림요업 | 26 | 공식 로고 | kelim.svg |
| 동성조명 | 25 | 미확보(이니셜) | - |
| 오스람 | 24 | 공식 로고 | osram.png |
| 폰타나 | 24 | 공식 로고 | fontana.png |
| 비츠온 | 23 | 공식 로고 | vitzro.png |
| 이누스 | 22 | 공식 로고 | inus.png |
| 백조싱크 | 22 | 공식 로고 | baekjo.svg |
| 윤현상재 | 21 | 공식 로고 | younhyun.png |
| 필립스 | 17 | 공식 로고 | philips.svg |
| 비고(VIGO) | 17 | 미확보(이니셜) | - |
| 우리조명 | 16 | 미확보(이니셜) | - |
| 에넥스 | 15 | 미확보(이니셜) | - |
| 시트라인 | 14 | 미확보(이니셜) | - |
| 코웨이 | 13 | 공식 로고 | coway.png |
| 엘리카 | 13 | 공식 로고 | elica.svg |
| 비반트 | 13 | 미확보(이니셜) | - |
| 미리내 | 13 | 미확보(이니셜) | - |
| 라우체 | 13 | 공식 로고 | lauche.png |
| 더죤테크 | 12 | 미확보(이니셜) | - |
| 삼성SDS(직방) | 12 | 미확보(이니셜) | - |
| 백조씽크 | 12 | 공식 로고 | baekjo.svg |
| 코센티노 덱톤(Dekton) | 11 | 미확보(이니셜) | - |
| 현대L&C(보닥) | 10 | 공식 로고 | hyundailnc.png |
| 동화상사 | 10 | 미확보(이니셜) | - |
| 금호전기 | 9 | 미확보(이니셜) | - |
| 아스타 | 8 | 미확보(이니셜) | - |
| 인피니티 | 8 | 미확보(이니셜) | - |
| 헤펠레 | 7 | 공식 로고 | hafele.svg |
| 현대일렉트릭 | 7 | 미확보(이니셜) | - |
| 오드바스 | 7 | 미확보(이니셜) | - |
| 베이직도어 | 7 | 미확보(이니셜) | - |
| 케이앤씨 | 7 | 미확보(이니셜) | - |
| 도무스메탈 | 6 | 미확보(이니셜) | - |
| JUNG(융) | 6 | 공식 로고 | jung.png |
| 노비스도어 | 6 | 미확보(이니셜) | - |
| 귀뚜라미 | 6 | 미확보(이니셜) | - |
| 바스코리아 | 6 | 미확보(이니셜) | - |
| 파나소닉 | 6 | 공식 로고 | panasonic.svg |
| 위니아 | 6 | 공식 로고 | winia.svg |
| 삼성인테리어필름(SOIF) | 5 | 미확보(이니셜) | - |
| 노루페인트 | 5 | 미확보(이니셜) | - |
| 대림통상 | 5 | 공식 로고 | daelimbath.png |
| 이노핸즈 | 5 | 미확보(이니셜) | - |
| 현대 | 5 | 공식 로고 | hyundailnc.png |
| 티앤피 | 5 | 공식 로고 | tnp.png |
| 캐리어 | 5 | 미확보(이니셜) | - |
| 리토콜(Litokol) | 4 | 미확보(이니셜) | - |
| 성우 | 4 | 미확보(이니셜) | - |
| 코텍 | 4 | 미확보(이니셜) | - |
| 휴빛조명 | 4 | 미확보(이니셜) | - |
| 공간LED | 4 | 미확보(이니셜) | - |
| 시그마 | 4 | 미확보(이니셜) | - |
| 비아이에스 | 4 | 미확보(이니셜) | - |
| 루이스폴센(Louis Poulsen) | 3 | 미확보(이니셜) | - |
| 세인 | 3 | 미확보(이니셜) | - |
| 히포 | 3 | 미확보(이니셜) | - |
| 필룩스 | 3 | 미확보(이니셜) | - |
| SK매직 | 3 | 미확보(이니셜) | - |
| 아카라 | 3 | 공식 로고 | aqara.svg |
| 몬세라믹 | 3 | 미확보(이니셜) | - |
| 루씨에어 | 2 | 미확보(이니셜) | - |
| 직방 | 2 | 미확보(이니셜) | - |
| 브이텍 | 2 | 미확보(이니셜) | - |
| 동화엠피에스 | 2 | 미확보(이니셜) | - |
| 성진조명 | 2 | 미확보(이니셜) | - |
| 제일전기공업 | 2 | 미확보(이니셜) | - |
| 동서 | 2 | 미확보(이니셜) | - |
| 경동나비엔 | 2 | 공식 로고 | kdnavien.svg |
| 엔텍 | 2 | 미확보(이니셜) | - |
| 조명에반하다 | 2 | 미확보(이니셜) | - |
| 알티피아 | 2 | 미확보(이니셜) | - |
| 제일벽지 | 2 | 미확보(이니셜) | - |
| 린나이 | 2 | 공식 로고 | rinnai.svg |
| 성일(용현타일 유통) | 1 | 미확보(이니셜) | - |
| 까르고타일 | 1 | 미확보(이니셜) | - |
| 용타일 | 1 | 미확보(이니셜) | - |
| 힘펠 | 1 | 미확보(이니셜) | - |
| 더죤테크(필로토) | 1 | 미확보(이니셜) | - |
| 황제라이팅 | 1 | 미확보(이니셜) | - |
| 알츠조명 | 1 | 미확보(이니셜) | - |
| 베스트엘이디 | 1 | 미확보(이니셜) | - |
| 현대시트 | 1 | 미확보(이니셜) | - |
| 영화테크 | 1 | 미확보(이니셜) | - |
| 예스조명 | 1 | 미확보(이니셜) | - |
| 그린ENG | 1 | 미확보(이니셜) | - |
| 그로헤 | 1 | 공식 로고 | grohe.svg |
| 마페이 | 1 | 공식 로고 | mapei.svg |
| 아이에스동서 | 1 | 미확보(이니셜) | - |
| 하이홈테크 | 1 | 미확보(이니셜) | - |
| 제노바 | 1 | 미확보(이니셜) | - |
| 반디 | 1 | 미확보(이니셜) | - |
| 도원전기 | 1 | 미확보(이니셜) | - |
| 우진전기 | 1 | 미확보(이니셜) | - |
| 티커벨 | 1 | 미확보(이니셜) | - |
| 프랑케 | 1 | 공식 로고 | franke.svg |
| 코스모스 | 1 | 공식 로고 | cosmos.png |
| DID | 1 | 미확보(이니셜) | - |
| 개나리 | 1 | 공식 로고 | gaenari.png |
| 재현하늘창 | 1 | 미확보(이니셜) | - |

## 5. 미확보 브랜드와 사유

| 브랜드 | 사유 | 다음 수집 방법 |
|---|---|---|
| 하나바스 | 공식 사이트(imweb) 헤더 로고가 이미지가 아니라 텍스트/그래픽 조합이고, 직접 파일 주소가 403 | imweb 관리자 페이지에서 로고 파일 받거나 브라우저 화면 캡처 |
| 쌍곰(SSANGKOM) | 공식 사이트 HTML에 로고 이미지가 없고 CSS 배경으로만 처리 | 브라우저로 헤더 배경 이미지 추출 |
| 게이트맨 | gateman.kr 이 Next.js 화면이라 정적 HTML에 로고 파일이 없음(도메인 gaiteman.com 은 타 사이트) | 브라우저 개발자 도구로 헤더 SVG/이미지 추출 |
| 솔리티 | solitykorea.com 응답에 로고 파일 노출 없음 | 브라우저로 헤더 확인 |
| 공통 | 브랜드가 아니라 공통 자재 묶음(유리 4종)이라 로고 대상 아님 | 이니셜 배지 유지가 맞음 |
| 비고(VIGO) | 국내 유통 브랜드로 공식 사이트 확인 필요(vigo.com 은 타사) | 수입사 공식몰 확인 |
| 비반트(VIVANT) | vivant.co.kr 이 구형 사이트로 로고 파일 미노출 | 브라우저 캡처 또는 카탈로그 PDF |
| 누오보 | e-nuovo.co.kr 이 상품 이미지만 노출 | 브라우저로 헤더 로고 추출 |
| 디앤메종 | 공식 도메인 미확인 | 제조사 확인 후 수집 |
| 나노전기 | 공식 도메인 미확인 | 제조사 확인 후 수집 |
| 루바인(LUVAIN) | 제조사 공식 사이트 없이 유통몰만 확인됨 | 수입사 확인 |
| 디아이디(DID) | didwall.co.kr 응답에 로고 파일 없음 | 브라우저로 헤더 추출 |
| 홈씨씨 | homecc.com 이 SPA로 정적 HTML에 로고 없음 | 브라우저로 헤더 추출 |
| 루이스폴센·리토콜·슈나이더·파나리아·폰도발레 | 해외 사이트가 JS 렌더링/차단이라 로고 파일 미확보(위키미디어에도 해당 파일 없음) | 브라우저 화면 캡처 |

**지금 앱에서 아직 이니셜 배지인 브랜드(5):** 하나바스, 쌍곰(SSANGKOM), 공통, 게이트맨, 솔리티

**병합 예정 카탈로그에서 아직 이니셜 배지인 브랜드(84):** 디아이디, 홈씨씨, 녹수, 비반트(VIVANT), 아틀라스플랜(Atlas Plan), 노바마루, 디앤메종, 올고다, 도무스, 폰도발레(Fondovalle), 한샘, 나노전기, 파나리아(Panaria), 동성조명, 비고(VIGO), 우리조명, 에넥스, 시트라인, 비반트, 미리내, 더죤테크, 삼성SDS(직방), 코센티노 덱톤(Dekton), 동화상사, 금호전기, 아스타, 인피니티, 현대일렉트릭, 오드바스, 베이직도어, 케이앤씨, 도무스메탈, 노비스도어, 귀뚜라미, 바스코리아, 삼성인테리어필름(SOIF), 노루페인트, 이노핸즈, 캐리어, 리토콜(Litokol), 성우, 코텍, 휴빛조명, 공간LED, 시그마, 비아이에스, 루이스폴센(Louis Poulsen), 세인, 히포, 필룩스, SK매직, 몬세라믹, 루씨에어, 직방, 브이텍, 동화엠피에스, 성진조명, 제일전기공업, 동서, 엔텍, 조명에반하다, 알티피아, 제일벽지, 성일(용현타일 유통), 까르고타일, 용타일, 힘펠, 더죤테크(필로토), 황제라이팅, 알츠조명, 베스트엘이디, 현대시트, 영화테크, 예스조명, 그린ENG, 아이에스동서, 하이홈테크, 제노바, 반디, 도원전기, 우진전기, 티커벨, DID, 재현하늘창

## 6. 배포 시 주의

- 이 작업은 **커밋·푸시·배포를 하지 않았습니다.** 지금 `repo-hhauz` 작업 트리에는 v40.35 배포 준비 변경분이 함께 있으니, 그 작업이 끝난 뒤 한 번에 묶어 배포하세요.
- 캐시 갱신을 위해 배포할 때 `public/index.html`·`admin.html`·`partner.html` 의 `?v=` 값을 올리면 `brand-logos.js`·`app.css`·`app-events.js` 변경이 바로 반영됩니다.
- 새 이미지 파일은 `/data/brand-logos/*` 경로로 서빙됩니다(Vercel 정적 파일). 60개 합계 약 690KB.

## 7. 검증

- 60개 파일 전부 XML/이미지 파싱 검증 통과(깨진 파일 0). SVG 23종은 viewBox 보유 확인.
- 파일 크기 692KB, 최대 단일 파일 ledvance.svg 116KB.
- `mpBrandLogo()` 를 브랜드 168개(라이브 40 + 병합예정 128)에 대해 실행해 매핑 결과를 확인했습니다.
