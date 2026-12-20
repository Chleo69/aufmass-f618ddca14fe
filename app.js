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
  draftDirection:'geradeaus',
  dimensions:true,
  angles:true,
  keyboardGap:8
};

function uid(){return crypto.randomUUID?.()||`${Date.now()}-${Math.random()}`;}
function formatLength(n){if(n==null||Number.isNaN(n))return '';return Number(n.toFixed(2)).toLocaleString('de-DE',{minimumFractionDigits:0,maximumFractionDigits:2});}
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
  const commands=[...state.commands].reverse();
  commands.forEach(c=>{
    const index=state.commands.indexOf(c);
    const row=document.createElement('div');row.className='command-row';
    const mode=makeModeSelect();mode.value=c.mode||(c.typ==='schließen'?'close':'standard');
    mode.onchange=()=>{c.mode=mode.value;c.saveMode=mode.value;recalculate();};
    if(c.typ==='schließen'){const deviation=document.createElement('span');deviation.className='deviation';const g=buildGeometry(state.commands);deviation.textContent=`Abweichung: ${formatLength(g.gap??0)} cm`;row.append(mode,deviation);root.append(row);return;}
    if(c.mode==='coordinates'||c.mode==='xy'){const x=document.createElement('input');x.readOnly=true;x.value=c.relX??'';x.placeholder='X';x.className='coord';const y=document.createElement('input');y.readOnly=true;y.value=c.relY??'';y.placeholder='Y';y.className='coord';const ok=document.createElement('button');ok.textContent='OK';ok.className='ok';ok.onclick=()=>updateCoordinateCommand(c,index,Number(x.value),Number(y.value));row.append(mode,x,y,ok);root.append(row);return;}
    if(c.mode==='angle'){const angle=document.createElement('input');angle.readOnly=true;angle.value=formatLength(Math.abs(c.winkel||0)).replace('.',',');angle.className='measure angle-measure';angle.dataset.commandId=c.id;const re=document.createElement('button');re.textContent='RE';re.className=c.winkel>=0?'direction active':'direction';const li=document.createElement('button');li.textContent='LI';li.className=c.winkel<0?'direction active':'direction';const ok=document.createElement('button');ok.textContent='OK';ok.className='ok';ok.onclick=()=>{c.winkel=(re.classList.contains('active')?1:-1)*Number(angle.value.replace(',','.'));recalculate();scrollToCanvasAndFocus();};re.onclick=()=>{re.classList.add('active');li.classList.remove('active');};li.onclick=()=>{li.classList.add('active');re.classList.remove('active');};row.append(mode,angle,re,li,ok);root.append(row);return;}
    if(c.mode==='dictation'){const dict=document.createElement('textarea');dict.className='draft-dictation';dict.value=c.dictation||c.text_original||'';const ok=document.createElement('button');ok.textContent='OK';ok.className='ok';ok.onclick=()=>{c.dictation=dict.value;const parsed=parseText(dict.value);if(parsed[0])Object.assign(c,parsed[0],{mode:'dictation',dictation:dict.value});recalculate();scrollToCanvasAndFocus();};row.append(mode,dict,ok);root.append(row);return;}
    const measure=document.createElement('input');measure.readOnly=true;measure.value=formatLength(c.laenge_cm).replace('.',',');measure.className='measure';
    measure.dataset.commandId=c.id;
    measure.addEventListener('focus',()=>positionDraftAboveKeyboard(measure));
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
  placeNumpad();
}
function makeModeSelect(){
  const select=document.createElement('select');select.className='mode-select';
  [['standard','RE LI'],['coordinates','X-Y'],['angle','Winkel'],['close','Schließen'],['dictation','Diktat']].forEach(([v,t])=>{const o=document.createElement('option');o.value=v;o.textContent=t;select.append(o);});return select;
}
function switchRowMode(row,c,mode){renderCommandRows();const draft=$('commandRows').querySelector('.draft-row');if(draft){draft.dataset.mode=mode;buildDraftMode(draft,mode);} }
function addDraftRow(){
  const root=$('commandRows');
  const existing=root.querySelector('.draft-row');if(existing)return;
  const row=document.createElement('div');row.className='command-row draft-row';
  row.dataset.mode='standard';
  root.prepend(row);
  buildDraftMode(row,'standard');
  placeNumpad();
}
function placeNumpad(){
  const root=$('commandRows'),draft=root?.querySelector('.draft-row'),numpad=$('numpad');
  if(root&&draft&&numpad)draft.insertAdjacentElement('afterend',numpad);
}
function buildDraftMode(row,mode){
  row.innerHTML='';
  const select=makeModeSelect();select.value=mode;select.onchange=()=>{row.dataset.mode=select.value;buildDraftMode(row,select.value);placeNumpad();};row.append(select);
  if(mode==='dictation'){
    const dict=document.createElement('textarea');dict.className='draft-dictation';dict.placeholder='Diktat';
    const ok=document.createElement('button');ok.textContent='OK';ok.className='ok';
    ok.onclick=()=>{const add=parseDirectionDictation(dict.value);if(!add.length)return;state.commands.push(...add);renderCommandRows();recalculate();zoomLatest();scrollToCanvasAndFocus();};
    row.append(dict,ok);dict.focus();return;
  }
  if(mode==='coordinates'){
    const x=document.createElement('input');x.readOnly=true;x.placeholder='X';x.className='coord';
    const y=document.createElement('input');y.readOnly=true;y.placeholder='Y';y.className='coord';
    const ok=document.createElement('button');ok.textContent='OK';ok.className='ok';
    ok.onclick=()=>addCoordinate(Number(x.value.replace(',','.')),Number(y.value.replace(',','.')));
    row.append(x,y,ok);placeNumpad();x.focus();return;
  }
  if(mode==='angle'){
    const angle=document.createElement('input');angle.readOnly=true;angle.inputMode='decimal';angle.placeholder='Winkel';angle.className='measure angle-measure';
    const re=document.createElement('button');re.textContent='RE';re.className='direction';
    const li=document.createElement('button');li.textContent='LI';li.className='direction';
    let direction='rechts';
    re.onclick=()=>{direction='rechts';re.classList.add('active');li.classList.remove('active');};
    li.onclick=()=>{direction='links';li.classList.add('active');re.classList.remove('active');};
    const ok=document.createElement('button');ok.textContent='OK';ok.className='ok';
    ok.onclick=()=>{const deg=Number(angle.value.replace(',','.'));if(!deg)return;state.commands.push({id:makeId(),typ:direction==='rechts'?'drehen':'drehen',winkel:direction==='rechts'?deg:-deg,laenge_cm:null,text_original:`${deg} Winkel ${direction}`,status:'ok',mode:'angle'});renderCommandRows();recalculate();zoomLatest();scrollToCanvasAndFocus();};
    re.classList.add('active');row.append(angle,re,li,ok);angle.addEventListener('focus',()=>positionDraftAboveKeyboard(angle));angle.focus();return;
  }
  if(mode==='close'){
    const g=buildGeometry(state.commands);
    const gap=g.closeRequested?g.gap:Math.hypot(g.start.x-g.current.x,g.start.y-g.current.y);
    const deviation=document.createElement('span');deviation.className='deviation';deviation.textContent=`Abweichung: ${formatLength(gap??0)} cm`;
    const ok=document.createElement('button');ok.textContent='OK';ok.className='ok';
    ok.onclick=()=>{state.commands.push({id:makeId(),typ:'schließen',winkel:0,laenge_cm:null,text_original:'schließen',status:'ok',mode:'close'});renderCommandRows();recalculate();zoomLatest();scrollToCanvasAndFocus();};
    row.append(deviation,ok);return;
  }
  const measure=document.createElement('input');measure.readOnly=true;measure.placeholder='Maß';measure.className='measure';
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
    state.commands.push({id:makeId(),typ,winkel,laenge_cm:length,text_original:`${length}`,status:'ok',mode:'standard'});
    renderCommandRows();recalculate();zoomLatest();scrollToCanvasAndFocus();
  };
  row.append(measure,re,li,ok);placeNumpad();measure.addEventListener('focus',()=>positionDraftAboveKeyboard(measure));measure.focus();
}
function parseDirectionDictation(text){
  const matches=[...String(text).toLowerCase().replace(/,/g,'.').matchAll(/(rechts|links)\s*(-?\d+(?:\.\d+)?)/g)];
  return matches.map((m,i)=>({id:makeId(),typ:m[1]==='rechts'?'rechts':'links',winkel:m[1]==='rechts'?90:-90,laenge_cm:Number(m[2]),text_original:`${m[1]} ${m[2]}`,status:'ok',mode:'standard'}));
}
function focusDraft(){scrollToCanvasAndFocus();}
function scrollToCanvasAndFocus(){
  requestAnimationFrame(()=>{
    const draft=$('commandRows')?.querySelector('.draft-row');
    const target=draft?.querySelector('.measure') || draft?.querySelector('input');
    if(target){
      try{target.focus({preventScroll:true});}catch{target.focus();}
      positionDraftAboveKeyboard(target);
      setTimeout(()=>positionDraftAboveKeyboard(target),120);
    }
  });
}
function positionDraftAboveKeyboard(target){
  requestAnimationFrame(()=>{
    const row=target.closest('.command-row');
    if(!row)return;
    const rect=row.getBoundingClientRect();
    const vv=window.visualViewport;
    const viewportTop=vv?.offsetTop||0;
    const viewportBottom=viewportTop+(vv?.height||window.innerHeight);
    const keyboardTop=viewportBottom;
    const desiredBottom=keyboardTop-Math.max(0,state.keyboardGap);
    const delta=rect.bottom-desiredBottom;
    if(Math.abs(delta)>1)window.scrollBy({top:delta,behavior:'auto'});
  });
}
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
    if(state.dimensions){
      const mx=(a.x+b.x)/2,my=(a.y+b.y)/2,len=Math.hypot(b.x-a.x,b.y-a.y);
      if(len>18){ctx.save();ctx.translate(mx,my);let angle=Math.atan2(b.y-a.y,b.x-a.x);if(angle<-Math.PI/2||angle>Math.PI/2)angle+=Math.PI;ctx.rotate(angle);ctx.fillStyle='#17202a';ctx.font='bold 14px sans-serif';ctx.textAlign='center';      ctx.fillText(`${formatLength(s.length)} cm`,0,-7);ctx.restore();}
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
      const a=state.commands[i]?.winkel;if(typeof a==='number'&&Math.abs(a)>0)ctx.fillText(`${formatLength(Math.abs(a))}°`,p.x+7,p.y-7);
    });
  }
  const start=tr(g.start),cur=tr(g.current);
  ctx.fillStyle='#dc2626';ctx.beginPath();ctx.arc(start.x,start.y,5,0,Math.PI*2);ctx.fill();
  ctx.fillStyle='#087ea4';ctx.beginPath();ctx.arc(cur.x,cur.y,7,0,Math.PI*2);ctx.fill();
}

