// ── UI: COLLECTION IMPORT ────────────────────────────────────────────────
import { inventory, renderInv, updateCount } from '../inventory.js';
import { dbAdd, nextId } from '../db.js';
import { toast } from '../utils.js';

// ── IMPORT ────────────────────────────────────────────────────────────────
document.getElementById('btn-import').addEventListener('click',()=>document.getElementById('import-input').click());
document.getElementById('import-input').setAttribute('accept','.json,.csv');
function parseImportCsv(text){
  const lines=text.trim().split(/\r?\n/);if(lines.length<2)return[];
  const headers=lines[0].split(',').map(h=>h.replace(/^"|"$/g,'').trim());
  return lines.slice(1).map(line=>{
    const vals=[];let cur='',inQ=false;
    for(let i=0;i<line.length;i++){
      const c=line[i];
      if(c==='"'){if(inQ&&line[i+1]==='"'){cur+='"';i++;}else inQ=!inQ;}
      else if(c===','&&!inQ){vals.push(cur);cur='';}
      else cur+=c;
    }
    vals.push(cur);
    const obj={};
    headers.forEach((h,i)=>obj[h]=vals[i]||'');
    return {
      id:obj['id']||obj['ID']||'',title:obj['title']||obj['Title']||'',
      year:obj['year']||obj['Year']||'',label:obj['label']||obj['Label']||'',
      format:obj['format']||obj['Format']||'VHS',condition:obj['condition']||obj['Condition']||'great',
      condition_notes:obj['condition_notes']||obj['Notes']||'',
      status:(obj['status']||obj['Status']||'in_collection').toLowerCase().replace(/\s+/g,'_'),
      barcode:obj['barcode']||obj['Barcode']||'',
      value_low:obj['value_low']||obj['Est. Low ($)']||'',
      value_high:obj['value_high']||obj['Est. High ($)']||'',
      tags:[],photos:[],photo_thumbnail:'',photo_face:null,photo_spine:null,
      scanned_at:obj['scanned_at']||new Date().toISOString(),
    };
  }).filter(r=>r.title);
}
document.getElementById('import-input').addEventListener('change',async e=>{
  const file=e.target.files[0];if(!file)return;
  try{
    const text=await file.text();
    let data;
    if(file.name.endsWith('.csv')){
      data=parseImportCsv(text);
    }else{
      data=JSON.parse(text);
      if(!Array.isArray(data))throw new Error('Expected a JSON array');
    }
    const existingIds=new Set(inventory.map(t=>t.id));
    let added=0,skipped=0;
    for(const item of data){
      if(!item.title){skipped++;continue;}
      if(existingIds.has(item.id)){skipped++;continue;}
      const rec={
        id:item.id||await nextId(),
        title:item.title||'',year:item.year||'',label:item.label||'',
        format:item.format||'VHS',condition:item.condition||'great',
        condition_notes:item.condition_notes||'',status:item.status||'in_collection',
        barcode:item.barcode||'',tags:item.tags||[],
        value_low:item.value_low||'',value_high:item.value_high||'',
        imdb_id:item.imdb_id||'',
        photos:item.photos||[],photo_thumbnail:item.photo_thumbnail||'',
        photo_face:item.photo_face||null,photo_spine:item.photo_spine||null,
        photo_crop:item.photo_crop||null,
        scanned_at:item.scanned_at||new Date().toISOString(),
      };
      await dbAdd(rec);inventory.push(rec);existingIds.add(rec.id);added++;
    }
    renderInv();updateCount();
    toast(`Imported ${added} tape${added!==1?'s':''}${skipped?` (${skipped} skipped)`:''}`, added?'ok':'');
  }catch(err){
    toast('Import failed: '+err.message,'err',5000);
  }
  e.target.value='';
});
