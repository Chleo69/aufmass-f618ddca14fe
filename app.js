import {parseText,makeId} from './parser.js';
import {buildGeometry} from './geometry.js';
import {exportDXF} from './dxf.js';
import * as storage from './storage.js';

const $=id=>document.getElementById(id);
const numpadElement=document.getElementById('numpad');
const state={
  projects:[],
  drawing:null,
  commands:[],
  view:{scale:1,x:0,y:0},
  grid:false,
  highlightId:null,
  editingIndex:null,
  draftDirection:'geradeaus',
  dimensions:true,
  angles:true,
  draftMode:'standard',
  editingId:null,
  hitAreas:[],
  angleAreas:[],
  lineZoomFactor:1,
  layers:[{name:'Standard',color:'#087ea4'}],
  activeLayer:'Standard',
  pendingDirection:'geradeaus'
};

function uid(){return crypto.randomUUID?.()||`${Date.now()}-${Math.random()}`;}
function formatLength(n){if(n==null||Number.isNaN(n))return '';return Number(n.toFixed(2)).toFixed(2).replace(/\.?0+$/,'').replace('.',',');}
function textDialog(title,value='',accept){
  $('textDialogTitle').textContent=title;$('textDialogInput').value=value;$('textDialog').dataset.accept='1';
  $('textDialog').showModal();
  $('textDialogOk').onclick=e=>{e.preventDefault();const val=$('textDialogInput').value.trim();if(val){$('textDialog').close();accept(val);}};
}
function confirmDelete(text,action){
  $('confirmText').textContent=text||'Wirklich löschen?';
  $('confirmDialog').showModal();
  $('confirmDelete').onclick=e=>{e.preventDefault();$('confirmDialog').close();action();};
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
    const collapse=document.createElement('button');collapse.className='folder-collapse';collapse.textContent='▾';collapse.setAttribute('aria-label','Projektordner zuklappen');collapse.onclick=()=>card.classList.toggle('collapsed');
    const title=document.createElement('button');title.className='folder-title';title.textContent=folder.name;
    title.onclick=()=>textDialog('Projekt umbenennen',folder.name,async name=>{folder.name=name;await storage.saveProject(folder);refreshProjects();});
    const addDrawing=document.createElement('button');addDrawing.className='new-drawing';addDrawing.textContent='Neue Zeichnung';addDrawing.onclick=e=>{e.stopPropagation();newDrawing(folder.id);};
    const deleteFolder=document.createElement('button');deleteFolder.className='delete-item';deleteFolder.textContent='×';deleteFolder.setAttribute('aria-label','Projekt löschen');deleteFolder.onclick=e=>{e.stopPropagation();confirmDelete(`Projekt „${folder.name}“ wirklich löschen?`,async()=>{await storage.deleteProject(folder.id);for(const d of drawings.filter(d=>d.folderId===folder.id))await storage.deleteProject(d.id);refreshProjects();});};
    head.append(collapse,title,addDrawing,deleteFolder);card.append(head);
    for(const drawing of drawings.filter(d=>d.folderId===folder.id)){
      const row=document.createElement('div');row.className='drawing-row';
      const b=document.createElement('button');b.className='drawing-link';b.textContent=drawName(drawing);b.onclick=()=>openDrawing(drawing);
      const del=document.createElement('button');del.className='delete-drawing';del.textContent='×';del.setAttribute('aria-label','Zeichnung löschen');del.onclick=e=>{e.stopPropagation();confirmDelete(`Zeichnung „${drawName(drawing)}“ wirklich löschen?`,async()=>{await storage.deleteProject(drawing.id);refreshProjects();});};
      row.append(b,del);card.append(row);
    }
    root.append(card);
  }
  const rootDrawings=drawings.filter(d=>!d.folderId);
  if(rootDrawings.length){
    const card=document.createElement('article');card.className='folder-card';
    card.innerHTML='<div class="folder-head"><strong>Ohne Projekt</strong></div>';
    for(const drawing of rootDrawings){const row=document.createElement('div');row.className='drawing-row';const b=document.createElement('button');b.className='drawing-link';b.textContent=drawName(drawing);b.onclick=()=>openDrawing(drawing);const del=document.createElement('button');del.className='delete-drawing';del.textContent='×';del.setAttribute('aria-label','Zeichnung löschen');del.onclick=()=>confirmDelete(`Zeichnung „${drawName(drawing)}“ wirklich löschen?`,async()=>{await storage.deleteProject(drawing.id);refreshProjects();});row.append(b,del);card.append(row);}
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
  textDialog('Name der neuen Zeichnung','',async name=>{
    const drawing={id:uid(),type:'drawing',folderId:folderId||null,name,commands:[],updated:Date.now()};
    await storage.saveProject(drawing);openDrawing(drawing);
  });
}
function openDrawing(drawing){
  state.drawing=drawing;state.commands=(drawing.commands||[]).map(c=>({...c}));
  state.layers=drawing.layers||[{name:'Standard',color:'#087ea4'}];
  state.activeLayer=drawing.activeLayer||state.layers[0]?.name||'Standard';
  renderActiveLayers();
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
  // Befehlszeilen werden absichtlich nicht mehr eingeblendet; Eingabe erfolgt in der Zeichnungsleiste.
}
function addDraftRow(){
  const root=$('commandRows');
  const existing=root.querySelector('.draft-row');if(existing)return;
  const row=document.createElement('div');row.className='command-row draft-row';
  row.dataset.mode='standard';
  root.prepend(row);
  buildDraftMode(row,state.draftMode);
  placeNumpad();
}
function placeNumpad(){
  const root=$('commandRows'),target=root?.querySelector('.draft-row')||root?.querySelector('.edit-command-row');
  if(root&&target&&numpadElement)target.insertAdjacentElement('afterend',numpadElement);
}
function buildDraftMode(row,mode){
  row.innerHTML='';
  if(mode==='dictation'){
    const transcript=document.createElement('textarea');transcript.className='draft-dictation dictation-full';transcript.placeholder='Gesprochenes erscheint hier';
    const ok=document.createElement('button');ok.textContent='OK';ok.className='ok';
    ok.onclick=()=>{const add=parseDirectionDictation(transcript.value);if(!add.length)return;state.commands.push(...add);renderCommandRows();recalculate();zoomLatest();};
    row.classList.add('dictation-row');row.append(transcript,ok);transcript.focus();
    placeNumpad();return;
  }
  if(mode==='coordinates'){
    const x=document.createElement('input');x.readOnly=true;x.placeholder='X';x.className='coord';
    const y=document.createElement('input');y.readOnly=true;y.placeholder='Y';y.className='coord';
    const ok=document.createElement('button');ok.textContent='OK';ok.className='ok';
    ok.onclick=()=>addCoordinate(Number(x.value.replace(',','.')),Number(y.value.replace(',','.')));
    row.append(x,y,ok);placeNumpad();x.focus();return;
  }
  if(mode==='angle'){
    const measure=document.createElement('input');measure.readOnly=true;measure.placeholder='Maß';measure.className='measure';
    const angle=document.createElement('input');angle.readOnly=true;angle.placeholder='Winkel';angle.className='angle-measure';
    const ok=document.createElement('button');ok.textContent='OK';ok.className='ok';
    ok.onclick=()=>{const length=Number(measure.value.replace(',','.'));const deg=Number(angle.value.replace(',','.'));if(!length||!deg)return;state.commands.push({id:makeId(),typ:'geradeaus',winkel:deg,laenge_cm:length,text_original:`${length} Winkel ${deg}`,status:'ok',mode:'angle'});renderCommandRows();recalculate();zoomLatest();};
    row.append(measure,angle,ok);placeNumpad();measure.focus();return;
  }
  if(mode==='close'){
    const g=buildGeometry(state.commands);
    const gap=Math.hypot(g.start.x-g.current.x,g.start.y-g.current.y);
    const deviation=document.createElement('span');deviation.className='deviation';
    deviation.textContent=`X ${formatLength(g.current.x)} Y ${formatLength(g.current.y)} · Abweichung ${formatLength(gap)} cm`;
    const ok=document.createElement('button');ok.textContent='OK';ok.className='ok';
    ok.onclick=()=>{state.commands.push({id:makeId(),typ:'schließen',winkel:0,laenge_cm:null,text_original:'schließen',status:'ok',mode:'close'});renderCommandRows();recalculate();zoomLatest();scrollToCanvasAndFocus();};
    row.classList.add('close-row');row.append(deviation,ok);return;
  }
  const measure=document.createElement('input');measure.readOnly=true;measure.placeholder='Maß';measure.className='measure';
  const layerName=state.activeLayer;
  const active=state.layers.find(l=>l.name===layerName)||state.layers[0];
  const color=active?.color||'#0000ff';
  const re=document.createElement('button');re.textContent='RE';re.className='direction';
  const li=document.createElement('button');li.textContent='LI';li.className='direction';
  let direction='geradeaus';
  re.onclick=()=>{direction='rechts';re.classList.add('active');li.classList.remove('active');};
  li.onclick=()=>{direction='links';li.classList.add('active');re.classList.remove('active');};
  const ok=document.createElement('button');ok.textContent='OK';ok.className='ok';
  ok.onclick=()=>{
    const length=Number(measure.value.replace(',','.'));
    if(!length)return;
    if(state.editingId){
      const command=state.commands.find(c=>c.id===state.editingId);
      if(command){command.laenge_cm=length;state.editingId=null;renderCommandRows();recalculate();zoomLatest();return;}
    }
    let typ='geradeaus',winkel=0;
    if(direction==='rechts'){typ='rechts';winkel=90;}
    if(direction==='links'){typ='links';winkel=-90;}
    state.commands.push({id:makeId(),typ,winkel,laenge_cm:length,text_original:`${length}`,status:'ok',mode:'standard',color,layer:layerName});
    renderCommandRows();recalculate();zoomLatest();scrollToCanvasAndFocus();
  };
  row.append(measure,re,li,ok);placeNumpad();measure.focus();
}
function parseDirectionDictation(text){
  const matches=[...String(text).toLowerCase().replace(/,/g,'.').matchAll(/(rechts|links)\s*(-?\d+(?:\.\d+)?)/g)];
  return matches.map((m,i)=>({id:makeId(),typ:m[1]==='rechts'?'rechts':'links',winkel:m[1]==='rechts'?90:-90,laenge_cm:Number(m[2]),text_original:`${m[1]} ${m[2]}`,status:'ok',mode:'standard'}));
}
function focusDraft(){requestAnimationFrame(()=>{const target=$('commandRows')?.querySelector('.draft-row .measure')||$('commandRows')?.querySelector('.draft-row input');target?.focus?.({preventScroll:true});});}
function scrollToCanvasAndFocus(){}
function addCoordinate(relX,relY){
  if(!Number.isFinite(relX)||!Number.isFinite(relY))return;
  let heading=0;
  for(const c of state.commands){if(c.status==='ok'){if(c.typ==='rechts')heading+=Math.abs(c.winkel||90);else if(c.typ==='links')heading-=Math.abs(c.winkel||90);else if(c.typ==='geradeaus')heading+=c.winkel||0;}}
  const target=Math.atan2(relY,relX)*180/Math.PI;
  let turn=((target-heading+540)%360)-180;
  const length=Math.hypot(relX,relY);
  state.commands.push({id:makeId(),typ:'geradeaus',winkel:turn,laenge_cm:length,text_original:`X ${relX}, Y ${relY}`,status:'ok',mode:'coordinates',relX,relY});
  renderCommandRows();recalculate();zoomLatest();focusDraft();
}
function updateCoordinateCommand(c,index,relX,relY){
  if(!Number.isFinite(relX)||!Number.isFinite(relY))return;
  let heading=0;
  for(const previous of state.commands.slice(0,index)){
    if(previous.status==='ok'){
      if(previous.typ==='rechts'||previous.typ==='links'||previous.typ==='drehen')heading+=previous.winkel||0;
      else if(previous.typ==='geradeaus')heading+=previous.winkel||0;
    }
  }
  const target=Math.atan2(relY,relX)*180/Math.PI;
  c.mode='coordinates';c.relX=relX;c.relY=relY;c.typ='geradeaus';
  c.winkel=((target-heading+540)%360)-180;c.laenge_cm=Math.hypot(relX,relY);
  recalculate();scrollToCanvasAndFocus();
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
  const canvas=$('floorplan'),rect=canvas.getBoundingClientRect(),pad=55;
  const dx=s.to.x-s.from.x,dy=s.to.y-s.from.y,len=Math.hypot(dx,dy);
  state.view.scale=Math.min(rect.width/(Math.max(len,1)+pad*2),rect.height/(Math.max(len,1)+pad*2))*state.lineZoomFactor;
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
  state.hitAreas=[];
  state.angleAreas=[];
  for(const s of g.segments){
    const a=tr(s.from),b=tr(s.to);ctx.strokeStyle=s.command?.id===state.highlightId?'#f59e0b':(s.command?.color||'#087ea4');ctx.lineWidth=4;
    ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();
    if(state.dimensions){
      const mx=(a.x+b.x)/2,my=(a.y+b.y)/2,len=Math.hypot(b.x-a.x,b.y-a.y);
      if(len>18){ctx.save();ctx.translate(mx,my);let angle=Math.atan2(b.y-a.y,b.x-a.x);if(angle<-Math.PI/2||angle>Math.PI/2)angle+=Math.PI;ctx.rotate(angle);ctx.fillStyle='#17202a';ctx.font='bold 14px sans-serif';ctx.textAlign='center';ctx.fillText(`${formatLength(s.length)} cm`,0,-7);ctx.restore();state.hitAreas.push({x:mx-35,y:my-18,w:70,h:24,command:s.command});}
    }
  }
  if(state.angles){
    let heading=0;
    for(const c of state.commands.filter(c=>c.status==='ok')){
      if(c.typ==='rechts'||c.typ==='links'||c.typ==='drehen'){heading+=c.winkel||0;continue;}
    }
    g.segments.forEach((s,i)=>{
      if(i===0)return;
      const p=tr(s.from);ctx.fillStyle='#b45309';ctx.font='bold 13px sans-serif';ctx.textAlign='left';
      const a=state.commands[i]?.winkel;if(typeof a==='number'&&Math.abs(a)>0){ctx.fillText(`${formatLength(Math.abs(a))}°`,p.x+7,p.y-7);state.angleAreas.push({x:p.x,y:p.y,w:55,h:24,command:state.commands[i]});}
    });
  }
  for(const s of g.segments){
    for(const p of [s.from,s.to]){
      const q=tr(p);ctx.fillStyle='#fff';ctx.strokeStyle='#087ea4';ctx.lineWidth=2;ctx.beginPath();ctx.arc(q.x,q.y,7,0,Math.PI*2);ctx.fill();ctx.stroke();
    }
  }
  const start=tr(g.start),cur=tr(g.current);
  ctx.fillStyle='#dc2626';ctx.beginPath();ctx.arc(start.x,start.y,5,0,Math.PI*2);ctx.fill();
  ctx.fillStyle='#087ea4';ctx.beginPath();ctx.arc(cur.x,cur.y,7,0,Math.PI*2);ctx.fill();
  ctx.strokeStyle='#ff3b30';ctx.lineWidth=1;
  ctx.beginPath();ctx.moveTo(cur.x-14,cur.y);ctx.lineTo(cur.x+14,cur.y);ctx.moveTo(cur.x,cur.y-14);ctx.lineTo(cur.x,cur.y+14);ctx.stroke();
  state.vertexAreas=[];
  for(const s of g.segments)for(const p of [s.from,s.to]){const q=tr(p);state.vertexAreas.push({x:q.x,y:q.y,p});}
}

