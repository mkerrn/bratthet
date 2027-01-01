/* ---------- saved areas, for use without a signal ----------
   Downloads the Kartverket map and the elevation tiles for the area on screen
   into the browser's Cache Storage, where sw.js finds them. The angle
   classes, hillshading, sun and profile are computed from the elevation
   tiles, so they work offline too. */
const OFF_CACHE = 'bratthet.tiles';    // same name in sw.js
/* Kartverket's tiles from zoom 12 hold Geovekst data, which their terms only
   let us copy with special permission, so the map stops at 11. With permission,
   15 is enough to navigate by (about 1 600 tiles for 20×20 km). */
const OFF_MAP_Z = [7, 11];
const OFF_DEM_Z = [9, DEM_MAX_Z];
const OFF_MAX_TILES = 1500;            // at the finest zooms, map and elevation together
const OFF_KB = {map:45, dem:120};      // averages over sample tiles from five mountain areas
const offSave = document.getElementById('offSave');
const offName = document.getElementById('offName');
const offStatus = document.getElementById('offStatus');
let offAreas = [], offStop = null;     // offStop: AbortController while downloading
try{ offAreas = JSON.parse(localStorage.getItem('bratthet.areas')) || []; }catch(e){}
function storeAreas(){ try{ localStorage.setItem('bratthet.areas', JSON.stringify(offAreas)); }catch(e){} }

/* Every tile an area needs, coarsest first so that an interrupted download
   still gives an overview. b is [south, west, north, east]. The elevation gets one tile
   extra all round, because shadows and wind shelter look at the neighbours. */
function areaTiles(b, mapZ){
  const out = [];
  const add = (kind, z, pad, url)=>{
    const a = tileCoords({lat:b[2], lng:b[1]}, z), c = tileCoords({lat:b[0], lng:b[3]}, z);
    for(let y=a.y-pad; y<=c.y+pad; y++) for(let x=a.x-pad; x<=c.x+pad; x++) out.push({kind, url:url(z,x,y)});
  };
  for(let z=OFF_DEM_Z[0]; z<=OFF_DEM_Z[1]; z++) add('dem', z, 1, demTileUrl);
  for(let z=OFF_MAP_Z[0]; z<=mapZ; z++) add('map', z, 0, (z,x,y)=> L.Util.template(bases.kv._url, {z,x,y}));
  return out;
}
function viewBox(){
  const b = map.getBounds();
  return [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()];
}
function niceMb(bytes){ return Math.max(1, Math.round(bytes/1e6)) + ' MB'; }

/* Zoomed far out the list would run to millions, so count before listing. */
function tooBig(b){
  const n = [OFF_MAP_Z[1], OFF_DEM_Z[1]].reduce((s, z)=>{
    const a = tileCoords({lat:b[2], lng:b[1]}, z), c = tileCoords({lat:b[0], lng:b[3]}, z);
    return s + (c.x-a.x+1)*(c.y-a.y+1);
  }, 0);
  return n > OFF_MAX_TILES;
}
/* What the button would do for the view on screen. */
function updateOffline(){
  if(offStop) return;
  const est = document.getElementById('offSize');
  const why = !('serviceWorker' in navigator && 'caches' in window) ? 'This browser cannot save maps for offline use.'
    : is3d ? 'Switch to the 2D map to save an area.'
    : regionFor(map.getCenter()).key !== 'no' ? 'Only Norway can be saved for now.'
    : tooBig(viewBox()) ? 'Zoom in to save an area: this view is too big.' : '';
  offSave.disabled = !!why;
  if(why){ est.textContent = why; return; }
  const t = areaTiles(viewBox(), OFF_MAP_Z[1]);
  const kb = t.reduce((s, x)=> s + OFF_KB[x.kind], 0);
  est.textContent = 'The area on screen is about ' + niceMb(kb*1000) + '.';
}

