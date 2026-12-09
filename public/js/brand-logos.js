/* v40.35 — 자재 찾기 `브랜드` 카드용 회사 로고.
   1) public/data/brand-logos/ 에 저장한 공식 로고 이미지(OFFICIAL)를 먼저 쓰고,
   2) 없으면 아래에 그려 둔 인라인 SVG(워드마크 + 마크),
   3) 그것도 없으면 깔끔한 이니셜 심볼(mpBrandMonogram)로 통일한다.
   window.MPB_LOGOS — 인라인 SVG 키(브랜드 이름, 괄호 설명은 뺀 이름). */
'use strict';

(function(){
  var F = 'Helvetica Neue,Helvetica,Arial,Malgun Gothic,Apple SD Gothic Neo,sans-serif';

  function svg(w, label, body){
    return '<svg viewBox="0 0 ' + w + ' 26" role="img" aria-label="' + label + '" preserveAspectRatio="xMidYMid meet">' + body + '</svg>';
  }
  function txt(x, y, size, weight, fill, text, extra){
    return '<text x="' + x + '" y="' + y + '" font-family="' + F + '" font-size="' + size + '" font-weight="' + weight
      + '" fill="' + fill + '"' + (extra || '') + '>' + text + '</text>';
  }

  var LOGOS = {
    /* ---- 가구 · 도어 · 필름 ---- */
    '한솔홈데코': svg(104, '한솔홈데코',
      '<rect x="0" y="5" width="16" height="16" rx="3" fill="#0B4DA2"/>'
      + '<path d="M4.6 9v8M11.4 9v8M4.6 13h6.8" stroke="#fff" stroke-width="1.9" stroke-linecap="round"/>'
      + txt(21, 18, 12.5, 800, '#0B4DA2', 'Hansol', ' letter-spacing="-.3"')
      + txt(72, 18, 7.6, 700, '#5E7794', 'HOMEDECO')),
    '한솔키친': svg(96, '한솔키친',
      '<path d="M8 4 15 9.4V22H1V9.4z" fill="#1E7B4F"/>'
      + '<path d="M5.4 13.4h5.2v5.2H5.4z" fill="#fff"/>'
      + txt(20, 18, 11.5, 800, '#1E7B4F', '한솔키친', ' letter-spacing="-.6"')
      + txt(68, 18, 7.4, 700, '#6E8E7D', 'KITCHEN')),
    'LX하우시스': svg(96, 'LX하우시스',
      '<path d="M2 6h4.6v9.4h7V20H2z" fill="#E60012"/>'
      + '<path d="M12.4 6h4.8l2.6 4.1L22.4 6h4.8l-5 7 5 7h-4.8l-2.6-4.1L17.2 20h-4.8l5-7z" fill="#E60012"/>'
      + txt(30, 19, 9.6, 800, '#3A3A3A', '하우시스', ' letter-spacing="-.4"')),
    'LX하우시스 베니프': svg(96, 'LX하우시스 베니프',
      '<path d="M2 6h4.2v9.4h6.4V20H2z" fill="#E60012"/>'
      + '<path d="M11.6 6h4.4l2.4 4.1L20.8 6h4.4l-4.6 7 4.6 7h-4.4l-2.4-4.1L16 20h-4.4l4.6-7z" fill="#E60012"/>'
      + txt(28, 19, 10.5, 800, '#6C6C6C', 'BENIF', ' letter-spacing="1.4"')),
    '예림': svg(92, '예림',
      '<path d="M3 5.4h3.4l3.1 6.4 3.1-6.4H16l-5.2 10v5h-3.6v-5z" fill="#1B2A4A"/>'
      + txt(20, 19, 11, 800, '#1B2A4A', 'YELIM', ' letter-spacing=".6"')
      + '<circle cx="62" cy="15.4" r="2.1" fill="#C8452F"/>'
      + txt(67, 19, 9.4, 700, '#6F7A8C', '예림')),
    '예림LUX': svg(104, '예림LUX',
      '<path d="M2 5.4h3.2l2.9 6.2 2.9-6.2h3.3l-4.9 9.8v5.2H6.9v-5.2z" fill="#1B2A4A"/>'
      + txt(18, 19, 9.6, 800, '#1B2A4A', 'YELIM', ' letter-spacing=".4"')
      + '<rect x="54" y="6.6" width="1.2" height="13" fill="#C9A46B"/>'
      + txt(59, 19, 11, 800, '#B08A4E', 'LUX', ' letter-spacing="1.6"')),
    /* v40.41 — 락소(LAXO)는 공식 사이트가 텍스트 로고뿐이라 이미지 로고가 없다. 글자 워드마크로 그린다. */
    '락소': svg(92, '락소',
      '<path d="M2 6h4.2v9.2h6.4V19H2z" fill="#243447"/>'
      + txt(19, 19, 12, 800, '#243447', 'LAXO', ' letter-spacing="1.8"')
      + txt(64, 18.6, 7.4, 700, '#8A93A0', '락소')),
    '영림': svg(88, '영림',
      '<path d="M7.6 4.4c3.4 1.2 5.4 4 5.4 7.4 0 3.3-2 6.2-5.4 7.4-3.4-1.2-5.4-4.1-5.4-7.4 0-3.4 2-6.2 5.4-7.4z" fill="#2E6B46"/>'
      + '<path d="M7.6 7.8v9.8" stroke="#fff" stroke-width="1.3" stroke-linecap="round"/>'
      + txt(17, 19, 12.5, 800, '#23301F', '영림', ' letter-spacing="-.6"')
      + txt(41, 19, 7.2, 700, '#7E8C74', 'WOOD')),
    '영앤썬': svg(104, '영앤썬',
      '<circle cx="9" cy="13" r="6.4" fill="#F08A24"/>'
      + '<path d="M9 2.6v3M9 20.4v3M-1.4 13h3M16.4 13h3M3.3 7.3l2.1 2.1M12.6 16.6l2.1 2.1M3.3 18.7l2.1-2.1M12.6 9.4l2.1-2.1" stroke="#F08A24" stroke-width="1.5" stroke-linecap="round" transform="translate(1.4,-1)"/>'
      + txt(22, 18, 11, 800, '#3C3C3C', 'YOUNG', ' letter-spacing="-.2"')
      + txt(62, 18, 11, 800, '#F08A24', '&SUN', ' letter-spacing="-.2"')),
    '동화자연마루': svg(112, '동화자연마루',
      '<path d="M9.4 21.6c-4.6 0-7.6-3.6-7.6-8.2C1.8 7.6 6 3.4 11.6 2.6c.8-.1 1.4.5 1.3 1.3-.6 5.4-4.4 9.4-9 10.9" fill="#4E8B3E"/>'
      + '<path d="M4.4 19.8c2.4-2.6 5-4.4 8.2-5.8" stroke="#fff" stroke-width="1.1" stroke-linecap="round"/>'
      + txt(17, 18.4, 11.6, 800, '#2F5D28', '동화자연마루', ' letter-spacing="-1.1"')),
    '홈씨씨': svg(96, '홈씨씨',
      '<path d="M9 3.2 18 10v11H0V10z" fill="#F26522"/>'
      + '<path d="M9 8.6 13.4 12v4.4H4.6V12z" fill="#fff"/>'
      + txt(22, 19, 12, 800, '#33302C', 'Home', ' letter-spacing="-.4"')
      + txt(57, 19, 12, 800, '#F26522', 'CC', ' letter-spacing="-.2"')),
    '이건마루': svg(96, '이건마루',
      '<path d="M2 20 10.6 5h4.2L6.2 20z" fill="#F26522"/>'
      + '<path d="M10.8 20 16.6 10.2h4.2L15 20z" fill="#2B2B2B"/>'
      + txt(26, 14.6, 9.6, 800, '#2B2B2B', 'EAGON', ' letter-spacing="1"')
      + txt(26, 22.4, 6.2, 700, '#8A8A8A', '이건마루', ' letter-spacing="-.1"')),
    '현대L&C': svg(110, '현대L&C',
      '<path d="M1 6h3.6v5.1h5V6h3.6v14h-3.6v-5.5h-5V20H1z" fill="#00A19C"/>'
      + txt(17, 18.6, 10.4, 800, '#0B3B60', 'HYUNDAI', ' letter-spacing=".2"')
      + txt(75, 18.6, 10.4, 800, '#00A19C', 'L&C', ' letter-spacing=".4"')),
    '구정마루': svg(96, '구정마루',
      '<circle cx="10" cy="13" r="8" fill="#7A5230"/>'
      + '<path d="M6 11.6h8M6 13.8h8M6 16h8" stroke="#F3E3C9" stroke-width="1.2" stroke-linecap="round"/>'
      + txt(22, 18.6, 12, 800, '#5C3E24', '구정마루', ' letter-spacing="-.9"')),
    '녹수': svg(84, '녹수',
      '<path d="M2 20V6h4l6.4 8.6V6H17v14h-4L6.6 11.4V20z" fill="#1F3D2B"/>'
      + txt(21, 19.4, 12.4, 800, '#1F3D2B', 'NOX', ' letter-spacing="2"')),
    '노바마루': svg(88, '노바마루',
      '<path d="M2 20V6h3.8l5.9 8.2V6H15v14h-3.7L5.4 11.6V20z" fill="#1C3D6E"/>'
      + '<path d="M16.6 6h3.8l3.2 9.4L26.8 6h3.8l-5 14h-4z" fill="#C8A24A"/>'
      + txt(16, 24.6, 5.8, 700, '#6B7C93', '노바마루', ' letter-spacing=".2"')),
    '대림바스': svg(98, '대림바스',
      '<rect x="0" y="6" width="16" height="14" rx="2" fill="#005EB8"/>'
      + '<path d="M8 9.4v7.2M4.4 13h7.2" stroke="#fff" stroke-width="1.7" stroke-linecap="round"/>'
      + txt(21, 18.6, 11, 800, '#005EB8', 'DAELIM', ' letter-spacing=".2"')
      + txt(71, 18.6, 8.4, 700, '#7B8B9C', 'BATH')),
    '아메리칸스탠다드': svg(124, '아메리칸스탠다드',
      '<path d="M2 8h12M2 12h12M2 16h12" stroke="#0B2E5B" stroke-width="1.5" stroke-linecap="round"/>'
      + '<path d="M16 4.6h3.4v16.8H16z" fill="#D2232A"/>'
      + txt(23, 14.4, 8.2, 800, '#0B2E5B', 'AMERICAN', ' letter-spacing=".5"')
      + txt(23, 22.4, 8.2, 700, '#0B2E5B', 'STANDARD', ' letter-spacing=".5"')),
    'KCC': svg(78, 'KCC',
      '<path d="M2 6h3.6v5.2l6.2-5.2h4.8l-7 5.9 7.4 8.1h-4.9l-6.5-7.2V20H2z" fill="#00873C"/>'
      + txt(21, 19.4, 13, 900, '#00873C', 'KCC', ' letter-spacing="1.4"')
      + '<circle cx="52" cy="15.6" r="2.4" fill="#F59E1B"/>'),
    /* ---- 벽지 ---- */
    '개나리벽지': svg(104, '개나리벽지',
      '<path d="M9.6 3.4c1.7 0 3 1.3 3 3 0 2-1.6 3.2-3 4.6-1.4-1.4-3-2.6-3-4.6 0-1.7 1.3-3 3-3z" fill="#F5B800"/>'
      + '<path d="M9.6 11v9.4M9.6 15.4c-2.4 0-4.2-1.2-4.8-3.4 2.6 0 4.2 1 4.8 3.4zM9.6 17.6c2.4 0 4.2-1.2 4.8-3.4-2.6 0-4.2 1-4.8 3.4z" stroke="#5E8B3A" stroke-width="1.3" fill="#7FAE4A" stroke-linejoin="round"/>'
      + txt(20, 18.4, 11.6, 800, '#3C3A34', '개나리벽지', ' letter-spacing="-.9"')),
    '신한벽지': svg(100, '신한벽지',
      '<path d="M2 8.4c5.4-3 10.8 3 16.2 0" stroke="#D2232A" stroke-width="2.2" fill="none" stroke-linecap="round"/>'
      + txt(21, 18.6, 11.4, 800, '#1E1E1E', '신한벽지', ' letter-spacing="-.9"')
      + txt(75, 18.6, 6.6, 700, '#9A9A9A', 'KCC')),
    '코스모스벽지': svg(104, '코스모스벽지',
      '<circle cx="8" cy="9.4" r="4.6" fill="#E0527B"/><circle cx="8" cy="9.4" r="1.5" fill="#fff"/>'
      + txt(17, 18.4, 10.6, 800, '#3A3352', 'COSMOS', ' letter-spacing=".2"')),
    /* ---- 타일 · 욕실 ---- */
    '계림요업': svg(96, '계림요업',
      '<path d="M2 6h3.8v5.4L12 6h4.8l-6.6 6.2L17.4 20h-5l-4.6-6.2V20H2z" fill="#7C2D2A"/>'
      + txt(22, 19, 10.4, 800, '#7C2D2A', 'KERIM', ' letter-spacing=".6"')
      + txt(70, 19, 6.6, 700, '#9B7C72', '요업')),
    '이누스': svg(84, '이누스',
      '<rect x="1.6" y="4.6" width="14.8" height="16.8" rx="5.2" fill="#0E7AB8"/>'
      + '<path d="M5.4 15.4c1.2 1.4 2.6 2 4 2s2.8-.6 4-2" stroke="#fff" stroke-width="1.6" fill="none" stroke-linecap="round"/>'
      + txt(20, 19.4, 12, 800, '#0E7AB8', 'INUS', ' letter-spacing="1.2"')),
    '에덴바이오': svg(96, '에덴바이오',
      '<path d="M9 20.6V9.6c0-3 2-5 4.8-5 2.6 0 4.4 1.8 4.4 4.2 0 2.4-1.8 4-4.2 4h-1.2" stroke="#2E8B57" stroke-width="2" fill="none" stroke-linecap="round"/>'
      + txt(22, 18.6, 10.6, 800, '#1F6B44', 'EDEN', ' letter-spacing=".8"')
      + txt(22, 24, 5.6, 700, '#7E9C8B', 'BIO')),
    '윤현상재': svg(104, '윤현상재',
      '<path d="M2 20V6h3.6l4.4 9.4L14.4 6h3.6v14H15V12l-3.6 8H9.6L6 12v8z" fill="#3C4550"/>'
      + txt(20, 18.8, 9.4, 800, '#3C4550', 'YOONHYUN', ' letter-spacing=".3"')),
    '아틀라스플랜': svg(116, '아틀라스플랜',
      '<path d="M2 20 9 5h3.6l7 15h-4l-1.4-3.2H7.4L6 20z" fill="#1F4E5F"/>'
      + txt(22, 18.8, 8.8, 800, '#1F4E5F', 'ATLAS PLAN', ' letter-spacing=".6"')),
    '라미남': svg(100, '라미남',
      '<rect x="1.6" y="4.6" width="17" height="16.8" rx="1.6" fill="#B99B6B"/>'
      + '<path d="M1.6 14.4h17" stroke="#F7EEDC" stroke-width="1.2"/>'
      + txt(22, 18.8, 9.6, 800, '#6E5A3C', 'LAMINAM', ' letter-spacing=".5"')),
    '롯데케미칼': svg(104, '롯데케미칼',
      '<circle cx="9" cy="13" r="7.4" fill="#E60012"/><circle cx="11.4" cy="10.6" r="2.2" fill="#fff"/>'
      + txt(20, 18.8, 10, 800, '#E60012', 'LOTTE', ' letter-spacing=".4"')
      + txt(62, 18.8, 7, 700, '#6C6C6C', 'CHEMICAL')),
    '3M': svg(60, '3M',
      '<path d="M2 6h5.4l4 8.6L15.4 6h5.4v14h-4.2V12l-3.4 8h-2.4l-3.4-8v8H2z" fill="#CC0000"/>'
      + txt(22, 19.4, 13, 900, '#CC0000', '3M', ' letter-spacing=".6"')),
    '밀레도어': svg(96, '밀레도어',
      '<rect x="2" y="3.6" width="12.4" height="18.8" rx="1.6" fill="#2F3E4E"/>'
      + '<circle cx="11.4" cy="13" r="1.1" fill="#C9D3DE"/>'
      + txt(19, 18.6, 10, 800, '#2F3E4E', 'MILE', ' letter-spacing=".8"')
      + txt(19, 24.4, 5.8, 700, '#8C99A6', '도어')),
    '비반트': svg(96, '비반트',
      '<path d="M2 6h6l3.4 6L14.8 6H20l-6.2 10.6V20h-4.4v-3.4z" fill="#1D3B36"/>'
      + txt(21, 19, 10.4, 800, '#1D3B36', 'VIVANT', ' letter-spacing=".8"')),
    '가와준': svg(96, '가와준',
      '<path d="M2 7.4c3.2 0 5.6 2.4 5.6 5.6S5.2 18.6 2 18.6" stroke="#B08A4E" stroke-width="2.2" fill="none" stroke-linecap="round"/>'
      + txt(12, 18.6, 9.4, 800, '#4A423A', 'KAWAJUN', ' letter-spacing=".4"')),
    '하츠': svg(76, '하츠',
      '<path d="M2 19.4V6.6h3.8v4.8h5.4V6.6h3.8v12.8h-3.8v-5H5.8v5z" fill="#2C3E50"/>'
      + txt(18, 18.8, 10.4, 800, '#2C3E50', 'HAATZ', ' letter-spacing=".5"'))
  };

  /* 괄호 설명을 뺀 이름으로 로고를 찾는다 — `LX하우시스(베니프)` → `LX하우시스 베니프`. */
  function mpBrandKey(name){
    return String(name || '')
      .replace(/\s*[（(][^)）]*[)）]\s*/g, function(m){
        var inner = m.replace(/[（()）]/g, '').trim();
        return inner ? ' ' + inner : '';
      })
      .replace(/\s+/g, ' ').trim();
  }
  /* ===== v40.35 — 공식 로고 이미지 (자동 생성: public/data/brand-logos.json) =====
     브랜드 → public/data/brand-logos/ 파일. light:true 는 흰 로고라 어두운 칩 위에 올린다. */
  var OFFICIAL = {
    "3M": { f: "/data/brand-logos/3m.svg", light: false },
    "가와준": { f: "/data/brand-logos/kawajun.svg", light: true },
    "개나리벽지": { f: "/data/brand-logos/gaenari.png", light: false },
    "게이트맨": { f: "/data/brand-logos/gateman.png", light: false },
    "경동나비엔": { f: "/data/brand-logos/kdnavien.svg", light: false },
    "계림요업": { f: "/data/brand-logos/kelim.svg", light: false },
    "구정마루": { f: "/data/brand-logos/kujung.svg", light: false },
    "그로헤": { f: "/data/brand-logos/grohe.svg", light: false },
    "누오보": { f: "/data/brand-logos/nuovo.png", light: false },
    "대림바스": { f: "/data/brand-logos/daelimbath.png", light: false },
    "도무스메탈": { f: "/data/brand-logos/domusmetal.png", light: true },
    "동아글라스": { f: "/data/brand-logos/dongaglass.png", light: false },
    "동화자연마루": { f: "/data/brand-logos/dongwha.svg", light: false },
    "두영조명": { f: "/data/brand-logos/dooyoung.png", light: false },
    "디앤메종": { f: "/data/brand-logos/dmaison.png", light: false },
    "라미남": { f: "/data/brand-logos/laminam.png", light: false },
    "라우체": { f: "/data/brand-logos/lauche.png", light: false },
    "레놀릿": { f: "/data/brand-logos/renolit.svg", light: false },
    "레드밴스": { f: "/data/brand-logos/ledvance.svg", light: false },
    "로얄앤컴퍼니": { f: "/data/brand-logos/royal.png", light: true },
    "롯데케미칼": { f: "/data/brand-logos/lottechem.png", light: false },
    "루바인": { f: "/data/brand-logos/luvain.png", light: true },
    "루이스폴센": { f: "/data/brand-logos/louispoulsen.png", light: false },
    "르그랑": { f: "/data/brand-logos/legrand.png", light: false },
    "린나이": { f: "/data/brand-logos/rinnai.svg", light: false },
    "마페이": { f: "/data/brand-logos/mapei.svg", light: false },
    "밀레도어": { f: "/data/brand-logos/miele.png", light: false },
    "백상타일": { f: "/data/brand-logos/baeksang.png", light: false },
    "백조싱크": { f: "/data/brand-logos/baekjo.svg", light: false },
    "베르몬드": { f: "/data/brand-logos/vermond.png", light: false },
    "베코": { f: "/data/brand-logos/veko.png", light: false },
    "브라운스톤": { f: "/data/brand-logos/brownstone.png", light: false },
    "비츠온": { f: "/data/brand-logos/vitzro.png", light: false },
    "삼성전자": { f: "/data/brand-logos/samsung.svg", light: false },
    "삼성SDS(직방)": { f: "/data/brand-logos/soma.png", light: false },
    "서울벽지": { f: "/data/brand-logos/seoulwall.svg", light: false },
    "솔리티": { f: "/data/brand-logos/solity.svg", light: false },
    "시리우스": { f: "/data/brand-logos/sirius.png", light: false },
    "신한벽지": { f: "/data/brand-logos/shinhanwall.png", light: false },
    "쌍곰": { f: "/data/brand-logos/ssangkom.png", light: false },
    "아덱스": { f: "/data/brand-logos/ardex.png", light: false },
    "아메리칸스탠다드": { f: "/data/brand-logos/americanstandard.png", light: false },
    "아카라": { f: "/data/brand-logos/aqara.svg", light: true },
    "아티잔": { f: "/data/brand-logos/artisan.svg", light: false },
    "에떼르노": { f: "/data/brand-logos/eterno.png", light: false },
    "엘리카": { f: "/data/brand-logos/elica.svg", light: false },
    "영림": { f: "/data/brand-logos/younglim.png", light: false },
    "영앤썬": { f: "/data/brand-logos/youngnsun.png", light: false },
    "예림": { f: "/data/brand-logos/yerim.png", light: false },
    "오스람": { f: "/data/brand-logos/osram.png", light: false },
    "위니아": { f: "/data/brand-logos/winia.svg", light: false },
    "유송타일": { f: "/data/brand-logos/usong.png", light: false },
    "윤현상재": { f: "/data/brand-logos/younhyun.png", light: true },
    "융": { f: "/data/brand-logos/jung.png", light: false },
    "이건마루": { f: "/data/brand-logos/eagon.png", light: true },
    "이누스": { f: "/data/brand-logos/inus.png", light: false },
    "재현하늘창": { f: "/data/brand-logos/jhintex.png", light: false },
    "제일일렉트릭": { f: "/data/brand-logos/jeil.png", light: false },
    "직방": { f: "/data/brand-logos/zigbang.png", light: false },
    "진흥전기": { f: "/data/brand-logos/jinheung.png", light: false },
    "카티파티": { f: "/data/brand-logos/katypaty.svg", light: false },
    "코스모스벽지": { f: "/data/brand-logos/cosmos.png", light: false },
    "코웨이": { f: "/data/brand-logos/coway.png", light: false },
    "코콤": { f: "/data/brand-logos/kocom.png", light: false },
    "티앤피세라믹": { f: "/data/brand-logos/tnp.png", light: false },
    "파나리아": { f: "/data/brand-logos/panaria.png", light: false },
    "파나소닉": { f: "/data/brand-logos/panasonic.svg", light: true },
    "팔맥": { f: "/data/brand-logos/falmec.svg", light: false },
    "폰도발레": { f: "/data/brand-logos/fondovalle.png", light: false },
    "폰타나": { f: "/data/brand-logos/fontana.png", light: false },
    "프랑케": { f: "/data/brand-logos/franke.svg", light: false },
    "필립스": { f: "/data/brand-logos/philips.svg", light: false },
    "하나바스": { f: "/data/brand-logos/hanabath.png", light: false },
    "하츠": { f: "/data/brand-logos/haatz.png", light: false },
    "한샘": { f: "/data/brand-logos/hanssem.png", light: false },
    "한솔키친": { f: "/data/brand-logos/hansolhome.png", light: false },
    "한솔홈데코": { f: "/data/brand-logos/hansolhomedeco.png", light: false },
    "헤펠레": { f: "/data/brand-logos/hafele.svg", light: false },
    "현대L&C": { f: "/data/brand-logos/hyundailnc.png", light: false },
    "KCC": { f: "/data/brand-logos/kcc.svg", light: false },
    "LG전자": { f: "/data/brand-logos/lg.svg", light: false },
    "LX하우시스": { f: "/data/brand-logos/lxhausys.png", light: false }
  };
  var OFFICIAL_ALIAS = {
    "가와준(KAWAJUN)": "가와준",
    "계림": "계림요업",
    "계림(계림바스)": "계림요업",
    "계림바스": "계림요업",
    "구정": "구정마루",
    "나비엔": "경동나비엔",
    "누오보(NUOVO)": "누오보",
    "누오보코르소": "누오보",
    "누오보코르소(이태리)": "누오보",
    "대림바스(주)": "대림바스",
    "도무스": "도무스메탈",
    "도무스메탈(DOMUSMETAL)": "도무스메탈",
    "동아글라스(주)": "동아글라스",
    "라미남(이태리)": "라미남",
    "브라운스톤코리아": "브라운스톤",
    "파나리아(이태리)": "파나리아",
    "폰도발레(이태리)": "폰도발레",
    "대림통상": "대림바스",
    "동화마루": "동화자연마루",
    "동화자연마루(동화)": "동화자연마루",
    "동화자연마루(주)": "동화자연마루",
    "두영조명(DOOYOUNG)": "두영조명",
    "디앤메종(D&MAISON)": "디앤메종",
    "라미남(Laminam)": "라미남",
    "라우체(LAUCHE)": "라우체",
    "라우체(RAUCHE)": "라우체",
    "레놀릿(RENOLIT)": "레놀릿",
    "레드밴스(LEDVANCE)": "레드밴스",
    "로얄앤컴퍼니(주)": "로얄앤컴퍼니",
    "롯데케미칼(주)": "롯데케미칼",
    "롯데chemical": "롯데케미칼",
    "루바인(LUVAIN)": "루바인",
    "루이스폴센(Louis Poulsen)": "루이스폴센",
    "르그랑(Legrand)": "르그랑",
    "르그랑코리아": "르그랑",
    "린나이코리아": "린나이",
    "마페이(MAPEI)": "마페이",
    "백상": "백상타일",
    "베니프": "LX하우시스",
    "베르몬드(VERMOND)": "베르몬드",
    "베코(VEKO)": "베코",
    "보닥": "현대L&C",
    "비츠온(VITZRO)": "비츠온",
    "삼성": "삼성전자",
    "삼성SDS": "삼성SDS(직방)",
    "서울벽지(주)": "서울벽지",
    "시리우스(Sirius)": "시리우스",
    "신한벽지(KCC)": "신한벽지",
    "쌍곰(SSANGKOM)": "쌍곰",
    "아덱스(ARDEX)": "아덱스",
    "아메리칸 스탠다드": "아메리칸스탠다드",
    "아메리칸스탠다드(American Standard)": "아메리칸스탠다드",
    "아티잔(ARTISAN)": "아티잔",
    "에떼르노(주)": "에떼르노",
    "에떼르노(ETERNO)": "에떼르노",
    "엘리카(Elica)": "엘리카",
    "엘지전자": "LG전자",
    "영림도어": "영림",
    "영림목재": "영림",
    "영림몰딩": "영림",
    "영앤썬(주)": "영앤썬",
    "예림(주)": "예림",
    "예림LUX": "예림",
    "오스람코리아": "오스람",
    "위니아딤채": "위니아",
    "유송": "유송타일",
    "윤현": "윤현상재",
    "윤현상재(수입)": "윤현상재",
    "융(JUNG)": "융",
    "이건": "이건마루",
    "이누스바스": "이누스",
    "제일일렉트릭(주)": "제일일렉트릭",
    "제일전기": "제일일렉트릭",
    "직방(Soma)": "삼성SDS(직방)",
    "진흥전기(주)": "진흥전기",
    "카티파티(KATY PATY)": "카티파티",
    "케이씨씨": "KCC",
    "코스모스": "코스모스벽지",
    "코콤(KOCOM)": "코콤",
    "타일플랜": "티앤피세라믹",
    "티앤피": "티앤피세라믹",
    "파나소닉코리아": "파나소닉",
    "팔맥(Falmec)": "팔맥",
    "폰타나(FONTANA)": "폰타나",
    "프랑케코리아": "프랑케",
    "하나바스(HANABATH)": "하나바스",
    "하츠(주)": "하츠",
    "한솔": "한솔키친",
    "한솔홈데코": "한솔키친",
    "한솔홈데코(주)": "한솔홈데코",
    "현대L&C(보닥)": "현대L&C",
    "현대LNC": "현대L&C",
    "American Standard": "아메리칸스탠다드",
    "Aqara": "아카라",
    "ARDEX": "아덱스",
    "ARTISAN": "아티잔",
    "BrownStone": "브라운스톤",
    "COWAY": "코웨이",
    "D&MAISON": "디앤메종",
    "DOMUS": "도무스메탈",
    "DONGAGLASS": "동아글라스",
    "DOOYOUNG": "두영조명",
    "DOYOUNG LIGHTING": "두영조명",
    "EAGON": "이건마루",
    "ETERNO": "에떼르노",
    "Falmec": "팔맥",
    "FALMEC": "팔맥",
    "Fondovalle": "폰도발레",
    "FONTANA": "폰타나",
    "Franke": "프랑케",
    "Gateman": "게이트맨",
    "GATEMAN": "게이트맨",
    "HAATZ": "하츠",
    "HANABATH": "하나바스",
    "HANSSEM": "한샘",
    "JAEHYUN INTEX": "재현하늘창",
    "JUNG": "융",
    "KATY PATY": "카티파티",
    "KAWAJUN": "가와준",
    "KCC(주)": "KCC",
    "KCC신한벽지": "신한벽지",
    "KD Navien": "경동나비엔",
    "KOCOM": "코콤",
    "Laminam": "라미남",
    "LAUCHE": "라우체",
    "LEDVANCE": "레드밴스",
    "Legrand": "르그랑",
    "LG": "LG전자",
    "LG electronics": "LG전자",
    "LOTTE CHEMICAL": "롯데케미칼",
    "Louis Poulsen": "루이스폴센",
    "Lubain": "루바인",
    "LUVAIN": "루바인",
    "LX Z:IN": "LX하우시스",
    "LX지인": "LX하우시스",
    "LX하우시스 베니프": "LX하우시스",
    "LX하우시스(베니프)": "LX하우시스",
    "MAPEI": "마페이",
    "MIELE DOOR": "밀레도어",
    "NUOVO": "누오보",
    "OSRAM": "오스람",
    "Panasonic": "파나소닉",
    "Panaria": "파나리아",
    "RAUCHE": "라우체",
    "RENOLIT": "레놀릿",
    "Rinnai": "린나이",
    "ROYAL&CO": "로얄앤컴퍼니",
    "SAMSUNG": "삼성전자",
    "SIRIUS": "시리우스",
    "Solity": "솔리티",
    "SOLITY": "솔리티",
    "Soma by zigbang": "삼성SDS(직방)",
    "SSANGKOM": "쌍곰",
    "THE INUS": "이누스",
    "TNP": "티앤피세라믹",
    "VEKO": "베코",
    "VERMOND": "베르몬드",
    "VITZRO": "비츠온",
    "WINIA": "위니아",
    "ZIGBANG": "직방"
  };
  var OFFICIAL_LC = null;
  function mpOfficialLower(){
    if (OFFICIAL_LC) return OFFICIAL_LC;
    OFFICIAL_LC = {};
    var k;
    for (k in OFFICIAL) OFFICIAL_LC[k.toLowerCase()] = OFFICIAL[k];
    for (k in OFFICIAL_ALIAS) if (OFFICIAL[OFFICIAL_ALIAS[k]]) OFFICIAL_LC[k.toLowerCase()] = OFFICIAL[OFFICIAL_ALIAS[k]];
    return OFFICIAL_LC;
  }
  function mpOfficialOf(name){
    var raw = String(name || '').trim();
    if (!raw) return null;
    var cands = [raw, raw.replace(/\s*[（(\[].*$/, '').trim(), mpBrandKey(raw)];
    var i, c, hit;
    for (i = 0; i < cands.length; i++){
      c = cands[i];
      if (!c) continue;
      if (OFFICIAL[c]) return OFFICIAL[c];
      if (OFFICIAL_ALIAS[c] && OFFICIAL[OFFICIAL_ALIAS[c]]) return OFFICIAL[OFFICIAL_ALIAS[c]];
    }
    var lc = mpOfficialLower();
    for (i = 0; i < cands.length; i++){
      c = cands[i];
      if (!c) continue;
      hit = lc[c.toLowerCase()];
      if (hit) return hit;
    }
    var base = cands[1] || cands[0];
    for (var b in OFFICIAL){
      if (b === base) return OFFICIAL[b];
      if (base && (b.indexOf(base) === 0 || base.indexOf(b) === 0) && Math.abs(b.length - base.length) <= 4) return OFFICIAL[b];
    }
    return null;
  }

  var HUES = ['#5D4730', '#3E5B70', '#4E6B48', '#7A4E3A', '#4A4668', '#5F6B3C', '#70485B', '#3F5F5F'];
  function mpBrandMonogram(name){
    var s = mpBrandKey(name);
    var ch = s ? s.charAt(0).toUpperCase() : '?';
    var h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 997;
    var col = HUES[h % HUES.length];
    var two = '';
    var m = s.match(/^[A-Za-z]{2}/);
    if (m) two = m[0].toUpperCase(); else if (s.length > 1 && /[가-힣]/.test(s.charAt(0))) two = s.slice(0, 2);
    else two = ch;
    return '<svg viewBox="0 0 26 26" role="img" aria-label="' + String(name || '').replace(/"/g, '') + '" preserveAspectRatio="xMidYMid meet">'
      + '<rect x="1" y="1" width="24" height="24" rx="7" fill="' + col + '" opacity=".12"/>'
      + '<text x="13" y="17.6" text-anchor="middle" font-family="' + F + '" font-size="' + (two.length > 1 ? 9.4 : 11.4) + '"'
      + ' font-weight="800" fill="' + col + '" letter-spacing="-.4">' + two + '</text></svg>';
  }
  /* v40.35 — 공식 로고 이미지(public/data/brand-logos/)가 있으면 그것을 먼저 쓴다.
     없으면 아래에 그려 둔 인라인 SVG, 그것도 없으면 이니셜 심볼. */
  function mpOfficialLogo(name){
    var hit = mpOfficialOf(name);
    if (!hit) return null;
    return '<img class="bl-img' + (hit.light ? ' bl-light' : '') + '" src="' + hit.f + '" alt="" loading="lazy" decoding="async">';
  }
  function mpBrandLogo(name){
    var official = mpOfficialLogo(name);
    if (official) return official;
    var k = mpBrandKey(name);
    var base = String(name || '').replace(/\s*[（(].*$/, '').trim();
    return LOGOS[k] || LOGOS[base] || LOGOS[String(name || '')] || mpBrandMonogram(name);
  }

  /* v40.35 — 로고 파일을 못 불러오면 그 자리를 지운다(인라인 onerror 속성은 CSP 때문에 쓰지 않는다). */
  if (typeof document !== 'undefined' && document.addEventListener){
    document.addEventListener('error', function(e){
      var t = e && e.target;
      if (!t || t.tagName !== 'IMG') return;
      if (t.classList && t.classList.contains('bl-img')) t.remove();
    }, true);
  }

  window.MPB_LOGOS = LOGOS;
  /* v40.35 — 왼쪽 브랜드 줄(mpBrandLogoHTML)이 공식 로고 유무를 직접 물어볼 수 있게 내보낸다. */
  window.MPB_OFFICIAL = { get: mpOfficialOf };
  window.mpBrandLogo = mpBrandLogo;
  window.mpOfficialLogo = mpOfficialLogo;
})();
