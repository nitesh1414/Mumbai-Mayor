import fs from 'node:fs';
const original=globalThis.fetch;
globalThis.fetch=async(url,options={})=>{
 const address=String(url);
 if(!address.startsWith('https://graph.facebook.com/'))return original(url,options);
 if(address.endsWith('?fields=display_phone_number'))return {ok:true,json:async()=>({display_phone_number:process.env.META_TEST_SENDER})};
 if(address.endsWith('/messages')){const payload=JSON.parse(options.body);fs.writeFileSync(process.env.META_TEST_OUTPUT,JSON.stringify({to:payload.to,code:payload.template.components[0].parameters[0].text}));return {ok:true,json:async()=>({messages:[{id:'wamid.test'}]})}}
 return {ok:false,json:async()=>({})};
};
