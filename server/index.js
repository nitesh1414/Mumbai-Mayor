import './config.js';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { seed, categories, statuses } from './seed.js';
import { requestOtp, verifyOtp, sendPush } from './integrations.js';
import { upload, storeImages, imagePath } from './media.js';
import { createMysqlStore } from './mysql-store.js';
import { nearbyPlaces } from './places.js';

const app=express();
const PORT=process.env.PORT||4000;
const DEMO=process.env.DEMO_MODE !== 'false';
const OTP_MODE=process.env.WHATSAPP_OTP_MODE || 'live';
if(!['live','mock'].includes(OTP_MODE) || (!DEMO && OTP_MODE==='mock')) throw new Error('WHATSAPP_OTP_MODE must be live, or mock in demo mode only');
const SECRET=process.env.JWT_SECRET || (DEMO ? 'local-demo-secret-do-not-deploy' : '');
if(!DEMO && SECRET.length<32) throw new Error('JWT_SECRET must be at least 32 characters outside demo mode');
if(!DEMO && !process.env.DATABASE_URL) throw new Error('DATABASE_URL is required outside demo mode');
const dataPath=process.env.DATA_FILE || fileURLToPath(new URL('./data.json',import.meta.url));
const initial=DEMO?structuredClone(seed):{users:[],complaints:[],departments:[],events:[],announcements:[],links:[],profile:{name:'Office of the Mayor',welcome:'',vision:''}};
let db=fs.existsSync(dataPath)&&!process.env.DATABASE_URL?JSON.parse(fs.readFileSync(dataPath,'utf8')):initial;
const mysqlStore=process.env.DATABASE_URL?await createMysqlStore(process.env.DATABASE_URL,initial):null;
let dirty=false;
const save=()=>{if(mysqlStore)dirty=true;else fs.writeFileSync(dataPath,JSON.stringify(db,null,2))};
const id=(prefix)=>`${prefix}-${crypto.randomBytes(5).toString('hex')}`;
const clean=(s,n=500)=>String(s||'').trim().slice(0,n);
const normalizePhone=value=>{const raw=typeof value==='string'?value.trim():'';return /^\+?[0-9 ()-]+$/.test(raw)?raw.replace(/\D/g,''):''};
const tokenFor=u=>jwt.sign({sub:u.id,role:u.role},SECRET,{expiresIn:'8h'});
const citizenView=c=>{const {internalRemarks,...rest}=c;return {...rest,history:(c.history||[]).map(({internalRemark,...h})=>h)}};
app.use(helmet({crossOriginResourcePolicy:false}));app.use(cors());app.use(express.json({limit:'1mb'}));
app.use('/api/auth',rateLimit({windowMs:15*60*1000,limit:60,standardHeaders:true,legacyHeaders:false}));
// Serialize requests within a process because legacy route handlers operate on one in-memory
// state object. MySQL's row lock serializes writes across processes; commit precedes response.
if(mysqlStore){
 let tail=Promise.resolve();
 app.use('/api',async(req,res,next)=>{
  let release;const previous=tail;tail=new Promise(resolve=>{release=resolve});await previous;
  let tx;try{tx=await mysqlStore.begin();db=tx.state;dirty=false}catch(e){release();console.error('MySQL unavailable:',e.message);return res.status(503).json({error:'Database unavailable.'})}
  const end=res.end.bind(res);let finishing=false;
  res.end=function(chunk,encoding,callback){if(finishing)return res;finishing=true;mysqlStore.finish(tx,db,dirty,res.statusCode<500).then(()=>{release();end(chunk,encoding,callback)}).catch(e=>{release();console.error('MySQL commit failed:',e.message);if(!res.headersSent){res.statusCode=503;res.removeHeader('Content-Length');res.setHeader('Content-Type','application/json');end(JSON.stringify({error:'Database transaction failed.'}))}else end()});return res};
  next();
 });
}

