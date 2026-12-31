import{imageStats,classifyPhoto,autoPreset,zipStore,safeName,clamp}from'./core.js';
const $=id=>document.getElementById(id);
const state={items:[],filter:'todas',selected:null,dest:null,destPath:null,dirs:null,running:false,paused:false,cancelled:false,savedStream:false,started:0,done:0};
const fmt=n=>n.toLocaleString('pt-BR');
function controls(){return{sharpness:+$('sharp').value,noise:+$('noise').value,face:+$('face').value,sensitivity:+$('sens').value}}
function setStatus(t,erro=false){const el=$('status');el.textContent=t;el.classList.toggle('erro',!!erro)}
function counts(){
  const c={total:state.items.length,boa:0,bad:0,rec:0};
  for(const i of state.items){if(i.classe==='boa')c.boa++;if(i.classe==='desfocada'||i.classe==='revisar')c.bad++;if(i.recoveredBlob||i.savedRecovered)c.rec++}
  $('total').textContent=fmt(c.total);$('good').textContent=fmt(c.boa);$('bad').textContent=fmt(c.bad);$('rec').textContent=fmt(c.rec);
  $('bar').style.width=c.total?`${state.done/c.total*100}%`:'0';
  $('start').disabled=!c.total||state.running;$('saveAll').disabled=!c.total||state.running;$('downloadZip').disabled=!c.total||state.running;const so=$('saveOne');if(so)so.disabled=!state.selected||state.running;
}
function badge(i){if(i.erro)return['erro','Erro'];if(i.recoveredBlob||i.savedRecovered)return['recuperada','Recuperada'];if(i.classe==='boa')return['boa','Boa'];if(i.classe==='revisar')return['desfocada','Revisar'];if(i.classe==='desfocada')return['desfocada','Desfocada'];return['','Aguardando']}
function renderList(){
  const q=$('search').value.toLowerCase();let rows=state.items.filter(i=>{
    const b=badge(i)[0];return(state.filter==='todas'||b===state.filter||(state.filter==='desfocada'&&i.classe==='revisar'))&&i.name.toLowerCase().includes(q);
  });
  const shown=rows.slice(0,400);
  $('list').innerHTML=shown.length?shown.map(i=>{const[b,label]=badge(i);return`<div class="row ${state.selected===i?'selected':''}" data-id="${i.id}"><img loading="lazy" src="${i.thumb||''}" alt=""><div><b>${escapeHtml(i.name)}</b><small>${i.score==null?'aguardando análise':`nitidez ${Math.round(i.score)} • ${i.width}×${i.height}${i.faces?` • ${i.faces} rosto(s)`:''}`}</small></div><span class="badge ${b}">${label}</span></div>`}).join('')+(rows.length>shown.length?`<p class="empty">Mostrando 400 de ${fmt(rows.length)}. Use a busca para encontrar outra foto.</p>`:''):'<p class="empty">Nenhuma foto neste filtro.</p>';
  document.querySelectorAll('.row').forEach(r=>r.onclick=()=>select(state.items.find(i=>i.id==r.dataset.id)));
}
const escapeHtml=s=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function select(item){
  if(!item)return;state.selected=item;$('selectedName').textContent=item.name;
  if(state.beforeUrl)URL.revokeObjectURL(state.beforeUrl);if(state.afterUrl)URL.revokeObjectURL(state.afterUrl);
  state.beforeUrl=URL.createObjectURL(item.file);state.afterUrl=URL.createObjectURL(item.recoveredBlob||item.file);
  $('beforeImg').src=state.beforeUrl;$('afterImg').src=state.afterUrl;$('compareBox').classList.add('has');renderList();
}
function importFiles(fileList){
  const files=[...fileList].filter(f=>f.type.startsWith('image/')).sort((a,b)=>a.name.localeCompare(b.name,'pt-BR',{numeric:true}));
  state.items=files.map((file,id)=>({id,file,name:file.name,classe:null,score:null,recoveredBlob:null,savedRecovered:false,thumb:'',erro:''}));
  state.done=0;state.savedStream=false;state.selected=null;$('compareBox').classList.remove('has');
  setStatus(files.length?`${fmt(files.length)} foto(s) importada(s). Escolha onde salvar e aperte Analisar e recuperar lote.`:'Nenhuma imagem encontrada.');
  counts();renderList();if(files.length)recolherCortina(true);
}
$('folderInput').onchange=e=>importFiles(e.target.files);$('filesInput').onchange=e=>importFiles(e.target.files);
document.querySelectorAll('[data-scroll]').forEach(b=>b.onclick=()=>$(b.dataset.scroll).scrollIntoView({behavior:'smooth'}));
document.querySelectorAll('[data-filter]').forEach(b=>b.onclick=()=>{state.filter=b.dataset.filter;document.querySelectorAll('[data-filter]').forEach(x=>x.classList.toggle('active',x===b));renderList()});
$('search').oninput=renderList;
for(const id of['sharp','noise','face','sens'])$(id).oninput=()=>$(id+'Out').textContent=$(id).value;
$('compareRange').oninput=e=>$('afterWrap').style.clipPath=`inset(0 0 0 ${e.target.value}%)`;

