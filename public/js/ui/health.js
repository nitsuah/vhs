// ── UI: SYSTEM HEALTH PANEL ──────────────────────────────────────────────
import { setDbDot } from '../db.js';
import { closeDrawer } from './nav.js';

// ── SYSTEM HEALTH PANEL ───────────────────────────────────────────────────
async function runHealthCheck(){
  const dbDotEl=document.getElementById('health-db-dot');
  const dbMsg=document.getElementById('health-db-msg');
  const ollamaDotEl=document.getElementById('health-ollama-dot');
  const ollamaMsg=document.getElementById('health-ollama-msg');
  const remedEl=document.getElementById('health-remediation');
  const tsEl=document.getElementById('health-ts');
  dbDotEl.className='ai-dot spin2';dbMsg.textContent='Checking…';
  const visionDotEl=document.getElementById('health-vision-dot');
  const visionMsg=document.getElementById('health-vision-msg');
  ollamaDotEl.className='ai-dot spin2';ollamaMsg.textContent='Checking…';
  if(visionDotEl){visionDotEl.className='ai-dot spin2';visionMsg.textContent='Checking…';}
  remedEl.style.display='none';
  try{
    const h=await fetch('/api/health',{signal:AbortSignal.timeout(8000)}).then(r=>r.json());
    if(h.db==='ok'){dbDotEl.className='ai-dot ok';dbMsg.textContent='Connected to Neon';}
    else{dbDotEl.className='ai-dot off';dbMsg.textContent='Error: '+(h.dbError||'unknown');}
    if(h.ollama==='ok'){
      ollamaDotEl.className='ai-dot ok';
      const models=(h.ollamaModels||[]).join(', ')||'(no models pulled)';
      ollamaMsg.textContent='Connected · '+models;
    }else{
      ollamaDotEl.className='ai-dot off';
      ollamaMsg.textContent='Unreachable: '+(h.ollamaError||'unknown');
    }
    const v=h.vision||{};
    if(visionDotEl){
      if(v.workersAi==='ok'){
        visionDotEl.className='ai-dot ok';
        const left=(v.scansToday!==null&&v.scansToday!==undefined)?` · ${Math.max(0,(v.scanCap||0)-v.scansToday)}/${v.scanCap} free scans left today`:'';
        visionMsg.textContent=`Ready · ${v.model||'Llama 3.2 Vision'}${left}`;
      }else if(v.workersAi==='capped'){
        visionDotEl.className='ai-dot off';visionMsg.textContent=`Daily free cap of ${v.scanCap} scans reached — resets 00:00 UTC`;
      }else{
        visionDotEl.className='ai-dot off';visionMsg.textContent='Not available here (Cloudflare deployment only)';
      }
    }
    const remeds=[];
    if(h.db!=='ok')remeds.push('• DB: Check DATABASE_URL in .env and that Neon is reachable.');
    if(h.ollama!=='ok'&&v.workersAi!=='ok')remeds.push('• Ollama: Ensure the ollama container is running. Pull a model with "ollama pull llava:7b".');
    if(remeds.length){remedEl.style.display='';remedEl.innerHTML=remeds.join('<br>');}
    if(h.ts)tsEl.textContent='Checked '+new Date(h.ts).toLocaleTimeString();
    setDbDot(h.db==='ok'?'ok':'err');
  }catch(e){
    dbDotEl.className='ai-dot off';dbMsg.textContent='Health check failed: '+e.message;
    ollamaDotEl.className='ai-dot off';ollamaMsg.textContent='Could not reach server';
    if(visionDotEl){visionDotEl.className='ai-dot off';visionMsg.textContent='Could not reach server';}
    remedEl.style.display='';remedEl.textContent='• Server may be down or unreachable. Try refreshing the page.';
  }
}
document.getElementById('btn-health')?.addEventListener('click',()=>{
  closeDrawer();
  document.getElementById('m-health').style.display='flex';
  runHealthCheck();
});
document.getElementById('health-retry')?.addEventListener('click',runHealthCheck);
document.getElementById('health-close')?.addEventListener('click',()=>document.getElementById('m-health').style.display='none');
