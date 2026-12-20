const pair = (code,value) => `${code}\n${value}\n`;

export function exportDXF(commands) {
  const geometry = buildGeometryForDXF(commands);
  let out = '0\nSECTION\n2\nHEADER\n9\n$ACADVER\n1\nAC1009\n9\n$INSUNITS\n70\n4\n0\nENDSEC\n';
  out += '0\nSECTION\n2\nENTITIES\n';
  for (const segment of geometry.segments) {
    const a = segment.from, b = segment.to;
    out += '0\nLINE\n8\nWAENDE\n';
    out += pair(10,a.x*10)+pair(20,-a.y*10)+pair(30,0)+pair(11,b.x*10)+pair(21,-b.y*10)+pair(31,0);
  }
  for (const segment of geometry.segments) {
    const mx=(segment.from.x+segment.to.x)/2*10, my=(-segment.from.y+-segment.to.y)/2*10;
    out += '0\nTEXT\n8\nMASSE\n'+pair(10,mx)+pair(20,my)+pair(30,0)+pair(40,40)+pair(1,`${Math.round(segment.length)} cm`);
  }
  out += '0\nENDSEC\n0\nEOF\n';
  return out;
}

function buildGeometryForDXF(commands) {
  let angle=0,x=0,y=0;
  const segments=[];
  let close=false;
  for(const c of commands||[]) {
    if(!c||c.status!=='ok') continue;
    if(c.typ==='drehen'){angle+=c.winkel;continue;}
    if(c.typ==='schließen'){close=true;continue;}
    if(typeof c.laenge_cm!=='number') continue;
    angle += c.typ==='rechts'||c.typ==='links'?Math.abs(c.winkel):(c.winkel||0);
    const nx=x+c.laenge_cm*Math.cos(angle*Math.PI/180),ny=y+c.laenge_cm*Math.sin(angle*Math.PI/180);
    segments.push({from:{x,y},to:{x:nx,y:ny},length:c.laenge_cm});
    x=nx;y=ny;
  }
  if(close && (Math.abs(x)>1e-8 || Math.abs(y)>1e-8)) segments.push({from:{x,y},to:{x:0,y:0},length:Math.hypot(x,y),closing:true});
  return {segments};
}
