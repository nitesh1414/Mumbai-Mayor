import {test} from 'node:test';
import assert from 'node:assert/strict';
import {requestOtp,verifyOtp} from '../integrations.js';
const senderNumber='919800000000';
const setup=()=>{process.env.WHATSAPP_PHONE_NUMBER_ID='123456';process.env.WHATSAPP_ACCESS_TOKEN='test-token';process.env.WHATSAPP_TEMPLATE_NAME='login_code'};

test('WhatsApp OTP uses the sender configured in Settings and is single-use',async()=>{
 setup();const original=globalThis.fetch;let code,requests=[];
 globalThis.fetch=async(url,options)=>{requests.push(url);assert.equal(options.headers.Authorization,'Bearer test-token');if(url.endsWith('?fields=display_phone_number'))return {ok:true,json:async()=>({display_phone_number:'+91 98000 00000'})};assert.equal(url,'https://graph.facebook.com/v22.0/123456/messages');const data=JSON.parse(options.body);assert.equal(data.to,'919876543210');code=data.template.components[0].parameters[0].text;assert.equal(data.template.components[1].parameters[0].text,code);return {ok:true,json:async()=>({messages:[{id:'wamid.test'}]})}};
 try{await requestOtp('919876543210',{senderNumber});assert.equal(requests.length,2);assert.match(code,/^\d{6}$/);await assert.rejects(()=>requestOtp('919876543210',{senderNumber}),e=>e.status===429);assert.equal(verifyOtp('919876543210',code),true);assert.equal(verifyOtp('919876543210',code),false)}finally{globalThis.fetch=original}
});
test('a mismatched Settings number cannot send a WhatsApp OTP',async()=>{
 setup();const original=globalThis.fetch;let calls=0;globalThis.fetch=async()=>{calls++;return {ok:true,json:async()=>({display_phone_number:'+91 97000 00000'})}};
 try{await assert.rejects(()=>requestOtp('919876543211',{senderNumber}),e=>e.status===503&&/does not match/.test(e.message));assert.equal(calls,1);assert.equal(verifyOtp('919876543211','123456'),false)}finally{globalThis.fetch=original}
});
test('provider failure does not leave a usable challenge',async()=>{
 setup();const original=globalThis.fetch;let code;globalThis.fetch=async(url,options)=>{if(url.includes('?fields='))return {ok:true,json:async()=>({display_phone_number:'+919800000000'})};code=JSON.parse(options.body).template.components[0].parameters[0].text;return {ok:false}};
 try{await assert.rejects(()=>requestOtp('919876543212',{senderNumber}),e=>e.status===502);assert.equal(verifyOtp('919876543212',code),false)}finally{globalThis.fetch=original}
});
test('fixed code is available only in explicit mock mode',async()=>{
 assert.match(await requestOtp('9876543210',{mock:true}),/No WhatsApp message/);assert.equal(verifyOtp('9876543210','123456',{mock:true}),true);assert.equal(verifyOtp('9876543210','123456'),false);
 await assert.rejects(()=>requestOtp('919876543213',{}),e=>e.status===503);
});
test('Expo iOS notifications use the relay and preserve complaint data',async()=>{
 const {sendPush}=await import('../integrations.js');const original=globalThis.fetch;const old=process.env.EXPO_ACCESS_TOKEN;process.env.EXPO_ACCESS_TOKEN='test-secret';let request;
 globalThis.fetch=async(url,options)=>{request={url,options};return {ok:true,json:async()=>({data:[{status:'ok',id:'ticket'}]})}};
 try{await sendPush([{token:'ExpoPushToken[abcdefghijklmnopqrstuv]',provider:'expo'}],'Update','A status changed',{complaintId:'MC-123'});assert.equal(request.url,'https://exp.host/--/api/v2/push/send');assert.equal(request.options.headers.Authorization,'Bearer test-secret');assert.deepEqual(JSON.parse(request.options.body),[{to:'ExpoPushToken[abcdefghijklmnopqrstuv]',title:'Update',body:'A status changed',data:{complaintId:'MC-123'},sound:'default'}])}finally{globalThis.fetch=original;if(old===undefined)delete process.env.EXPO_ACCESS_TOKEN;else process.env.EXPO_ACCESS_TOKEN=old}
});
