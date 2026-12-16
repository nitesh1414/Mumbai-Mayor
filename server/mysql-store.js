import mysql from 'mysql2/promise';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';

// Route handlers still consume a shared state object. It is rehydrated from relational
// rows under a database lock; only changed rows are written within the same transaction.
const tables=['mc_wards','mc_departments','mc_categories','mc_users','mc_complaints','mc_complaint_activity','mc_complaint_media','mc_devices','mc_events','mc_announcements','mc_links','mc_profile','mc_gallery','mc_contact_settings','mc_branding'];
const keys={mc_wards:['name'],mc_departments:['name'],mc_categories:['name'],mc_users:['id'],mc_complaints:['id'],mc_complaint_activity:['complaint_id','position'],mc_complaint_media:['id'],mc_devices:['token_hash'],mc_events:['id'],mc_announcements:['id'],mc_links:['id'],mc_profile:['id'],mc_gallery:['id'],mc_contact_settings:['id'],mc_branding:['id']};
const keyOf=(table,row)=>JSON.stringify(keys[table].map(k=>row[k]));
const optional=v=>v||null;
export function flattenState(state){
 const t=Object.fromEntries(tables.map(k=>[k,[]]));
 const wards=new Set(),departments=new Set(state.departments||[]),categories=new Set();
 for(const u of state.users||[]){if(u.ward)wards.add(u.ward);if(u.department)departments.add(u.department)}
 for(const c of state.complaints||[]){if(c.ward)wards.add(c.ward);if(c.department&&c.department!=='Unassigned')departments.add(c.department);categories.add(c.category)}
 t.mc_wards=[...wards].map(name=>({name}));t.mc_departments=[...departments].map(name=>({name}));t.mc_categories=[...categories].map(name=>({name}));
 t.mc_users=(state.users||[]).map(u=>({id:u.id,name:u.name,phone:u.phone,role:u.role,ward:optional(u.ward),address:optional(u.address),email:optional(u.email),department:optional(u.department)}));
 t.mc_complaints=(state.complaints||[]).map((c,i)=>({id:c.id,sort_order:i,title:c.title,category:c.category,description:c.description,citizen_id:c.citizenId,ward:c.ward,location:c.location,department:c.department==='Unassigned'?null:optional(c.department),status:c.status,submitted_at:c.date,remarks:optional(c.remarks),internal_remarks:optional(c.internalRemarks),latitude:c.latitude??null,longitude:c.longitude??null}));
 for(const c of state.complaints||[]){(c.history||[]).forEach((h,i)=>t.mc_complaint_activity.push({complaint_id:c.id,position:i,status:h.status,occurred_at:h.date,remark:optional(h.remark),internal_remark:optional(h.internalRemark),actor:optional(h.actor),actor_id:optional(h.actorId),department:optional(h.department)}));(c.images||[]).forEach((image,i)=>t.mc_complaint_media.push({id:image.id,complaint_id:c.id,kind:image.kind,mime:image.mime,extension:image.extension,sort_order:i}))}
 t.mc_devices=(state.devices||[]).map(d=>({token_hash:crypto.createHash('sha256').update(d.token).digest('hex'),user_id:d.userId,token:d.token,provider:d.provider||'fcm'}));
 t.mc_events=(state.events||[]).map((e,i)=>({id:e.id,sort_order:i,title:e.title,description:optional(e.description),event_date:optional(e.date),event_time:optional(e.time),venue:optional(e.venue),is_public:e.public?1:0,published:e.published?1:0}));
 t.mc_announcements=(state.announcements||[]).map((a,i)=>({id:a.id,sort_order:i,title:a.title,description:optional(a.description),published_date:optional(a.date),published:a.published?1:0}));
 t.mc_links=(state.links||[]).map((l,i)=>({id:l.id,sort_order:i,title:l.title,description:optional(l.description),url:l.url,category:optional(l.category),enabled:l.enabled?1:0}));
 t.mc_profile=state.profile?[{id:1,name:state.profile.name||'',welcome:optional(state.profile.welcome),vision:optional(state.profile.vision)}]:[];
 t.mc_gallery=(state.gallery||[]).map((g,i)=>({id:g.id,title:g.title,mime:g.mime,extension:g.extension,published:g.published?1:0,sort_order:i}));
 t.mc_contact_settings=state.contact?[{id:1,whatsapp_number:state.contact.whatsappNumber||''}]:[];
 t.mc_branding=state.branding?[{id:1,app_name:state.branding.name||'Mayor Connect',logo_id:state.branding.logo?.id||null,logo_mime:state.branding.logo?.mime||null,logo_extension:state.branding.logo?.extension||null}]:[];
 return t;
}
async function rows(conn,sql){const [result]=await conn.query(sql);return result}
async function loadState(conn){
 const [users,departments,complaints,activity,media,devices,events,announcements,links,profiles,gallery,contact,branding]=await Promise.all([
  rows(conn,'SELECT * FROM mc_users'),rows(conn,'SELECT name FROM mc_departments ORDER BY name'),rows(conn,'SELECT c.*,u.name citizen,u.phone FROM mc_complaints c JOIN mc_users u ON u.id=c.citizen_id ORDER BY c.sort_order'),rows(conn,'SELECT * FROM mc_complaint_activity ORDER BY complaint_id,`position`'),rows(conn,'SELECT * FROM mc_complaint_media ORDER BY complaint_id,sort_order'),rows(conn,'SELECT * FROM mc_devices'),rows(conn,'SELECT * FROM mc_events ORDER BY sort_order'),rows(conn,'SELECT * FROM mc_announcements ORDER BY sort_order'),rows(conn,'SELECT * FROM mc_links ORDER BY sort_order'),rows(conn,'SELECT * FROM mc_profile WHERE id=1'),rows(conn,'SELECT * FROM mc_gallery ORDER BY sort_order'),rows(conn,'SELECT * FROM mc_contact_settings WHERE id=1'),rows(conn,'SELECT * FROM mc_branding WHERE id=1')]);
 return {users:users.map(u=>({id:u.id,name:u.name,phone:u.phone,role:u.role,ward:u.ward||'',...(u.address?{address:u.address}:{}),...(u.email?{email:u.email}:{}),...(u.department?{department:u.department}:{})})),departments:departments.map(d=>d.name),complaints:complaints.map(c=>({id:c.id,title:c.title,category:c.category,description:c.description,citizenId:c.citizen_id,citizen:c.citizen,phone:c.phone,ward:c.ward,location:c.location,department:c.department||'Unassigned',status:c.status,date:c.submitted_at,remarks:c.remarks||'',...(c.internal_remarks?{internalRemarks:c.internal_remarks}:{}),latitude:c.latitude,longitude:c.longitude,history:activity.filter(h=>h.complaint_id===c.id).map(h=>({status:h.status,date:h.occurred_at,remark:h.remark||'',...(h.internal_remark?{internalRemark:h.internal_remark}:{}),...(h.actor?{actor:h.actor}:{}),...(h.actor_id?{actorId:h.actor_id}:{}),...(h.department?{department:h.department}:{})})),images:media.filter(m=>m.complaint_id===c.id).map(m=>({id:m.id,kind:m.kind,mime:m.mime,extension:m.extension}))})),devices:devices.map(d=>({userId:d.user_id,token:d.token,provider:d.provider})),events:events.map(e=>({id:e.id,title:e.title,description:e.description||'',date:e.event_date||'',time:e.event_time||'',venue:e.venue||'',public:!!e.is_public,published:!!e.published})),announcements:announcements.map(a=>({id:a.id,title:a.title,description:a.description||'',date:a.published_date||'',published:!!a.published})),links:links.map(l=>({id:l.id,title:l.title,description:l.description||'',url:l.url,category:l.category||'',enabled:!!l.enabled})),profile:{name:profiles[0]?.name||'',welcome:profiles[0]?.welcome||'',vision:profiles[0]?.vision||''},gallery:gallery.map(g=>({id:g.id,title:g.title,mime:g.mime,extension:g.extension,published:!!g.published})),contact:contact[0]?{whatsappNumber:contact[0].whatsapp_number}:null,branding:branding[0]?{name:branding[0].app_name,logo:branding[0].logo_id?{id:branding[0].logo_id,mime:branding[0].logo_mime,extension:branding[0].logo_extension}:null}:null};
}
async function applyChanges(conn,before,after){
 const old=flattenState(before),next=flattenState(after);
 // Delete dependants before parents. Keep lookup values to avoid deleting referenced rows.
 for(const table of [...tables].reverse()){
  if(['mc_wards','mc_departments','mc_categories'].includes(table))continue;
  const remaining=new Set(next[table].map(row=>keyOf(table,row)));
  for(const row of old[table])if(!remaining.has(keyOf(table,row)))await conn.execute(`DELETE FROM ${table} WHERE ${keys[table].map(k=>`\`${k}\`=?`).join(' AND ')}`,keys[table].map(k=>row[k]));
 }
 for(const table of tables){
  const previous=new Map(old[table].map(row=>[keyOf(table,row),JSON.stringify(row)]));
  for(const row of next[table]){
   if(previous.get(keyOf(table,row))===JSON.stringify(row))continue;
   const cols=Object.keys(row);const updates=cols.filter(c=>!keys[table].includes(c));
   if(previous.has(keyOf(table,row))){if(updates.length)await conn.execute(`UPDATE ${table} SET ${updates.map(c=>`\`${c}\`=?`).join(',')} WHERE ${keys[table].map(k=>`\`${k}\`=?`).join(' AND ')}`,[...updates.map(c=>row[c]),...keys[table].map(c=>row[c])]);}
   else await conn.execute(`INSERT INTO ${table} (${cols.map(c=>`\`${c}\``).join(',')}) VALUES (${cols.map(()=>'?').join(',')})`,cols.map(c=>row[c]));
  }
 }
}
const empty=()=>({users:[],departments:[],complaints:[],devices:[],events:[],announcements:[],links:[],profile:null});
export async function createMysqlStore(url,initialState){
 const pool=mysql.createPool(url);
 for(const file of ['002_relational.sql','003_citizen_connect.sql','004_branding.sql']){const schema=await fs.readFile(new URL('../database/'+file,import.meta.url),'utf8');for(const statement of schema.split(';').map(s=>s.trim()).filter(Boolean))await pool.query(statement)}
 await pool.query('INSERT IGNORE INTO mc_meta (id,initialized) VALUES (1,FALSE)');
 const bootstrap=await pool.getConnection();
 try{await bootstrap.beginTransaction();const meta=await rows(bootstrap,'SELECT initialized FROM mc_meta WHERE id=1 FOR UPDATE');if(!meta[0].initialized){
   const existing=await rows(bootstrap,"SELECT TABLE_NAME FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='app_state'");
   let source=initialState;if(existing.length){const legacy=await rows(bootstrap,'SELECT state FROM app_state WHERE id=1 FOR UPDATE');if(legacy.length)source=typeof legacy[0].state==='string'?JSON.parse(legacy[0].state):legacy[0].state}
   await applyChanges(bootstrap,empty(),source);await bootstrap.query('UPDATE mc_meta SET initialized=TRUE WHERE id=1');
  }await bootstrap.commit()}catch(e){await bootstrap.rollback().catch(()=>{});await pool.end();throw e}finally{bootstrap.release()}
 return {
  async close(){await pool.end()},
  async begin(){const conn=await pool.getConnection();try{await conn.beginTransaction();await conn.query('SELECT id FROM mc_meta WHERE id=1 FOR UPDATE');const state=await loadState(conn);return {conn,state,before:structuredClone(state)}}catch(e){await conn.rollback().catch(()=>{});conn.release();throw e}},
  async finish(tx,state,dirty,ok){try{if(ok){if(dirty)await applyChanges(tx.conn,tx.before,state);await tx.conn.commit()}else await tx.conn.rollback()}catch(e){await tx.conn.rollback().catch(()=>{});throw e}finally{tx.conn.release()}}
 };
}
