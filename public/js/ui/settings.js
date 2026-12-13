// ── UI: SETTINGS MODAL AND LOCAL AI DISCOVERY ────────────────────────────
import { esc } from '../inventory.js';
import { toast } from '../utils.js';
import { apiKey, omdbKey, tmdbKey, apiProvider, ollamaUrl, ollamaModel, fastMode, localAiUrl, setApiKey, setOmdbKey, setTmdbKey, setApiProvider, setOllamaUrl, setOllamaModel, setFastMode, setLocalAiUrl, setLocalAiModel, setVisionBackend, setVisionModel } from '../state.js';
import { checkOllama, updateAiBadge, findLocalAI, checkVisionBackends, populateVisionSelector, parseVisionSelection } from '../ai.js';
import { isAuthEnabled, getUser } from '../auth.js';

function isSelfHosted() {
  return location.protocol === 'file:' ||
    /^(localhost|127\.|\[::1\]|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)|\.local$/.test(location.hostname);
}

// ── SETTINGS MODAL ───────────────────────────────────────────────────────
document.getElementById('btn-settings').addEventListener('click',()=>{
  document.getElementById('s-apikey').value=apiKey;
  document.getElementById('s-omdb-key').value=omdbKey;
  document.getElementById('s-tmdb-key').value=tmdbKey;
  document.getElementById('s-api-provider').value=apiProvider;
  document.getElementById('s-ollama-url').value=ollamaUrl;
  document.getElementById('s-ollama-model').value=ollamaModel;
  document.getElementById('s-fast-mode').checked=fastMode;
  // Self-hosting options stay collapsed on a hosted site.
  document.getElementById('s-advanced').open=isSelfHosted();
  const visionSelEl=document.getElementById('s-vision-backend');
  if(visionSelEl)delete visionSelEl.dataset.touched;
  populateVisionSelector();
  if(isAuthEnabled()&&!getUser()){
    // Both checks need a session: say so instead of calling them.
    document.getElementById('vision-backend-status').textContent='Sign in to see scan options.';
    document.getElementById('ollama-dot').className='ai-dot off';
    document.getElementById('ollama-status-text').textContent='Sign in to check';
  }else{
    checkOllama();
    // Don't clobber a choice made while discovery is still in flight.
    checkVisionBackends().then(()=>populateVisionSelector(undefined,undefined,visionSelEl?.dataset.touched?visionSelEl.value:null));
  }
  const localAiResults=document.getElementById('local-ai-results');
  if(localAiResults){
    if(localAiUrl){localAiResults.style.display='block';localAiResults.textContent=`Connected to local AI at ${localAiUrl}`;}
    else{localAiResults.style.display='none';localAiResults.textContent='';}
  }
  document.getElementById('m-settings').style.display='flex';
});
document.getElementById('s-vision-backend')?.addEventListener('change',e=>{e.target.dataset.touched='1';});
document.getElementById('s-cancel').addEventListener('click',()=>document.getElementById('m-settings').style.display='none');
document.getElementById('s-save').addEventListener('click',()=>{
  const newKey=document.getElementById('s-apikey').value.trim();
  const newOmdb=document.getElementById('s-omdb-key').value.trim();
  const newTmdb=document.getElementById('s-tmdb-key').value.trim();
  const newProvider=document.getElementById('s-api-provider').value;
  const newUrl=document.getElementById('s-ollama-url').value.trim()||(location.protocol==='file:'?'http://localhost:11434':'/api/ollama');
  const newModel=document.getElementById('s-ollama-model').value;
  const newFast=document.getElementById('s-fast-mode').checked;
  const visionSel=document.getElementById('s-vision-backend');
  // Only persist the scan backend when the user actually changed it, so a
  // failed or partial discovery can't overwrite the saved choice.
  if(visionSel&&visionSel.dataset.touched){
    const {backend,model}=parseVisionSelection(visionSel.value);
    setVisionBackend(backend);setVisionModel(model);
    localStorage.setItem('vhs-vision-backend',backend);
    model?localStorage.setItem('vhs-vision-model',model):localStorage.removeItem('vhs-vision-model');
  }
  setApiKey(newKey); setOmdbKey(newOmdb); setTmdbKey(newTmdb); setApiProvider(newProvider); setOllamaUrl(newUrl); setOllamaModel(newModel); setFastMode(newFast);
  newKey?localStorage.setItem('vhs-apikey',newKey):localStorage.removeItem('vhs-apikey'); // codeql[js/clear-text-storage-of-sensitive-data]
  newOmdb?localStorage.setItem('vhs-omdb-key',newOmdb):localStorage.removeItem('vhs-omdb-key'); // codeql[js/clear-text-storage-of-sensitive-data]
  newTmdb?localStorage.setItem('vhs-tmdb-key',newTmdb):localStorage.removeItem('vhs-tmdb-key'); // codeql[js/clear-text-storage-of-sensitive-data]
  localStorage.setItem('vhs-api-provider',newProvider);
  localStorage.setItem('vhs-ollama-url',newUrl);
  localStorage.setItem('vhs-ollama-model',newModel);
  localStorage.setItem('vhs-fast-mode',String(newFast));
  updateAiBadge();
  document.getElementById('m-settings').style.display='none';
});

