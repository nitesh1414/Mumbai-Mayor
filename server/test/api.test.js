import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'mayor-test-'));
const port=49129;
const proc=spawn(process.execPath,['server/index.js'],{env:{...process.env,PORT:String(port),DATABASE_URL:'',DATA_FILE:join(dir,'data.json'),UPLOAD_DIR:join(dir,'uploads'),DEMO_MODE:'true',WHATSAPP_OTP_MODE:'mock',GOOGLE_APPLICATION_CREDENTIALS:'',GOOGLE_PLACES_API_KEY:''},stdio:'pipe'});
after(()=>{proc.kill();rmSync(dir,{recursive:true,force:true})});
const base=`http://127.0.0.1:${port}/api`;
async function call(path,{token,body,method='GET'}={}){const r=await fetch(base+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:r.status===204?null:await r.json()}}
await new Promise((resolve,reject)=>{proc.stdout.on('data',d=>{if(String(d).includes('listening'))resolve()});proc.on('exit',()=>reject(Error('API exited')));setTimeout(()=>reject(Error('API startup timeout')),5000).unref()});
test('citizen records are scoped and status history is updated',async()=>{let admin=(await call('/auth/demo',{method:'POST',body:{role:'admin'}})).data.token;let citizen=(await call('/auth/demo',{method:'POST',body:{role:'citizen'}})).data.token;let other=(await call('/auth/verify',{method:'POST',body:{phone:'9876543299',code:'123456'}})).data.token;let created=await call('/complaints',{token:citizen,method:'POST',body:{title:'Broken road',category:'Road & Potholes',description:'Please repair',ward:'Ward 12',location:'Main road'}});assert.equal(created.status,201);assert.equal((await call('/complaints/'+created.data.id,{token:other})).status,404);assert.equal((await call('/complaints/'+created.data.id,{token:citizen,method:'PATCH',body:{status:'Resolved'}})).status,403);let update=await call('/complaints/'+created.data.id,{token:admin,method:'PATCH',body:{status:'Work in Progress',remarks:'On the way',internalRemarks:'Private'}});assert.equal(update.data.history.length,2);let view=await call('/complaints/'+created.data.id,{token:citizen});assert.equal(view.data.status,'Work in Progress');assert.equal(view.data.internalRemarks,undefined);assert.equal(view.data.history.at(-1).internalRemark,undefined)});
test('private events are not exposed publicly',async()=>{let admin=(await call('/auth/demo',{method:'POST',body:{role:'admin'}})).data.token;await call('/events',{token:admin,method:'POST',body:{title:'Private appointment',date:'2026-12-25',public:false,published:true}});let events=await call('/events');assert.ok(!events.data.some(x=>x.title==='Private appointment'));let office=await call('/events',{token:admin});assert.ok(office.data.some(x=>x.title==='Private appointment'))});