function download(blob,name){
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;document.body.append(a);a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);a.remove();
}
const pointers=new Map();
let pinchStart=null;
let pinchGestureAnchor=null;
const floorplan=()=>document.getElementById('floorplan');
floorplan().addEventListener('pointerdown',e=>{
  floorplan().setPointerCapture(e.pointerId);
  pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
  if(pointers.size===2){
    const p=[...pointers.values()],rect=floorplan().getBoundingClientRect();
    const center={x:(p[0].x+p[1].x)/2-rect.left,y:(p[0].y+p[1].y)/2-rect.top};
    pinchStart={distance:Math.hypot(p[0].x-p[1].x,p[0].y-p[1].y),scale:state.view.scale};
    pinchGestureAnchor={x:(center.x-state.view.x)/state.view.scale,y:(center.y-state.view.y)/state.view.scale};
  }
});
floorplan().addEventListener('pointermove',e=>{
  if(!pointers.has(e.pointerId))return;
  const old=pointers.get(e.pointerId);
  pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
  if(pointers.size===1){
    state.view.x+=e.clientX-old.x;
    state.view.y+=e.clientY-old.y;
  }else if(pointers.size>=2&&pinchStart&&pinchGestureAnchor){
    const p=[...pointers.values()].slice(0,2);
    const rect=floorplan().getBoundingClientRect();
    const center={x:(p[0].x+p[1].x)/2-rect.left,y:(p[0].y+p[1].y)/2-rect.top};
    const distance=Math.hypot(p[0].x-p[1].x,p[0].y-p[1].y);
    state.view.scale=pinchStart.scale*(distance/pinchStart.distance);
    state.view.x=center.x-pinchGestureAnchor.x*state.view.scale;
    state.view.y=center.y-pinchGestureAnchor.y*state.view.scale;
  }
  draw();
});
floorplan().addEventListener('pointerup',e=>{
  const rect=floorplan().getBoundingClientRect();
  const x=e.clientX-rect.left,y=e.clientY-rect.top;
  if(pointers.size===1){
    const vertex=state.vertexAreas?.find(v=>Math.hypot(x-v.x,y-v.y)<=14);
    if(vertex){
      state.selectedVertex=vertex.p;
      state.pendingStart=vertex.p;
    }
    const hit=state.hitAreas.find(h=>x>=h.x&&x<=h.x+h.w&&y>=h.y&&y<=h.y+h.h);
    if(hit?.command){
      textDialog('Maß korrigieren',formatLength(hit.command.laenge_cm),value=>{
        const length=Number(String(value).replace(',','.'));if(!Number.isFinite(length))return;
        hit.command.laenge_cm=length;recalculate();zoomLatest();
      });
    }
    const angleHit=state.angleAreas.find(h=>x>=h.x&&x<=h.x+h.w&&y>=h.y-20&&y<=h.y+h.h);
    if(angleHit?.command){
      textDialog('Winkel ändern',formatLength(Math.abs(angleHit.command.winkel||0)),value=>{
        const angle=Number(String(value).replace(',','.'));if(!Number.isFinite(angle))return;
        angleHit.command.winkel=angleHit.command.winkel<0?-Math.abs(angle):Math.abs(angle);
        recalculate();zoomLatest();
      });
    }
  }
  pointers.delete(e.pointerId);
  if(pointers.size<2){pinchStart=null;pinchGestureAnchor=null;}
});
floorplan().addEventListener('pointercancel',e=>{pointers.delete(e.pointerId);if(pointers.size<2){pinchStart=null;pinchGestureAnchor=null;}});
async function saveDrawing(closeAfter=false){
  if(!state.drawing)return;
  state.drawing.commands=state.commands;state.drawing.layers=state.layers;state.drawing.activeLayer=state.activeLayer;state.drawing.updated=Date.now();
  await storage.saveProject(state.drawing);if(closeAfter)closeDrawing();
}
$('newFolder').onclick=newFolder;
$('drawingTitle').onclick=renameDrawing;
$('backButton').onclick=()=>saveDrawing(true);
$('undoLineButton').onclick=()=>{
  if(!state.commands.length)return;
  state.commands.pop();recalculate();zoomLatest();
};
$('undoLineButtonSmall').onclick=()=>{$('undoLineButton').click();};
$('dictationMeasureButton').onclick=()=>{$('dictationMeasureText').focus();};
$('dictationMeasureText').addEventListener('input',e=>{
  const number=e.target.value.match(/-?\d+(?:[,.]\d+)?/)?.[0];
  if(number)$('newMeasure').value=number.replace('.',',');
});
$('directionLeft').onclick=()=>{state.pendingDirection='links';$('directionLeft').classList.add('active');$('directionRight').classList.remove('active');};
$('directionRight').onclick=()=>{state.pendingDirection='rechts';$('directionRight').classList.add('active');$('directionLeft').classList.remove('active');};
$('directionStraight').onclick=()=>{state.pendingDirection='geradeaus';document.querySelectorAll('#directionLeft,#directionRight,#directionStraight').forEach(b=>b.classList.remove('active'));$('directionStraight').classList.add('active');commitPendingDirection();};
$('directionLeft').onclick=()=>{state.pendingDirection='links';document.querySelectorAll('#directionLeft,#directionRight,#directionStraight').forEach(b=>b.classList.remove('active'));$('directionLeft').classList.add('active');commitPendingDirection();};
$('directionRight').onclick=()=>{state.pendingDirection='rechts';document.querySelectorAll('#directionLeft,#directionRight,#directionStraight').forEach(b=>b.classList.remove('active'));$('directionRight').classList.add('active');commitPendingDirection();};
function commitPendingDirection(){
  const length=Number($('newMeasure').value.replace(',','.'));
  if(!length)return;
  if(state.editingId){
    const command=state.commands.find(c=>c.id===state.editingId);
    if(command){command.laenge_cm=length;state.editingId=null;$('newMeasure').value='';recalculate();zoomLatest();return;}
  }
  $('dictationMeasureButton').onclick=()=>{
    const field=$('dictationMeasureText');
    field.hidden=false;
    field.focus();
  };
  $('dictationMeasureText').addEventListener('input',e=>{
    const number=e.target.value.match(/-?\d+(?:[,.]\d+)?/)?.[0];
    if(number)$('newMeasure').value=number.replace('.',',');
  });
  $('dictationMeasureText').addEventListener('blur',()=>{
    if(!$('dictationMeasureText').value.trim())$('dictationMeasureText').hidden=true;
  });
  const typ=state.pendingDirection==='links'?'links':state.pendingDirection==='rechts'?'rechts':'geradeaus';
  let winkel=typ==='links'?-90:typ==='rechts'?90:0;
  if(typ==='geradeaus'&&state.commands.length===0)winkel=-90;
  const active=state.layers.find(l=>l.name===state.activeLayer)||state.layers[0];
  state.commands.push({id:makeId(),typ,winkel,laenge_cm:length,text_original:String(length),status:'ok',mode:'standard',color:active?.color||'#087ea4',layer:state.activeLayer});
  $('newMeasure').value='';recalculate();zoomLatest();
}
$('dictationButton').onclick=()=>{
  const Recognition=globalThis.SpeechRecognition||globalThis.webkitSpeechRecognition;
  if(!Recognition)return;
  const r=new Recognition();r.lang='de-DE';r.continuous=false;r.interimResults=false;
  r.onresult=e=>{const text=[...e.results].map(x=>x[0].transcript).join('');const add=parseDirectionDictation(text);if(add.length){const active=state.layers.find(l=>l.name===state.activeLayer)||state.layers[0];add.forEach(c=>{c.color=active?.color||'#087ea4';c.layer=state.activeLayer;});state.commands.push(...add);recalculate();zoomLatest();}};
  r.start();
};
$('hamburgerButton').onclick=()=>{$('drawingMenuPage').hidden=false;$('drawingView').querySelector('.drawing-header').hidden=true;$('drawingView').querySelector('.canvas-wrap').hidden=true;$('drawingView').querySelector('.drawing-tools').hidden=true;};
$('closeMenuPage').onclick=()=>{$('drawingMenuPage').hidden=true;$('drawingView').querySelector('.drawing-header').hidden=false;$('drawingView').querySelector('.canvas-wrap').hidden=false;$('drawingView').querySelector('.drawing-tools').hidden=false;};
$('fitButton').onclick=fitView;
$('drawingGridSetting').onchange=e=>{state.grid=e.target.checked;draw();};
$('drawingDimensionsSetting').onchange=e=>{state.dimensions=e.target.checked;localStorage.setItem('aufmass-dimensions',String(state.dimensions));draw();};
$('drawingAnglesSetting').onchange=e=>{state.angles=e.target.checked;localStorage.setItem('aufmass-angles',String(state.angles));draw();};
$('lineZoomFactorSetting').onchange=e=>{state.lineZoomFactor=Math.max(.5,Math.min(3,Number(e.target.value)||1));localStorage.setItem('aufmass-line-zoom',String(state.lineZoomFactor));};
document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>{
  document.querySelectorAll('[data-view]').forEach(x=>x.classList.toggle('active',x===b));
  $('libraryMain').hidden=b.dataset.view!=='library';$('settingsMain').hidden=b.dataset.view!=='settings';
});
$('commandModeButtons')?.addEventListener('click',e=>{
  const button=e.target.closest('[data-mode]');
  if(!button)return;
  state.draftMode=button.dataset.mode;
  document.querySelectorAll('#commandModeButtons [data-mode]').forEach(b=>b.classList.toggle('active',b===button));
  const draft=$('commandRows')?.querySelector('.draft-row');
  if(draft)buildDraftMode(draft,state.draftMode);
  placeNumpad();
});
$('addLayer').onclick=()=>{
  const name=$('layerName').value.trim();
  if(!name)return;
  const color=$('layerColor').value;
  const existing=state.layers.find(l=>l.name===name);
  if(existing){existing.color=color;}else{state.layers.push({name,color});}
  state.activeLayer=name;renderActiveLayers();  if(state.drawing)state.drawing.layers=state.layers;
  saveDrawing(false);
};
$('activeLayer').onchange=e=>{state.activeLayer=e.target.value;if(state.drawing){state.drawing.activeLayer=state.activeLayer;saveDrawing(false);}};
function renderActiveLayers(){
  const select=$('activeLayer');select.innerHTML='';
  const names={'#087ea4':'Systemblau','#ff0000':'Rot','#00aa00':'Grün','#0000ff':'Blau','#000000':'Schwarz'};
  state.layers.forEach(l=>{const o=document.createElement('option');o.value=l.name;o.textContent=`${l.name} – ${names[l.color]||l.color}`;select.append(o);});
  select.value=state.activeLayer;
}
try{state.layers=state.drawing?.layers||[{name:'Standard',color:'#087ea4'}];}catch{}
state.activeLayer=state.drawing?.activeLayer||state.layers[0]?.name||'Standard';renderActiveLayers();
$('dxfButton').onclick=()=>download(new Blob([exportDXF(state.commands)],{type:'application/dxf'}),`${state.drawing?.name||'Grundriss'}.dxf`);
$('jsonButton').onclick=()=>download(new Blob([JSON.stringify({name:state.drawing?.name,commands:state.commands},null,2)],{type:'application/json'}),`${state.drawing?.name||'Grundriss'}.json`);
$('pngButton').onclick=()=>{$('floorplan').toBlob(b=>download(b,`${state.drawing?.name||'Grundriss'}.png`),'image/png');};
$('shareButton').onclick=async()=>{const file=new File([exportDXF(state.commands)],`${state.drawing?.name||'Grundriss'}.dxf`,{type:'application/dxf'});if(navigator.share&&(!navigator.canShare||navigator.canShare({files:[file]}))){try{await navigator.share({files:[file],title:state.drawing?.name});return}catch{}}download(file,file.name);};
state.grid=localStorage.getItem('aufmass-grid')==='true';
state.dimensions=localStorage.getItem('aufmass-dimensions')!== 'false';
state.angles=localStorage.getItem('aufmass-angles')!== 'false';
state.lineZoomFactor=Math.max(.5,Math.min(3,Number(localStorage.getItem('aufmass-line-zoom'))||1));
storage.requestPersistentStorage();refreshProjects();
window.addEventListener('resize',draw);
if('serviceWorker'in navigator){navigator.serviceWorker.register('./sw.js').then(r=>r.addEventListener('updatefound',()=>{const w=r.installing;w?.addEventListener('statechange',()=>{if(w.state==='installed'&&navigator.serviceWorker.controller)$('updateBanner').hidden=false;});}));}
$('reloadButton').onclick=()=>navigator.serviceWorker.getRegistration().then(r=>r?.waiting?.postMessage('SKIP_WAITING'));

