import {test} from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import mysql from 'mysql2/promise';
import {flattenState,createMysqlStore} from '../mysql-store.js';
import {seed} from '../seed.js';

test('state mapping separates relational entities, history, photos, and push devices',()=>{
 const state=structuredClone(seed);state.complaints[0].images=[{id:'a'.repeat(32),kind:'submission',mime:'image/png',extension:'png'}];state.devices=[{userId:'citizen-1',token:'ExpoPushToken[abcdefghijklmnopqrstuv]',provider:'expo'}];
 const rows=flattenState(state);assert.equal(rows.mc_complaints.length,state.complaints.length);assert.equal(rows.mc_complaint_activity.length,state.complaints.reduce((sum,c)=>sum+c.history.length,0));assert.equal(rows.mc_complaint_media[0].complaint_id,state.complaints[0].id);assert.equal(rows.mc_devices[0].provider,'expo');assert.equal(rows.mc_devices[0].user_id,'citizen-1');assert.ok(!('state' in rows.mc_complaints[0]));
});

test('MySQL legacy migration, relational writes and rollback', {skip:!process.env.MYSQL_TEST_URL},async()=>{
 // MYSQL_TEST_URL must point to a disposable server with CREATE/DROP DATABASE permission.
 const base=new URL(process.env.MYSQL_TEST_URL),name='mayor_test_'+crypto.randomBytes(4).toString('hex');base.pathname='/';
 const admin=await mysql.createConnection(base.toString());let store;
 try{
  await admin.query(`CREATE DATABASE \`${name}\``);const dbURL=new URL(base);dbURL.pathname='/'+name;const db=await mysql.createConnection(dbURL.toString());
  try{await db.query('CREATE TABLE app_state (id TINYINT PRIMARY KEY, state LONGTEXT NOT NULL)');await db.execute('INSERT INTO app_state VALUES (1,?)',[JSON.stringify(seed)]);}finally{await db.end()}
  store=await createMysqlStore(dbURL.toString(),{...seed,complaints:[]});
  let tx=await store.begin();assert.equal(tx.state.complaints.length,seed.complaints.length);tx.state.complaints[0].status='Resolved';tx.state.complaints[0].history.push({status:'Resolved',date:new Date().toISOString(),remark:'Test'});tx.state.devices.push({userId:'citizen-1',provider:'expo',token:'ExpoPushToken[abcdefghijklmnopqrstuv]'});tx.state.gallery=[{id:'a'.repeat(32),title:'Mayor visit',mime:'image/png',extension:'png',published:true}];tx.state.contact={whatsappNumber:'919876543210'};await store.finish(tx,tx.state,true,true);
  await store.close();store=await createMysqlStore(dbURL.toString(),seed);tx=await store.begin();assert.equal(tx.state.complaints[0].status,'Resolved');assert.equal(tx.state.complaints[0].history.at(-1).remark,'Test');assert.equal(tx.state.devices[0].provider,'expo');assert.equal(tx.state.gallery[0].title,'Mayor visit');assert.equal(tx.state.contact.whatsappNumber,'919876543210');tx.state.complaints[0].status='Rejected';await store.finish(tx,tx.state,true,false);
  tx=await store.begin();assert.equal(tx.state.complaints[0].status,'Resolved');await store.finish(tx,tx.state,false,true);
  const check=await mysql.createConnection(dbURL.toString());try{const [c]=await check.query('SELECT status,citizen_id FROM mc_complaints WHERE id=?',[seed.complaints[0].id]);assert.equal(c[0].status,'Resolved');assert.equal(c[0].citizen_id,'citizen-1');const [activity]=await check.query('SELECT * FROM mc_complaint_activity WHERE complaint_id=?',[seed.complaints[0].id]);assert.equal(activity.length,seed.complaints[0].history.length+1)}finally{await check.end()}
 }finally{if(store)await store.close();await admin.query(`DROP DATABASE IF EXISTS \`${name}\``);await admin.end()}
});

