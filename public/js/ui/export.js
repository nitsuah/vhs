// ── UI: EXPORT, SELL DRAFTS, PRICE TAGS, PRINT ───────────────────────────
import { inventory, getFiltered, esc } from '../inventory.js';
import { toast, dl } from '../utils.js';

function csvCell(v) {
  const s = String(v ?? '');
  return `"${(/^[=+\-@]/.test(s) ? '\t' + s : s).replace(/"/g, '""')}"`;
}

// ── EXPORT ───────────────────────────────────────────────────────────────
document.getElementById('btn-export').addEventListener('click',e=>{e.stopPropagation();document.getElementById('exp-dd').classList.toggle('on');});
document.addEventListener('click',()=>document.getElementById('exp-dd').classList.remove('on'));
document.getElementById('exp-json').addEventListener('click',()=>{
  const data=inventory.map(t=>({
    id:t.id,title:t.title,year:t.year||'',label:t.label||'',
    format:t.format||'VHS',condition:t.condition||'',condition_notes:t.condition_notes||'',
    barcode:t.barcode||'',tags:t.tags||[],status:t.status,scanned_at:t.scanned_at,
    value_low:t.value_low||'',value_high:t.value_high||'',imdb_id:t.imdb_id||'',
    photos:t.photos||[],photo_thumbnail:t.photo_thumbnail||'',
    photo_face:t.photo_face||null,photo_spine:t.photo_spine||null,
    photo_crop:t.photo_crop||null,
  }));
  dl(JSON.stringify(data,null,2),'vhs-inventory.json','application/json');
  document.getElementById('exp-dd').classList.remove('on');
});
document.getElementById('exp-csv').addEventListener('click',()=>{
  const cols=['id','title','year','label','format','condition','condition_notes','barcode','value_low','value_high','status','scanned_at'];
  const csv=[cols.join(','),...inventory.map(t=>cols.map(c=>csvCell(t[c])).join(','))].join('\n');
  dl(csv,'vhs-inventory.csv','text/csv');
  document.getElementById('exp-dd').classList.remove('on');
});
document.getElementById('exp-sell').addEventListener('click',()=>{
  const forSale=inventory.filter(t=>t.status==='for_sale');
  if(!forSale.length){alert('No tapes marked For Sale.');return;}
  const condMap={great:'Like New',good:'Good',fair:'Acceptable',poor:'For Parts or Not Working'};
  const cols=['Title','Year','Label','Format','Condition','Notes','Barcode','Est. Low ($)','Est. High ($)','eBay Condition'];
  const rows=forSale.map(t=>[
    t.title,t.year||'',t.label||'',t.format||'VHS',t.condition||'',
    t.condition_notes||'',t.barcode||'',t.value_low||'',t.value_high||'',
    condMap[t.condition]||''
  ].map(csvCell).join(','));
  dl([cols.map(c=>`"${c}"`).join(','),...rows].join('\n'),'vhs-for-sale.csv','text/csv');
  document.getElementById('exp-dd').classList.remove('on');
});
// ── SELL QUEUE: eBay/Mercari draft template generator ───────────────────
// One-command generator for `for_sale` tapes — produces a ready-to-paste
// title + description + suggested price per tape, so listing on eBay or
// Mercari is copy/paste rather than retyping from the collection.
// `condition` is a physical-condition grade only (like-new/good/fair/poor) —
// there's no recorded playback test-status field on a tape, so the wording
// here must not claim "tested and working". Listing a tape as tested when
// it hasn't actually been played is a real return/dispute risk, not just a
// wording nitpick.
const CONDITION_WORDING = {
  great: 'Like new, minimal wear.',
  good: 'Good used condition, normal shelf wear.',
  fair: 'Fair condition, visible wear (see photos).',
  poor: 'For parts/not working, or heavy wear — sold as-is.',
};
function buildSellDraft(t) {
  const bits = [t.title, t.year, t.label].filter(Boolean).join(' ');
  const title = `${bits}${t.format && t.format !== 'VHS' ? ` (${t.format})` : ' VHS'}`.slice(0, 80);
  const price = t.value_low && t.value_high ? `$${t.value_low}–$${t.value_high}`
    : t.value_low ? `$${t.value_low}` : t.value_high ? `$${t.value_high}` : 'price TBD — see comps';
  const cond = CONDITION_WORDING[t.condition] || CONDITION_WORDING.good;
  const tagLine = (t.tags || []).length ? `\nTags: ${t.tags.join(', ')}` : '';
  const notesLine = t.condition_notes ? `\nNotes: ${t.condition_notes}` : '';
  const desc = `${t.title}${t.year ? ` (${t.year})` : ''}${t.label ? ` — ${t.label}` : ''}\n`
    + `${cond}\nSuggested price: ${price}${tagLine}${notesLine}\n`
    + `From a smoke-free home. Ships securely, fast combined shipping on multiple tapes.`;
  return { id: t.id, title, desc, price };
}
document.getElementById('exp-drafts')?.addEventListener('click', () => {
  const forSale = inventory.filter(t => t.status === 'for_sale');
  if (!forSale.length) { toast('No tapes marked For Sale', 'err'); document.getElementById('exp-dd').classList.remove('on'); return; }
  const drafts = forSale.map(buildSellDraft);
  const cards = drafts.map(d => `<div class="draft-card">
    <div class="draft-id">${esc(d.id)}</div>
    <div class="draft-title">${esc(d.title)}</div>
    <pre class="draft-desc">${esc(d.desc)}</pre>
    <button class="draft-copy" data-id="${esc(d.id)}">📋 Copy listing text</button>
  </div>`).join('');
  const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Sell Drafts</title>
<style>body{font-family:system-ui,sans-serif;margin:24px;color:#222;background:#f7f7f7}
h1{margin-bottom:2px}p{color:#777;font-size:13px;margin-bottom:18px}
.grid{display:flex;flex-direction:column;gap:14px;max-width:760px}
.draft-card{background:#fff;border:1px solid #ddd;border-radius:8px;padding:14px 16px}
.draft-id{font-family:monospace;font-size:10px;color:#999;margin-bottom:4px}
.draft-title{font-weight:700;font-size:14px;margin-bottom:8px}
.draft-desc{white-space:pre-wrap;font-family:inherit;font-size:12.5px;background:#fafafa;border:1px solid #eee;border-radius:5px;padding:8px 10px;margin:0 0 8px}
.draft-copy{padding:6px 12px;background:#222;color:#fff;border:none;border-radius:5px;cursor:pointer;font-size:12px}
.draft-copy.copied{background:#2a7}
@media print{.draft-copy{display:none}}</style></head>
<body><h1>Sell Drafts</h1><p>${drafts.length} tape${drafts.length !== 1 ? 's' : ''} marked For Sale — copy each listing into eBay or Mercari.</p>
<div class="grid">${cards}</div>
<script>
function fallbackCopy(text){
  var ta = document.createElement('textarea');
  ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta); ta.focus(); ta.select();
  var ok = false;
  try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
  document.body.removeChild(ta);
  return ok;
}
document.querySelectorAll('.draft-copy').forEach(function(btn){
  btn.addEventListener('click', function(){
    var card = btn.closest('.draft-card');
    var text = card.querySelector('.draft-title').textContent + '\\n\\n' + card.querySelector('.draft-desc').textContent;
    function flash(ok){
      btn.textContent = ok ? '✓ Copied' : '✗ Copy failed — select text manually';
      btn.classList.toggle('copied', ok);
      setTimeout(function(){ btn.textContent = '📋 Copy listing text'; btn.classList.remove('copied'); }, 1800);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function(){ flash(true); }, function(){ flash(fallbackCopy(text)); });
    } else {
      flash(fallbackCopy(text));
    }
  });
});
</script>
</body></html>`;
  const w = window.open('', '_blank'); if (w) { w.document.write(html); w.document.close(); }
  document.getElementById('exp-dd').classList.remove('on');
});

document.getElementById('exp-tags')?.addEventListener('click',()=>{

  const items=inventory.filter(t=>t.status==='for_sale');
  if(!items.length){toast('No tapes marked For Sale','err');document.getElementById('exp-dd').classList.remove('on');return;}
  const tags=items.map(t=>{
    const price=t.value_low&&t.value_high?`$${esc(t.value_low)}–$${esc(t.value_high)}`:t.value_low?`$${esc(t.value_low)}`:t.value_high?`$${esc(t.value_high)}`:'$________';
    const meta=[t.year,t.label,t.condition].filter(Boolean).join(' · ');
    return `<div class="tag"><div class="t-title">${esc(t.title)}</div>${meta?`<div class="t-meta">${esc(meta)}</div>`:''}<div class="t-price">${price}</div><div class="t-id">${esc(t.id)}</div></div>`;
  }).join('');
  const html=`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Price Tags</title>
<style>@page{size:letter;margin:.4in}body{font-family:Arial,sans-serif;margin:0}
button{margin-bottom:12px;padding:7px 18px;background:#222;color:#fff;border:none;border-radius:5px;cursor:pointer;font-size:13px}
.grid{display:flex;flex-wrap:wrap;gap:8px}.tag{width:2.4in;border:1.5px dashed #aaa;padding:9px 11px;box-sizing:border-box;break-inside:avoid}
.t-title{font-size:13px;font-weight:700;line-height:1.3;margin-bottom:3px}.t-meta{font-size:10px;color:#666;margin-bottom:6px}
.t-price{font-size:22px;font-weight:900;color:#111}.t-id{font-size:9px;color:#bbb;margin-top:4px}
@media print{button{display:none}}</style></head>
<body><button onclick="window.print()">🖨 Print</button><div class="grid">${tags}</div></body></html>`;
  const w=window.open('','_blank');if(w){w.document.write(html);w.document.close();}
  document.getElementById('exp-dd').classList.remove('on');
});
document.getElementById('exp-print').addEventListener('click',()=>{
  const items=getFiltered();
  const condBadge={great:'✅ Great',good:'👍 Good',fair:'⚠️ Fair',poor:'❌ Poor'};
  const rows=items.map((t,i)=>`<tr style="background:${i%2?'#f9f9f9':'#fff'}">
    <td style="padding:6px 10px;font-family:monospace;font-size:11px;color:#666">${esc(t.id)}</td>
    <td style="padding:6px 10px;font-weight:600">${esc(t.title)}</td>
    <td style="padding:6px 10px;color:#555">${esc(t.year)}</td>
    <td style="padding:6px 10px;color:#555">${esc(t.label)}</td>
    <td style="padding:6px 10px">${condBadge[t.condition]||esc(t.condition)}</td>
    <td style="padding:6px 10px;color:#2a7">${(t.value_low||t.value_high)?`$${esc(t.value_low||'?')}–$${esc(t.value_high||'?')}`:''}</td>
    <td style="padding:6px 10px;font-size:11px;color:#777">${esc((t.tags||[]).join(', '))}</td>
  </tr>`).join('');
  const html=`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>VHS Inventory</title>
<style>body{font-family:system-ui,sans-serif;margin:30px;color:#222}h1{margin-bottom:4px}p{color:#777;font-size:13px;margin-bottom:20px}
table{width:100%;border-collapse:collapse;font-size:13px}th{background:#222;color:#fff;padding:8px 10px;text-align:left}
tr:hover{background:#f0f0f0!important}@media print{button{display:none}}</style></head>
<body><h1>VHS Collection</h1><p>Exported ${new Date().toLocaleDateString()} · ${items.length} tape${items.length!==1?'s':''}</p>
<button onclick="window.print()" style="margin-bottom:16px;padding:8px 18px;background:#222;color:#fff;border:none;border-radius:6px;cursor:pointer;font-size:13px">🖨 Print</button>
<table><tr><th>ID</th><th>Title</th><th>Year</th><th>Label</th><th>Condition</th><th>Est. Value</th><th>Tags</th></tr>${rows}</table></body></html>`;
  const w=window.open('','_blank');if(w){w.document.write(html);w.document.close();}
  document.getElementById('exp-dd').classList.remove('on');
});