// Test lookup button in settings
document.getElementById('s-test-lookup')?.addEventListener('click', async () => {
  const btn = document.getElementById('s-test-lookup');
  const resultEl = document.getElementById('s-test-result');
  const provider = document.getElementById('s-api-provider').value;
  const omdbKey = document.getElementById('s-omdb-key').value.trim();
  const tmdbKey = document.getElementById('s-tmdb-key').value.trim();
  
  if ((provider === 'omdb' && !omdbKey) || (provider === 'tmdb' && !tmdbKey)) {
    resultEl.textContent = `No ${provider.toUpperCase()} key set`;
    resultEl.style.color = 'var(--yellow)';
    return;
  }
  
  btn.disabled = true;
  btn.textContent = '🔍 Testing…';
  resultEl.textContent = '';
  
  try {
    const res = await fetch(`/api/lookup?title=The%20Matrix&provider=${provider}`, {
      headers: provider === 'tmdb' ? { 'x-tmdb-key': tmdbKey } : { 'x-omdb-key': omdbKey }
    });
    const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    if (data.error) {
      resultEl.textContent = `Failed: ${data.reasons ? JSON.stringify(data.reasons) : data.message || data.error}`;
      resultEl.style.color = 'var(--red)';
    } else {
      resultEl.textContent = `OK: ${data.year || '?'} · ${data.label || '?'} · IMDB: ${data.imdb_id || 'none'}`;
      resultEl.style.color = 'var(--green)';
    }
  } catch (e) {
    resultEl.textContent = `Error: ${e.message}`;
    resultEl.style.color = 'var(--red)';
  } finally {
    btn.disabled = false;
    btn.textContent = '🔍 Test Lookup';
  }
});

// ── FIND LOCAL AI (Priority 3b) ──────────────────────────────────────────
document.getElementById('btn-find-local-ai')?.addEventListener('click', async () => {
  const btn = document.getElementById('btn-find-local-ai');
  const resultsEl = document.getElementById('local-ai-results');
  const customUrl = document.getElementById('s-local-ai-custom')?.value.trim() || '';
  const orig = btn.textContent;
  btn.disabled = true; btn.textContent = '🔎 Searching…';
  resultsEl.style.display = 'block';
  resultsEl.innerHTML = 'Checking known local endpoints…';
  try {
    const results = await findLocalAI(customUrl);
    const rejected = results.find(r => r.rejected);
    const found = results.filter(r => r.found);
    resultsEl.innerHTML = '';
    if (rejected) {
      const warn = document.createElement('div');
      warn.style.cssText = 'color:var(--yellow);margin-bottom:6px';
      warn.textContent = `"${rejected.url}" was not checked — custom URLs must be a loopback address (localhost/127.0.0.1). Captured photos are sent to whatever this connects to, so non-local hosts are refused.`;
      resultsEl.appendChild(warn);
    }
    if (!found.length) {
      const msg = document.createElement('div');
      msg.textContent = 'No local AI responded. Either nothing is running on these ports, or your browser blocked the connection for security ' +
        "(Chrome enforces Private Network Access checks that most local AI servers don't yet answer — Firefox does not enforce this, so it's worth trying there). " +
        'You can also enter a custom URL above and try again.';
      resultsEl.appendChild(msg);
      return;
    }
    found.forEach(r => {
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;align-items:center;gap:8px;margin-top:4px';
      const modelPart = r.model ? ` (${esc(r.model)})` : '';
      row.innerHTML = `<span style="color:var(--green)">✓ ${esc(r.label)} found at ${esc(r.url)}${modelPart}</span>`;
      const connectBtn = document.createElement('button');
      connectBtn.className = 'hbtn';
      connectBtn.style.cssText = 'font-size:11px;padding:4px 9px';
      connectBtn.textContent = 'Connect';
      connectBtn.addEventListener('click', () => {
        if (r.kind === 'ollama') {
          document.getElementById('s-ollama-url').value = r.url;
          setOllamaUrl(r.url);
          localStorage.setItem('vhs-ollama-url', r.url);
          checkOllama();
        } else {
          setLocalAiUrl(r.url);
          setLocalAiModel(r.model || '');
          localStorage.setItem('vhs-local-ai-url', r.url);
          localStorage.setItem('vhs-local-ai-model', r.model || '');
        }
        updateAiBadge();
        connectBtn.textContent = '✓ Connected';
        connectBtn.disabled = true;
        toast(`Connected to ${r.label} at ${r.url}`, 'ok');
      });
      row.appendChild(connectBtn);
      resultsEl.appendChild(row);
    });
  } finally {
    btn.disabled = false; btn.textContent = orig;
  }
});
if (localAiUrl) {
  const customInput = document.getElementById('s-local-ai-custom');
  if (customInput) customInput.value = localAiUrl;
}
