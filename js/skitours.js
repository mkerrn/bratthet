/* ---------- ski touring routes ----------
   Nobody has one map of every ski tour, so each country brings its own:
   - Switzerland: the ski routes of swisstopo and the Swiss Alpine Club (SAC),
     as ready-made tiles. White Risk and Skitourenguru show the same routes.
   - Austria, Bavaria, South Tyrol, France and the Pyrenees: the route files
     Skitourenguru keeps on GitHub for the Alpine clubs and Petzl.
   - Norway: no official set exists. Kartverket has the unprepared ski trails
     (mostly marked routes between huts) and OpenStreetMap some summit tours,
     saved to data/skitours.json by tools/update-skitours.py.
   Skitourenguru's Italian routes are left out on purpose: their licence
   forbids showing them on other websites without consent. */
const TOUR_COLOR = '#0a3cff';     // swisstopo's blue, so the sources look alike
const TOUR_ZOOM = 10;             // from here the drawn routes are loaded and shown
const tourTiles = {
  ch: L.tileLayer('https://wmts.geo.admin.ch/1.0.0/ch.swisstopo-karto.skitouren/default/current/3857/{z}/{x}/{y}.png',
    {minZoom:8, maxZoom:22, maxNativeZoom:17, opacity:0.9, pane:'tourPane', bounds:[[45.3, 5.1], [48.3, 11.5]],
     attribution:'Ski routes © swisstopo, SAC'}),
  no: L.tileLayer.wms('https://wms.geonorge.no/skwms1/wms.friluftsruter2',
    {layers:'Upreparert', format:'image/png', transparent:true, version:'1.3.0',
     minZoom:TOUR_ZOOM, maxZoom:22, opacity:0.9, pane:'tourPane', bounds:[[57.5, 4], [71.5, 31.5]],
     attribution:'Ski trails © Kartverket'})
};
const tourLines = L.layerGroup();
const tourLayer = L.layerGroup([tourTiles.ch, tourTiles.no, tourLines]);
const tourCanvas = L.canvas({pane:'tourPane', padding:0.25});
const tourStatus = document.getElementById('tourStatus');
let tourOpacity = 0.9;

/* ---------- the drawn routes ----------
   The Alpine clubs and Petzl license their routes CC BY-ND: free to show with
   credit, but not to pass on in a changed version. So no converted copy lives
   in this repo; the browser fetches the original files, and only when the map
   is over that area, as the Austrian one is a 5 MB download. They are in
   national grid coordinates, which proj4 turns into lat/lng for drawing. */
const PROJ4_URL = 'https://cdnjs.cloudflare.com/ajax/libs/proj4js/2.19.10/proj4.js';
const TOUR_FILES = 'https://raw.githubusercontent.com/skitourenguru/Routes/main/';
const BY_ND = ' (<a href="https://creativecommons.org/licenses/by-nd/4.0/">CC BY-ND 4.0</a>)';
const LAMBERT93 = '+proj=lcc +lat_0=46.5 +lon_0=3 +lat_1=49 +lat_2=44 +x_0=700000 +y_0=6600000 +ellps=GRS80 +units=m +no_defs';
const PETZL = 'Ski routes © <a href="https://www.petzl.com">Petzl Foundation</a>, <a href="https://www.skitourenguru.com">Skitourenguru</a>' + BY_ND;
const TOUR_SOURCES = [
  {name:'Norway', bounds:[57.5, 4, 71.5, 31.5], load:loadOsmTours,
   credit:'Ski tours © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'},
  {name:'Austria, Bavaria and South Tyrol', bounds:[46.4, 7.7, 50.1, 16.1], load:loadTourFile, file:'Austria', area:'au', mb:5,
   proj:'+proj=lcc +lat_0=47.5 +lon_0=13.3333333333333 +lat_1=49 +lat_2=46 +x_0=400000 +y_0=400000 +ellps=bessel ' +
        '+towgs84=577.326,90.129,463.919,5.137,1.474,5.297,2.4232 +units=m +no_defs',
   credit:'Ski routes © ÖAV, DAV, AVS' + BY_ND},
  /* Petzl draws its lines with few points and says they must be smoothed. */
  {name:'the French Alps', bounds:[44.0, 5.4, 46.4, 7.6], load:loadTourFile, file:'France', area:'fr', mb:2,
   proj:LAMBERT93, smooth:true, credit:PETZL},
  {name:'the Pyrenees', bounds:[42.3, -0.8, 43.1, 2.5], load:loadTourFile, file:'Pyrenees', mb:0.3,
   proj:LAMBERT93, smooth:true, credit:PETZL}
];