async function prepareDirs(){
  if(!state.dest)return null;
  const root=await state.dest.getDirectoryHandle('Foto Agora Nitidez IA',{create:true});
  const dirs={root};
  for(const name of['Boas','Desfocadas','Recuperadas'])dirs[name]=await root.getDirectoryHandle(name,{create:true});
  state.dirs=dirs;return dirs;
}
$('chooseDest').onclick=async()=>{
  if(window.desktop?.chooseExportFolder){
    try{const base=await window.desktop.chooseExportFolder();
      if(!base){setStatus('Você cancelou a escolha da pasta. Nada foi salvo.');return false}
      state.destPath=base;state.dest=null;state.dirs=null;
      $('destHint').textContent=`Destino escolhido: ${base} → Foto Agora Nitidez IA / Boas / Desfocadas / Recuperadas.`;
      setStatus('Pasta de destino pronta. Agora analise o lote ou salve direto.');return true;
    }catch(e){setStatus('Erro ao escolher pasta: '+e.message,true);return false}
  }
  if(!window.showDirectoryPicker){setStatus('Este navegador não permite escolher pasta — ao salvar, o arquivo baixa direto nos Downloads.');return false}
  try{state.dest=await showDirectoryPicker({mode:'readwrite'});state.destPath=null;await prepareDirs();$('destHint').textContent=`Destino escolhido: ${state.dest.name} → Foto Agora Nitidez IA / Boas / Desfocadas / Recuperadas.`;setStatus('Pasta de destino pronta. Agora analise o lote.');return true}
  catch(e){if(e.name!=='AbortError')setStatus('Não consegui abrir a pasta escolhida: '+e.message,true);return false}
};
const usedNames={Boas:new Set(),Desfocadas:new Set(),Recuperadas:new Set()};
function uniqueName(folder,name){name=safeName(name);let out=name,n=2;while(usedNames[folder].has(out.toLowerCase())){const p=name.lastIndexOf('.');out=p>0?`${name.slice(0,p)} (${n++})${name.slice(p)}`:`${name} (${n++})`}usedNames[folder].add(out.toLowerCase());return out}
async function writeFile(dir,name,blob){const h=await dir.getFileHandle(name,{create:true});const w=await h.createWritable();await w.write(blob);await w.close()}
async function streamSave(item){
  if(!state.dirs&&!state.destPath)return 0;
  let n=0;
  const put=async(folder,name,blob)=>{
    if(!blob||!blob.size)throw new Error('foto vazia: '+item.name);
    if(state.destPath&&window.desktop?.writeExport){
      await window.desktop.writeExport({baseDir:state.destPath,subfolder:folder,name:uniqueName(folder,name),data:await blob.arrayBuffer()});
    }else{
      await writeFile(state.dirs[folder],uniqueName(folder,name),blob);
    }
    n++;
  };
  if((item.classe==='boa'||!item.classe)&&!item.recoveredBlob)await put('Boas',item.name,item.file);
  if(item.classe&&item.classe!=='boa'&&$('keepOriginal').checked)await put('Desfocadas',item.name,item.file);
  if(item.recoveredBlob){await put('Recuperadas',recoveredName(item),item.recoveredBlob);item.savedRecovered=true;item.recoveredBlob=null}
  if(n)state.savedStream=true;
  return n;
}
function recoveredName(item){const p=item.name.lastIndexOf('.'),base=p>0?item.name.slice(0,p):item.name;return`${base}_recuperada.${item.file.type==='image/png'?'png':'jpg'}`}
function canvas(w,h){const c=document.createElement('canvas');c.width=w;c.height=h;return c}
function analyze(bitmap){
  const scale=Math.min(1,512/Math.max(bitmap.width,bitmap.height)),w=Math.max(3,Math.round(bitmap.width*scale)),h=Math.max(3,Math.round(bitmap.height*scale));
  const c=canvas(w,h),x=c.getContext('2d',{willReadFrequently:true});x.drawImage(bitmap,0,0,w,h);
  const stats=imageStats(x.getImageData(0,0,w,h).data,w,h);
  const t=canvas(96,72),tx=t.getContext('2d');tx.drawImage(bitmap,0,0,96,72);
  return{stats,thumb:t.toDataURL('image/jpeg',.72)};
}
function adjustColor(ctx,w,h,p){
  const img=ctx.getImageData(0,0,w,h),d=img.data,contrast=1+p.contrast/100,sat=1+p.saturation/100;
  for(let i=0;i<d.length;i+=4){
    let r=d[i]+p.exposure,g=d[i+1]+p.exposure,b=d[i+2]+p.exposure;
    r=(r-128)*contrast+128;g=(g-128)*contrast+128;b=(b-128)*contrast+128;
    const y=.2126*r+.7152*g+.0722*b;
    d[i]=clamp(y+(r-y)*sat,0,255);d[i+1]=clamp(y+(g-y)*sat,0,255);d[i+2]=clamp(y+(b-y)*sat,0,255);
  }
  ctx.putImageData(img,0,0);
}
function sharpen(ctx,w,h,amount){
  if(amount<=0)return;const src=ctx.getImageData(0,0,w,h),out=ctx.createImageData(w,h),d=src.data,o=out.data,a=amount/100*.85;
  o.set(d);
  for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
    const i=(y*w+x)*4;
    for(let c=0;c<3;c++){const blur=(d[i-4+c]+d[i+4+c]+d[i-w*4+c]+d[i+w*4+c])/4;o[i+c]=clamp(d[i+c]+(d[i+c]-blur)*a*2,0,255)}
  }
  ctx.putImageData(out,0,0);
}
function unsharp(ctx,w,h,preset){
  // Máscara de nitidez de verdade: original + (original - borrada) x força.
  // É isso que devolve borda em foto desfocada; sharpen de 1 pixel sozinho não aparece.
  const amount=.9+(preset.sharpen/100)*1.5+(preset.blurNeed||0)/100*.8;
  for(let pass=0;pass<2;pass++){
    const blur=canvas(w,h),bx=blur.getContext('2d',{willReadFrequently:true});
    bx.filter=`blur(${pass?1.2:2.4}px)`;bx.drawImage(ctx.canvas,0,0);
    const img=ctx.getImageData(0,0,w,h),bl=bx.getImageData(0,0,w,h);
    const d=img.data,b=bl.data,k=amount*(pass?.55:1);
    for(let i=0;i<d.length;i+=4){
      for(let c=0;c<3;c++){
        const diff=d[i+c]-b[i+c];
        // protege branco/preto estourado pra não criar halo feio
        const guard=d[i+c]>245||d[i+c]<10?.35:1;
        d[i+c]=clamp(d[i+c]+diff*k*guard,0,255);
      }
    }
    ctx.putImageData(img,0,0);
  }
}
async function enhanceFaces(bitmap,ctx,w,h,strength,escala=1){
  if(!window.FaceDetector||strength<=0)return 0;
  try{
    const faces=await new FaceDetector({fastMode:true,maxDetectedFaces:20}).detect(bitmap);
    for(const f of faces){
      const bb=f.boundingBox,b={x:bb.x*escala,y:bb.y*escala,width:bb.width*escala,height:bb.height*escala};
      const x=Math.max(0,b.x-b.width*.18),y=Math.max(0,b.y-b.height*.18),fw=Math.min(w-x,b.width*1.36),fh=Math.min(h-y,b.height*1.36);
      if(fw<20||fh<20)continue;
      const c=canvas(Math.round(fw),Math.round(fh)),cx=c.getContext('2d');cx.drawImage(ctx.canvas,x,y,fw,fh,0,0,c.width,c.height);
      sharpen(cx,c.width,c.height,strength*.75);
      ctx.save();ctx.beginPath();ctx.ellipse(x+fw/2,y+fh/2,fw/2,fh/2,0,0,Math.PI*2);ctx.clip();ctx.globalAlpha=.82;ctx.drawImage(c,x,y,fw,fh);ctx.restore();
    }
    return faces.length;
  }catch{return 0}
}
async function recover(bitmap,preset,item){
  // padrão dele: foto salva com lado maior 2080px, proporcional, nunca estica; menor mantém
  const escala=Math.min(1,2080/Math.max(bitmap.width,bitmap.height));
  const w=Math.max(1,Math.round(bitmap.width*escala)),h=Math.max(1,Math.round(bitmap.height*escala));
  const c=canvas(w,h),ctx=c.getContext('2d',{willReadFrequently:true});
  ctx.imageSmoothingQuality='high';ctx.drawImage(bitmap,0,0,w,h);adjustColor(ctx,w,h,preset);
  if(preset.denoise>0){
    const blur=canvas(w,h),bx=blur.getContext('2d');bx.filter=`blur(${Math.max(.4,preset.denoise/55)}px)`;bx.drawImage(c,0,0);
    ctx.globalAlpha=preset.denoise/100*.16;ctx.drawImage(blur,0,0);ctx.globalAlpha=1;
  }
  sharpen(ctx,w,h,preset.sharpen);
  unsharp(ctx,w,h,preset);
  item.faces=await enhanceFaces(bitmap,ctx,w,h,preset.face,escala);
  const blob=await new Promise(res=>c.toBlob(res,item.file.type==='image/png'?'image/png':'image/jpeg',.96));
  if(!blob||!blob.size)throw new Error('não consegui gerar a foto recuperada (foto muito grande?)');
  return blob;
}
async function processItem(item){
  const bitmap=await createImageBitmap(item.file,{imageOrientation:'from-image'});
  try{
    item.width=bitmap.width;item.height=bitmap.height;
    const{stats,thumb}=analyze(bitmap);item.thumb=thumb;item.score=stats.sharpness;
    item.classe=classifyPhoto(stats.sharpness,controls().sensitivity);
    item.recoveredBlob=await recover(bitmap,autoPreset(stats,controls()),item);
    await streamSave(item);
  }finally{bitmap.close?.()}
}
$('start').onclick=async()=>{
  state.running=true;state.paused=false;state.cancelled=false;state.done=0;state.started=Date.now();
  for(const k in usedNames)usedNames[k].clear();
  if(state.dest&&!state.dirs)await prepareDirs();
  $('pause').disabled=false;$('cancel').disabled=false;counts();
  for(const item of state.items){
    while(state.paused&&!state.cancelled){setStatus('Pausado. Aperte Continuar quando quiser.');await new Promise(r=>setTimeout(r,250))}
    if(state.cancelled)break;
    try{await processItem(item)}catch(e){item.erro=e.message||'erro';item.classe='erro'}
    state.done++;const secs=(Date.now()-state.started)/1000,eta=state.done?Math.round(secs/state.done*(state.items.length-state.done)):0;
    setStatus(`Processando ${fmt(state.done)} de ${fmt(state.items.length)} • ${item.name} • faltam cerca de ${eta}s`);
    counts();if(state.done%10===0||state.done===state.items.length)renderList();
    await new Promise(r=>setTimeout(r,0));
  }
  state.running=false;$('pause').disabled=true;$('cancel').disabled=true;
  if(state.dirs)await writeReport();
  setStatus(state.cancelled?`Cancelado em ${fmt(state.done)} de ${fmt(state.items.length)}.`:`Lote pronto: ${fmt(state.done)} foto(s) analisada(s). ${state.savedStream?'Já salvas nas pastas escolhidas.':'Agora salve tudo de uma vez ou baixe o ZIP.'}`);
  counts();renderList();const first=state.items.find(i=>i.classe!=='boa')||state.items[0];if(first)select(first);
};
$('pause').onclick=()=>{state.paused=!state.paused;$('pause').textContent=state.paused?'Continuar':'Pausar'};
$('cancel').onclick=()=>state.cancelled=true;
function reportText(){
  const lines=['Foto Agora Nitidez IA — relatório do lote',`Data: ${new Date().toLocaleString('pt-BR')}`,`Total: ${state.items.length}`,'','Arquivo;Classe;Nitidez;Dimensões;Rostos;Erro'];
  for(const i of state.items)lines.push([i.name,i.classe||'',i.score==null?'':Math.round(i.score),i.width?`${i.width}x${i.height}`:'',i.faces||0,i.erro||''].join(';'));
  return lines.join('\n');
}
async function writeReport(){const blob=new Blob(['\ufeff'+reportText()],{type:'text/csv'});if(state.destPath&&window.desktop?.writeExport)await window.desktop.writeExport({baseDir:state.destPath,subfolder:'',name:'relatorio-do-lote.csv',data:await blob.arrayBuffer()});else if(state.dirs)await writeFile(state.dirs.root,'relatorio-do-lote.csv',blob)}
function downloadBlob(blob,name){
  if(!blob||!blob.size)throw new Error('arquivo vazio, nada para salvar');
  const url=URL.createObjectURL(blob),el=document.createElement('a');
  el.href=url;el.download=name;document.body.appendChild(el);el.click();el.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}
