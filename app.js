import {parseText,makeId} from './parser.js';
import {buildGeometry} from './geometry.js';
import {exportDXF} from './dxf.js';
import * as storage from './storage.js';

const $=id=>document.getElementById(id);
const state={
  projects:[],
  drawing:null,
  commands:[],
  view:{scale:1,x:0,y:0},
  grid:false,
  highlightId:null,
  editingIndex:null,
  draftDirection:'geradeaus'
};

function uid(){return crypto.randomUUID?.()||`${Date.now()}-${Math.random()}`;}
function formatLength(n){if(n==null||Number.isNaN(n))return '';return Number(n.toFixed(1)).toLocaleString('de-DE');}
function textDialog(title,value='',accept){
  $('textDialogTitle').textContent=title;$('textDialogInput').value=value;$('textDialog').dataset.accept='1';
  $('textDialog').showModal();
  $('textDialogOk').onclick=e=>{e.preventDefault();const val=$('textDialogInput').value.trim();if(val){$('textDialog').close();accept(val);}};
}

async function refreshProjects(){
  state.projects=await storage.listProjects();
  renderLibrary();
}
function renderLibrary(){
  const folders=state.projects.filter(p=>p.type==='folder');
  const drawings=state.projects.filter(p=>p.type==='drawing');
  const root=$('projectFolders');root.innerHTML='';
  for(const folder of folders){
    const card=document.createElement('article');card.className='folder-card';
    const head=document.createElement('div');head.className='folder-head';
    const title=document.createElement('button');title.className='folder-title';title.textContent=`▾ ${folder.name}`;
    title.onclick=()=>{card.classList.toggle('collapsed');};
    const rename=document.createElement('button');rename.className='rename';rename.textContent='Umbenennen';rename.onclick=()=>textDialog('Projekt umbenennen',folder.name,async name=>{folder.name=name;await storage.saveProject(folder);refreshProjects();});
    const addDrawing=document.createElement('button');addDrawing.className='new-drawing';addDrawing.textContent='Neue Zeichnung';addDrawing.onclick=e=>{e.stopPropagation();newDrawing(folder.id);};
    head.append(title,rename,addDrawing);card.append(head);
    for(const drawing of drawings.filter(d=>d.folderId===folder.id)){
      const b=document.createElement('button');b.className='drawing-link';b.textContent=drawName(drawing);b.onclick=()=>openDrawing(drawing);card.append(b);
    }
    root.append(card);
  }
  const rootDrawings=drawings.filter(d=>!d.folderId);
  if(rootDrawings.length){
    const card=document.createElement('article');card.className='folder-card';
    card.innerHTML='<div class="folder-head"><strong>Ohne Projekt</strong></div>';
    for(const drawing of rootDrawings){const b=document.createElement('button');b.className='drawing-link';b.textContent=drawName(drawing);b.onclick=()=>openDrawing(drawing);card.append(b);}
    root.append(card);
  }
  if(!folders.length&&!rootDrawings.length){root.innerHTML='<p class="empty">Noch keine Projekte.</p>';}
}
function drawName(d){return d.name||'Neue Zeichnung';}

async function newFolder(){
  textDialog('Neuer Projektordner','Projekt',async name=>{
    await storage.saveProject({id:uid(),type:'folder',name,updated:Date.now()});refreshProjects();
  });
}
async function newDrawing(folderId){
  textDialog('Name der neuen Zeichnung','Zeichnung',async name=>{
    const drawing={id:uid(),type:'drawing',folderId:folderId||null,name,commands:[],updated:Date.now()};
    await storage.saveProject(drawing);openDrawing(drawing);
  });
}
function openDrawing(drawing){
  state.drawing=drawing;state.commands=(drawing.commands||[]).map(c=>({...c}));
  $('libraryView').hidden=true;$('drawingView').hidden=false;
  $('drawingTitle').textContent=drawing.name||'Zeichnung';
  renderCommandRows();render();requestAnimationFrame(fitView);
}
function renameDrawing(){
  if(!state.drawing)return;
  textDialog('Name der Zeichnung',state.drawing.name||'',async name=>{
    state.drawing.name=name;$('drawingTitle').textContent=name;await saveDrawing(false);refreshProjects();
  });
}
function closeDrawing(){
  $('drawingView').hidden=true;$('libraryView').hidden=false;refreshProjects();
}

