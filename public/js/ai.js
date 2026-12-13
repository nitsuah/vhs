// ── AI MODULE ─────────────────────────────────────────────────────────────
import { apiKey, ollamaUrl, ollamaModel, fastMode, omdbKey, tmdbKey, apiProvider, ollamaAvail, setOllamaAvail, localAiUrl, localAiModel, VISION_PROMPT_FAST, VISION_PROMPT_FULL, visionBackend, visionModel, visionBackends, setVisionBackends } from './state.js';
import { parseJson, parseJsonObj } from './utils.js';

// ── AI BADGE ─────────────────────────────────────────────────────────────
function setAiBadge(mode,label){const el=document.getElementById('ai-badge');el.className=mode;el.textContent=label;}

export async function checkOllama(silent=false){
  if(!silent){document.getElementById('ollama-dot').className='ai-dot spin2';document.getElementById('ollama-status-text').textContent='Checking…';}
  try{
    const res=await fetch(`${ollamaUrl}/api/tags`,{signal:AbortSignal.timeout(3000)});
    if(!res.ok)throw new Error();
    const data=await res.json();
    const models=(data.models||[]).map(m=>m.name);
    const has=models.some(m=>m.startsWith(ollamaModel.split(':')[0]));
    setOllamaAvail(true);
    if(!silent){
      document.getElementById('ollama-dot').className='ai-dot ok';
      document.getElementById('ollama-status-text').textContent=has?`Connected · ${ollamaModel} ready`:`Connected · model not yet pulled`;
    }
  }catch{
    setOllamaAvail(false);
    if(!silent){document.getElementById('ollama-dot').className='ai-dot off';document.getElementById('ollama-status-text').textContent='Ollama not reachable at '+ollamaUrl;}
  }
  updateAiBadge();
}
// ── SERVER VISION BACKENDS ──────────────────────────────────────────────
// GET /api/vision/backends reports what the server can run right now
// (Workers AI + remaining free daily scans, Ollama + models, manual review).
const BACKEND_LABELS={'workers-ai':'Workers AI','ollama':'Ollama','manual':'Manual review'};
export async function checkVisionBackends(){
  try{
    const r=await fetch('/api/vision/backends',{signal:AbortSignal.timeout(8000)});
    if(!r.ok)throw new Error('HTTP '+r.status);
    setVisionBackends(await r.json());
  }catch{
    setVisionBackends(null);
  }
  updateAiBadge();
  return visionBackends;
}
function backendById(id){return (visionBackends?.backends||[]).find(b=>b.id===id)||null;}
function ollamaModelsOf(b){return b?.available?(b.models?.length?b.models:[b.model].filter(Boolean)):[];}
// The one rule shared by the selector, the badge and POST /api/jobs: the saved
// choice ({backend, model}) when the server reports it can run it, else Auto.
// While discovery is unknown (request failed) the saved choice is kept.
export function resolvedVisionChoice(){
  const saved={backend:visionBackend||'auto',model:visionBackend==='ollama'?(visionModel||''):''};
  if(saved.backend==='auto'||!visionBackends)return saved;
  const b=backendById(saved.backend);
  if(!b?.available)return {backend:'auto',model:''};
  if(saved.backend==='ollama'){
    const models=ollamaModelsOf(b);
    if(!saved.model)return {backend:'ollama',model:models[0]||''};
    return models.includes(saved.model)?saved:{backend:'auto',model:''};
  }
  return saved;
}
// The server backend a scan will use: the resolved choice, or for Auto the
// server's best available one.
export function effectiveVisionBackend(){
  const c=resolvedVisionChoice();
  return c.backend!=='auto'?c.backend:(visionBackends?.default||'auto');
}
export function visionBackendLabel(id=effectiveVisionBackend()){
  if(id==='auto')return 'the server';
  if(id==='ollama'){
    const c=resolvedVisionChoice();
    return `Ollama (${(c.backend==='ollama'&&c.model)||backendById('ollama')?.model||ollamaModel})`;
  }
  return BACKEND_LABELS[id]||id;
}
// Payload for POST /api/jobs.
export function visionJobOptions(){
  const c=resolvedVisionChoice();
  const opts={backend:c.backend};
  if(c.backend==='ollama'&&c.model)opts.model=c.model;
  return opts;
}
// True when the user picked a server backend explicitly, so scans go to the
// server even if a browser-side Claude key / local AI is configured.
export function serverBackendForced(){
  return visionJobOptions().backend!=='auto';
}
function serverAiBackend(){
  const id=visionBackends?.default;
  return id&&id!=='manual'?id:null;
}
function choiceValue(c){return c.backend==='ollama'?'ollama|'+(c.model||''):c.backend;}
// Fill <select id="s-vision-backend"> from the backends report: unavailable
// options are disabled and labelled with the reason; 'auto' names the default.
// preferValue keeps a selection the user made while discovery was in flight.
export function populateVisionSelector(sel=document.getElementById('s-vision-backend'),statusEl=document.getElementById('vision-backend-status'),preferValue=null){
  if(!sel)return;
  const data=visionBackends;
  const opts=[];
  const def=data?.default;
  opts.push({value:'auto',label:def?`Auto — best available (${BACKEND_LABELS[def]||def})`:'Auto — let the server decide',disabled:false});
  for(const b of data?.backends||[]){
    if(b.id==='workers-ai'){
      const left=(b.remaining!==null&&b.remaining!==undefined)?` · ${b.remaining}/${b.scanCap} free scans left today`:'';
      opts.push({value:'workers-ai',label:`Workers AI · Llama 3.2 Vision${b.available?left:` (${b.status==='capped'?'daily cap reached':'unavailable'})`}`,disabled:!b.available,title:b.reason||''});
    }else if(b.id==='ollama'){
      const models=ollamaModelsOf(b);
      if(models.length){
        for(const m of models)opts.push({value:'ollama|'+m,label:`Ollama · ${m}`,disabled:false});
      }else{
        opts.push({value:'ollama|',label:'Ollama (not reachable)',disabled:true,title:b.reason||''});
      }
    }else if(b.id==='manual'){
      opts.push({value:'manual',label:'Manual review (no AI)',disabled:false});
    }
  }
  const choice=resolvedVisionChoice();
  // Discovery unknown: keep the saved choice selectable so saving other
  // settings doesn't silently reset it to Auto.
  if(!data&&choice.backend!=='auto'){
    const v=choiceValue(choice);
    opts.push({value:v,label:`${BACKEND_LABELS[choice.backend]||choice.backend}${choice.model?' · '+choice.model:''} (saved)`,disabled:false});
  }
  // A selection the user made from an earlier report survives a failed refresh.
  if(!data&&preferValue&&!opts.some(o=>o.value===preferValue)){
    const p=parseVisionSelection(preferValue);
    opts.push({value:preferValue,label:`${BACKEND_LABELS[p.backend]||p.backend}${p.model?' · '+p.model:''} (selected)`,disabled:false});
  }
  sel.innerHTML='';
  for(const o of opts){
    const el=document.createElement('option');
    el.value=o.value;el.textContent=o.label;el.disabled=!!o.disabled;
    if(o.title)el.title=o.title;
    sel.appendChild(el);
  }
  const pick=v=>v&&opts.find(o=>o.value===v&&!o.disabled);
  const match=pick(preferValue)||pick(choiceValue(choice));
  sel.value=match?match.value:'auto';
  if(statusEl){
    if(!data){statusEl.textContent='Could not read server scan backends — scans will use your saved choice or the server default.';}
    else{
      const unavailable=(data.backends||[]).filter(b=>!b.available&&b.reason).map(b=>`${BACKEND_LABELS[b.id]||b.id}: ${b.reason}`);
      const fellBack=visionBackend&&visionBackend!=='auto'&&choice.backend==='auto'?` Saved choice (${BACKEND_LABELS[visionBackend]||visionBackend}${visionModel?' · '+visionModel:''}) is unavailable, using Auto.`:'';
      statusEl.textContent=`Default: ${BACKEND_LABELS[def]||def}.${fellBack}${unavailable.length?' '+unavailable.join(' · '):''}`;
    }
  }
}
// Split a selector value ('ollama|llava:7b', 'workers-ai', …) into backend + model.
export function parseVisionSelection(value){
  const [backend,model='']=String(value||'auto').split('|');
  return {backend:backend||'auto',model:backend==='ollama'?model:''};
}

