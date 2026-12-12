// ── UI: ACTIVITY LOG PANEL ───────────────────────────────────────────────
import { esc } from '../inventory.js';

// ── ACTIVITY LOG PANEL ───────────────────────────────────────────────────
(function(){
  const logPanel=document.getElementById('log-panel');
  const logOutput=document.getElementById('log-output');
  const followChk=document.getElementById('log-follow');
  const LEVEL_COLOR={'info':'#888','warn':'#c8a040','error':'#e84040'};
  let sse=null;
  function appendEntry(e){
    const ts=e.ts?esc(e.ts.slice(11,19)):'';
    const color=LEVEL_COLOR[e.level]||'#888';
    const msgEsc=esc(e.msg||'');
    const row=document.createElement('div');
    row.innerHTML=`<span style="color:#444">${ts}</span> <span style="color:${color}">${msgEsc}</span>`;
    logOutput.appendChild(row);
    if(followChk?.checked)logOutput.scrollTop=logOutput.scrollHeight;
    if(logOutput.children.length>300)logOutput.removeChild(logOutput.firstChild);
  }
  function openLogs(){
    logPanel.style.display='flex';
    if(sse)return;
    const es=new EventSource('/api/logs');
    sse=es;
    let _closeTimer=null;
    es.onmessage=e=>{try{appendEntry(JSON.parse(e.data));}catch{}};
    es.onopen=()=>{if(_closeTimer){clearTimeout(_closeTimer);_closeTimer=null;}};
    es.onerror=()=>{if(_closeTimer){clearTimeout(_closeTimer);_closeTimer=null;}_closeTimer=setTimeout(()=>{es.close();if(sse===es)sse=null;_closeTimer=null;},2000);};
  }
  document.getElementById('btn-logs')?.addEventListener('click',openLogs);
  document.getElementById('log-close')?.addEventListener('click',()=>{if(sse){sse.close();sse=null;}});
})();