$('numpad').addEventListener('pointerdown',e=>{
  const key=e.target.closest('[data-key]')?.dataset.key;
  if(!key)return;
  e.preventDefault();
  const active=document.activeElement;
  const target=(active?.classList?.contains('measure') || active?.classList?.contains('coord') || active?.classList?.contains('angle-measure'))
    ?active
    :$('newMeasure');
  if(!target)return;
  try{target.focus({preventScroll:true});}catch{target.focus();}
  if(key==='back')target.value=target.value.slice(0,-1);
  else if(key===','&&!target.value.includes(','))target.value += ',';
  else if(/^\d$/.test(key))target.value += key;
  const command=state.commands.find(c=>c.id===target.dataset.commandId);
  if(command){
    const value=Number(target.value.replace(',','.'))||0;
    if(target.classList.contains('angle-measure'))command.winkel=(command.winkel>=0?1:-1)*value;
    else command.laenge_cm=value;
    draw();saveDrawing(false);
  }
  if(state.editingId){
    const command=state.commands.find(c=>c.id===state.editingId);
    if(command){command.laenge_cm=Number(target.value.replace(',','.'))||0;recalculate();zoomLatest();}
  }
  if(state.editingId){
    const command=state.commands.find(c=>c.id===state.editingId);
    if(command){command.laenge_cm=Number(target.value.replace(',','.'))||0;recalculate();zoomLatest();}
  }
});