export function updateAiBadge(){
  const serverAi = serverAiBackend();
  const hasAi = !!(apiKey || ollamaAvail || localAiUrl || serverAi);
  const forced = serverBackendForced();
  // Badge mirrors where processQueue() actually sends scans: browser-side
  // Claude / local AI first unless a server backend is chosen explicitly.
  if(apiKey&&!forced)setAiBadge('claude','CLAUDE');
  else if(localAiUrl&&!forced)setAiBadge('ollama','LOCAL AI');
  else if(serverAi||forced){
    const id=effectiveVisionBackend();
    if(id==='workers-ai')setAiBadge('workersai','WORKERS AI');
    else if(id==='ollama'){const c=resolvedVisionChoice();setAiBadge('ollama',(c.backend==='ollama'&&c.model)||backendById('ollama')?.model||'OLLAMA');}
    else if(id==='manual')setAiBadge('noai','MANUAL');
    else setAiBadge('ollama','SERVER AI');
  }
  else if(ollamaAvail)setAiBadge('ollama',ollamaModel);
  else if(localAiUrl)setAiBadge('ollama','LOCAL AI');
  else setAiBadge('noai','NO AI');
  // Hide fill/check buttons when no AI is connected
  ['btn-fill-data','btn-revalidate','bulk-fill','btn-fill-data-mob','btn-revalidate-mob'].forEach(id=>{
    const el=document.getElementById(id);
    if(el)el.style.display=hasAi?'':'none';
  });
}

