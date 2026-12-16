import crypto from 'node:crypto';
import { initializeApp, applicationDefault, getApps } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';

// OTP challenges are process-local. Use a shared, durable challenge store for multi-instance deployments.
const challenges = new Map();
const otpKey = process.env.OTP_SECRET || process.env.JWT_SECRET || crypto.randomBytes(32);
const digest = (phone, code) => crypto.createHmac('sha256', otpKey).update(`${phone}:${code}`).digest();
export async function requestOtp(phone, {mock=false,senderNumber=''}={}) {
  if (!/^\d{10,15}$/.test(phone) || (!mock && phone.length < 11)) throw Object.assign(new Error('Enter a mobile number including country code, without + or spaces.'), {status:400});
  if (mock) return 'Mock mode: use code 123456. No WhatsApp message was sent.';
  const {WHATSAPP_PHONE_NUMBER_ID:id, WHATSAPP_ACCESS_TOKEN:token, WHATSAPP_TEMPLATE_NAME:template, WHATSAPP_TEMPLATE_LANGUAGE:language='en_US', WHATSAPP_API_VERSION:version='v22.0'} = process.env;
  if (!/^\d{10,15}$/.test(senderNumber)) throw Object.assign(new Error('Set the office WhatsApp sender number in Settings first.'),{status:503});
  if (!id || !token || !template) throw Object.assign(new Error('WhatsApp OTP provider credentials are not configured.'),{status:503});
  if (!/^\d+$/.test(id) || !/^v\d+\.\d+$/.test(version)) throw Object.assign(new Error('Invalid WhatsApp configuration.'),{status:503});
  for(const [key,value] of challenges) if(value.expires<Date.now()) challenges.delete(key);
  if(challenges.size>=10000 && !challenges.has(phone)) throw Object.assign(new Error('Verification temporarily unavailable.'),{status:503});
  const previous=challenges.get(phone); if(previous && previous.sentAt + 60000 > Date.now()) throw Object.assign(new Error('Please wait before requesting another code.'),{status:429});
  const code=String(crypto.randomInt(0,1000000)).padStart(6,'0');
  const challenge={hash:digest(phone,code),expires:Date.now()+5*60*1000,sentAt:Date.now(),attempts:0,sent:false};
  challenges.set(phone,challenge);
  try {
    // A number typed into Settings cannot authorize a sender. Verify it matches the
    // phone-number ID accessible to the server's WhatsApp Business credentials.
    const senderResponse=await fetch(`https://graph.facebook.com/${version}/${id}?fields=display_phone_number`,{headers:{Authorization:`Bearer ${token}`},signal:AbortSignal.timeout(10000)});
    if(!senderResponse.ok)throw new Error('Sender lookup failed');
    const sender=await senderResponse.json();
    if(typeof sender.display_phone_number!=='string'||sender.display_phone_number.replace(/\D/g,'')!==senderNumber)throw Object.assign(new Error('The Settings number does not match the configured WhatsApp Business sender.'),{status:503});
    // The approved Meta authentication template must have a code body and URL-button parameter.
    const response=await fetch(`https://graph.facebook.com/${version}/${id}/messages`, {method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({messaging_product:'whatsapp',to:phone,type:'template',template:{name:template,language:{code:language},components:[{type:'body',parameters:[{type:'text',text:code}]},{type:'button',sub_type:'url',index:'0',parameters:[{type:'text',text:code}]}]}}),signal:AbortSignal.timeout(10000)});
    if (!response.ok) throw new Error('Provider rejected message');
    const result=await response.json();if(!result.messages?.[0]?.id)throw new Error('Provider did not accept message');
    challenge.sent=true;
  } catch(err) { if(challenges.get(phone)===challenge) challenges.delete(phone);if(err.status)throw err;throw Object.assign(new Error('Unable to send a verification code right now.'),{status:502}); }
  return 'Your verification code was submitted to WhatsApp for delivery.';
}
export function verifyOtp(phone,code,{mock=false}={}) {
  if (!/^\d{10,15}$/.test(phone) || !/^\d{6}$/.test(code)) return false;
  if(mock) return code==='123456';
  const entry=challenges.get(phone); if(!entry || entry.expires<Date.now()) {challenges.delete(phone);return false}
  if(!entry.sent)return false;
  entry.attempts++; const actual=digest(phone,code); const valid=crypto.timingSafeEqual(entry.hash,actual);
  if(valid || entry.attempts>=5)challenges.delete(phone);
  return valid;
}
// Android uses FCM directly. iOS uses Expo's APNs-backed push relay; native APNs
// device tokens must never be sent to Firebase as if they were FCM tokens.
export async function sendPush(devices,title,body,data={}) {
  const fcm=devices.filter(d=>(d.provider||'fcm')==='fcm').map(d=>d.token);
  const expo=devices.filter(d=>d.provider==='expo').map(d=>d.token);
  if(fcm.length && process.env.GOOGLE_APPLICATION_CREDENTIALS){
    try {
      const app=getApps()[0] || initializeApp({credential:applicationDefault()});
      for(let i=0;i<fcm.length;i+=500){const result=await getMessaging(app).sendEachForMulticast({tokens:fcm.slice(i,i+500),notification:{title,body},data});if(result.failureCount) console.warn(`FCM failed for ${result.failureCount} device(s)`);}
    } catch(err) { console.error('FCM delivery failed:',err.message); }
  }
  for(let i=0;i<expo.length;i+=100){
    try{
      const messages=expo.slice(i,i+100).map(to=>({to,title,body,data,sound:'default'}));
      const headers={'Content-Type':'application/json','Accept':'application/json'};
      if(process.env.EXPO_ACCESS_TOKEN)headers.Authorization=`Bearer ${process.env.EXPO_ACCESS_TOKEN}`;
      const response=await fetch('https://exp.host/--/api/v2/push/send',{method:'POST',headers,body:JSON.stringify(messages),signal:AbortSignal.timeout(10000)});
      if(!response.ok)throw Error(`HTTP ${response.status}`);
      const payload=await response.json();if(payload.errors?.length)throw Error('Expo rejected request');
      const failures=(payload.data||[]).filter(ticket=>ticket.status==='error').length;
      if(failures)console.warn(`Expo push failed for ${failures} device(s)`);
    }catch(err){console.error('Expo push delivery failed:',err.message)}
  }
}
