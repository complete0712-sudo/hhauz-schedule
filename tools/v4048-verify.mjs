import https from 'node:https';
/* v40.49 — 관리자 비밀번호는 코드에 적지 않는다(공개 저장소). 실행할 때 HHAUZ_PIN 환경변수로 넣는다. */
const HH_PIN = process.env.HHAUZ_PIN || '';
if (!HH_PIN) { console.error('HHAUZ_PIN 환경변수가 필요합니다'); process.exit(1); }
/* 실제 사이트(운영 데이터)를 건드리는 스크립트 — HHAUZ_LIVE=1 일 때만 돈다. */
if (process.env.HHAUZ_LIVE !== '1') { console.error('실제 사이트용입니다. HHAUZ_LIVE=1 을 함께 주어야 실행됩니다.'); process.exit(1); }
const req=(method,path,body,tok)=>new Promise((res,rej)=>{const d=body?JSON.stringify(body):null;const h={'content-type':'application/json'};if(d)h['content-length']=Buffer.byteLength(d);if(tok)h.authorization='Bearer '+tok;const r=https.request({host:'hhauz-schedule.vercel.app',path,method,headers:h},u=>{const c=[];u.on('data',x=>c.push(x));u.on('end',()=>res(JSON.parse(Buffer.concat(c).toString())));});r.on('error',rej);if(d)r.write(d);r.end();});
const login=await req('POST','/api/schedule',{action:'login',pin:HH_PIN});
const tok=login.token;
const doc=await req('GET','/api/schedule?rev=0',null,tok);
console.log('homeLayout:', JSON.stringify(doc.homeLayout));
const est=(doc.estimates||[])[0];
console.log('est:', est.items.map(i=>i.id+':'+i.qty).join(','), '| supply check');
// 저장 왕복 확인: 아이콘 하나 바꿔 저장 → 다시 읽기 → 기본값으로 되돌리기
const test={v:1,cats:[{id:'site',title:'공정 · 현장',icon:'schedule',hidden:false,tiles:['공정표','현장일정','현장별정보','AS접수']}]};
const s1=await req('POST','/api/schedule',{action:'save-home-layout',homeLayout:test,token:tok},tok);
console.log('save ok:', s1.ok, 'echo:', JSON.stringify(s1.homeLayout&&s1.homeLayout.cats[0]));
const doc2=await req('GET','/api/schedule?rev=0',null,tok);
console.log('read back:', JSON.stringify(doc2.homeLayout&&doc2.homeLayout.cats[0]));
const s2=await req('POST','/api/schedule',{action:'save-home-layout',homeLayout:null,token:tok},tok);
const doc3=await req('GET','/api/schedule?rev=0',null,tok);
console.log('reset:', s2.ok, 'after:', JSON.stringify(doc3.homeLayout));