// ── AI DISPATCH ──────────────────────────────────────────────────────────
function preprocessForAI(base64){
  return new Promise(res=>{
    const img=new Image();
    img.onload=()=>{
      const c=document.createElement('canvas');
      c.width=img.width;c.height=img.height;
      const ctx=c.getContext('2d');
      // Boost contrast + reduce saturation — helps text legibility for vision models
      ctx.filter='contrast(160%) brightness(108%) saturate(70%)';
      ctx.drawImage(img,0,0);
      res(c.toDataURL('image/jpeg',.92).split(',')[1]);
    };
    img.onerror=()=>res(base64);
    img.src='data:image/jpeg;base64,'+base64;
  });
}

// Verify AI-detected titles against OMDb to correct spelling and add imdb_id.
// Only runs when omdbKey is set; skips low-confidence entries to avoid false matches.
async function verifyWithOmdb(results){
  if(!omdbKey||!results.length)return results;
  return Promise.all(results.map(async item=>{
    if(!item.title||item.confidence==='low')return item;
    try{
      const r=await fetch(`/api/lookup?title=${encodeURIComponent(item.title)}`,{
        signal:AbortSignal.timeout(6000),
        headers:{'x-omdb-key':omdbKey}
      });
      if(r.ok){
        const d=await r.json();
        if(d&&d.imdb_id)return{...item,year:d.year||item.year,imdb_id:d.imdb_id,label:d.label||item.label};
      }
    }catch{}
    return item;
  }));
}

