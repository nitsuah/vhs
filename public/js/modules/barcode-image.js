// ── BARCODE IMAGE HELPERS ─────────────────────────────────────────────────────
// Pure canvas/DOM helpers for barcode decoding (no module state), split out of camera.js.

export function bcAdaptiveThreshold(imgData){
  const d=imgData.data,n=d.length;
  let sum=0;
  for(let i=0;i<n;i+=4)sum+=d[i];
  const mean=sum/(n/4);
  for(let i=0;i<n;i+=4){const v=d[i]<mean?0:255;d[i]=d[i+1]=d[i+2]=v;}
  return imgData;
}

export function bcSharpen(imgData){
  const w=imgData.width,h=imgData.height,d=imgData.data;
  const src=new Uint8ClampedArray(d);
  const k=[0,-1,0,-1,5,-1,0,-1,0];
  for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++)for(let c=0;c<3;c++){
    let v=0;
    for(let ky=-1;ky<=1;ky++)for(let kx=-1;kx<=1;kx++)
      v+=src[((y+ky)*w+(x+kx))*4+c]*k[(ky+1)*3+(kx+1)];
    d[(y*w+x)*4+c]=Math.max(0,Math.min(255,v));
  }
  return imgData;
}

export function flashBcTarget(){
  const t=document.getElementById('bc-target');
  if(!t)return;
  t.classList.remove('hit');
  void t.offsetWidth;
  t.classList.add('hit');
  setTimeout(()=>t.classList.remove('hit'),500);
}

export function buildBcVariantFromSrc(src,vw,vh,v){
  const scale=v===1?2:1;
  const c=document.createElement('canvas');
  c.width=vw*scale;c.height=vh*scale;
  const ctx=c.getContext('2d');
  if(v===0){
    ctx.filter='grayscale(100%) contrast(220%) brightness(110%)';
    ctx.drawImage(src,0,0,c.width,c.height);
  }else if(v===1){
    ctx.filter='grayscale(100%) contrast(300%) brightness(108%)';
    ctx.drawImage(src,0,0,c.width,c.height);
  }else if(v===2){
    ctx.filter='grayscale(100%)';
    ctx.drawImage(src,0,0,c.width,c.height);
    ctx.putImageData(bcAdaptiveThreshold(ctx.getImageData(0,0,c.width,c.height)),0,0);
  }else{
    ctx.filter='grayscale(100%)';
    ctx.drawImage(src,0,0,c.width,c.height);
    ctx.putImageData(bcAdaptiveThreshold(bcSharpen(ctx.getImageData(0,0,c.width,c.height))),0,0);
  }
  return c;
}
