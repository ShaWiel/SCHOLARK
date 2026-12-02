import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

// Deterministic outage regression: exercise the actual directory fallback and catalog,
// without depending on the current availability of a public geocoder.
const schoolSource=readFileSync(new URL('../scholark-school-strict.mjs',import.meta.url),'utf8');
const segment=(a,b)=>{const i=schoolSource.indexOf(a),j=schoolSource.indexOf(b,i+1);assert.ok(i>=0&&j>i,'Missing '+a);return schoolSource.slice(i,j)};
const fallbackSource=segment('const VERSION=','\n')+'\n'+segment('const COUNTRY_CODES=','let officialCache=')+segment('const SRC_POLANEN=','const clean=')+segment('const clean=','const json=')+segment('function expectedCode(','function sameCode(')+segment('function matchesLevel(','function canonicalSchoolIdentity(')+segment('const SURINAME_TAXONOMY=','\n')+'\n'+segment('function curatedDirectoryFallback(','async function discover(');
const directoryFallback=vm.runInNewContext(fallbackSource+'\ncuratedDirectoryFallback');
const named=directoryFallback({},'Suriname','Nieuw Nickerie','mbo','NATIN Nickerie',80);
assert.equal(named?.searchMode,'city-directory');
assert.equal(named?.center?.lat,null);
assert.equal(named?.center?.lon,null);
assert.equal(named?.schools[0]?.name,'NATIN Nickerie');
assert.equal(named?.schools.every(x=>x.levels.includes('mbo')),true);
for(const [body,country,city,level,name] of [[{},'Suriname','Nieuw Nickerie','hbo','NATIN Nickerie'],[{},'Suriname','Paramaribo','mbo','NATIN Nickerie'],[{lat:5,lon:-55},'Suriname','Nieuw Nickerie','mbo','NATIN Nickerie'],[{includeNearbyCountries:true},'Suriname','Nieuw Nickerie','mbo','NATIN Nickerie'],[{countryCode:'GY'},'Suriname','Nieuw Nickerie','mbo','NATIN Nickerie'],[{},'Guyana','Nieuw Nickerie','mbo','NATIN Nickerie']])assert.equal(directoryFallback(body,country,city,level,name,80),null);
console.log('SCHOLAVERUM VERIFIED SCHOOL DIRECTORY OUTAGE REGRESSION PASS');

const base=(process.argv[2]||'http://127.0.0.1:10000').replace(/\/$/,'');
const failures=[];
const results=[];
const validSteps=new Set([25,50,100,150,250]);

async function request(path,body,attempt=1){
  const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),45000);
  try{
    const r=await fetch(base+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),signal:ctrl.signal});
    const d=await r.json().catch(()=>({}));
    if((!r.ok||!d?.ok)&&attempt<2){await new Promise(x=>setTimeout(x,1200));return request(path,body,attempt+1)}
    return{status:r.status,data:d};
  }catch(e){
    if(attempt<2){await new Promise(x=>setTimeout(x,1200));return request(path,body,attempt+1)}
    return{status:0,data:{},error:String(e?.message||e)};
  }finally{clearTimeout(timer)}
}
function check(cond,msg){if(!cond)failures.push(msg)}

const cases=[
  {name:'New York',country:'United States',countryCode:'US',lat:40.7128,lon:-74.0060},
  {name:'Amsterdam',country:'Netherlands',countryCode:'NL',lat:52.3676,lon:4.9041},
  {name:'São Paulo',country:'Brazil',countryCode:'BR',lat:-23.5505,lon:-46.6333},
  {name:'Johannesburg',country:'South Africa',countryCode:'ZA',lat:-26.2041,lon:28.0473},
  {name:'Sydney',country:'Australia',countryCode:'AU',lat:-33.8688,lon:151.2093},
  {name:'Georgetown',country:'Guyana',countryCode:'GY',lat:6.8013,lon:-58.1551}
];