export async function callAI(base64){
  const b64=base64?await preprocessForAI(base64):base64;
  let results=[];
  if(apiKey&&b64){
    try{window.setRevMsg?.('Analyzing with Claude…');results=await callClaude(b64);}
    catch(e){console.warn('Claude failed:',e.message);}
  }
  if(!results.length&&b64&&localAiUrl){
    try{window.setRevMsg?.('Analyzing with local AI…');results=await callLocalAI(b64);}
    catch(e){console.warn('Local AI failed:',e.message);}
  }
  if(!results.length&&b64){
    const ok=await pingOllama();
    if(ok){
      try{window.setRevMsg?.(`Analyzing with ${ollamaModel}…`);results=await callOllama(b64);}
      catch(e){console.warn('Ollama failed:',e.message);}
    }
  }
  if(!results.length){window.setRevMsg?.('No AI available');return[];}
  // Enrich results with OMDb verification when key is configured
  if(omdbKey&&results.length){
    window.setRevMsg?.('Verifying titles…');
    results=await verifyWithOmdb(results);
  }
  return results;
}
async function callClaude(base64){
  for(let attempt=0;attempt<3;attempt++){
    const res=await fetch('https://api.anthropic.com/v1/messages',{
      method:'POST',
      headers:{'x-api-key':apiKey,'anthropic-version':'2023-06-01','anthropic-dangerous-direct-browser-access':'true','content-type':'application/json'},
      body:JSON.stringify({model:'claude-sonnet-4-6',max_tokens:1024,messages:[{role:'user',content:[
        {type:'image',source:{type:'base64',media_type:'image/jpeg',data:base64}},
        {type:'text',text:fastMode?VISION_PROMPT_FAST:VISION_PROMPT_FULL}
      ]}]})
    });
    if(res.status===429||res.status===529){
      const retry=parseInt(res.headers.get('retry-after')||'0',10)||Math.pow(2,attempt+1)*1000;
      console.warn(`Claude rate limit — retrying in ${retry}ms (attempt ${attempt+1})`);
      window.setRevMsg?.(`Rate limited — waiting ${Math.round(retry/1000)}s…`);
      await new Promise(r=>setTimeout(r,retry));
      continue;
    }
    if(!res.ok){const e=await res.json().catch(()=>({}));throw new Error(e.error?.message||`Claude ${res.status}`);}
    const d=await res.json();return parseJson(d.content?.[0]?.text||'[]');
  }
  throw new Error('Claude rate limit — max retries reached');
}
async function callOllama(base64){
  const res=await fetch(`${ollamaUrl}/api/generate`,{
    method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({model:ollamaModel,prompt:fastMode?VISION_PROMPT_FAST:VISION_PROMPT_FULL,images:[base64],stream:false,options:{num_predict:fastMode?100:256}})
  });
  if(!res.ok)throw new Error(`Ollama ${res.status}`);
  const d=await res.json();return parseJson(d.response||'[]');
}
async function pingOllama(){
  try{const r=await fetch(`${ollamaUrl}/api/tags`,{signal:AbortSignal.timeout(2000)});setOllamaAvail(r.ok);updateAiBadge();return r.ok;}
  catch{setOllamaAvail(false);updateAiBadge();return false;}
}

// Generic OpenAI-compatible chat-completions vision call — works against
// LM Studio, llama.cpp's server, 9router, or any other local router that
// speaks the OpenAI API surface, not just Ollama's own /api/generate shape.
async function callLocalAI(base64){
  const res=await fetch(`${localAiUrl.replace(/\/$/,'')}/v1/chat/completions`,{
    method:'POST',headers:{'content-type':'application/json'},
    signal:AbortSignal.timeout(30000),
    body:JSON.stringify({
      model:localAiModel||'local-model',
      messages:[{role:'user',content:[
        {type:'image_url',image_url:{url:`data:image/jpeg;base64,${base64}`}},
        {type:'text',text:fastMode?VISION_PROMPT_FAST:VISION_PROMPT_FULL}
      ]}],
      max_tokens:fastMode?200:512,
    })
  });
  if(!res.ok)throw new Error(`Local AI ${res.status}`);
  const d=await res.json();
  return parseJson(d.choices?.[0]?.message?.content||'[]');
}

