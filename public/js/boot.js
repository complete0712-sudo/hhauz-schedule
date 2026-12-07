// 오하우 — 첫 화면 준비. 예전 index.html 안의 인라인 스크립트를 파일로 옮겼다
// (CSP 에서 'unsafe-inline' 없이 스크립트를 허용하기 위해). index.html 의 같은 자리에서 동기 실행된다.
'use strict';

/* 시공자 링크로 열면 관리자 스플래시를 숨긴다. */
(function(){try{var p=location.pathname||'';var q=new URLSearchParams(location.search);if(p.indexOf('/partner')===0||q.has('site')||q.has('s')){var el=document.getElementById('hhauzSplash');if(el)el.hidden=true;}}catch(e){}})();

/* data-no-submit 폼은 브라우저 기본 제출(새로고침)을 막는다 — 예전 인라인 submit 속성(return false) 대신.
   capture 단계에서 기본 동작만 막고, 각 화면의 submit 처리기는 그대로 실행된다. */
document.addEventListener('submit', function(e){
  var f = e.target;
  if (f && f.hasAttribute && f.hasAttribute('data-no-submit')) e.preventDefault();
}, true);