for(const x of cases){
  const {status,data,error}=await request('/api/schools/search',{
    country:x.country,countryCode:x.countryCode,city:'',lat:x.lat,lon:x.lon,
    level:'all',radius:25,autoRadius:true,includeNearbyCountries:false
  });
  check(status===200&&data?.ok===true,x.name+': school search failed '+status+' '+(error||data?.error||''));
  if(status!==200||!data?.ok)continue;
  check(data.searchMode==='coordinates',x.name+': exact coordinates were not used ('+data.searchMode+')');
  check(data.strictCountry===true&&data.includeNearbyCountries!==true,x.name+': same-country default not enforced');
  check(Number(data.radius)<=250,x.name+': radius exceeded 250 km ('+data.radius+')');
  const steps=Array.isArray(data.radiusStepsTried)?data.radiusStepsTried:[];
  check(steps.length>=1&&steps[0]===25&&steps.every(v=>validSteps.has(Number(v)))&&steps.every((v,i)=>i===0||Number(v)>=Number(steps[i-1])),x.name+': invalid adaptive radius steps '+JSON.stringify(steps));
  check(Number(data.count)>0&&Array.isArray(data.schools)&&data.schools.length>0,x.name+': no schools returned');
  const explicitForeign=(data.schools||[]).filter(s=>{
    const code=String(s?.tags?.['addr:country']||s?.countryCode||'').trim().toUpperCase();
    return code&&code!==x.countryCode;
  });
  check(explicitForeign.length===0,x.name+': same-country search leaked explicit foreign schools '+explicitForeign.slice(0,3).map(s=>s.name).join(', '));
  results.push(x.name+' '+data.count+' schools · '+data.radius+' km · '+(data.provider||'provider'));
}

{
  const {status,data}=await request('/api/schools/search',{country:'Suriname',countryCode:'SR',city:'Paramaribo',lat:5.8520,lon:-55.2038,level:'all',radius:25,autoRadius:true,includeNearbyCountries:false});
  check(status===200&&data?.ok===true,'Suriname exact-location regression failed');
  if(data?.ok){
    check(data.searchMode==='coordinates','GPS did not take precedence over populated city field');
    check(Number(data.radius)<=250,'Suriname exact-location radius exceeded 250 km');
    const repeat=await request('/api/schools/search',{country:'Suriname',countryCode:'SR',city:'Paramaribo',lat:5.8520,lon:-55.2038,level:'all',radius:25,autoRadius:true,includeNearbyCountries:false});
    check(repeat.status===200&&repeat.data?.ok===true,'Repeated exact-location cache request failed');
    check(repeat.data?.cached===true,'Discovery cache did not serve repeated exact-location request');
    check(Number(repeat.data?.count)===Number(data.count),'Cached exact-location request changed the result count');
  }
}

{
  const {status,data}=await request('/api/schools/search',{country:'Netherlands',countryCode:'NL',lat:50.8514,lon:5.6909,city:'',level:'all',radius:999,autoRadius:false,includeNearbyCountries:true});
  check(status===200&&data?.ok===true,'Cross-border opt-in regression failed');
  if(data?.ok){
    check(data.strictCountry===false&&data.includeNearbyCountries===true,'Cross-border opt-in was not reflected by API');
    check(Number(data.radius)<=250&&Number(data.requestedRadius)<=250,'Cross-border request escaped 250 km cap ('+data.radius+'/'+data.requestedRadius+')');
  }
}

console.log('\nSCHOLARK GLOBAL SCHOOLS SMOKE');
results.forEach(x=>console.log(' ✓ '+x));
if(failures.length){
  console.error('\nSCHOLARK GLOBAL SCHOOLS SMOKE FAILED');
  failures.forEach(x=>console.error(' - '+x));
  process.exit(1);
}
console.log('\nSCHOLARK GLOBAL SCHOOLS SMOKE PASS');