// Every captured tape photo gets sent to whatever URL is connected here, so
// a custom URL is restricted to loopback addresses — otherwise a mistaken or
// malicious non-local URL would silently become a standing exfiltration
// destination for the user's own photos once persisted.
function isLoopbackHost(urlStr){
  try{
    const host=new URL(urlStr).hostname.toLowerCase();
    return host==='localhost'||host==='127.0.0.1'||host==='::1'||host==='[::1]'||/^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host);
  }catch{return false;}
}

// ── LOCAL AI DISCOVERY (Priority 3b) ────────────────────────────────────────
// Best-effort browser-side discovery for a hosted deployment (e.g. Netlify)
// with no AI backend configured. Checks a small FIXED list of known local
// endpoints (never arbitrary port scanning) via a plain fetch — this only
// works when the target answers the browser's request, which depends on
// factors outside this app's control (see findLocalAI's returned `note`).
const LOCAL_AI_CANDIDATES=[
  {kind:'ollama',label:'Ollama',url:'http://localhost:11434'},
  {kind:'openai',label:'LM Studio / OpenAI-compatible',url:'http://localhost:1234'},
];

export async function findLocalAI(customUrl){
  const candidates=LOCAL_AI_CANDIDATES.map(c=>({...c}));
  const results=[];
  if(customUrl){
    const u=customUrl.trim().replace(/\/$/,'');
    if(u&&isLoopbackHost(u)){
      candidates.push({kind:'openai',label:'Custom',url:u},{kind:'ollama',label:'Custom (Ollama)',url:u});
    }else if(u){
      results.push({kind:'custom-rejected',label:'Custom',url:u,found:false,rejected:true});
    }
  }
  for(const c of candidates){
    const probeUrl=c.kind==='ollama'?`${c.url}/api/tags`:`${c.url}/v1/models`;
    try{
      const res=await fetch(probeUrl,{signal:AbortSignal.timeout(2500)});
      // For OpenAI-compatible providers, also capture a real model id from
      // /v1/models — callLocalAI's fallback 'local-model' placeholder is
      // rejected by some providers (LM Studio included), so a discovered
      // connection needs an actual id to be usable after Connect.
      const model=c.kind==='openai'&&res.ok?await res.json().then(d=>d?.data?.find(m=>typeof m?.id==='string')?.id||'').catch(()=>''):'';
      results.push({...c,found:res.ok&&(c.kind!=='openai'||!!model),model});
    }catch{
      // fetch() deliberately does not expose *why* a request failed (plain
      // connection-refused, CORS rejection, and a Chrome Private Network
      // Access preflight block are all indistinguishable TypeErrors) — so
      // this cannot claim to know which one happened, only that this
      // candidate didn't respond.
      results.push({...c,found:false});
    }
  }
  return results;
}

// ── METADATA LOOKUPS ─────────────────────────────────────────────────────
// Set right before lookupMetadata/lookupBarcode resolve to a "not found"
// result, so callers can show a specific reason instead of a generic toast.
let _lastLookupFailure = null;
export function getLastLookupFailure(){ return _lastLookupFailure; }

function describeServerReasons(reasons, sources){
  if (!reasons) return null;
  const parts = [];
  sources.forEach(([key, label]) => {
    const r = reasons[key];
    if (r === 'not_configured') parts.push(`no ${label} key set`);
    else if (r && r !== 'ok' && r !== 'skipped' && r !== 'no_match') parts.push(`${label} ${r}`);
  });
  return parts.length ? parts.join(', ') : null;
}