const auth=(req,res,next)=>{try{const token=req.headers.authorization?.replace(/^Bearer /,'');const payload=jwt.verify(token,SECRET);req.user=db.users.find(u=>u.id===payload.sub && u.role===payload.role);if(!req.user)throw Error();next()}catch{return res.status(401).json({error:'Please sign in to continue.'})}};
const roles=(...allowed)=>(req,res,next)=>allowed.includes(req.user.role)?next():res.status(403).json({error:'You do not have permission to perform this action.'});
const office=['super_admin','mayor_office'];
const staff=[...office,'department_admin','department_staff'];
const scoped=(c,u)=>office.includes(u.role)||(u.role==='citizen'?c.citizenId===u.id:c.department===u.department);
app.get('/api/health',(req,res)=>res.json({ok:true,mode:'prototype',storage:mysqlStore?'mysql':'json'}));
app.post('/api/auth/demo',(req,res)=>{if(!DEMO)return res.status(404).end();const u=db.users.find(x=>x.id===(req.body.role==='citizen'?'citizen-1':'admin-1'));res.json({token:tokenFor(u),user:u})});
app.post('/api/auth/otp',async(req,res)=>{try{const message=await requestOtp(normalizePhone(req.body.phone),{mock:OTP_MODE==='mock',senderNumber:db.contact?.whatsappNumber||''});res.json({message})}catch(e){res.status(e.status||500).json({error:e.message})}});
app.post('/api/auth/verify',(req,res)=>{let phone=normalizePhone(req.body.phone);if(!verifyOtp(phone,String(req.body.code||''),{mock:OTP_MODE==='mock'}))return res.status(400).json({error:'Invalid or expired code.'});let u=db.users.find(x=>x.phone===phone&&x.role==='citizen');if(!u){u={id:id('citizen'),phone,role:'citizen',name:'New citizen',ward:'',address:''};db.users.push(u);save()}res.json({token:tokenFor(u),user:u})});
app.get('/api/auth/otp-status',auth,roles(...office),(req,res)=>res.json({mode:OTP_MODE,senderConfigured:!!db.contact?.whatsappNumber,providerConfigured:!!(process.env.WHATSAPP_PHONE_NUMBER_ID&&process.env.WHATSAPP_ACCESS_TOKEN&&process.env.WHATSAPP_TEMPLATE_NAME)}));
app.get('/api/me',auth,(req,res)=>res.json(req.user));
app.patch('/api/me',auth,(req,res)=>{for(const key of ['name','email','ward','address'])if(key in req.body)req.user[key]=clean(req.body[key],200);save();res.json(req.user)});
app.get('/api/meta',(req,res)=>res.json({categories,statuses,departments:db.departments}));
app.get('/api/dashboard',auth,roles(...staff),(req,res)=>{let c=db.complaints.filter(x=>scoped(x,req.user));res.json({citizens:db.users.filter(x=>x.role==='citizen').length,total:c.length,new:c.filter(x=>x.status==='Submitted').length,pending:c.filter(x=>['Submitted','Under Review','Assigned to Department'].includes(x.status)).length,inProgress:c.filter(x=>x.status==='Work in Progress').length,resolved:c.filter(x=>['Resolved','Closed'].includes(x.status)).length,byCategory:categories.map(name=>({name,value:c.filter(x=>x.category===name).length})),byWard:[...new Set(c.map(x=>x.ward))].map(name=>({name,value:c.filter(x=>x.ward===name).length}))})});
app.get('/api/complaints',auth,(req,res)=>{let list=db.complaints.filter(c=>scoped(c,req.user));let q=clean(req.query.q).toLowerCase();if(q)list=list.filter(c=>[c.id,c.title,c.citizen,c.phone,c.ward,c.category,c.location].some(v=>String(v||'').toLowerCase().includes(q)));for(const key of ['status','ward','category','department'])if(req.query[key]&&req.query[key]!=='All')list=list.filter(c=>c[key]===req.query[key]);res.json(list.map(c=>req.user.role==='citizen'?citizenView(c):c))});
app.post('/api/complaints',auth,roles('citizen'),(req,res)=>{let {title,category,description,ward,location,latitude,longitude}=req.body;if(!clean(title)||!categories.includes(category)||!clean(description)||!clean(ward)||!clean(location))return res.status(400).json({error:'Please complete all required fields.'});let now=new Date().toISOString();let c={id:`MC-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,title:clean(title,150),category,description:clean(description,3000),ward:clean(ward,100),location:clean(location,200),latitude:latitude!=null&&Number.isFinite(Number(latitude))?Number(latitude):null,longitude:longitude!=null&&Number.isFinite(Number(longitude))?Number(longitude):null,citizenId:req.user.id,citizen:req.user.name,phone:req.user.phone,department:'Unassigned',status:'Submitted',date:now,remarks:'',history:[{status:'Submitted',date:now,remark:'Complaint received'}]};db.complaints.unshift(c);save();const tokens=(db.devices||[]).filter(d=>d.userId===c.citizenId).map(d=>({token:d.token,provider:d.provider||'fcm'}));res.once('finish',()=>{if(res.statusCode===201)sendPush(tokens,'Complaint received',`Your complaint ${c.id} was submitted.`,{complaintId:c.id})});res.status(201).json(c)});
app.get('/api/complaints/:id',auth,(req,res)=>{let c=db.complaints.find(x=>x.id===req.params.id);if(!c||!scoped(c,req.user))return res.status(404).json({error:'Complaint not found.'});res.json(req.user.role==='citizen'?citizenView(c):c)});
app.patch('/api/complaints/:id',auth,roles(...staff),(req,res)=>{let c=db.complaints.find(x=>x.id===req.params.id);if(!c||!scoped(c,req.user))return res.status(404).json({error:'Complaint not found.'});if(req.body.status&&!statuses.includes(req.body.status))return res.status(400).json({error:'Invalid status.'});if(req.body.department&&!office.includes(req.user.role))return res.status(403).json({error:'Only the office can reassign complaints.'});if(req.body.department&&!db.departments.includes(req.body.department))return res.status(400).json({error:'Invalid department.'});const oldStatus=c.status;if(req.body.department)c.department=req.body.department;if(req.body.status)c.status=req.body.status;if('remarks'in req.body)c.remarks=clean(req.body.remarks,1000);if('internalRemarks'in req.body)c.internalRemarks=clean(req.body.internalRemarks,1000);c.history.push({status:c.status,date:new Date().toISOString(),remark:clean(req.body.remarks,1000),internalRemark:clean(req.body.internalRemarks,1000),actor:req.user.name,actorId:req.user.id,department:c.department});save();if(c.status!==oldStatus){const tokens=(db.devices||[]).filter(d=>d.userId===c.citizenId).map(d=>({token:d.token,provider:d.provider||'fcm'}));const message=`${c.id}: ${c.status}`;res.once('finish',()=>{if(res.statusCode===200)sendPush(tokens,'Complaint status updated',message,{complaintId:c.id})})}res.json(c)});
// Native device registration is authenticated; a token may belong to only one account.
app.post('/api/devices',auth,(req,res)=>{let token=clean(req.body.token,4096);const provider=req.body.provider||'fcm';if(!['fcm','expo'].includes(provider)||token.length<20||(provider==='expo'&&!/^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$/.test(token)))return res.status(400).json({error:'Invalid device token or provider.'});db.devices=(db.devices||[]).filter(d=>d.token!==token);db.devices.push({userId:req.user.id,token,provider});save();res.status(201).json({ok:true})});
app.delete('/api/devices',auth,(req,res)=>{db.devices=(db.devices||[]).filter(d=>!(d.userId===req.user.id&&d.token===req.body.token));save();res.status(204).end()});
// Images are never mounted as public static assets; access is scoped to the complaint.
app.post('/api/complaints/:id/images',auth,(req,res,next)=>{const c=db.complaints.find(x=>x.id===req.params.id);if(!c||!scoped(c,req.user))return res.status(404).json({error:'Complaint not found.'});let kind=req.query.kind==='resolution'?'resolution':'submission';if((kind==='submission'&&req.user.role!=='citizen')||(kind==='resolution'&&!staff.includes(req.user.role)))return res.status(403).json({error:'Not permitted.'});req.complaint=c;req.imageKind=kind;next()},upload,async(req,res)=>{try{if((req.complaint.images||[]).filter(x=>x.kind===req.imageKind).length+(req.files?.length||0)>5)return res.status(400).json({error:'Maximum five images per type.'});const images=await storeImages(req.files,req.imageKind);req.complaint.images=[...(req.complaint.images||[]),...images];save();res.status(201).json({images})}catch(e){res.status(e.status||500).json({error:e.message})}});
app.get('/api/complaints/:id/images/:imageId',auth,(req,res)=>{const c=db.complaints.find(x=>x.id===req.params.id);const image=c?.images?.find(x=>x.id===req.params.imageId);if(!c||!scoped(c,req.user)||!image)return res.status(404).json({error:'Image not found.'});res.type(image.mime).sendFile(imagePath(image))});
app.get('/api/citizens',auth,roles(...office),(req,res)=>res.json(db.users.filter(u=>u.role==='citizen')));
for(const type of ['events','announcements','links']){
 app.get(`/api/${type}`,(req,res)=>{let list=db[type];try{let p=jwt.verify(req.headers.authorization?.replace(/^Bearer /,''),SECRET);let u=db.users.find(x=>x.id===p.sub);if(u&&office.includes(u.role))return res.json(list)}catch{};res.json(list.filter(x=>type==='events'?x.public&&x.published:type==='announcements'?x.published:x.enabled))});
 app.post(`/api/${type}`,auth,roles(...office),(req,res)=>{const item={id:id(type),title:clean(req.body.title,150),description:clean(req.body.description,1000)};if(!item.title)return res.status(400).json({error:'A title is required.'});if(type==='events')Object.assign(item,{date:clean(req.body.date,20),time:clean(req.body.time,10),venue:clean(req.body.venue,200),public:!!req.body.public,published:!!req.body.published});if(type==='announcements')Object.assign(item,{date:new Date().toISOString().slice(0,10),published:!!req.body.published});if(type==='links'){if(!/^(https:\/\/|tel:)/i.test(req.body.url||''))return res.status(400).json({error:'Use an https:// or tel: URL.'});Object.assign(item,{url:clean(req.body.url,500),category:clean(req.body.category,100),enabled:!!req.body.enabled})}db[type].unshift(item);save();res.status(201).json(item)});
 app.delete(`/api/${type}/:id`,auth,roles(...office),(req,res)=>{let i=db[type].findIndex(x=>x.id===req.params.id);if(i<0)return res.status(404).json({error:'Not found.'});db[type].splice(i,1);save();res.status(204).end()});
}
// Public gallery images are distinct from private complaint photographs.
const isOffice=req=>{try{const payload=jwt.verify(req.headers.authorization?.replace(/^Bearer /,''),SECRET);return db.users.some(u=>u.id===payload.sub&&u.role===payload.role&&office.includes(u.role))}catch{return false}};
app.get('/api/gallery',(req,res)=>res.json((db.gallery||[]).filter(g=>g.published||isOffice(req))));
app.get('/api/gallery/:id/image',(req,res)=>{const g=(db.gallery||[]).find(x=>x.id===req.params.id);if(!g||(!g.published&&!isOffice(req)))return res.status(404).json({error:'Image not found.'});res.set('Cache-Control','no-store');res.type(g.mime).sendFile(imagePath(g))});
app.post('/api/gallery',auth,roles(...office),upload,async(req,res)=>{try{const title=clean(req.body.title,150)||'Mayor photograph';if(req.files?.length!==1)return res.status(400).json({error:'Provide one image.'});if((db.gallery||[]).length>=100)return res.status(400).json({error:'Gallery is full.'});const [image]=await storeImages(req.files,'mayor');const item={id:image.id,title,mime:image.mime,extension:image.extension,published:req.body.published==='true'};db.gallery=[...(db.gallery||[]),item];res.once('finish',()=>{if(res.statusCode>=400)fs.rm(imagePath(item),{force:true},()=>{})});save();res.status(201).json(item)}catch(e){res.status(e.status||500).json({error:e.message})}});
app.patch('/api/gallery/:id',auth,roles(...office),(req,res)=>{const list=db.gallery||[];const i=list.findIndex(g=>g.id===req.params.id);if(i<0)return res.status(404).json({error:'Image not found.'});const item=list[i];const title='title'in req.body?clean(req.body.title,150):item.title;if(!title)return res.status(400).json({error:'Title is required.'});if('published'in req.body&&typeof req.body.published!=='boolean')return res.status(400).json({error:'Invalid publish state.'});if('move'in req.body&&!['up','down'].includes(req.body.move))return res.status(400).json({error:'Invalid direction.'});item.title=title;if('published'in req.body)item.published=req.body.published;if('move'in req.body){const j=i+(req.body.move==='up'?-1:1);if(j>=0&&j<list.length)[list[i],list[j]]=[list[j],list[i]]}save();res.json(item)});
app.delete('/api/gallery/:id',auth,roles(...office),(req,res)=>{const list=db.gallery||[];const i=list.findIndex(g=>g.id===req.params.id);if(i<0)return res.status(404).json({error:'Image not found.'});const [item]=list.splice(i,1);save();res.once('finish',()=>{if(res.statusCode===204)fs.rm(imagePath(item),{force:true},()=>{})});res.status(204).end()});
// Branding is public in the app, but only office users may change it.
const publicBranding=()=>({name:db.branding?.name||'Mayor Connect',logoId:db.branding?.logo?.id||null});
app.get('/api/branding',(req,res)=>{res.set('Cache-Control','no-store');res.json(publicBranding())});
app.get('/api/branding/logo/:id',(req,res)=>{const logo=db.branding?.logo;if(!logo||logo.id!==req.params.id)return res.status(404).json({error:'Logo not found.'});res.set('Cache-Control','no-store');res.type(logo.mime).sendFile(imagePath(logo))});
app.patch('/api/branding',auth,roles(...office),(req,res)=>{if(typeof req.body.name!=='string')return res.status(400).json({error:'App name is required.'});const name=req.body.name.trim();if(!name||name.length>50||/[\x00-\x1f\x7f]/.test(name))return res.status(400).json({error:'App name must be 1–50 characters.'});db.branding={name,logo:db.branding?.logo||null};save();res.json(publicBranding())});
app.post('/api/branding/logo',auth,roles(...office),upload,async(req,res)=>{let logo,previous,assigned=false;try{if(req.files?.length!==1)return res.status(400).json({error:'Choose one logo image.'});[logo]=await storeImages(req.files,'branding');delete logo.kind;previous=db.branding;db.branding={name:previous?.name||'Mayor Connect',logo};assigned=true;res.once('finish',()=>{if(res.statusCode>=400)fs.rm(imagePath(logo),{force:true},()=>{});else if(previous?.logo&&previous.logo.id!==logo.id)fs.rm(imagePath(previous.logo),{force:true},()=>{})});save();res.status(201).json(publicBranding())}catch(e){if(assigned)db.branding=previous;res.status(e.status||500).json({error:e.message})}});
app.delete('/api/branding/logo',auth,roles(...office),(req,res)=>{const old=db.branding?.logo;db.branding={name:db.branding?.name||'Mayor Connect',logo:null};save();res.once('finish',()=>{if(res.statusCode===200&&old)fs.rm(imagePath(old),{force:true},()=>{})});res.json(publicBranding())});
app.get('/api/contact',(req,res)=>res.json({whatsappNumber:db.contact?.whatsappNumber||''}));
app.patch('/api/contact',auth,roles(...office),(req,res)=>{const number=String(req.body.whatsappNumber??'').trim().replace(/^\+/,'');if(number&&!/^[1-9]\d{9,14}$/.test(number))return res.status(400).json({error:'Enter 10–15 digits including the country code, without spaces.'});db.contact={whatsappNumber:number};save();res.json(db.contact)});
const placesLimit=rateLimit({windowMs:60*1000,limit:20,standardHeaders:true,legacyHeaders:false});
app.post('/api/nearby-places',auth,roles('citizen'),placesLimit,async(req,res)=>{res.set('Cache-Control','no-store');try{const places=await nearbyPlaces(req.body);res.json({places,attribution:'Google Maps'})}catch(e){res.status(e.status||500).json({error:e.message})}});
app.get('/api/profile',(req,res)=>res.json(db.profile));
app.patch('/api/profile',auth,roles(...office),(req,res)=>{for(const k of ['name','welcome','vision'])if(k in req.body)db.profile[k]=clean(req.body[k],1000);save();res.json(db.profile)});
app.use((err,req,res,next)=>{if(err.name==='MulterError')return res.status(400).json({error:err.code==='LIMIT_FILE_SIZE'?'Images must be at most 5 MB.':'Too many images or invalid upload.'});console.error(err);res.status(500).json({error:'Something went wrong.'})});
app.listen(PORT,'0.0.0.0',()=>console.log(`API listening on ${PORT} (${DEMO?'demo':'restricted'} mode)`));
