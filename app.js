import {parseText,parseCommand,makeId} from './parser.js';
import {buildGeometry,polygonMetrics} from './geometry.js';
import {exportDXF} from './dxf.js';
import * as storage from './storage.js';

const appState={commands:[],projectId:crypto.randomUUID?.()||String(Date.now()),projectName:'Grundriss',view:{scale:1,x:0,y:0},highlightId:null,recognition:null};
const $=id=>document.getElementById(id);

function commandLabel(c) {
  if(c.status==='unklar') return c.text_original;
  if(c.typ==='geradeaus') return `${formatLength(c.laenge_cm)} cm geradeaus`;
  if(c.typ==='rechts') return `90° rechts, ${formatLength(c.laenge_cm)} cm`;
  if(c.typ==='links') return `90° links, ${formatLength(c.laenge_cm)} cm`;
  if(c.typ==='drehen') return `${Math.abs(c.winkel)}° ${c.winkel>=0?'rechts':'links'} drehen`;
  if(c.typ==='schließen') return 'Schließen';
  return c.text_original;
}
function formatLength(n){return Number(n.toFixed(1)).toLocaleString('de-DE');}
function warnings(c){const w=[];if(typeof c.laenge_cm==='number'&&(c.laenge_cm<2||c.laenge_cm>5000))w.push('Plausibilität prüfen: Länge außerhalb 2–5000 cm');if(typeof c.winkel==='number'&&c.winkel!==0&&(Math.abs(c.winkel)>180))w.push('Plausibilität prüfen: Winkel über 180°');if(c.winkel===0&&c.typ==='drehen')w.push('Plausibilität prüfen: Winkel 0°');return w;}

function applyInput() {
  const parsed=parseText($('dictation').value);
  parsed.forEach(c=>{
    if(c.typ==='zurück'){appState.commands.pop();return;}
    if(c.typ==='neu'){confirmAction('Grundriss wirklich löschen?',()=>{appState.commands=[];render();});return;}
    appState.commands.push(c);
  });
  $('dictation').value='';
  render();
  const spoken=parsed.filter(c=>c.status==='ok').map(commandLabel).join(', ');
  if($('speechToggle').checked&&spoken)speechSynthesis.speak(new SpeechSynthesisUtterance(spoken));
  const last=parsed.filter(c=>c.status==='ok'&&typeof c.laenge_cm==='number').at(-1);
  if(last){appState.highlightId=last.id;setTimeout(()=>{appState.highlightId=null;draw();},1000);}
  autosave();
}

function render() {
  const list=$('commandList');list.innerHTML='';
  appState.commands.forEach((c,i)=>{
    const li=document.createElement('li');
    li.className=c.status==='unklar'?'unknown':'';
    if(warnings(c).length)li.className+=' warning';
    li.innerHTML=`<span>${i+1}. ${c.status==='unklar'?escapeHtml(c.text_original):escapeHtml(commandLabel(c))}</span>`;
    if(c.status==='unklar')li.append(document.createTextNode(' — unklar'));
    warnings(c).forEach(w=>li.append(document.createElement('br'),document.createTextNode(w)));
    li.tabIndex=0;li.setAttribute('role','button');
    li.addEventListener('click',()=>openEdit(c));
    const del=document.createElement('button');del.textContent='Löschen';del.addEventListener('click',e=>{e.stopPropagation();appState.commands=appState.commands.filter(x=>x!==c);render();autosave();});
    li.append(del);list.append(li);
  });
  const metrics=polygonMetrics(appState.commands), g=metrics.geometry;
  let text='';
  if(metrics.geometry.closeRequested) text=`Umfang ${formatLength(metrics.perimeter_cm/100)} m · Fläche ${formatLength(metrics.area_m2)} m²`;
  if(metrics.gap_cm!=null) text+=` · Schließt mit ${formatLength(metrics.gap_cm)} cm Abweichung`;
  $('metrics').textContent=text;
  draw();
}

function escapeHtml(s){const d=document.createElement('div');d.textContent=s;return d.innerHTML;}
function openEdit(c){
  if(c.status==='unklar')return;
  $('editOriginal').value=c.id;$('editLength').value=c.laenge_cm||'';$('editAngle').value=Math.abs(c.winkel||0);
  $('editDirection').value=c.typ==='links'?'links':c.typ==='rechts'?'rechts':'geradeaus';$('editDialog').showModal();
}
$('editSave').addEventListener('click',e=>{
  e.preventDefault();const c=appState.commands.find(x=>x.id===$('editOriginal').value);if(!c)return;
  c.laenge_cm=Number($('editLength').value)||0;
  const dir=$('editDirection').value;c.typ=dir;c.winkel=dir==='rechts'?90:dir==='links'?-90:Number($('editAngle').value)||0;
  if(dir==='rechts'||dir==='links')c.winkel=dir==='rechts'?90:-90;
  $('editDialog').close();render();autosave();
});