test('image uploads are validated and scoped to the owner',async()=>{
 const citizen=(await call('/auth/demo',{method:'POST',body:{role:'citizen'}})).data.token;
 const other=(await call('/auth/verify',{method:'POST',body:{phone:'9876543298',code:'123456'}})).data.token;
 const admin=(await call('/auth/demo',{method:'POST',body:{role:'admin'}})).data.token;
 const c=(await call('/complaints',{token:citizen,method:'POST',body:{title:'Photo complaint',category:'Road & Potholes',description:'Issue',ward:'Ward 12',location:'Street'}})).data;
 let form=new FormData();form.append('images',new Blob(['not an image'],{type:'image/png'}),'fake.png');
 let response=await fetch(`${base}/complaints/${c.id}/images`,{method:'POST',headers:{Authorization:`Bearer ${citizen}`},body:form});assert.equal(response.status,400);
 form=new FormData();form.append('images',new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')],{type:'image/png'}),'photo.png');
 response=await fetch(`${base}/complaints/${c.id}/images`,{method:'POST',headers:{Authorization:`Bearer ${citizen}`},body:form});assert.equal(response.status,201);let image=(await response.json()).images[0];
 response=await fetch(`${base}/complaints/${c.id}/images/${image.id}`,{headers:{Authorization:`Bearer ${other}`}});assert.equal(response.status,404);
 response=await fetch(`${base}/complaints/${c.id}/images/${image.id}`,{headers:{Authorization:`Bearer ${admin}`}});assert.equal(response.status,200);assert.equal(response.headers.get('content-type'),'image/png');
});
test('device registration requires authentication',async()=>{assert.equal((await call('/devices',{method:'POST',body:{token:'a'.repeat(80)}})).status,401);const t=(await call('/auth/demo',{method:'POST',body:{role:'citizen'}})).data.token;assert.equal((await call('/devices',{token:t,method:'POST',body:{token:'a'.repeat(80)}})).status,201);assert.equal((await call('/devices',{token:t,method:'DELETE',body:{token:'a'.repeat(80)}})).status,204)});

test('Expo tokens are validated and can be unregistered',async()=>{const t=(await call('/auth/demo',{method:'POST',body:{role:'citizen'}})).data.token;assert.equal((await call('/devices',{token:t,method:'POST',body:{token:'not-a-valid-expo-token-123',provider:'expo'}})).status,400);let token='ExpoPushToken[abcdefghijklmnopqrstuv]';assert.equal((await call('/devices',{token:t,method:'POST',body:{token,provider:'expo'}})).status,201);assert.equal((await call('/devices',{token:t,method:'DELETE',body:{token}})).status,204)});

test('gallery publishing, ordering, and private drafts are office controlled',async()=>{
 const office=(await call('/auth/demo',{method:'POST',body:{role:'admin'}})).data.token;
 const citizen=(await call('/auth/demo',{method:'POST',body:{role:'citizen'}})).data.token;
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
 const add=async(title,published,token)=>{const form=new FormData();form.append('title',title);form.append('published',String(published));form.append('images',new Blob([png],{type:'image/png'}),'photo.png');return fetch(base+'/gallery',{method:'POST',headers:{Authorization:`Bearer ${token}`},body:form})};
 assert.equal((await add('Not permitted',true,citizen)).status,403);
 let r=await add('Draft photograph',false,office);assert.equal(r.status,201);const draft=await r.json();
 assert.ok(!(await call('/gallery')).data.some(x=>x.id===draft.id));assert.ok((await call('/gallery',{token:office})).data.some(x=>x.id===draft.id));
 assert.equal((await fetch(`${base}/gallery/${draft.id}/image`)).status,404);
 assert.equal((await fetch(`${base}/gallery/${draft.id}/image`,{headers:{Authorization:`Bearer ${office}`}})).status,200);
 r=await add('Public photograph',true,office);const publicItem=await r.json();assert.equal(r.status,201);
 assert.equal((await call('/gallery/'+draft.id,{token:office,method:'PATCH',body:{published:true,move:'down',title:'Updated caption'}})).status,200);
 assert.deepEqual((await call('/gallery')).data.map(x=>x.id),[publicItem.id,draft.id]);
 assert.equal((await fetch(`${base}/gallery/${draft.id}/image`)).status,200);
 assert.equal((await call('/gallery/'+draft.id,{token:citizen,method:'DELETE'})).status,403);
 assert.equal((await call('/gallery/'+draft.id,{token:office,method:'DELETE'})).status,204);
 assert.equal((await fetch(`${base}/gallery/${draft.id}/image`)).status,404);
});
test('office controls WhatsApp contact and location lookup validates inputs',async()=>{
 const office=(await call('/auth/demo',{method:'POST',body:{role:'admin'}})).data.token;const citizen=(await call('/auth/demo',{method:'POST',body:{role:'citizen'}})).data.token;
 assert.equal((await call('/contact',{token:citizen,method:'PATCH',body:{whatsappNumber:'919876543210'}})).status,403);
 assert.equal((await call('/contact',{token:office,method:'PATCH',body:{whatsappNumber:'not a number'}})).status,400);
 assert.equal((await call('/contact',{token:office,method:'PATCH',body:{whatsappNumber:'+919876543210'}})).data.whatsappNumber,'919876543210');
 assert.equal((await call('/contact')).data.whatsappNumber,'919876543210');
 assert.equal((await call('/nearby-places',{method:'POST',body:{latitude:19,longitude:72,type:'hospital'}})).status,401);
 assert.equal((await call('/nearby-places',{token:citizen,method:'POST',body:{latitude:999,longitude:72,type:'hospital'}})).status,400);
 assert.equal((await call('/nearby-places',{token:citizen,method:'POST',body:{latitude:19,longitude:72,type:'hospital'}})).status,503);
});

test('office can update public app branding and replace or remove its logo',async()=>{
 const office=(await call('/auth/demo',{method:'POST',body:{role:'admin'}})).data.token;
 const citizen=(await call('/auth/demo',{method:'POST',body:{role:'citizen'}})).data.token;
 let result=await call('/branding');assert.deepEqual(result.data,{name:'Mayor Connect',logoId:null});
 assert.equal((await call('/branding',{token:citizen,method:'PATCH',body:{name:'Citizen override'}})).status,403);
 assert.equal((await call('/branding',{token:office,method:'PATCH',body:{name:' '.repeat(10)}})).status,400);
 assert.equal((await call('/branding',{token:office,method:'PATCH',body:{name:'A'.repeat(51)}})).status,400);
 result=await call('/branding',{token:office,method:'PATCH',body:{name:'Mumbai Connect'}});assert.equal(result.data.name,'Mumbai Connect');
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
 const upload=async(token,data=png)=>{let form=new FormData();form.append('images',new Blob([data],{type:'image/png'}),'logo.png');return fetch(base+'/branding/logo',{method:'POST',headers:{Authorization:`Bearer ${token}`},body:form})};
 assert.equal((await upload(citizen)).status,403);assert.equal((await upload(office,Buffer.from('not png'))).status,400);
 let r=await upload(office);assert.equal(r.status,201);const first=await r.json();assert.equal(first.name,'Mumbai Connect');assert.match(first.logoId,/^[a-f0-9]{32}$/);
 r=await fetch(`${base}/branding/logo/${first.logoId}`);assert.equal(r.status,200);assert.equal(r.headers.get('content-type'),'image/png');assert.equal(r.headers.get('cache-control'),'no-store');
 r=await upload(office);const second=await r.json();assert.notEqual(first.logoId,second.logoId);assert.equal((await fetch(`${base}/branding/logo/${first.logoId}`)).status,404);
 assert.equal((await call('/branding/logo',{token:citizen,method:'DELETE'})).status,403);
 result=await call('/branding/logo',{token:office,method:'DELETE'});assert.equal(result.data.logoId,null);assert.equal(result.data.name,'Mumbai Connect');assert.equal((await fetch(`${base}/branding/logo/${second.logoId}`)).status,404);
});

test('gallery photographs can be uploaded without captions',async()=>{
 const office=(await call('/auth/demo',{method:'POST',body:{role:'admin'}})).data.token;let form=new FormData();form.append('published','true');form.append('images',new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')],{type:'image/png'}),'photo.png');
 const response=await fetch(base+'/gallery',{method:'POST',headers:{Authorization:`Bearer ${office}`},body:form});assert.equal(response.status,201);const image=await response.json();assert.equal(image.published,true);assert.equal((await fetch(`${base}/gallery/${image.id}/image`)).status,200);
});
