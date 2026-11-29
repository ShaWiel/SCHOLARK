import http from 'node:http';

process.env.SCHOLARK_AI_LIVE='1';
process.env.SCHOLARK_AI_PROVIDER='gemini';
process.env.GEMINI_API_KEY='test-gemini-key';
process.env.GEMINI_PRIMARY_MODEL='gemini-primary-test';
process.env.GEMINI_FALLBACK_MODELS='gemini-fallback-test';
process.env.POLLINATIONS_API_KEY='sk_test_pollinations';
process.env.POLLINATIONS_BALANCED_MODEL='pollinations-emergency-test';

let scenario='fallback';
const calls=[];let emergencyBody=null;
globalThis.fetch=async(input,init={})=>{
  const url=new URL(String(input));
  if(url.hostname==='generativelanguage.googleapis.com'){
    const model=decodeURIComponent((url.pathname.match(/\/models\/([^/:]+):generateContent$/)||[])[1]||'');
    calls.push({scenario,provider:'gemini',model});
    if(scenario==='caller-abort'){
      return await new Promise((resolve,reject)=>{
        if(init.signal?.aborted)return reject(Object.assign(new Error('Cancelled'),{name:'AbortError'}));
        init.signal?.addEventListener('abort',()=>reject(Object.assign(new Error('Cancelled'),{name:'AbortError'})),{once:true});
      });
    }
    if(scenario==='truncated'&&model==='gemini-fallback-test')return new Response(JSON.stringify({candidates:[{finishReason:'MAX_TOKENS',content:{parts:[{text:'partial'}]}}]}),{status:200});
    if(scenario==='blocked')return new Response(JSON.stringify({promptFeedback:{blockReason:'SAFETY'}}),{status:200});
    if((scenario==='fallback'||scenario==='healthy'||scenario==='recover-while-cooling')&&model==='gemini-fallback-test'){
      return new Response(JSON.stringify({candidates:[{content:{parts:[{text:'fallback model recovered'}]}}]}),{status:200,headers:{'content-type':'application/json'}});
    }
    return new Response(JSON.stringify({error:{message:'synthetic provider failure'}}),{status:503,headers:{'content-type':'application/json'}});
  }
  if(url.hostname==='gen.pollinations.ai'){
    calls.push({scenario,provider:'pollinations',model:'pollinations-emergency-test'});
    emergencyBody=JSON.parse(init.body||'{}');
    return new Response(JSON.stringify({choices:[{message:{content:'emergency provider recovered'}}]}),{status:200,headers:{'content-type':'application/json'}});
  }
  throw new Error('Unexpected network call '+url);
};

await import('../scholark-gemini-primary.mjs');

const server=http.createServer(async(req,res)=>{
  if(req.url!=='/api/learning/generate'){res.writeHead(404);res.end();return}
  try{
    const controller=new AbortController();
    if(scenario==='caller-abort')setTimeout(()=>controller.abort(),20);
    const upstream=await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-primary-test:generateContent?key=test',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({contents:[{parts:[{text:'test'},...(scenario==='image-emergency'?[{inlineData:{mimeType:'image/png',data:'fixture-image'}}]:[])]}]}),signal:controller.signal});
    const body=await upstream.json();
    res.writeHead(upstream.status,{'content-type':'application/json'});
    res.end(JSON.stringify({ok:upstream.ok,result:body}));
  }catch(e){
    res.writeHead(503,{'content-type':'application/json'});
    res.end(JSON.stringify({ok:false,error:String(e?.message||e)}));
  }
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const port=server.address().port;
async function call(){
  return new Promise((resolve,reject)=>{
    const q=http.request({host:'127.0.0.1',port,path:'/api/learning/generate',method:'POST',headers:{'content-type':'application/json'}},res=>{
      let raw='';res.on('data',x=>raw+=x);res.on('end',()=>{try{resolve({status:res.statusCode,body:JSON.parse(raw)})}catch(e){reject(e)}})
    });
    q.on('error',reject);q.end('{}');
  });
}
const failures=[];
try{
  let out=await call();
  if(out.status!==200||out.body?.provider!=='gemini'||out.body?.model!=='gemini-fallback-test'||out.body?.fallbackUsed!==true)failures.push({case:'gemini fallback',out});

  scenario='healthy';
  out=await call();
  if(out.status!==200||out.body?.model!=='gemini-fallback-test'||out.body?.geminiAttempts?.length!==1)failures.push({case:'prefer recently healthy fallback',out});

  scenario='emergency';
  out=await call();
  if(out.status!==200||out.body?.provider!=='pollinations'||out.body?.emergencyProvider!=='pollinations'||out.body?.fallbackUsed!==true)failures.push({case:'emergency provider',out});

  // Both configured Gemini models are now cooling down: the primary from
  // the first HTTP 503, and the fallback from the emergency scenario.
  // The fallback recovers at the next request. The router must try it rather
  // than selecting only the first cooling model and giving up prematurely.
  scenario='recover-while-cooling';
  out=await call();
  const rescueCalls=calls.filter(x=>x.scenario==='recover-while-cooling'&&x.provider==='gemini');
  if(out.status!==200||out.body?.model!=='gemini-fallback-test'||rescueCalls.length!==2||
    calls.some(x=>x.scenario==='recover-while-cooling'&&x.provider==='pollinations')){
    failures.push({case:'all-cooling models still attempt alternate healthy recovery',out,rescueCalls});
  }

  scenario='truncated';
  out=await call();
  if(out.status!==200||out.body?.provider!=='pollinations'||!out.body?.geminiFailures?.some(x=>x.reason==='truncated_response'))failures.push({case:'truncated completion must reach valid fallback',out});

  scenario='image-emergency';
  out=await call();
  const content=emergencyBody?.messages?.find(x=>x.role==='user')?.content;
  if(out.status!==200||!Array.isArray(content)||!content.some(x=>x.type==='image_url'&&x.image_url?.url==='data:image/png;base64,fixture-image'))failures.push({case:'emergency fallback preserves image attachment',out});

  scenario='blocked';
  out=await call();
  if(out.body?.result?.promptFeedback?.blockReason!=='SAFETY'||calls.some(x=>x.scenario==='blocked'&&x.provider==='pollinations'))failures.push({case:'do not evade provider safety block',out});

  scenario='caller-abort';
  const abortStart=performance.now(), emergencyBefore=calls.filter(x=>x.scenario==='caller-abort'&&x.provider==='pollinations').length;
  out=await call();
  const abortDuration=Math.round(performance.now()-abortStart),emergencyAfter=calls.filter(x=>x.scenario==='caller-abort'&&x.provider==='pollinations').length;
  if(out.status!==503||abortDuration>1200||emergencyAfter!==emergencyBefore)failures.push({case:'caller abort cancels provider chain immediately',abortDuration,out,emergencyAfter});

  const health=await new Promise((resolve,reject)=>{
    http.get({host:'127.0.0.1',port,path:'/api/gemini/health'},res=>{let raw='';res.on('data',x=>raw+=x);res.on('end',()=>{try{resolve(JSON.parse(raw))}catch(e){reject(e)}})}).on('error',reject)
  });
  if(!health?.ok||health?.provider!=='gemini'||health?.fallbackEnabled!==true||health?.emergencyProviders?.pollinations!==true)failures.push({case:'provider health',health});

  console.log('SCHOLARK GEMINI ROUTER SMOKE',JSON.stringify({ok:failures.length===0,calls,failures}));
  if(failures.length)process.exitCode=1;
}finally{
  await new Promise(resolve=>server.close(resolve));
}