function download(blob,name){
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;document.body.append(a);a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);a.remove();
}
const pointers=new Map();
const floorplan=()=>document.getElementById('floorplan');
floorplan().addEventListener('pointerdown',e=>{
  floorplan().setPointerCapture(e.pointerId);
  pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
});
floorplan().addEventListener('pointermove',e=>{
  if(!pointers.has(e.pointerId))return;
  const old=pointers.get(e.pointerId);
  const before=[...pointers.values()];
  pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
  if(pointers.size===1){
    state.view.x+=e.clientX-old.x;
    state.view.y+=e.clientY-old.y;
  }else if(before.length>=2){
    const now=[...pointers.values()];
    const oldDistance=Math.hypot(before[0].x-before[1].x,before[0].y-before[1].y);
    const newDistance=Math.hypot(now[0].x-now[1].x,now[0].y-now[1].y);
    if(oldDistance>0&&newDistance>0)state.view.scale*=newDistance/oldDistance;
  }
  draw();
});
['pointerup','pointercancel'].forEach(type=>floorplan().addEventListener(type,e=>pointers.delete(e.pointerId)));
async function saveDrawing(closeAfter=false){
  if(!state.drawing)return;
  state.drawing.commands=state.commands;state.drawing.updated=Date.now();
  await storage.saveProject(state.drawing);if(closeAfter)closeDrawing();
}
$('newFolder').onclick=newFolder;
$('drawingTitle').onclick=renameDrawing;
$('backButton').onclick=()=>saveDrawing(true);
$('fitButton').onclick=fitView;
$('settingsButton').onclick=()=>{$('drawingGridSetting').checked=state.grid;$('drawingDimensionsSetting').checked=state.dimensions;$('drawingAnglesSetting').checked=state.angles;$('drawingScrollOffsetSetting').value=state.keyboardGap;$('settingsDialog').showModal();};
$('drawingGridSetting').onchange=e=>{state.grid=e.target.checked;draw();};
$('drawingDimensionsSetting').onchange=e=>{state.dimensions=e.target.checked;localStorage.setItem('aufmass-dimensions',String(state.dimensions));draw();};
$('drawingAnglesSetting').onchange=e=>{state.angles=e.target.checked;localStorage.setItem('aufmass-angles',String(state.angles));draw();};
$('drawingScrollOffsetSetting').onchange=e=>{state.keyboardGap=Math.max(0,Number(e.target.value)||0);localStorage.setItem('aufmass-keyboard-gap',String(state.keyboardGap));};
document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>{
  document.querySelectorAll('[data-view]').forEach(x=>x.classList.toggle('active',x===b));
  $('libraryMain').hidden=b.dataset.view!=='library';$('settingsMain').hidden=b.dataset.view!=='settings';
});
$('gridSetting').onchange=e=>{state.grid=e.target.checked;localStorage.setItem('aufmass-grid',String(state.grid));};
$('dimensionsSetting').onchange=e=>{state.dimensions=e.target.checked;localStorage.setItem('aufmass-dimensions',String(state.dimensions));};
$('anglesSetting').onchange=e=>{state.angles=e.target.checked;localStorage.setItem('aufmass-angles',String(state.angles));};
$('scrollOffsetSetting').onchange=e=>{state.keyboardGap=Math.max(0,Number(e.target.value)||0);localStorage.setItem('aufmass-keyboard-gap',String(state.keyboardGap));};
$('dxfButton').onclick=()=>download(new Blob([exportDXF(state.commands)],{type:'application/dxf'}),`${state.drawing?.name||'Grundriss'}.dxf`);
$('jsonButton').onclick=()=>download(new Blob([JSON.stringify({name:state.drawing?.name,commands:state.commands},null,2)],{type:'application/json'}),`${state.drawing?.name||'Grundriss'}.json`);
$('pngButton').onclick=()=>{$('floorplan').toBlob(b=>download(b,`${state.drawing?.name||'Grundriss'}.png`),'image/png');};
$('shareButton').onclick=async()=>{const file=new File([exportDXF(state.commands)],`${state.drawing?.name||'Grundriss'}.dxf`,{type:'application/dxf'});if(navigator.share&&(!navigator.canShare||navigator.canShare({files:[file]}))){try{await navigator.share({files:[file],title:state.drawing?.name});return}catch{}}download(file,file.name);};
state.grid=localStorage.getItem('aufmass-grid')==='true';
state.dimensions=localStorage.getItem('aufmass-dimensions')!== 'false';
state.angles=localStorage.getItem('aufmass-angles')!== 'false';
state.keyboardGap=Math.max(0,Number(localStorage.getItem('aufmass-keyboard-gap')??localStorage.getItem('aufmass-scroll-offset'))||8);
$('gridSetting').checked=state.grid;$('dimensionsSetting').checked=state.dimensions;$('anglesSetting').checked=state.angles;$('scrollOffsetSetting').value=state.keyboardGap;
storage.requestPersistentStorage();refreshProjects();
window.addEventListener('resize',draw);
window.visualViewport?.addEventListener('resize',()=>{
  const focused=document.activeElement;
  if(focused?.classList.contains('measure'))positionDraftAboveKeyboard(focused);
});
if('serviceWorker'in navigator){navigator.serviceWorker.register('./sw.js').then(r=>r.addEventListener('updatefound',()=>{const w=r.installing;w?.addEventListener('statechange',()=>{if(w.state==='installed'&&navigator.serviceWorker.controller)$('updateBanner').hidden=false;});}));}
$('reloadButton').onclick=()=>navigator.serviceWorker.getRegistration().then(r=>r?.waiting?.postMessage('SKIP_WAITING'));

$('numpad').addEventListener('pointerdown',e=>{
  const key=e.target.closest('[data-key]')?.dataset.key;
  if(!key)return;
  e.preventDefault();
  const active=document.activeElement;
  const draft=$('commandRows')?.querySelector('.draft-row');
  const target=(active?.closest('#commandRows') && (active.classList.contains('measure') || active.classList.contains('coord') || active.classList.contains('angle-measure')))
    ?active
    :(draft?.querySelector('.measure')||draft?.querySelector('.coord')||draft?.querySelector('.angle-measure'));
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
});