function confirmAction(text,action){
  $('confirmText').textContent=text; const dlg=$('confirmDialog');dlg.returnValue='';dlg.showModal();
  $('confirmYes').onclick=()=>{dlg.close('yes');action();};
  dlg.addEventListener('close',()=>{if(dlg.returnValue==='yes'){}},{once:true});
}
// native dialog close result handling
$('confirmDialog').addEventListener('close',()=>{});

function fitView(){
  const g=buildGeometry(appState.commands), points=[g.start,g.current,...g.segments.flatMap(s=>[s.from,s.to])];
  const xs=points.map(p=>p.x),ys=points.map(p=>p.y);
  const canvas=$('floorplan'), rect=canvas.getBoundingClientRect();
  const w=rect.width,h=rect.height,pad=35,minx=Math.min(...xs),maxx=Math.max(...xs),miny=Math.min(...ys),maxy=Math.max(...ys);
  appState.view.scale=Math.min((w-2*pad)/Math.max(1,maxx-minx),(h-2*pad)/Math.max(1,maxy-miny));
  appState.view.x=w/2-(minx+maxx)/2*appState.view.scale;
  appState.view.y=h/2-(miny+maxy)/2*appState.view.scale;
  updateScale();
}
function updateScale(){ $('scaleDisplay').textContent=`Maßstab: ${appState.view.scale? (100/appState.view.scale).toFixed(0):'—'} px/m (nicht kalibriert)`;}

function draw(){
  const canvas=$('floorplan'),rect=canvas.getBoundingClientRect(),dpr=devicePixelRatio||1;
  if(canvas.width!==Math.round(rect.width*dpr)||canvas.height!==Math.round(rect.height*dpr)){canvas.width=Math.round(rect.width*dpr);canvas.height=Math.round(rect.height*dpr);}
  const ctx=canvas.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,rect.width,rect.height);
  if(appState.view.scale===1&&appState.commands.length)fitView();
  const tr=(p)=>({x:p.x*appState.view.scale+appState.view.x,y:p.y*appState.view.scale+appState.view.y});
  if($('gridToggle').checked){ctx.strokeStyle='#bbc8d6';ctx.lineWidth=.5;for(let x=appState.view.x%20;x<rect.width;x+=20){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,rect.height);ctx.stroke();}for(let y=appState.view.y%20;y<rect.height;y+=20){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(rect.width,y);ctx.stroke();}}
  const g=buildGeometry(appState.commands);
  g.segments.forEach(s=>{
    const a=tr(s.from),b=tr(s.to);ctx.strokeStyle=s.command?.id===appState.highlightId?'#f0a500':'#087ea4';ctx.lineWidth=s.command?.id===appState.highlightId?7:4;ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();
    const mx=(a.x+b.x)/2,my=(a.y+b.y)/2,len=Math.hypot(b.x-a.x,b.y-a.y);if(len>20){let angle=Math.atan2(b.y-a.y,b.x-a.x);if(angle<-Math.PI/2||angle>Math.PI/2)angle+=Math.PI;ctx.save();ctx.translate(mx,my);ctx.rotate(angle);ctx.fillStyle=getComputedStyle(document.body).color;ctx.font='12px sans-serif';ctx.textAlign='center';ctx.fillText(`${formatLength(s.length)} cm`,0,-5);ctx.restore();}
  });
  const start=tr(g.start);ctx.fillStyle='#e63946';ctx.beginPath();ctx.arc(start.x,start.y,5,0,Math.PI*2);ctx.fill();
  const cur=tr(g.current);ctx.fillStyle='#087ea4';ctx.beginPath();ctx.arc(cur.x,cur.y,7,0,Math.PI*2);ctx.fill();
  let heading=0;appState.commands.filter(c=>c.status==='ok').forEach(c=>{if(c.typ==='drehen')heading+=c.winkel;else if(c.typ==='rechts')heading+=c.winkel||90;else if(c.typ==='links')heading+=c.winkel||-90;else if(c.winkel)heading+=c.winkel;});const ha=heading*Math.PI/180;ctx.strokeStyle='#087ea4';ctx.beginPath();ctx.moveTo(cur.x,cur.y);ctx.lineTo(cur.x+18*Math.cos(ha),cur.y+18*Math.sin(ha));ctx.stroke();
  updateScale();
}

let pointers=new Map();
const canvas=$('floorplan');
canvas.addEventListener('pointerdown',e=>{canvas.setPointerCapture(e.pointerId);pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});});
canvas.addEventListener('pointermove',e=>{
  if(!pointers.has(e.pointerId))return;
  const old=pointers.get(e.pointerId),dx=e.clientX-old.x,dy=e.clientY-old.y;
  const before=[...pointers.values()].map(p=>({...p}));
  pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
  if(pointers.size===1){appState.view.x+=dx;appState.view.y+=dy;}
  else if(before.length>=2){
    const oldDistance=Math.hypot(before[0].x-before[1].x,before[0].y-before[1].y);
    const now=[...pointers.values()],newDistance=Math.hypot(now[0].x-now[1].x,now[0].y-now[1].y);
    if(oldDistance>0&&newDistance>0){appState.view.scale*=newDistance/oldDistance;}
  }
  draw();
});
canvas.addEventListener('pointerup',e=>pointers.delete(e.pointerId));
canvas.addEventListener('pointercancel',e=>pointers.delete(e.pointerId));