async function pool(list,limit,fn){
  let i=0;const workers=Array.from({length:Math.min(limit,list.length)},async()=>{
    while(i<list.length){const item=list[i++];await fn(item);}
  });await Promise.all(workers);
}
$('saveOne').onclick=async()=>{
  const item=state.selected;
  if(!item){setStatus('Selecione uma foto primeiro.',true);return}
  $('saveOne').disabled=true;
  try{
    const blob=item.recoveredBlob||item.file;
    const name=item.recoveredBlob?recoveredName(item):item.name;
    if(state.destPath||state.dirs){
      if(state.dest&&!state.dirs)await prepareDirs();
      const folder=item.recoveredBlob?'Recuperadas':'Boas';
      if(state.destPath&&window.desktop?.writeExport)
        await window.desktop.writeExport({baseDir:state.destPath,subfolder:folder,name,data:await blob.arrayBuffer()});
      else await writeFile(state.dirs[folder],name,blob);
      if(item.recoveredBlob){item.savedRecovered=true;}
      setStatus(`Salvo! ${name} na pasta ${folder}.`);
    }else{
      downloadBlob(blob,name);
      setStatus(`Salvo! ${name} baixou nos Downloads do computador.`);
    }
  }catch(e){
    try{downloadBlob(item.recoveredBlob||item.file,item.recoveredBlob?recoveredName(item):item.name);
      setStatus('A pasta falhou ('+e.message+'), mas a foto baixou nos Downloads.');}
    catch(e2){setStatus('Erro ao salvar: '+e2.message,true);}
  }finally{counts();}
};
$('saveAll').onclick=async()=>{
  if(!state.items.length){setStatus('Importe fotos primeiro.',true);return}
  $('saveAll').disabled=true;
  try{
    if(!state.dest&&!state.destPath){
      const ok=await $('chooseDest').onclick();
      if(!ok){ // sem pasta: baixa ZIP direto, nunca fica sem salvar
        setStatus('Sem pasta escolhida: baixando o ZIP completo nos Downloads…');
        await $('downloadZip').onclick();return;
      }
    }
    if(state.dest&&!state.dirs)await prepareDirs();
    setStatus('Salvando tudo de uma vez…');
    let files=0,failed=0;
    await pool(state.items,6,async item=>{
      try{const n=await streamSave(item);files+=n;}
      catch(e){failed++;item.erro=e.message;}
    });
    await writeReport().catch(()=>{});
    if(typeof releaseHeavyCopies==='function')releaseHeavyCopies();
    if(!files)throw new Error('nenhum arquivo foi gravado');
    setStatus(`Tudo salvo! ${files} arquivo(s) em Foto Agora Nitidez IA / Boas / Desfocadas / Recuperadas.${failed?` ${failed} falharam: veja a lista.`:''}`,!!failed);
  }catch(e){
    setStatus('Erro ao salvar na pasta: '+e.message+' — tentando baixar o ZIP…',true);
    try{await $('downloadZip').onclick();}
    catch(e2){setStatus('Erro ao salvar: '+e2.message,true);}
  }finally{counts();renderList();}
};
$('downloadZip').onclick=async()=>{
  if(!state.items.length){setStatus('Importe fotos primeiro.',true);return}
  setStatus('Montando ZIP completo…');
  try{
    const entries=[],used=new Set();
    const push=(folder,name,data)=>{
      if(!data||!data.size)return;
      let n=safeName(name),key=folder+'/'+n,k=1;
      while(used.has(key.toLowerCase())){const p=n.lastIndexOf('.');n=p>0?`${n.slice(0,p)} (${++k})${n.slice(p)}`:`${n} (${++k})`;key=folder+'/'+n;}
      used.add(key.toLowerCase());entries.push({name:`Foto Agora Nitidez IA/${folder}/${n}`,data});
    };
    for(const item of state.items){
      if((item.classe==='boa'||!item.classe)&&!item.recoveredBlob)push('Boas',item.name,item.file);
      if(item.classe&&item.classe!=='boa'&&$('keepOriginal').checked)push('Desfocadas',item.name,item.file);
      if(item.recoveredBlob)push('Recuperadas',recoveredName(item),item.recoveredBlob);
    }
    if(!entries.length)throw new Error('nenhuma foto para colocar no ZIP');
    entries.push({name:'Foto Agora Nitidez IA/relatorio-do-lote.csv',data:new Blob(['\ufeff'+reportText()],{type:'text/csv'})});
    const zip=await zipStore(entries);
    downloadBlob(zip,'Foto Agora Nitidez IA.zip');
    if(typeof releaseHeavyCopies==='function')releaseHeavyCopies();
    setStatus(`ZIP completo baixado com ${entries.length-1} foto(s): Boas, Desfocadas e Recuperadas.`);
  }catch(e){setStatus('Erro ao montar o ZIP: '+e.message,true);throw e;}
};
// Zoom na foto do meio: rodinha do mouse, pinça de dois dedos, arrastar ampliada, duplo toque/clique volta
(function(){
  const box=$('compareBox');if(!box)return;
  const wrap=document.createElement('div');wrap.className='zoomwrap';
  const before=$('beforeImg'),afterWrap=$('afterWrap');
  box.insertBefore(wrap,before);wrap.appendChild(before);wrap.appendChild(afterWrap);
  let zoom=1,tx=0,ty=0;
  const clampPan=()=>{
    const r=box.getBoundingClientRect();
    const mx=Math.max(0,(zoom-1)*r.width/2),my=Math.max(0,(zoom-1)*r.height/2);
    tx=Math.min(mx,Math.max(-mx,tx));ty=Math.min(my,Math.max(-my,ty));
  };
  const apply=()=>{clampPan();wrap.style.transform=`translate(${tx}px,${ty}px) scale(${zoom})`;box.style.cursor=zoom>1?'grab':'zoom-in';};
  const reset=()=>{zoom=1;tx=0;ty=0;apply();};
  // amplia mantendo o ponto (px,py) da tela parado
  const zoomAt=(px,py,factor)=>{
    const r=box.getBoundingClientRect(),cx=r.left+r.width/2,cy=r.top+r.height/2;
    const novo=Math.min(6,Math.max(1,zoom*factor)),k=novo/zoom;
    tx=(px-cx)-(px-cx-tx)*k;ty=(py-cy)-(py-cy-ty)*k;zoom=novo;
    if(zoom<=1.01){zoom=1;tx=0;ty=0;}
    apply();
  };
  box.addEventListener('wheel',e=>{
    if(!state.selected)return;
    e.preventDefault();
    zoomAt(e.clientX,e.clientY,e.deltaY<0?1.18:1/1.18);
  },{passive:false});
  box.addEventListener('dblclick',e=>{if(zoom>1)reset();else zoomAt(e.clientX,e.clientY,2.5);});
  // Pinça (dois dedos) + arrastar com um dedo quando ampliada + duplo toque
  const pointers=new Map();let pinchDist=0,pinchMid=null,lastTap=0,downAt=null,moved=0;
  const distMid=()=>{const p=[...pointers.values()];return{d:Math.hypot(p[0].x-p[1].x,p[0].y-p[1].y),x:(p[0].x+p[1].x)/2,y:(p[0].y+p[1].y)/2};};
  box.addEventListener('pointerdown',e=>{
    if(!state.selected||e.target.id==='compareRange')return;
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
    try{box.setPointerCapture(e.pointerId);}catch(_){}
    if(pointers.size===2){const m=distMid();pinchDist=m.d;pinchMid=m;}
    if(pointers.size===1){downAt={x:e.clientX,y:e.clientY,t:Date.now()};moved=0;}
  });
  box.addEventListener('pointermove',e=>{
    if(!pointers.has(e.pointerId))return;
    const prev=pointers.get(e.pointerId);
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(pointers.size===2){
      e.preventDefault();
      const m=distMid();
      if(pinchDist>0)zoomAt(m.x,m.y,m.d/pinchDist);
      if(pinchMid){tx+=m.x-pinchMid.x;ty+=m.y-pinchMid.y;apply();}
      pinchDist=m.d;pinchMid=m;moved+=10;
    }else if(pointers.size===1&&zoom>1){
      e.preventDefault();
      tx+=e.clientX-prev.x;ty+=e.clientY-prev.y;moved+=Math.abs(e.clientX-prev.x)+Math.abs(e.clientY-prev.y);apply();
    }
  },{passive:false});
  const soltar=e=>{
    const eraPinca=pointers.size===2;
    pointers.delete(e.pointerId);
    if(pointers.size<2){pinchDist=0;pinchMid=null;}
    if(!eraPinca&&downAt&&moved<8&&Date.now()-downAt.t<1200&&e.pointerType==='touch'){
      const agora=Date.now();
      if(agora-lastTap<450){lastTap=0;if(zoom>1)reset();else zoomAt(e.clientX,e.clientY,2.5);}
      else lastTap=agora;
    }
    if(pointers.size===0)downAt=null;
  };
  box.addEventListener('pointerup',soltar);
  box.addEventListener('pointercancel',soltar);
  const origSelect=select;
  select=function(item){reset();origSelect(item);counts();};
})();
addEventListener('beforeunload',e=>{if(state.running){e.preventDefault();e.returnValue=''}});
counts();

