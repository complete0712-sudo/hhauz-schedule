// 오하우 — 사진 자리표시. 예전 index.html 인라인 스크립트를 파일로 옮겼다(CSP).
'use strict';
/* 사진 파일을 불러오지 못했을 때(저장소 정리·이전 등) 화면이 깨지지 않게 조용한 자리표시로 바꾼다. */
(function(){
  var MISSING = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360">' +
    '<rect width="100%" height="100%" fill="#ece9e4"/>' +
    '<text x="50%" y="47%" font-family="sans-serif" font-size="17" fill="#9a938a" text-anchor="middle">사진을 불러오는 중이에요</text>' +
    '<text x="50%" y="58%" font-family="sans-serif" font-size="12" fill="#b3aca2" text-anchor="middle">잠시 뒤 새로고침해 주세요</text>' +
    '</svg>');
  document.addEventListener('error', function(e){
    var t = e.target;
    if (!t || t.tagName !== 'IMG' || t.getAttribute('data-photo-missing') === '1') return;
    var src = t.getAttribute('src') || '';
    if (src.indexOf('/api/photo') !== 0) return;
    t.setAttribute('data-photo-missing', '1');
    t.setAttribute('src', MISSING);
  }, true);
})();