async function autosave(){if(!appState.projectId)return;await storage.saveProject({id:appState.projectId,name:$('projectName').value||appState.projectName,commands:appState.commands,updated:Date.now()});}
function loadProject(p){appState.projectId=p.id;appState.projectName=p.name;$('projectName').value=p.name;appState.commands=p.commands||[];render();fitView();}

$('applyButton').addEventListener('click',applyInput);
$('resetView').addEventListener('click',()=>fitView());
$('gridToggle').addEventListener('change',draw);
$('projectName').addEventListener('change',autosave);
$('newProject').addEventListener('click',()=>confirmAction('Alle Befehle des aktuellen Grundrisses löschen?',()=>{appState.commands=[];appState.projectId=crypto.randomUUID?.()||String(Date.now());$('projectName').value='Grundriss';render();}));
$('renameProject').addEventListener('click',()=>{const name=$('projectName').value.trim();if(name)autosave();});
$('duplicateProject').addEventListener('click',()=>{const copy={...structuredClone(appState),id:undefined};copy.projectId=crypto.randomUUID?.()||String(Date.now());storage.saveProject({id:copy.projectId,name:$('projectName').value+' Kopie',commands:appState.commands,updated:Date.now()});});
$('deleteProject').addEventListener('click',()=>confirmAction('Projekt löschen?',()=>{storage.deleteProject(appState.projectId);appState.commands=[];render();}));
$('projectsButton').addEventListener('click',async()=>{const ps=await storage.listProjects();$('projectsList').innerHTML='';ps.forEach(p=>{const b=document.createElement('button');b.textContent=`${p.name} · ${new Date(p.updated).toLocaleString('de-DE')}`;b.onclick=()=>{$('projectsDialog').close();loadProject(p)};$('projectsList').append(b)});$('projectsDialog').showModal();});

function download(blob,name){const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;document.body.append(a);a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);a.remove();}
$('dxfButton').addEventListener('click',()=>download(new Blob([exportDXF(appState.commands)],{type:'application/dxf'}),($('projectName').value||'Grundriss')+'.dxf'));
$('jsonButton').addEventListener('click',()=>download(new Blob([JSON.stringify({name:$('projectName').value,commands:appState.commands},null,2)],{type:'application/json'}),($('projectName').value||'Grundriss')+'.json'));
$('importInput').addEventListener('change',async e=>{try{const data=JSON.parse(await e.target.files[0].text());$('projectName').value=data.name||'Grundriss';appState.commands=(data.commands||[]).map(c=>({...c,id:c.id||makeId()}));render();autosave();}catch{alertDialog('JSON konnte nicht gelesen werden.');}});
$('shareButton').addEventListener('click',async()=>{const file=new File([exportDXF(appState.commands)],($('projectName').value||'Grundriss')+'.dxf',{type:'application/dxf'});if(navigator.share&&(!navigator.canShare||navigator.canShare({files:[file]}))){try{await navigator.share({files:[file],title:$('projectName').value});return;}catch(e){if(e.name==='AbortError')return;}}download(file, file.name);});
$('pngButton').addEventListener('click',()=>{draw();$('floorplan').toBlob(blob=>download(blob,($('projectName').value||'Grundriss')+'.png'),'image/png');});

function alertDialog(text){$('confirmText').textContent=text;$('confirmYes').textContent='OK';$('confirmDialog').showModal();$('confirmYes').onclick=()=>{$('confirmDialog').close();};}

const Recognition=globalThis.SpeechRecognition||globalThis.webkitSpeechRecognition;
if(Recognition){$('micButton').hidden=false;appState.recognition=new Recognition();appState.recognition.lang='de-DE';appState.recognition.continuous=true;appState.recognition.interimResults=true;appState.recognition.onresult=e=>{$('dictation').value=[...e.results].map(r=>r[0].transcript).join('');if(e.results[e.results.length-1].isFinal)applyInput();};$('micButton').onclick=()=>appState.recognition.start();}

storage.requestPersistentStorage();
window.addEventListener('resize',()=>fitView());
window.addEventListener('load',()=>{fitView();render();});
if('serviceWorker'in navigator){let refreshing=false;navigator.serviceWorker.register('./sw.js').then(r=>r.addEventListener('updatefound',()=>{const w=r.installing;w?.addEventListener('statechange',()=>{if(w.state==='installed'&&navigator.serviceWorker.controller)$('updateBanner').hidden=false;});}));navigator.serviceWorker.addEventListener('controllerchange',()=>{if(refreshing)return;refreshing=true;location.reload();});}
$('reloadButton').addEventListener('click',()=>navigator.serviceWorker.getRegistration().then(r=>r?.waiting?.postMessage('SKIP_WAITING')));