function commandLabel(c){
  if(c.status==='unklar')return c.text_original||'Unklar';
  if(c.typ==='links')return `LI ${formatLength(c.laenge_cm)} cm`;
  if(c.typ==='rechts')return `RE ${formatLength(c.laenge_cm)} cm`;
  if(c.typ==='drehen')return `Winkel ${formatLength(c.winkel)}°`;
  if(c.typ==='schließen')return 'Schließen';
  return `${formatLength(c.laenge_cm)} cm`;
}
function renderCommandRows(){
  const root=$('commandRows');root.innerHTML='';
  const commands=[...state.commands].filter(c=>c.typ!=='schließen').reverse();
  commands.forEach(c=>{
    const index=state.commands.indexOf(c);
    const row=document.createElement('div');row.className='command-row';
    const mode=makeModeSelect();
    mode.value='standard';
    mode.onchange=()=>switchRowMode(row,c,mode.value);
    const measure=document.createElement('input');measure.type='number';measure.inputMode='decimal';measure.step='0.1';measure.value=formatLength(c.laenge_cm).replace(',','.');measure.className='measure';
    measure.addEventListener('change',()=>{c.laenge_cm=Number(measure.value.replace(',','.'));recalculate();});
    const re=document.createElement('button');re.textContent='RE';re.className=c.typ==='rechts'?'direction active':'direction';
    const li=document.createElement('button');li.textContent='LI';li.className=c.typ==='links'?'direction active':'direction';
    const setDir=dir=>{re.classList.toggle('active',dir==='rechts');li.classList.toggle('active',dir==='links');c.typ=dir;c.winkel=dir==='rechts'?90:-90;recalculate();};
    re.onclick=()=>setDir('rechts');li.onclick=()=>setDir('links');
    const ok=document.createElement('button');ok.textContent='OK';ok.className='ok';
    ok.onclick=()=>{state.editingIndex=index;recalculate();focusDraft();};
    row.append(mode,measure,re,li,ok);root.append(row);
  });
  addDraftRow();
}
function makeModeSelect(){
  const select=document.createElement('select');select.className='mode-select';
  [['standard','Standardbefehlszeile'],['dictation','Diktat'],['coordinates','Koordinateneingabe']].forEach(([v,t])=>{const o=document.createElement('option');o.value=v;o.textContent=t;select.append(o);});return select;
}
function switchRowMode(row,c,mode){renderCommandRows();const draft=$('commandRows').querySelector('.draft-row');if(draft){draft.dataset.mode=mode;buildDraftMode(draft,mode);} }
function addDraftRow(){
  const root=$('commandRows');
  const existing=root.querySelector('.draft-row');if(existing)return;
  const row=document.createElement('div');row.className='command-row draft-row';
  row.dataset.mode='standard';
  root.prepend(row);
  buildDraftMode(row,'standard');
}
function buildDraftMode(row,mode){
  row.innerHTML='';
  const select=makeModeSelect();select.value=mode;select.onchange=()=>{row.dataset.mode=select.value;buildDraftMode(row,select.value);};row.append(select);
  if(mode==='dictation'){
    const dict=document.createElement('textarea');dict.className='draft-dictation';dict.placeholder='Diktat';
    const ok=document.createElement('button');ok.textContent='OK';ok.className='ok';
    ok.onclick=()=>{const parsed=parseText(dict.value);const add=parsed.filter(c=>c.status==='ok'&&c.typ!=='schließen');state.commands.push(...add);renderCommandRows();recalculate();zoomLatest();focusDraft();};
    row.append(dict,ok);dict.focus();return;
  }
  if(mode==='coordinates'){
    const x=document.createElement('input');x.type='number';x.inputMode='decimal';x.placeholder='X';x.className='coord';
    const y=document.createElement('input');y.type='number';y.inputMode='decimal';y.placeholder='Y';y.className='coord';
    const ok=document.createElement('button');ok.textContent='OK';ok.className='ok';
    ok.onclick=()=>addCoordinate(Number(x.value),Number(y.value));row.append(x,y,ok);x.focus();return;
  }
  const measure=document.createElement('input');measure.type='number';measure.inputMode='decimal';measure.step='0.1';measure.placeholder='Maß';measure.className='measure';
  const re=document.createElement('button');re.textContent='RE';re.className='direction';
  const li=document.createElement('button');li.textContent='LI';li.className='direction';
  let direction='geradeaus';
  re.onclick=()=>{direction='rechts';re.classList.add('active');li.classList.remove('active');};
  li.onclick=()=>{direction='links';li.classList.add('active');re.classList.remove('active');};
  const ok=document.createElement('button');ok.textContent='OK';ok.className='ok';
  ok.onclick=()=>{
    const length=Number(measure.value.replace(',','.'));
    if(!length)return;
    let typ='geradeaus',winkel=0;
    if(direction==='rechts'){typ='rechts';winkel=90;}
    if(direction==='links'){typ='links';winkel=-90;}
    state.commands.push({id:makeId(),typ,winkel,laenge_cm:length,text_original:`${length}`,status:'ok'});
    renderCommandRows();recalculate();zoomLatest();focusDraft();
  };
  row.append(measure,re,li,ok);measure.focus();
}
function focusDraft(){requestAnimationFrame(()=>{const m=$('commandRows')?.querySelector('.draft-row .measure');m?.focus();});}
function addCoordinate(relX,relY){
  if(!Number.isFinite(relX)||!Number.isFinite(relY))return;
  const g=buildGeometry(state.commands);let heading=0;
  for(const c of state.commands){if(c.status==='ok'){if(c.typ==='rechts')heading+=Math.abs(c.winkel||90);else if(c.typ==='links')heading+=Math.abs(c.winkel||90);else if(c.typ==='geradeaus')heading+=c.winkel||0;}}
  const target=Math.atan2(relY,relX)*180/Math.PI;
  let turn=((target-heading+540)%360)-180;
  const length=Math.hypot(relX,relY);
  state.commands.push({id:makeId(),typ:'geradeaus',winkel:turn,laenge_cm:length,text_original:`X ${relX}, Y ${relY}`,status:'ok'});
  renderCommandRows();recalculate();zoomLatest();focusDraft();
}