async function saveArea(area){
  if(offStop) return;
  const stop = offStop = new AbortController();
  offSave.textContent = 'Stop';
  offSave.disabled = false;
  renderAreas();
  const say = t=>{ offStatus.textContent = t; };
  const bar = document.getElementById('offBar');
  let lock = null, failed = 0, done = 0, error = '';
  try{
    say('Getting ready…');
    /* Ready means the site's own files are saved; without them the tiles
       would be no use. Installing can fail silently, hence the time limit. */
    await Promise.race([navigator.serviceWorker.ready,
      new Promise((_, no)=> setTimeout(()=> no(new Error('The site itself could not be saved. Reload the page and try again.')), 30000))]);
    /* Ask the browser not to clear this when space runs low. It may say no. */
    if(navigator.storage && navigator.storage.persist) await navigator.storage.persist().catch(()=>{});
    /* A phone that locks its screen pauses the download. */
    if(navigator.wakeLock) lock = await navigator.wakeLock.request('screen').catch(()=>null);
    const cache = await caches.open(OFF_CACHE);
    const todo = areaTiles(area.box, area.mapZ), total = todo.length;
    let bytes = 0;
    bar.max = total; bar.value = 0; bar.hidden = false;
    const one = async t=>{
      const old = await cache.match(t.url, {ignoreVary:true});
      if(old){ bytes += (await old.blob()).size; return; }
      for(let go=0; ; go++){
        try{
          const r = await fetch(t.url, {mode:'cors', signal:stop.signal});
          if(r.status === 404) return;              // outside the map's coverage
          if(!r.ok) throw new Error('tile ' + r.status);
          const blob = await r.blob();
          await cache.put(t.url, new Response(blob, {headers:{'Content-Type':blob.type || 'image/png', 'Access-Control-Allow-Origin':'*'}}));
          bytes += blob.size;
          return;
        }catch(err){
          if(stop.signal.aborted) return;
          if(err.name === 'QuotaExceededError'){ error = 'The phone has no more room for this.'; stop.abort(); return; }
          if(go === 2){
            /* A run of failures means the signal is gone, not one bad tile. */
            if(++failed >= 20){ error = 'Lost the connection.'; stop.abort(); }
            return;
          }
          await new Promise(ok=> setTimeout(ok, 800*(go+1)));
        }
      }
    };
    /* Six at a time, like an ordinary page, to go easy on the free servers. */
    await Promise.all(Array.from({length:6}, async ()=>{
      while(todo.length && !stop.signal.aborted){
        await one(todo.shift());
        done++;
        if(done % 10 === 0 && !stop.signal.aborted){
          bar.value = done;
          say('Saving ' + area.name + ': ' + Math.round(100*done/total) + '%, ' + niceMb(bytes) + '. Keep this page open.');
        }
      }
    }));
    await refreshSaved();
    area.bytes = bytes;
    area.done = !stop.signal.aborted && !failed;
    if(area.done) area.saved = isoDay(new Date());
  }catch(err){ error = err.message || 'Saving failed.'; }
  if(lock) lock.release().catch(()=>{});
  offStop = null;
  bar.hidden = true;
  offSave.textContent = 'Save this area';
  say(area.done ? area.name + ' is saved. Try it in flight mode before you rely on it.'
    : (error || (failed ? failed + ' tiles did not download.' : 'Stopped.')) + ' Press Resume to fetch the rest.');
  storeAreas();
  renderAreas();
  updateOffline();
}

/* Areas can overlap, so only tiles no other area uses are thrown away. */
async function deleteArea(area){
  offAreas = offAreas.filter(a=>a !== area);
  storeAreas();
  renderAreas();
  try{
    const keep = new Set(offAreas.flatMap(a=> areaTiles(a.box, a.mapZ).map(t=>t.url)));
    const cache = await caches.open(OFF_CACHE);
    for(const t of areaTiles(area.box, area.mapZ)) if(!keep.has(t.url)) await cache.delete(t.url, {ignoreVary:true});
    offStatus.textContent = area.name + ' is deleted.';
  }catch(e){ offStatus.textContent = 'Could not delete all of ' + area.name + '.'; }
}

/* The forecast for saved areas is fetched again every time the site is opened
   with a signal, so the copy is as fresh as the last look. */
async function refreshSaved(){
  const at = await saveForecast();
  if(at) try{ localStorage.setItem('bratthet.fcSaved', at); }catch(e){}
  showFcSaved();
}
function showFcSaved(){
  let at = 0;
  try{ at = +localStorage.getItem('bratthet.fcSaved'); }catch(e){}
  const el = document.getElementById('offFc');
  el.textContent = !offAreas.length ? '' : at
    ? 'Forecast for Norway last saved ' + niceTime(at) + ', for that day and the next if it was published.'
    : 'No forecast saved yet.';
}

function openArea(a){
  if(baseChoice !== 'auto' && baseChoice !== 'kv'){
    document.getElementById('baseSel').value = baseChoice = 'kv';
    setBase('kv');
  }
  const b = L.latLngBounds([a.box[0], a.box[1]], [a.box[2], a.box[3]]), c = b.getCenter();
  goTo(c.lat, c.lng, Math.min(15, map.getBoundsZoom(b)));
}
function renderAreas(){
  const ul = document.getElementById('offList');
  ul.innerHTML = '';
  showFcSaved();
  offAreas.forEach(a=>{
    const li = document.createElement('li');
    li.innerHTML = '<button type="button" class="name" title="Show on the map"><b>' + esc(a.name) + '</b><span>' +
      (a.done ? niceMb(a.bytes) + ', saved ' + niceDate(a.saved) : 'Not complete') + '</span></button>' +
      (a.done ? '' : '<button type="button" class="mbtn res">Resume</button>') +
      '<button type="button" class="mbtn del">Delete</button>';
    li.querySelector('.name').onclick = ()=> openArea(a);
    const res = li.querySelector('.res'), del = li.querySelector('.del');
    if(res){ res.disabled = !!offStop; res.onclick = ()=> saveArea(a); }
    del.disabled = !!offStop;
    del.onclick = ()=>{ if(confirm('Delete the saved area "' + a.name + '"?')) deleteArea(a); };
    ul.appendChild(li);
  });
}
offSave.onclick = ()=>{
  if(offStop){ offStop.abort(); return; }
  const c = map.getCenter();
  const area = {name:offName.value.trim() || c.lat.toFixed(2) + ', ' + c.lng.toFixed(2),
                box:viewBox(), mapZ:OFF_MAP_Z[1], bytes:0, done:false};
  offName.value = '';
  offAreas.push(area);
  storeAreas();
  saveArea(area);
};
map.on('moveend', updateOffline);
btn3d.addEventListener('click', ()=> setTimeout(updateOffline, 0));
renderAreas();
updateOffline();
if(offAreas.length && navigator.onLine) refreshSaved();

