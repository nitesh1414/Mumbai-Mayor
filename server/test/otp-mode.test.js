import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import net from 'node:net';

test('live demo OTP uses the office sender and never accepts the fixed mock code',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'mayor-live-otp-'));const port=await new Promise((resolve,reject)=>{const s=net.createServer();s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p))});s.on('error',reject)});
 const proc=spawn(process.execPath,['--import','./server/test/fixtures/mock-meta.mjs','server/index.js'],{env:{...process.env,PORT:String(port),DEMO_MODE:'true',DATABASE_URL:'',DATA_FILE:join(dir,'data.json'),UPLOAD_DIR:join(dir,'uploads'),WHATSAPP_OTP_MODE:'live',WHATSAPP_PHONE_NUMBER_ID:'123456',WHATSAPP_ACCESS_TOKEN:'test-token',WHATSAPP_TEMPLATE_NAME:'login_code',META_TEST_SENDER:'+91 98000 00000',META_TEST_OUTPUT:join(dir,'otp.json')},stdio:'pipe'});
 try{
  await new Promise((resolve,reject)=>{let log='';const timer=setTimeout(()=>reject(Error('server startup timeout: '+log)),8000);proc.stderr.on('data',x=>log+=x);proc.stdout.on('data',x=>{if(String(x).includes('API listening')){clearTimeout(timer);resolve()}});proc.on('exit',()=>{clearTimeout(timer);reject(Error('server exited: '+log))})});
  const base=`http://127.0.0.1:${port}/api`;const call=async(path,{method='GET',body,token}={})=>{const r=await fetch(base+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json()}};
  const admin=(await call('/auth/demo',{method:'POST',body:{role:'admin'}})).data.token;
  const status=await call('/auth/otp-status',{token:admin});assert.equal(status.data.mode,'live');assert.equal(status.data.senderConfigured,false);
  assert.equal((await call('/auth/verify',{method:'POST',body:{phone:'919876543210',code:'123456'}})).status,400);
  assert.equal((await call('/auth/otp',{method:'POST',body:{phone:'919876543210'}})).status,503);
  await call('/contact',{method:'PATCH',token:admin,body:{whatsappNumber:'919800000000'}});
  assert.equal((await call('/auth/otp',{method:'POST',body:{phone:'+91 98765-43210'}})).status,200);
  const sent=JSON.parse(readFileSync(join(dir,'otp.json'),'utf8'));assert.equal(sent.to,'919876543210');assert.match(sent.code,/^\d{6}$/);
  assert.equal((await call('/auth/verify',{method:'POST',body:{phone:sent.to,code:sent.code}})).status,200);
  assert.equal((await call('/auth/verify',{method:'POST',body:{phone:sent.to,code:sent.code}})).status,400);
  await call('/contact',{method:'PATCH',token:admin,body:{whatsappNumber:'919700000000'}});
  assert.equal((await call('/auth/otp',{method:'POST',body:{phone:'919876543211'}})).status,503);
 }finally{proc.kill();await new Promise(resolve=>{if(proc.exitCode!==null)return resolve();proc.once('exit',resolve)});rmSync(dir,{recursive:true,force:true})}
});

test('fixed mock OTP cannot be enabled outside demo mode',async()=>{
 const proc=spawn(process.execPath,['server/index.js'],{env:{...process.env,DEMO_MODE:'false',WHATSAPP_OTP_MODE:'mock',DATABASE_URL:'',JWT_SECRET:'a'.repeat(32)},stdio:'pipe'});
 let stderr='';proc.stderr.on('data',x=>stderr+=x);const code=await new Promise(resolve=>proc.once('exit',resolve));assert.notEqual(code,0);assert.match(stderr,/mock in demo mode only/);
});