function recalculate(){
  state.highlightId=null;
  renderCommandRows();
  render();
  saveDrawing(false);
}
function render(){
  draw();
}

function fitView(){
  const g=buildGeometry(state.commands);
  const pts=[g.start,g.current,...g.segments.flatMap(s=>[s.from,s.to])];
  const canvas=$('floorplan'),rect=canvas.getBoundingClientRect();
  if(!rect.width||!rect.height)return;
  const xs=pts.map(p=>p.x),ys=pts.map(p=>p.y),pad=24;
  const minx=Math.min(...xs),maxx=Math.max(...xs),miny=Math.min(...ys),maxy=Math.max(...ys);
  state.view.scale=Math.min((rect.width-2*pad)/Math.max(1,maxx-minx),(rect.height-2*pad)/Math.max(1,maxy-miny));
  state.view.x=rect.width/2-(minx+maxx)/2*state.view.scale;
  state.view.y=rect.height/2-(miny+maxy)/2*state.view.scale;
  draw();
}
function zoomLatest(){
  const g=buildGeometry(state.commands),s=g.segments.at(-1);
  if(!s)return fitView();
  const canvas=$('floorplan'),rect=canvas.getBoundingClientRect(),pad=35;
  const dx=s.to.x-s.from.x,dy=s.to.y-s.from.y,len=Math.hypot(dx,dy);
  state.view.scale=Math.min(rect.width/(Math.max(len,1)+pad*2),rect.height/(Math.max(len,1)+pad*2))*1.2;
  const mx=(s.from.x+s.to.x)/2,my=(s.from.y+s.to.y)/2;
  state.view.x=rect.width/2-mx*state.view.scale;state.view.y=rect.height/2-my*state.view.scale;
  draw();
}
function draw(){
  const canvas=$('floorplan'),rect=canvas.getBoundingClientRect(),dpr=devicePixelRatio||1;
  if(!rect.width||!rect.height)return;
  if(canvas.width!==Math.round(rect.width*dpr)||canvas.height!==Math.round(rect.height*dpr)){canvas.width=Math.round(rect.width*dpr);canvas.height=Math.round(rect.height*dpr);}
  const ctx=canvas.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,rect.width,rect.height);
  if(state.grid){
    ctx.strokeStyle='#cbd5e1';ctx.lineWidth=.5;
    for(let x=state.view.x%20;x<rect.width;x+=20){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,rect.height);ctx.stroke();}
    for(let y=state.view.y%20;y<rect.height;y+=20){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(rect.width,y);ctx.stroke();}
  }
  const tr=p=>({x:p.x*state.view.scale+state.view.x,y:p.y*state.view.scale+state.view.y});
  const g=buildGeometry(state.commands);
  for(const s of g.segments){
    const a=tr(s.from),b=tr(s.to);ctx.strokeStyle=s.command?.id===state.highlightId?'#f59e0b':'#087ea4';ctx.lineWidth=4;
    ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();
  }
  const start=tr(g.start),cur=tr(g.current);
  ctx.fillStyle='#dc2626';ctx.beginPath();ctx.arc(start.x,start.y,5,0,Math.PI*2);ctx.fill();
  ctx.fillStyle='#087ea4';ctx.beginPath();ctx.arc(cur.x,cur.y,7,0,Math.PI*2);ctx.fill();
}