let proj4Load = null;
function loadProj4(){
  if(!proj4Load) proj4Load = new Promise((ok, fail)=>{
    const s = document.createElement('script');
    s.src = PROJ4_URL;
    s.onload = ()=> ok();
    s.onerror = ()=>{ proj4Load = null; fail(new Error('proj4 did not load')); };
    document.head.appendChild(s);
  });
  return proj4Load;
}

/* A route is {xy, box} in the source's own grid (x east, y north) plus what
   js/tourinfo.js shows when it is tapped. It gets its ll the first time it is drawn: turning all 600,000 Austrian
   points into lat/lng at once would freeze a phone. */
function tourRoute(xy, info){
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  xy.forEach(([x, y])=>{
    if(x < box[0]) box[0] = x;
    if(y < box[1]) box[1] = y;
    if(x > box[2]) box[2] = x;
    if(y > box[3]) box[3] = y;
  });
  return {...info, xy, box, ll:null};
}
async function loadOsmTours(){
  const d = await fetchJson('data/skitours.json', 30000);
  return d.routes.map(r=>{
    const xy = [];
    for(let i=0;i<r[2].length;i+=2) xy.push([r[2][i+1], r[2][i]]);
    return tourRoute(xy, {name:r[0], id:r[1], grade:r[3]});
  });
}
const tourIds = t=> String(t.segments).split(',').map(id=> id.trim());
async function loadTourFile(src){
  const url = TOUR_FILES + src.file + '/' + src.file;
  const [segs, comps] = await Promise.all([tourJson(url + '_Segments.geojson'),
                                           tourJson(url + '_Compositions.geojson'), loadProj4()]);
  src.grid = proj4(src.proj);
  /* The files also hold leftover pieces and snowshoe routes. Only pieces that
     belong to a ski route are drawn. src.tours lists the tours on each piece. */
  src.tours = new Map();
  comps.features.forEach(c=>{
    const t = c.properties;
    if(t.ski === 0) return;
    new Set(tourIds(t)).forEach(id=>{
      if(!src.tours.has(id)) src.tours.set(id, []);
      src.tours.get(id).push(t);
    });
  });
  const routes = segs.features.filter(f=> f.geometry && f.geometry.coordinates.length > 1 &&
                                  f.properties.ski !== 0 && src.tours.has(String(f.properties.id)))
    .map(f=> tourRoute(f.geometry.coordinates, {id:String(f.properties.id),
      caution:f.properties.caution === 1, foot:f.properties.foot === 1}));
  src.byId = new Map(routes.map(r=> [r.id, r]));
  return routes;
}

/* The files change a few times a winter at most, so the browser keeps its
   copy for two weeks. Without that, every visit would cost the download. */
const TOUR_CACHE = 'bratthet.tours', TOUR_KEEP = 14*864e5;
async function tourJson(url){
  let cache = null, saved = null;
  try{
    cache = await caches.open(TOUR_CACHE);
    saved = await cache.match(url);
  }catch(e){ /* private mode, or not https: just download it */ }
  if(saved && Date.now() - saved.headers.get('x-saved') < TOUR_KEEP) return saved.json();
  try{
    const r = await fetch(url);
    if(!r.ok) throw new Error('HTTP ' + r.status);
    const text = await r.text(), d = JSON.parse(text);
    if(cache) cache.put(url, new Response(text, {headers:{'x-saved':String(Date.now())}})).catch(()=>{});
    return d;
  }catch(e){
    if(saved) return saved.json();   // an old copy beats none without a signal
    throw e;
  }
}

/* Chaikin corner cutting, the smoothing the route files ask for. */
function smoothTour(p){
  for(let n=0;n<3 && p.length>2;n++){
    const out = [p[0]];
    for(let i=0;i<p.length-1;i++){
      const [ax, ay] = p[i], [bx, by] = p[i+1];
      if(i) out.push([ax*.75 + bx*.25, ay*.75 + by*.25]);
      if(i < p.length-2) out.push([ax*.25 + bx*.75, ay*.25 + by*.75]);
    }
    out.push(p[p.length-1]);
    p = out;
  }
  return p;
}
function tourLatLngs(src, r){
  if(!r.ll){
    r.ll = (src.smooth ? smoothTour(r.xy) : r.xy).map(c=>{
      const [x, y] = src.grid ? src.grid.inverse([c[0], c[1]]) : c;
      return L.latLng(y, x);
    });
    r.xy = null;
  }
  return r.ll;
}

