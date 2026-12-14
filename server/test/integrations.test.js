import {test} from 'node:test';
import assert from 'node:assert/strict';
import {requestOtp,verifyOtp} from '../integrations.js';

test('WhatsApp template contains a single-use time-limited code',async()=>{
 process.env.WHATSAPP_PHONE_NUMBER_ID='123456';process.env.WHATSAPP_ACCESS_TOKEN='test-token';process.env.WHATSAPP_TEMPLATE_NAME='login_code';
 const original=globalThis.fetch;let code;
 globalThis.fetch=async(url,options)=>{assert.equal(url,'https://graph.facebook.com/v22.0/123456/messages');const data=JSON.parse(options.body);assert.equal(data.to,'919876543210');code=data.template.components[0].parameters[0].text;assert.equal(data.template.components[1].parameters[0].text,code);return {ok:true}};
 try{await requestOtp('919876543210',false);assert.match(code,/^\d{6}$/);await assert.rejects(()=>requestOtp('919876543210',false),e=>e.status===429);assert.equal(verifyOtp('919876543210',code,false),true);assert.equal(verifyOtp('919876543210',code,false),false)}finally{globalThis.fetch=original}
});
test('provider failure does not leave a usable challenge',async()=>{
 const original=globalThis.fetch;let code;globalThis.fetch=async(url,options)=>{code=JSON.parse(options.body).template.components[0].parameters[0].text;return {ok:false}};
 try{await assert.rejects(()=>requestOtp('919876543211',false),e=>e.status===502);assert.equal(verifyOtp('919876543211',code,false),false)}finally{globalThis.fetch=original}
});

test('Expo iOS notifications use the relay and preserve complaint data',async()=>{
 const {sendPush}=await import('../integrations.js');const original=globalThis.fetch;const old=process.env.EXPO_ACCESS_TOKEN;process.env.EXPO_ACCESS_TOKEN='test-secret';let request;
 globalThis.fetch=async(url,options)=>{request={url,options};return {ok:true,json:async()=>({data:[{status:'ok',id:'ticket'}]})}};
 try{await sendPush([{token:'ExpoPushToken[abcdefghijklmnopqrstuv]',provider:'expo'}],'Update','A status changed',{complaintId:'MC-123'});assert.equal(request.url,'https://exp.host/--/api/v2/push/send');assert.equal(request.options.headers.Authorization,'Bearer test-secret');assert.deepEqual(JSON.parse(request.options.body),[{to:'ExpoPushToken[abcdefghijklmnopqrstuv]',title:'Update',body:'A status changed',data:{complaintId:'MC-123'},sound:'default'}])}finally{globalThis.fetch=original;if(old===undefined)delete process.env.EXPO_ACCESS_TOKEN;else process.env.EXPO_ACCESS_TOKEN=old}
});
