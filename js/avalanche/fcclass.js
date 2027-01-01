/* ---------- forecast class: the forecast's aspects and elevations on the map ----------
   A forecast class (bands.js, fc: true) colours a cell when it faces an aspect
   and lies at an elevation the forecast names for one of its avalanche
   problems, in the danger colour for that elevation. For that the slope layer
   needs to know which forecast region every cell is in; fcTile works that out
   once per elevation tile and day. It follows the Today/Tomorrow switch of the
   forecast section, and loads its data whether that layer is on or not. */
const fcStatus = document.getElementById('fcStatus');
const fcTiles = new Map();    // "z/x/y|date" -> promise of {idx, recs} or null
let fcToken = 0;

function hasFcBand(){ return bands.some(b=>b.fc); }
function fcDate(){ return addDays(TODAY, +document.getElementById('dangerDay').value); }

function tileLon(z, x){ return x / Math.pow(2, z) * 360 - 180; }
function tileLatDeg(z, y){ return Math.atan(Math.sinh(Math.PI * (1 - 2*y/Math.pow(2, z)))) * 180/Math.PI; }

/* Services with geometry whose box meets [west, south, east, north],
   finest first so Livigno wins over Lombardy. */
function fcServicesIn(box){
  return SERVICES_FINE_FIRST.filter(s=>s.geo &&
    s.bbox[0] <= box[2] && s.bbox[2] >= box[0] && s.bbox[1] <= box[3] && s.bbox[3] >= box[1]);
}
/* A ring cut to a box (Sutherland–Hodgman). Region borders such as the
   Norwegian coast have thousands of points; cut to one tile, each cell is
   tested against a handful. Cutting rings one at a time keeps the even-odd
   count right for cells inside the box. */
function clipRing(r, box){
  let pts = r;
  const edges = [[0, 1, box[0]], [0, -1, box[2]], [1, 1, box[1]], [1, -1, box[3]]];
  for(const [ax, sign, v] of edges){
    if(!pts.length) break;
    const inside = p=>sign*(p[ax] - v) >= 0, out = [];
    for(let i=0; i<pts.length; i++){
      const a = pts[i], b = pts[(i+1) % pts.length], ia = inside(a), ib = inside(b);
      if(ia) out.push(a);
      if(ia !== ib){
        const t = (v - a[ax]) / (b[ax] - a[ax]);
        out.push([a[0] + t*(b[0]-a[0]), a[1] + t*(b[1]-a[1])]);
      }
    }
    pts = out;
  }
  return pts.length >= 3 ? pts : null;
}
/* A feature's polygons cut to a box, as a MultiPolygon, or null if none of it
   is inside. */
function clipGeom(g, box){
  const polys = g.type === 'Polygon' ? [g.coordinates]
    : g.type === 'MultiPolygon' ? g.coordinates
    : g.type === 'GeometryCollection' ? g.geometries.flatMap(x=>x.type === 'Polygon' ? [x.coordinates] : x.type === 'MultiPolygon' ? x.coordinates : [])
    : [];
  const out = [];
  polys.forEach(p=>{
    const outer = clipRing(p[0], box);
    if(!outer) return;
    out.push([outer, ...p.slice(1).map(r=>clipRing(r, box)).filter(Boolean)]);
  });
  return out.length ? {type:'MultiPolygon', coordinates:out} : null;
}
/* Regions and details of those services, ready to look things up in, cut to
   the box. Regions the forecast says nothing detailed about are left out. */
async function fcCandidates(box, date){
  const svc = fcServicesIn(box);
  const got = await Promise.all(svc.map(s=>
    Promise.all([loadRegions(s.id), loadDetails(s.id, date)]).catch(()=>null)));
  const out = [];
  out.failed = got.some(g=>!g || g[1].failed);
  got.forEach(g=>{
    if(!g) return;
    const [feats, det] = g;
    feats.forEach(f=>{
      const rec = det.get(f.properties.id);
      if(!rec || !(rec.problems.length || rec.levels.some(l=>l.asp != null))) return;
      if(f.box[0] > box[2] || f.box[2] < box[0] || f.box[1] > box[3] || f.box[3] < box[1]) return;
      const geometry = clipGeom(f.geometry, box);
      if(geometry) out.push({f:{geometry, box:geomBox(geometry)}, rec});
    });
  });
  return out;
}
function fcFind(cands, ll){
  for(let k=0; k<cands.length; k++){
    const f = cands[k].f;
    if(boxHas(f.box, ll) && geomHas(f.geometry, ll)) return k;
  }
  return -1;
}

/* Region index per cell (-1 = none). Point-in-polygon for 65 536 cells is
   slow on a phone, so cells go in 8×8 blocks: when the four corners and the
   middle agree, the whole block gets that region; only blocks on a border
   are tested cell by cell. Zoomed out, where a cell is hundreds of metres
   and a tile holds dozens of Alpine regions, the middle decides alone. */
