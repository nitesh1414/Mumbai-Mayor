const types=new Set(['hospital','pharmacy','police','fire_station','park','school','tourist_attraction','local_government_office']);
export async function nearbyPlaces({latitude,longitude,type='hospital'},apiKey=process.env.GOOGLE_PLACES_API_KEY){
 if(typeof latitude!=='number'||!Number.isFinite(latitude)||latitude < -90||latitude>90||typeof longitude!=='number'||!Number.isFinite(longitude)||longitude < -180||longitude>180||!types.has(type))throw Object.assign(new Error('Enter a valid location and place category.'),{status:400});
 if(!apiKey)throw Object.assign(new Error('Nearby places are not configured yet.'),{status:503});
 try{
  const response=await fetch('https://places.googleapis.com/v1/places:searchNearby',{method:'POST',headers:{'Content-Type':'application/json','X-Goog-Api-Key':apiKey,'X-Goog-FieldMask':'places.id,places.displayName,places.formattedAddress,places.attributions'},body:JSON.stringify({includedTypes:[type],maxResultCount:20,rankPreference:'DISTANCE',locationRestriction:{circle:{center:{latitude,longitude},radius:5000}}}),signal:AbortSignal.timeout(10000)});
  if(!response.ok)throw new Error('Google request failed');
  const data=await response.json();
  return (data.places||[]).filter(p=>typeof p.id==='string'&&typeof p.displayName?.text==='string').map(p=>({id:p.id,name:p.displayName.text,address:p.formattedAddress||'',attributions:(p.attributions||[]).filter(a=>typeof a.provider==='string').map(a=>({provider:a.provider,providerUri:typeof a.providerUri==='string'&&/^https:\/\//i.test(a.providerUri)?a.providerUri:''}))}));
 }catch{throw Object.assign(new Error('Nearby places are temporarily unavailable.'),{status:502})}
}
