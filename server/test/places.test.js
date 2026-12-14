import {test} from 'node:test';
import assert from 'node:assert/strict';
import {nearbyPlaces} from '../places.js';
test('nearby search uses Google Places with explicit location and field mask',async()=>{
 const old=globalThis.fetch;let request;globalThis.fetch=async(url,options)=>{request={url,options};return {ok:true,json:async()=>({places:[{id:'place-id',displayName:{text:'Community hospital'},formattedAddress:'Mumbai',attributions:[{provider:'Data provider',providerUri:'https://example.org'}]}]})}};
 try{const result=await nearbyPlaces({latitude:19.1,longitude:72.8,type:'hospital'},'test-key');assert.equal(request.url,'https://places.googleapis.com/v1/places:searchNearby');assert.equal(request.options.headers['X-Goog-Api-Key'],'test-key');assert.match(request.options.headers['X-Goog-FieldMask'],/places.attributions/);assert.equal(JSON.parse(request.options.body).locationRestriction.circle.radius,5000);assert.deepEqual(result,[{id:'place-id',name:'Community hospital',address:'Mumbai',attributions:[{provider:'Data provider',providerUri:'https://example.org'}]}])}finally{globalThis.fetch=old}
});
test('nearby search validates requests and handles provider failures',async()=>{
 await assert.rejects(()=>nearbyPlaces({latitude:null,longitude:0,type:'hospital'},'x'),e=>e.status===400);
 await assert.rejects(()=>nearbyPlaces({latitude:19,longitude:72,type:'unknown'},'x'),e=>e.status===400);
 await assert.rejects(()=>nearbyPlaces({latitude:19,longitude:72,type:'hospital'},''),e=>e.status===503);
 const old=globalThis.fetch;globalThis.fetch=async()=>({ok:false});try{await assert.rejects(()=>nearbyPlaces({latitude:19,longitude:72,type:'hospital'},'x'),e=>e.status===502)}finally{globalThis.fetch=old}
});
