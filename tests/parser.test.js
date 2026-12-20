import assert from 'node:assert/strict';
import {parseText} from '../parser.js';
import {buildGeometry,polygonMetrics} from '../geometry.js';
import {exportDXF} from '../dxf.js';

function ok(commands) { return commands.filter(c=>c.status==='ok'); }

{
  const cmds=ok(parseText('linie 132 dann rechts 24 dann links 150'));
  assert.deepEqual(cmds.map(c=>c.laenge_cm),[132,24,150]);
  const g=buildGeometry(cmds).segments;
  assert.deepEqual(g.map(s=>Math.round(s.direction/90)*90),[0,90,180]);
  console.log('✓ Linie/Rechts/Links');
}
{
  const cmds=ok(parseText('gerade 1 meter 50, 45 grad rechts 80'));
  assert.deepEqual(cmds.map(c=>c.laenge_cm),[150,80]);
  assert.equal(cmds[1].winkel,45);
  console.log('✓ Meter und Winkel');
}
{
  assert.equal(ok(parseText('hundertzweiunddreißig zentimeter'))[0].laenge_cm,132);
  assert.equal(ok(parseText('zwei meter zehn'))[0].laenge_cm,210);
  assert.equal(ok(parseText('rechts 1,5 m'))[0].laenge_cm,150);
  console.log('✓ Zahlwort und Dezimal');
}
{
  const cmds=parseText('rechteck gerade 400 rechts 300 rechts 400 rechts 300 schließen');
  const metrics=polygonMetrics(cmds);
  assert.ok(Math.abs(metrics.area_m2-12)<0.001);
  assert.ok(Math.abs(metrics.perimeter_cm/100-14)<0.001);
  assert.equal(metrics.gap_cm,0);
  console.log('✓ Rechteckfläche');
}
{
  const cmds=parseText('vollkommen kryptischer Unsinn');
  assert.equal(cmds[0].status,'unklar');
  assert.equal(buildGeometry(cmds).segments.length,0);
  console.log('✓ Unklar');
}
{
  const cmds=ok(parseText('gerade 400 rechts 300 rechts 400 rechts 300 schließen'));
  const dxf=exportDXF(cmds);
  assert.ok(dxf.includes('SECTION'));
  assert.ok(dxf.includes('HEADER'));
  assert.ok(dxf.includes('ENTITIES'));
  assert.ok(dxf.includes('EOF'));
  assert.equal((dxf.match(/\n0\nLINE\n/g)||[]).length,4);
  console.log('✓ DXF');
}
