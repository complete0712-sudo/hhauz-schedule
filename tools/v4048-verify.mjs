import https from 'node:https';
const req=(method,path,body,tok)=>new Promise((res,rej)=>{const d=body?JSON.stringify(body):null;const h={'content-type':'application/json'};if(d)h['content-length']=Buffer.byteLength(d);if(tok)h.authorization='Bearer '+tok;const r=https.request({host:'hhauz-schedule.vercel.app',path,method,headers:h},u=>{const c=[];u.on('data',x=>c.push(x));u.on('end',()=>res(JSON.parse(Buffer.concat(c).toString())));});r.on('error',rej);if(d)r.write(d);r.end();});
const login=await req('POST','/api/schedule',{action:'login',pin:'701512'});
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
