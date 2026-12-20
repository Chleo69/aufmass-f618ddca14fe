export const toRadians = degrees => degrees * Math.PI / 180;

export function buildGeometry(commands) {
  let angle = 0;
  let x = 0, y = 0;
  const start = {x,y};
  const segments = [];
  let closeRequested = false;
  for (const c of commands) {
    if (!c || c.status !== 'ok') continue;
    if (c.typ === 'zurück' || c.typ === 'neu') continue;
    if (c.typ === 'drehen') { angle += c.winkel < 0 ? -Math.abs(c.winkel) : Math.abs(c.winkel); continue; }
    if (c.typ === 'schließen') { closeRequested = true; continue; }
    if (typeof c.laenge_cm !== 'number') continue;
    let turn = 0;
    if (c.typ === 'rechts') turn = Math.abs(c.winkel);
    if (c.typ === 'links') turn = Math.abs(c.winkel);
    if (c.typ === 'geradeaus') turn = c.winkel || 0;
    angle += turn;
    const next = {x:x + c.laenge_cm * Math.cos(toRadians(angle)), y:y + c.laenge_cm * Math.sin(toRadians(angle))};
    segments.push({from:{x,y},to:next,length:c.laenge_cm,direction:angle,command:c});
    x=next.x; y=next.y;
  }
  let gap = null;
  if (closeRequested) {
    gap = Math.hypot(start.x-x,start.y-y);
    if (gap < 1e-8) gap = 0;
    if (gap > 0) segments.push({from:{x,y},to:start,length:gap,direction:Math.atan2(start.y-y,start.x-x)*180/Math.PI,command:{typ:'geschlossen'},closing:true});
  }
  return {segments,start,current:{x,y},gap,closeRequested};
}

export function polygonMetrics(commands) {
  const geometry = buildGeometry(commands);
  let area = 0;
  const points = [geometry.start];
  for (const s of geometry.segments) if (!s.closing) points.push(s.to);
  if (geometry.closeRequested) {
    for (let i=0;i<points.length-1;i++) area += points[i].x*points[i+1].y-points[i+1].x*points[i].y;
  } else {
    for (let i=0;i<geometry.segments.length;i++) {
      const s=geometry.segments[i];
      area += s.from.x*s.to.y-s.to.x*s.from.y;
    }
  }
  const drawn = geometry.segments.filter(s=>!s.closing);
  const perimeter = drawn.reduce((n,s)=>n+s.length,0) + (geometry.closeRequested ? (geometry.gap || 0) : 0);
  return {area_cm2:Math.abs(area)/2,area_m2:Math.abs(area)/20000,perimeter_cm:perimeter,gap_cm:geometry.gap,geometry};
}