export async function lookupMetadata(title){
  const prompt=`You are a movie/TV database and VHS collectibles expert. For the title: ${JSON.stringify(title)}
Return ONLY a JSON object with these fields (omit any you are unsure about):
{"year":"1984","label":"Orion Pictures","format":"VHS","value_low":"8","value_high":"25"}
The label is the original VHS distributor or studio.
value_low/value_high are estimated USD resale ranges for a VHS in good condition.
Rough guide: common mainstream $1-5, out-of-print/cult $5-30, horror/SOV/anime/rare $20-100+.
Return {} if completely unknown.`;

  let claudeResult=null;
  let claudeReason = apiKey ? 'ok' : 'not_configured';
  if(apiKey){
    try{
      const res=await fetch('https://api.anthropic.com/v1/messages',{
        method:'POST',
        headers:{'x-api-key':apiKey,'anthropic-version':'2023-06-01','anthropic-dangerous-direct-browser-access':'true','content-type':'application/json'},
        body:JSON.stringify({model:'claude-sonnet-4-6',max_tokens:150,messages:[{role:'user',content:prompt}]})
      });
      if(res.ok){const d=await res.json();claudeResult=parseJsonObj(d.content?.[0]?.text||'{}')||null;}
      else claudeReason = `error (HTTP ${res.status})`;
    }catch(e){claudeReason='unreachable';console.warn('Lookup (Claude):',e);}
  }

  // Call server for metadata enrichment using selected provider (OMDb or TMDb)
  let serverResult=null;
  let serverReasons=null;
  let dailyLimit=null;
  try{
    const hdrs={};
    if (apiProvider === 'tmdb' && tmdbKey) {
      hdrs['x-tmdb-key'] = tmdbKey;
    } else if (apiProvider === 'omdb' && omdbKey) {
      hdrs['x-omdb-key'] = omdbKey;
    }
    const r=await fetch(`/api/lookup?title=${encodeURIComponent(title)}&provider=${apiProvider}`,{signal:AbortSignal.timeout(35000),headers:hdrs});
    if(r.ok){
      const d=await r.json();
      if(d&&!d.error&&Object.keys(d).length)serverResult=d;
      else if(d&&d.reasons)serverReasons=d.reasons;
    }else if(r.status===429){
      const d=await r.json().catch(()=>null);
      if(d?.error==='daily_limit')dailyLimit=d.message;
    }
  }catch(e){console.warn('Lookup (server):',e);}

  if(!claudeResult&&!serverResult){
    const claudePart = claudeReason!=='ok' ? [['claude', claudeReason==='not_configured'?'not_configured':claudeReason]] : [];
    const reasons = { ...(serverReasons||{}) };
    claudePart.forEach(([k,v])=>{reasons[k]=v;});
    const detail = describeServerReasons(reasons, [['claude','Claude'],['ollama','Ollama'],['omdb','OMDb']]);
    _lastLookupFailure = dailyLimit || (detail ? `No metadata found for "${title}" — ${detail}` : `No metadata found for "${title}"`);
    return null;
  }
  // Claude can still return details after the server refused the lookup, so the
  // limit message stays available for the caller to show.
  _lastLookupFailure = dailyLimit;
  // Merge: Claude supplies value estimates; server/OMDb supplies authoritative metadata + poster
  const merged={...(claudeResult||{}),...{}};
  if(serverResult){
    if(serverResult.imdb_id)merged.imdb_id=serverResult.imdb_id;
    if(serverResult.year)merged.year=serverResult.year;
    if(serverResult.label)merged.label=serverResult.label;
    if(serverResult.poster)merged.poster=serverResult.poster;
  }
  return Object.keys(merged).length?merged:null;
}

export async function lookupBarcode(code){
  try{
    const hdrs={};if(omdbKey)hdrs['x-omdb-key']=omdbKey;
    const res=await fetch(`/api/lookup/barcode/${encodeURIComponent(code)}`,{signal:AbortSignal.timeout(8000),headers:hdrs});
    if(!res.ok){
      const d=await res.json().catch(()=>null);
      const detail = d?.reasons ? describeServerReasons(d.reasons, [['upcitemdb','UPCItemDB'],['openlibrary','Open Library']]) : null;
      _lastLookupFailure = (d?.error==='daily_limit' || d?.error==='rate_limited') ? d.message
        : detail ? `No match for ${code} — ${detail}` : `No match for ${code}`;
      return null;
    }
    _lastLookupFailure = null;
    return await res.json();
  }catch(e){_lastLookupFailure=`Barcode lookup failed: ${e.message}`;return null;}
}