// Cortina: parte de cima recolhe depois de importar, foto do meio aumenta
function recolherCortina(recolher){
  const hero=$('lote'),btn=$('cortinaToggle');if(!hero||!btn)return;
  hero.classList.toggle('recolhido',recolher);
  document.body.classList.toggle('cortina',recolher);
  btn.textContent=recolher?'▼ Abrir parte de cima':'▲ Recolher parte de cima';
  btn.setAttribute('aria-expanded',String(!recolher));
}
$('cortinaToggle').onclick=()=>recolherCortina(!$('lote').classList.contains('recolhido'));

// Pasta monitorada ao vivo: foto nova entra, é recuperada e separada em Boas/Médias/Ruins
// dentro de "Foto Agora Nitidez" na própria pasta monitorada. Original nunca é apagado.
const monitor={ligado:false,pasta:null,saida:{},vistos:new Set(),pendentes:new Map(),fila:[],processando:false,timer:null,contadores:{Boas:0,'Médias':0,Ruins:0}};
function faixaDe(classe){return classe==='boa'?'Boas':classe==='revisar'?'Médias':'Ruins'}
function monitorUI(texto){
  $('monitorPanel').hidden=false;
  if(texto)$('monitorStatus').textContent=texto;
  $('monBoas').textContent=fmt(monitor.contadores.Boas);
  $('monMedias').textContent=fmt(monitor.contadores['Médias']);
  $('monRuins').textContent=fmt(monitor.contadores.Ruins);
}
async function monitorProcessar(file){
  const item={name:file.name,file,classe:null,score:null,recoveredBlob:null,faces:0};
  const bitmap=await createImageBitmap(file,{imageOrientation:'from-image'});
  try{
    item.width=bitmap.width;item.height=bitmap.height;
    const{stats}=analyze(bitmap);item.score=stats.sharpness;
    item.classe=classifyPhoto(stats.sharpness,controls().sensitivity);
    item.recoveredBlob=await recover(bitmap,autoPreset(stats,controls()),item);
  }finally{bitmap.close?.()}
  const faixa=faixaDe(item.classe);
  const nome=safeName(file.name.replace(/\.[^.]+$/,'')+(file.type==='image/png'?'.png':'.jpg'));
  let final=nome,n=2;
  while(true){try{await monitor.saida[faixa].getFileHandle(final);const p=nome.lastIndexOf('.');final=`${nome.slice(0,p)} (${n++})${nome.slice(p)}`}catch{break}}
  await writeFile(monitor.saida[faixa],final,item.recoveredBlob);
  monitor.contadores[faixa]++;
  $('monitorUltima').textContent=`Última foto: ${file.name} → ${faixa} (nitidez ${Math.round(item.score)})`;
  monitorUI(`👀 Monitorando “${monitor.pasta.name}” — salvando em Foto Agora Nitidez / Boas / Médias / Ruins.`);
}
async function monitorVarredura(primeira=false){
  if(!monitor.ligado)return;
  try{
    for await(const handle of monitor.pasta.values()){
      if(handle.kind!=='file')continue; // ignora subpastas, inclusive a de saída
      if(!/\.(jpe?g|png|webp|bmp)$/i.test(handle.name))continue;
      const file=await handle.getFile();
      const chave=`${file.name}|${file.size}|${file.lastModified}`;
      if(monitor.vistos.has(chave))continue;
      if(primeira){monitor.vistos.add(chave);continue} // só fotos que entrarem depois de ligar
      // espera o arquivo parar de crescer (cópia terminada) antes de processar
      if(monitor.pendentes.get(chave)!==file.size){monitor.pendentes.set(chave,file.size);continue}
      monitor.pendentes.delete(chave);monitor.vistos.add(chave);
      monitor.fila.push(file);
    }
  }catch(e){monitorUI('Erro ao vigiar a pasta: '+e.message);return}
  if(monitor.processando)return;
  monitor.processando=true;
  while(monitor.fila.length&&monitor.ligado){
    const file=monitor.fila.shift();
    try{await monitorProcessar(file)}catch(e){$('monitorUltima').textContent=`Erro em ${file.name}: ${e.message}`}
  }
  monitor.processando=false;
}
async function ligarMonitor(pasta){
  monitor.pasta=pasta;
  const raiz=await pasta.getDirectoryHandle('Foto Agora Nitidez',{create:true});
  for(const faixa of['Boas','Médias','Ruins'])monitor.saida[faixa]=await raiz.getDirectoryHandle(faixa,{create:true});
  monitor.vistos.clear();monitor.pendentes.clear();monitor.fila=[];
  monitor.contadores={Boas:0,'Médias':0,Ruins:0};monitor.ligado=true;
  await monitorVarredura(true);
  monitorUI(`👀 Monitorando “${pasta.name}” — jogue fotos nela que eu recupero e separo em Foto Agora Nitidez / Boas / Médias / Ruins.`);
  $('monitorUltima').textContent='Última foto: nenhuma ainda. Aguardando foto nova…';
  clearInterval(monitor.timer);
  monitor.timer=setInterval(()=>monitorVarredura(),3000);
}
$('monitorBtn').onclick=async()=>{
  if(!window.showDirectoryPicker){monitorUI('⚠️ Pasta monitorada só funciona no Chrome ou Edge do computador. Abra este site no Chrome do PC para usar.');setStatus('Pasta monitorada: use o Chrome ou Edge do computador.',true);return}
  try{const pasta=await showDirectoryPicker({mode:'readwrite'});await ligarMonitor(pasta)}
  catch(e){if(e.name!=='AbortError')monitorUI('Não consegui ligar a pasta monitorada: '+e.message)}
};
$('monitorStop').onclick=()=>{
  monitor.ligado=false;clearInterval(monitor.timer);monitor.fila=[];
  monitorUI('⏹ Pasta monitorada parada. As fotos já separadas continuam em Foto Agora Nitidez.');
};
window.fotoAgoraMonitor={ligarComPasta:ligarMonitor,estado:()=>({ligado:monitor.ligado,contadores:{...monitor.contadores},vistos:monitor.vistos.size})};