function download(blob,name){
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;document.body.append(a);a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);a.remove();
}
async function saveDrawing(closeAfter=false){
  if(!state.drawing)return;
  state.drawing.commands=state.commands;state.drawing.updated=Date.now();
  await storage.saveProject(state.drawing);if(closeAfter)closeDrawing();
}
$('newFolder').onclick=newFolder;
$('drawingTitle').onclick=renameDrawing;
$('backButton').onclick=()=>saveDrawing(true);
$('saveClose').onclick=()=>saveDrawing(true);
$('fitButton').onclick=fitView;
$('settingsButton').onclick=()=>{$('drawingGridSetting').checked=state.grid;$('settingsDialog').showModal();};
$('drawingGridSetting').onchange=e=>{state.grid=e.target.checked;draw();};
document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>{
  document.querySelectorAll('[data-view]').forEach(x=>x.classList.toggle('active',x===b));
  $('libraryMain').hidden=b.dataset.view!=='library';$('settingsMain').hidden=b.dataset.view!=='settings';
});
$('gridSetting').onchange=e=>{state.grid=e.target.checked;localStorage.setItem('aufmass-grid',String(state.grid));};
$('dxfButton').onclick=()=>download(new Blob([exportDXF(state.commands)],{type:'application/dxf'}),`${state.drawing?.name||'Grundriss'}.dxf`);
$('jsonButton').onclick=()=>download(new Blob([JSON.stringify({name:state.drawing?.name,commands:state.commands},null,2)],{type:'application/json'}),`${state.drawing?.name||'Grundriss'}.json`);
$('pngButton').onclick=()=>{$('floorplan').toBlob(b=>download(b,`${state.drawing?.name||'Grundriss'}.png`),'image/png');};
$('shareButton').onclick=async()=>{const file=new File([exportDXF(state.commands)],`${state.drawing?.name||'Grundriss'}.dxf`,{type:'application/dxf'});if(navigator.share&&(!navigator.canShare||navigator.canShare({files:[file]}))){try{await navigator.share({files:[file],title:state.drawing?.name});return}catch{}}download(file,file.name);};
$('applyButton').onclick=()=>{
  const parsed=parseText($('dictation').value);for(const c of parsed)if(c.status==='ok'&&c.typ!=='schließen')state.commands.push(c);
  $('dictation').value='';renderCommandRows();recalculate();zoomLatest();
};

const Recognition=globalThis.SpeechRecognition||globalThis.webkitSpeechRecognition;
if(Recognition){$('micButton').hidden=false;const r=new Recognition();r.lang='de-DE';r.continuous=true;r.interimResults=true;r.onresult=e=>{$('dictation').value=[...e.results].map(x=>x[0].transcript).join('');if(e.results[e.results.length-1].isFinal)$('applyButton').click();};$('micButton').onclick=()=>r.start();}

state.grid=localStorage.getItem('aufmass-grid')==='true';$('gridSetting').checked=state.grid;
storage.requestPersistentStorage();refreshProjects();
window.addEventListener('resize',draw);
if('serviceWorker'in navigator){navigator.serviceWorker.register('./sw.js').then(r=>r.addEventListener('updatefound',()=>{const w=r.installing;w?.addEventListener('statechange',()=>{if(w.state==='installed'&&navigator.serviceWorker.controller)$('updateBanner').hidden=false;});}));}
$('reloadButton').onclick=()=>navigator.serviceWorker.getRegistration().then(r=>r?.waiting?.postMessage('SKIP_WAITING'));