const FC_BLOCK = 8;
function fcTile(z, x, y){
  const date = fcDate(), key = z + '/' + x + '/' + y + '|' + date;
  if(fcTiles.has(key)) return fcTiles.get(key);
  if(fcTiles.size > 600) fcTiles.clear();
  const p = (async ()=>{
    const box = [tileLon(z, x), tileLatDeg(z, y+1), tileLon(z, x+1), tileLatDeg(z, y)];
    const pad = (box[2] - box[0]) * 0.01;
    box[0] -= pad; box[1] -= pad; box[2] += pad; box[3] += pad;
    const cands = await fcCandidates(box, date);
    if(cands.failed) fcTiles.delete(key);       // no signal: try again on the next redraw
    if(!cands.length) return null;
    const lng = new Float64Array(256), lat = new Float64Array(256);
    for(let k=0; k<256; k++){
      lng[k] = tileLon(z, x + (k+0.5)/256);
      lat[k] = tileLatDeg(z, y + (k+0.5)/256);
    }
    const at = (px, py)=>fcFind(cands, {lng:lng[px], lat:lat[py]});
    const idx = new Int16Array(256*256);
    for(let by=0; by<256; by+=FC_BLOCK) for(let bx=0; bx<256; bx+=FC_BLOCK){
      const e = FC_BLOCK - 1, h = FC_BLOCK >> 1;
      if(z < 11){
        const k = at(bx + h, by + h);
        for(let py=by; py<by+FC_BLOCK; py++) idx.fill(k, py*256 + bx, py*256 + bx + FC_BLOCK);
        continue;
      }
      const k = at(bx, by);
      const same = k === at(bx+e, by) && k === at(bx, by+e) && k === at(bx+e, by+e) &&
                   k === at(bx + h, by + h);
      for(let py=by; py<by+FC_BLOCK; py++) for(let px=bx; px<bx+FC_BLOCK; px++){
        idx[py*256 + px] = same ? k : at(px, py);
      }
    }
    return {idx, recs: cands.map(c=>c.rec)};
  })();
  fcTiles.set(key, p);
  return p;
}

/* The region and forecast under one point, from what has already arrived:
   {s, f, rec}, where rec is null when the details are not in (yet). */
function fcRecordAt(ll){
  const hit = loadedRegionAt(ll);
  if(!hit) return null;
  const det = detailNow.get(hit.s.id + '|' + fcDate());
  return {s: hit.s, f: hit.f, rec: det ? det.get(hit.f.properties.id) || null : null};
}

/* ----- status line under the classes ----- */
async function refreshFc(){
  const token = ++fcToken;
  if(!hasFcBand()){ fcStatus.textContent = ''; return; }
  ensureNames();
  fcStatus.classList.remove('warn');
  if(map.getZoom() < 5){ fcStatus.textContent = 'Forecast class: zoom in to load the forecast regions.'; return; }
  const b = map.getBounds();
  const date = fcDate(), svc = fcServicesIn([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]).slice(0, 10);
  const when = date === TODAY ? 'today' : 'tomorrow';
  if(!svc.length){ fcStatus.textContent = 'Forecast class: no European forecast service covers this view.'; return; }
  fcStatus.textContent = 'Forecast class: loading the forecast…';
  const res = await Promise.all(svc.map(s=>loadDetails(s.id, date).then(m=>({s, m}))));
  if(token !== fcToken) return;
  const withDetail = res.filter(r=>[...r.m.values()].some(x=>x.problems.length || x.levels.some(l=>l.asp != null)));
  const lost = res.filter(r=>r.m.failed);
  const without = res.filter(r=>!withDetail.includes(r) && !r.m.failed);
  let msg;
  if(withDetail.length){
    const names = [...new Set(withDetail.map(r=>r.s.id === 'NO' ? 'Varsom' : r.s.name))].join(', ');
    msg = 'Forecast class: ' + when + ' (' + date + ') from ' + names + '.';
  } else if(lost.length){
    msg = 'Forecast class: no signal and no saved forecast for ' + when + ' (' + date + '), so it colours nothing. That does not mean low danger.';
    fcStatus.classList.add('warn');
  } else {
    msg = 'Forecast class: no aspects or elevations published for ' + when + ' in this view, so it colours nothing.';
    fcStatus.classList.add('warn');
  }
  if(withDetail.length && without.length) msg += ' Nothing detailed from ' + [...new Set(without.map(r=>r.s.name))].join(', ') + '.';
  if(withDetail.length && lost.length) msg += ' Could not reach ' + [...new Set(lost.map(r=>r.s.name))].join(', ') + '.';
  const old = withDetail.map(r=>r.m.savedAt).filter(Boolean);
  if(old.length){
    msg += ' Saved copy from ' + niceTime(Math.min(...old)) + '; it may have been updated since.';
    fcStatus.classList.add('warn');
  }
  if(isoDay(new Date()) !== TODAY){
    msg += ' The day has changed since you opened the page: reload it.';
    fcStatus.classList.add('warn');
  }
  if(res.some(r=>r.m.provisional)){
    msg += ' SLF’s bulletin for tomorrow is provisional until 17:00.';
    fcStatus.classList.add('warn');
  }
  fcStatus.textContent = msg;
}
const refreshFcSoon = debounce(refreshFc, 500);
map.on('moveend', refreshFcSoon);
document.getElementById('dangerDay').addEventListener('change', ()=>{
  if(!hasFcBand()) return;
  slope.redraw(); changed3d(slope);
  renderProfile();
  refreshFc();
});
/* A page left open overnight still counts from the day it was opened. */
document.addEventListener('visibilitychange', ()=>{
  if(!document.hidden && isoDay(new Date()) !== TODAY) refreshFc();
});
