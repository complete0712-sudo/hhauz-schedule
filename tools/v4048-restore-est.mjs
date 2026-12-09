import https from 'node:https';
import fs from 'node:fs/promises';
/* v40.49 — 관리자 비밀번호는 코드에 적지 않는다(공개 저장소). 실행할 때 HHAUZ_PIN 환경변수로 넣는다. */
const HH_PIN = process.env.HHAUZ_PIN || '';
if (!HH_PIN) { console.error('HHAUZ_PIN 환경변수가 필요합니다'); process.exit(1); }
/* 실제 사이트(운영 데이터)를 건드리는 스크립트 — HHAUZ_LIVE=1 일 때만 돈다. */
if (process.env.HHAUZ_LIVE !== '1') { console.error('실제 사이트용입니다. HHAUZ_LIVE=1 을 함께 주어야 실행됩니다.'); process.exit(1); }
const req=(method,path,body,tok)=>new Promise((res,rej)=>{const d=body?JSON.stringify(body):null;const h={'content-type':'application/json'};if(d)h['content-length']=Buffer.byteLength(d);if(tok)h.authorization='Bearer '+tok;const r=https.request({host:'hhauz-schedule.vercel.app',path,method,headers:h},u=>{const c=[];u.on('data',x=>c.push(x));u.on('end',()=>res(JSON.parse(Buffer.concat(c).toString())));});r.on('error',rej);if(d)r.write(d);r.end();});
const login=await req('POST','/api/schedule',{action:'login',pin:HH_PIN});
const tok=login.token;
const doc=await req('GET','/api/schedule?rev=0',null,tok);
const est=doc.estimates[0];
const db=JSON.parse(await fs.readFile('/workspace/repo-hhauz/public/data/estimate-db.json','utf8'));
const byId={}; db.items.forEach(i=>byId[i.id]=i);
const want=[{id:'e001',qty:28},{id:'e002',qty:34}];
est.items=want.map(w=>{const it=byId[w.id];return {id:it.id,trade:it.trade,mid:it.mid||'',name:it.name,spec:it.spec||'',brand:it.brand||'',unit:it.unit,qty:w.qty,sale:it.sale,cost:it.cost,mat:it.mat,labor:it.labor,out:it.out,trans:it.trans,exp:it.exp,note:''};});
est.updatedAt=new Date().toISOString();
const out=await req('POST','/api/schedule',{action:'save-estimate',estimate:est,token:tok},tok);
console.log('saved ok:', out.ok, 'items:', (out.estimates&&out.estimates[0].items||[]).map(i=>i.id+':'+i.qty).join(','));