test('HTTP mutations persist across two API instances and a restart', {skip:!process.env.MYSQL_TEST_URL},async()=>{
 const {spawn}=await import('node:child_process');const net=await import('node:net');const {mkdtempSync,rmSync}=await import('node:fs');const {tmpdir}=await import('node:os');const {join}=await import('node:path');
 const base=new URL(process.env.MYSQL_TEST_URL),name='mayor_http_'+crypto.randomBytes(4).toString('hex');base.pathname='/';const admin=await mysql.createConnection(base.toString());const dir=mkdtempSync(join(tmpdir(),'mayor-mysql-'));const procs=[];
 async function start(dbUrl){const port=await new Promise((resolve,reject)=>{let s=net.createServer();s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p))});s.on('error',reject)});const proc=spawn(process.execPath,['server/index.js'],{env:{...process.env,DATABASE_URL:dbUrl,DEMO_MODE:'true',PORT:String(port),UPLOAD_DIR:join(dir,'uploads')},stdio:'pipe'});procs.push(proc);let stderr='';proc.stderr.on('data',x=>stderr+=x);await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Startup timeout: '+stderr)),10000);proc.stdout.on('data',x=>{if(String(x).includes('API listening')){clearTimeout(timer);resolve()}});proc.on('exit',()=>{clearTimeout(timer);reject(Error('Server exited: '+stderr))})});return {proc,base:`http://127.0.0.1:${port}/api`}}
 async function request(base,path,token,method='GET',body){const r=await fetch(base+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},...(body?{body:JSON.stringify(body)}:{})});const data=await r.json();if(!r.ok)throw Error(`${r.status}: ${JSON.stringify(data)}`);return data}
 try{await admin.query(`CREATE DATABASE \`${name}\``);const dbUrl=new URL(base);dbUrl.pathname='/'+name;const a=await start(dbUrl.toString()),b=await start(dbUrl.toString());const ca=(await request(a.base,'/auth/demo',null,'POST',{role:'citizen'})).token;const cb=(await request(b.base,'/auth/demo',null,'POST',{role:'citizen'})).token;const adminToken=(await request(a.base,'/auth/demo',null,'POST',{role:'admin'})).token;
 const created=await Promise.all(Array.from({length:8},(_,i)=>request(i%2?a.base:b.base,'/complaints',i%2?ca:cb,'POST',{title:'Concurrent '+i,category:'Road & Potholes',description:'Broken pavement',ward:'Ward 12',location:'Market'})));assert.equal(new Set(created.map(c=>c.id)).size,8);
 const updated=await request(a.base,'/complaints/'+created[0].id,adminToken,'PATCH',{status:'Resolved',remarks:'Done',internalRemarks:'Private note'});assert.equal(updated.history.at(-1).internalRemark,'Private note');const citizen=await request(b.base,'/complaints/'+created[0].id,cb);assert.equal(citizen.status,'Resolved');assert.ok(!('internalRemark' in citizen.history.at(-1)));assert.ok(!('internalRemarks' in citizen));
 const list=await request(a.base,'/complaints',ca);assert.equal(list.filter(c=>c.title.startsWith('Concurrent ')).length,8);a.proc.kill();b.proc.kill();await Promise.all([new Promise(r=>a.proc.once('exit',r)),new Promise(r=>b.proc.once('exit',r))]);const restarted=await start(dbUrl.toString());const persisted=await request(restarted.base,'/complaints/'+created[0].id,ca);assert.equal(persisted.status,'Resolved');assert.equal(persisted.history.at(-1).remark,'Done');
 }finally{for(const p of procs)if(p.exitCode===null)p.kill();await admin.query(`DROP DATABASE IF EXISTS \`${name}\``);await admin.end();rmSync(dir,{recursive:true,force:true})}
});

test('invalid legacy state is rolled back without losing the original', {skip:!process.env.MYSQL_TEST_URL},async()=>{
 const base=new URL(process.env.MYSQL_TEST_URL),name='mayor_bad_'+crypto.randomBytes(4).toString('hex');base.pathname='/';const admin=await mysql.createConnection(base.toString());
 try{await admin.query(`CREATE DATABASE \`${name}\``);const url=new URL(base);url.pathname='/'+name;const db=await mysql.createConnection(url.toString());const bad=structuredClone(seed);bad.complaints[0].citizenId='missing-user';await db.query('CREATE TABLE app_state (id TINYINT PRIMARY KEY,state LONGTEXT NOT NULL)');await db.execute('INSERT INTO app_state VALUES (1,?)',[JSON.stringify(bad)]);await db.end();await assert.rejects(createMysqlStore(url.toString(),seed));const check=await mysql.createConnection(url.toString());try{const [legacy]=await check.query('SELECT state FROM app_state WHERE id=1');assert.equal(JSON.parse(legacy[0].state).complaints[0].citizenId,'missing-user');const [meta]=await check.query('SELECT initialized FROM mc_meta WHERE id=1');assert.equal(meta[0].initialized,0);const [users]=await check.query('SELECT * FROM mc_users');assert.equal(users.length,0)}finally{await check.end()}}
 finally{await admin.query(`DROP DATABASE IF EXISTS \`${name}\``);await admin.end()}
});

test('existing relational databases gain gallery tables without resetting complaints', {skip:!process.env.MYSQL_TEST_URL},async()=>{
 const base=new URL(process.env.MYSQL_TEST_URL),name='mayor_upgrade_'+crypto.randomBytes(4).toString('hex');base.pathname='/';const admin=await mysql.createConnection(base.toString());let store;
 try{await admin.query(`CREATE DATABASE \`${name}\``);const url=new URL(base);url.pathname='/'+name;store=await createMysqlStore(url.toString(),seed);await store.close();store=null;const db=await mysql.createConnection(url.toString());await db.query('DROP TABLE mc_gallery');await db.query('DROP TABLE mc_contact_settings');await db.end();store=await createMysqlStore(url.toString(),seed);let tx=await store.begin();assert.equal(tx.state.complaints.length,seed.complaints.length);assert.deepEqual(tx.state.gallery,[]);assert.equal(tx.state.contact,null);tx.state.contact={whatsappNumber:'919876543210'};await store.finish(tx,tx.state,true,true);await store.close();store=await createMysqlStore(url.toString(),seed);tx=await store.begin();assert.equal(tx.state.contact.whatsappNumber,'919876543210');await store.finish(tx,tx.state,false,true)}finally{if(store)await store.close();await admin.query(`DROP DATABASE IF EXISTS \`${name}\``);await admin.end()}
});
