// ── UI: CRT TOGGLE AND MOBILE MENU PROXIES ───────────────────────────────
import { closeDrawer } from './nav.js';

// ── CRT SCANLINES TOGGLE ─────────────────────────────────────────────────
(function(){
  const btn=document.getElementById('btn-crt');
  function setCrt(on){
    document.body.classList.toggle('crt-on',on);
    btn.classList.toggle('active',on);
    localStorage.setItem('vhs-crt',on?'1':'');
  }
  if(localStorage.getItem('vhs-crt')==='1')setCrt(true);
  btn.addEventListener('click',()=>setCrt(!document.body.classList.contains('crt-on')));
})();

document.getElementById('btn-import-mob')?.addEventListener('click',()=>{closeDrawer();document.getElementById('import-input').click();});
document.getElementById('btn-revalidate-mob')?.addEventListener('click',()=>{closeDrawer();document.getElementById('btn-revalidate').click();});
document.getElementById('btn-export-mob')?.addEventListener('click',e=>{
  e.stopPropagation();
  document.getElementById('exp-dd-mob').classList.toggle('open');
});
[['exp-json-mob','exp-json'],['exp-csv-mob','exp-csv'],['exp-sell-mob','exp-sell'],['exp-drafts-mob','exp-drafts'],['exp-print-mob','exp-print']].forEach(([mob,desk])=>{
  document.getElementById(mob)?.addEventListener('click',()=>{closeDrawer();document.getElementById(desk)?.click();});
});