/* ---------- steep ground without the official layer ----------
   The default angle classes stop at 30°, because the official layer colours
   everything steeper. Without a signal that layer is missing and the steepest
   slopes would be the only ones left blank, as if they were safe. So when its
   tiles cannot be reached, 30° and up is coloured from the elevation data. */
const STEEP_FALLBACK = GROUND_RAMP.filter(c=>c.min >= 30);      // same colours as the profile
const SteepFallback = L.GridLayer.extend({
  createTile: function(coords, done){
    const tile = document.createElement('canvas');
    tile.width = tile.height = 256;
    const dz = Math.max(0, coords.z - DEM_MAX_Z), n = 1<<dz;
    const px = coords.x >> dz, py = coords.y >> dz;
    loadDem(coords.z - dz, px, py).then(d=>{
      const rgb = STEEP_FALLBACK.map(c=>hexToRgb(c.color));
      const work = document.createElement('canvas'); work.width = work.height = 256;
      const wc = work.getContext('2d'), img = wc.createImageData(256, 256);
      for(let i=0; i<65536; i++){
        let k = -1;
        while(k+1 < rgb.length && d.slope[i] >= STEEP_FALLBACK[k+1].min) k++;
        if(k >= 0) img.data.set([rgb[k][0], rgb[k][1], rgb[k][2], 255], i*4);
      }
      wc.putImageData(img, 0, 0);
      const ctx = tile.getContext('2d'), w = 256/n;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(work, (coords.x - px*n)*w, (coords.y - py*n)*w, w, w, 0, 0, 256, 256);
      done(null, tile);
    }).catch(err=>done(err, tile));
    return tile;
  }
});
const steepFallback = new SteepFallback({maxZoom:22, opacity:0.55, pane:'avalPane', attribution:DEM_CREDIT});
let steepLost = false;
function setSteepLost(lost){
  steepLost = lost;
  const on = lost && !!steepCurrent;
  if(on){ steepFallback.setOpacity(document.getElementById('nveOpacity').value/100); steepFallback.addTo(map); }
  else map.removeLayer(steepFallback);
  showOffline();
}
document.getElementById('nveOpacity').addEventListener('input', e=> steepFallback.setOpacity(e.target.value/100));
/* A tile can also be missing because the map ends there, so a failed one is
   asked for again with fetch, which only rejects when the server is out of reach. */
Object.values(steepLayers).forEach(l=>{
  let bad = '';
  l.on('loading', ()=>{ bad = ''; });
  l.on('tileerror', e=>{
    if(bad) return;
    bad = e.tile.src;
    fetch(bad, {mode:'no-cors'}).catch(()=>{ if(map.hasLayer(l)) setSteepLost(true); });
  });
  l.on('load', ()=>{ if(!bad && steepLost) setSteepLost(false); });
  l.on('remove', ()=>{ if(steepLost) setSteepLost(false); });
});

/* Forecasts and snow need a signal, and a layer that silently stays empty
   could be mistaken for "no danger here". */
function showOffline(){
  const note = document.getElementById('offNote');
  note.hidden = navigator.onLine && !steepLost;
  /* The contour line describes the detailed map, not the enlarged one. */
  document.body.classList.toggle('no-signal', !note.hidden);
  note.innerHTML = 'No signal: snow and runout are missing, and the forecast is a saved copy or missing. Saved maps are a coarse overview, not for finding your way.' + (steepLost
    ? '<div class="key">' + STEEP_FALLBACK.map(c=>'<span><i style="background:' + c.color + '"></i>' + c.min + '°+</span>').join('') +
      '</div>Steepness from coarse elevation data, not the official layer.' : '');
}
addEventListener('online', ()=>{
  showOffline();
  if(steepCurrent) steepLayers[steepCurrent].redraw();
  forgetForecasts();
  if(hasFcBand()){ slope.redraw(); changed3d(slope); refreshFc(); }
  refreshDanger();
});
addEventListener('offline', showOffline);
showOffline();

if('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(()=>{});
