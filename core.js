export const clamp=(v,a=0,b=100)=>Math.max(a,Math.min(b,v));
export function laplacianVariance(gray,w,h){
  if(w<3||h<3)return 0;let n=0,sum=0,sum2=0;
  for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
    const i=y*w+x,v=gray[i-1]+gray[i+1]+gray[i-w]+gray[i+w]-4*gray[i];
    n++;sum+=v;sum2+=v*v;
  }
  const mean=sum/n;return Math.max(0,sum2/n-mean*mean);
}
export function imageStats(rgba,w,h){
  const gray=new Float32Array(w*h);let lum=0,lum2=0,sat=0,clip=0;
  for(let i=0,p=0;i<rgba.length;i+=4,p++){
    const r=rgba[i],g=rgba[i+1],b=rgba[i+2],y=.2126*r+.7152*g+.0722*b;
    gray[p]=y;lum+=y;lum2+=y*y;sat+=(Math.max(r,g,b)-Math.min(r,g,b));
    if(y<8||y>247)clip++;
  }
  const n=w*h,mean=lum/n;
  return{gray,mean,contrast:Math.sqrt(Math.max(0,lum2/n-mean*mean)),saturation:sat/n,clipped:clip/n,sharpness:laplacianVariance(gray,w,h)};
}
export function classifyPhoto(score,sensitivity=50){
  const threshold=55+clamp(sensitivity)*1.7; // 55..225 on 512px analysis
  if(score>=threshold*1.8)return'boa';
  if(score>=threshold)return'revisar';
  return'desfocada';
}
export function autoPreset(stats,controls={}){
  const sharp=clamp(controls.sharpness??70),noise=clamp(controls.noise??45),face=clamp(controls.face??65);
  const blurNeed=clamp(100-Math.sqrt(stats.sharpness)*7);
  return{
    // balanceamento automático: escura clareia, clara escurece, mirando o brilho do meio sem estourar
    exposure:clamp((125-stats.mean)*.8,-68,68),
    contrast:clamp((56-stats.contrast)*.5,-15,30),
    saturation:clamp((42-stats.saturation)*.35,-8,22),
    sharpen:clamp((18+blurNeed*.72)*(sharp/70),0,100),
    denoise:clamp(noise*(stats.mean<95?1:.62),0,100),
    face:face,
    blurNeed
  };
}
const crcTable=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;t[n]=c>>>0}return t})();
export function crc32(bytes){let c=0xffffffff;for(const b of bytes)c=crcTable[(c^b)&255]^(c>>>8);return(c^0xffffffff)>>>0}
export async function zipStore(entries){
  const enc=new TextEncoder(),parts=[],central=[];let offset=0;
  for(const e of entries){
    const name=enc.encode(e.name),data=e.data instanceof Uint8Array?e.data:new Uint8Array(await e.data.arrayBuffer()),crc=crc32(data);
    const head=new DataView(new ArrayBuffer(30));
    head.setUint32(0,0x04034b50,true);head.setUint16(4,20,true);head.setUint16(6,0x0800,true);
    head.setUint32(14,crc,true);head.setUint32(18,data.length,true);head.setUint32(22,data.length,true);head.setUint16(26,name.length,true);
    parts.push(new Uint8Array(head.buffer),name,data);
    const cen=new DataView(new ArrayBuffer(46));
    cen.setUint32(0,0x02014b50,true);cen.setUint16(4,20,true);cen.setUint16(6,20,true);cen.setUint16(8,0x0800,true);
    cen.setUint32(16,crc,true);cen.setUint32(20,data.length,true);cen.setUint32(24,data.length,true);cen.setUint16(28,name.length,true);cen.setUint32(42,offset,true);
    central.push(new Uint8Array(cen.buffer),name);offset+=30+name.length+data.length;
  }
  const centralSize=central.reduce((s,p)=>s+p.length,0),end=new DataView(new ArrayBuffer(22));
  end.setUint32(0,0x06054b50,true);end.setUint16(8,entries.length,true);end.setUint16(10,entries.length,true);
  end.setUint32(12,centralSize,true);end.setUint32(16,offset,true);
  return new Blob([...parts,...central,new Uint8Array(end.buffer)],{type:'application/zip'});
}
export const safeName=name=>name.replace(/[\\/:*?"<>|]/g,'_').slice(0,180)||'foto.jpg';