/* The ground to draw. A tilted 3D view reaches the horizon, so there it is a
   fixed box around the middle instead of everything in sight. */
function tourView(){
  if(!is3d || !map3d) return {zoom:map.getZoom(), box:map.getBounds().pad(0.25)};
  const c = map3d.getCenter();
  return {zoom:map3d.getZoom() + 1, box:L.latLngBounds([c.lat-.2, c.lng-.3], [c.lat+.2, c.lng+.3])};
}
function tourBoxIn(src, v){
  const c = [v.getSouthWest(), v.getSouthEast(), v.getNorthWest(), v.getNorthEast()]
    .map(p=> src.grid ? src.grid.forward([p.lng, p.lat]) : [p.lng, p.lat]);
  const xs = c.map(p=>p[0]), ys = c.map(p=>p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

function loadTourSource(src){
  if(src.routes || src.loading) return;
  src.loading = true;
  src.failed = false;
  src.load(src).then(r=>{ src.routes = r; }, ()=>{ src.failed = true; })
    .then(()=>{ src.loading = false; drawTours(); });
}
function creditTour(src, on){
  if(!!src.credited === on) return;
  src.credited = on;
  map.attributionControl[on ? 'addAttribution' : 'removeAttribution'](src.credit);
}

function drawTours(){
  if(!map.hasLayer(tourLayer)) return;
  const {zoom, box} = tourView();
  const near = zoom >= TOUR_ZOOM;
  const here = near ? TOUR_SOURCES.filter(s=> box.intersects([[s.bounds[0], s.bounds[1]], [s.bounds[2], s.bounds[3]]])) : [];
  const solid = [], dashed = [];
  here.forEach(src=>{
    if(!src.routes){ if(!src.failed) loadTourSource(src); return; }
    const b = tourBoxIn(src, box);
    src.routes.forEach(r=>{
      if(r.box[2] < b[0] || r.box[0] > b[2] || r.box[3] < b[1] || r.box[1] > b[3]) return;
      (r.caution || r.foot ? dashed : solid).push(tourLatLngs(src, r));
    });
  });
  TOUR_SOURCES.forEach(s=> creditTour(s, here.includes(s) && !!s.routes));
  tourLines.clearLayers();
  const style = {renderer:tourCanvas, pane:'tourPane', color:TOUR_COLOR, weight:2.5, opacity:tourOpacity, interactive:false};
  if(solid.length) L.polyline(solid, style).addTo(tourLines);
  if(dashed.length) L.polyline(dashed, {...style, dashArray:'7 6'}).addTo(tourLines);
  const busy = here.filter(s=>s.loading), bad = here.filter(s=>s.failed);
  tourStatus.textContent = !near ? 'Zoom in to see all the ski tours.' :
    busy.length ? 'Loading ski tours for ' + busy.map(s=> s.name + (s.mb ? ' (' + s.mb + ' MB)' : '')).join(' and ') + '…' :
    bad.length ? 'Could not load the ski tours for ' + bad.map(s=>s.name).join(' and ') + '. Turn the layer off and on to try again.' : '';
}

function applyTours(){
  const on = document.getElementById('tourOn').checked;
  if(on){
    TOUR_SOURCES.forEach(s=>{ s.failed = false; });
    if(!map.hasLayer(tourLayer)) tourLayer.addTo(map);
    drawTours();
  } else {
    if(map.hasLayer(tourLayer)) map.removeLayer(tourLayer);
    TOUR_SOURCES.forEach(s=> creditTour(s, false));
    tourStatus.textContent = '';
  }
}
map.on('moveend', debounce(drawTours, 150));
document.getElementById('tourOpacity').oninput = e=>{
  tourOpacity = e.target.value/100;
  Object.values(tourTiles).forEach(l=> l.setOpacity(tourOpacity));
  tourLines.eachLayer(l=> l.setStyle({opacity:tourOpacity}));
};
