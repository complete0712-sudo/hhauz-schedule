import https from 'node:https';
const req=(method,path,body,tok)=>new Promise((res,rej)=>{const d=body?JSON.stringify(body):null;const h={'content-type':'application/json'};if(d)h['content-length']=Buffer.byteLength(d);if(tok)h.authorization='Bearer '+tok;const r=https.request({host:'hhauz-schedule.vercel.app',path,method,headers:h},u=>{const c=[];u.on('data',x=>c.push(x));u.on('end',()=>res(JSON.parse(Buffer.concat(c).toString())));});r.on('error',rej);if(d)r.write(d);r.end();});
const login=await req('POST','/api/schedule',{action:'login',pin:'701512'});
const doc=await req('GET','/api/schedule?rev=0',null,login.token);
const est=doc.estimates[0];
console.log('rev', doc.rev, '| homeLayout', JSON.stringify(doc.homeLayout));
console.log('est items:', est.items.map(i=>i.name+' '+i.qty+i.unit+' x'+i.sale).join(' / '));
console.log('sites', doc.sites.length);
