/* ---------- avalanche forecast regions ----------
   Geometry: the official micro-regions every EAWS member publishes through
   regions.avalanches.org. Ratings: Varsom's own API for Norway, and the EAWS
   daily files (the ones avalanche.report and avalanches.org draw from) for
   everyone else. Services are listed with the rough box they cover, so only
   the ones in view are ever downloaded. */
const EAWS_REGIONS = 'https://regions.avalanches.org/';
const EAWS_STATIC  = 'https://static.avalanche.report/eaws_bulletins/';
const VARSOM_API   = 'https://api01.nve.no/hydrology/forecast/avalanche/v6.3.2/api/';

const DANGER = [null,
  {c:'#ccff66', n:'Low'}, {c:'#ffff00', n:'Moderate'}, {c:'#ff9900', n:'Considerable'},
  {c:'#ff0000', n:'High'}, {c:'#6b0000', n:'Very high', ink:'#fff'}];
const DANGER_WORDS = {low:1, moderate:2, considerable:3, high:4, very_high:5, veryhigh:5};

/* id, link text, forecast page, [west, south, east, north], and whether EAWS
   publishes micro-region geometry for it. From regions.avalanches.org. */
const SERVICES = [
  ['NO',  'varsom.no', 'https://www.varsom.no/en/avalanches/avalanche-warnings/', [4.5,57.9,31.5,71.3]],
  ['SE',  'lavinprognoser.se', 'https://lavinprognoser.se/en/', [11.97,62.53,19.78,68.58]],
  ['FI',  'FMI', 'https://en.ilmatieteenlaitos.fi/avalanche-forecast', [20.55,66.13,29.48,69.15]],
  ['CH',  'SLF (whiterisk.ch)', 'https://whiterisk.ch/en/conditions', [5.956,45.818,10.492,47.807]],
  ['LI',  'SLF (whiterisk.ch)', 'https://whiterisk.ch/en/conditions', [9.472,47.049,9.635,47.271], false],
  ['FR',  'Météo-France', 'https://meteofrance.com/meteo-montagne', [-1.31,41.70,9.28,46.40]],
  ['AT-07','avalanche.report', 'https://avalanche.report', [10.10,46.65,12.96,47.74]],
  ['IT-32-BZ','avalanche.report', 'https://avalanche.report', [10.38,46.22,12.48,47.09]],
  ['IT-32-TN','avalanche.report', 'https://avalanche.report', [10.45,45.67,11.96,46.53]],
  ['AT-02','LWD Kärnten', 'https://lawinenwarndienst.ktn.gv.at/?lang=en', [12.66,46.37,15.07,47.13]],
  ['AT-03','LWD Niederösterreich', 'https://www.lawinenwarndienst-niederoesterreich.at', [14.47,47.42,16.37,48.17]],
  ['AT-04','LWD Oberösterreich', 'https://oberoesterreich.avalanche-warnings.eu', [13.44,47.46,14.77,48.03]],
  ['AT-05','LWD Salzburg', 'https://lawine.salzburg.at/en', [12.08,46.94,14.00,47.83]],
  ['AT-06','LWD Steiermark', 'https://www.lawine-steiermark.at', [13.56,46.64,16.17,47.83]],
  ['AT-08','LWD Vorarlberg', 'https://warnung.vorarlberg.at/vtgdb/dist/index.html#//lwd_lagebericht_en.html', [9.53,46.84,10.24,47.60]],
  ['DE-BY','LWD Bayern', 'https://lawinenwarndienst.bayern.de/', [9.97,47.27,13.10,47.83]],
  ['IT-25-SO-LI','Livigno (ALPSOLUT)', 'https://www.livigno.eu/en/avalanche-bulletin', [10.04,46.42,10.22,46.63]],
  ['IT-21','AINEVA', 'https://bollettini-en.aineva.it', [6.63,44.06,8.70,46.46]],
  ['IT-23','AINEVA', 'https://bollettini-en.aineva.it', [6.80,45.47,7.94,45.99]],
  ['IT-25','AINEVA', 'https://bollettini-en.aineva.it', [8.59,44.68,10.83,46.63]],
  ['IT-34','AINEVA', 'https://bollettini-en.aineva.it', [10.64,45.53,12.73,46.68]],
  ['IT-36','AINEVA', 'https://bollettini-en.aineva.it', [12.32,45.98,13.72,46.65]],
  ['IT-57','AINEVA', 'https://bollettini-en.aineva.it', [12.19,42.69,13.59,43.87]],
  ['SI',  'ARSO', 'https://meteo.arso.gov.si/met/en/weather/bulletin/mountain/avalanche/bulletin/', [13.38,45.42,16.08,46.66]],
  ['AD',  'SMA Andorra', 'https://www.meteo.ad/en/snowstate', [1.42,42.44,1.78,42.66]],
  ['ES-CT-L','Lauegi d\u2019Aran', 'https://lauegi.report/en', [0.64,42.59,1.04,42.86]],
  ['ES-CT','ICGC', 'https://bpa.icgc.cat', [0.71,42.12,2.41,42.79]],
  ['ES-AR','Aludes Aragón', 'https://aludes.aragon.es/', [-0.86,42.46,0.77,42.93]],
  ['ES',  'AEMET', 'https://www.aemet.es/es/eltiempo/prediccion/montana/boletin_peligro_aludes', [-5.12,40.72,-3.72,43.32]],
  ['GB',  'SAIS', 'https://www.sais.gov.uk', [-6.23,56.39,-2.80,57.71]],
  ['IS',  'Veðurstofa Íslands', 'https://en.vedur.is/avalanches/forecast/', [-23.83,63.94,-13.50,66.20]],
  ['CZ',  'HS ČR', 'https://www.horskasluzba.cz/cz/pocasi-na-horach/lavinova-predpoved', [15.36,49.88,17.64,50.81]],
  ['SK',  'avalanches.sk', 'https://avalanches.sk/', [18.59,48.79,20.38,49.30]],
  ['PL-12','TOPR', 'https://lawiny.topr.pl/', [19.76,49.18,20.13,49.30]],
  ['PL',  'GOPR', 'https://www.gopr.pl/en/avalanches', [15.46,49.00,22.89,50.82]],
  ['RO',  'ANM', 'https://www.meteoromania.ro/Upload-Produse/nivologie/nivologie.pdf', [22.32,45.11,26.10,47.64]],
  ['UA',  'UHMC', 'https://www.meteo.gov.ua/en/Sniholavinni-poperedzhennya', [22.43,47.72,25.52,49.33]]
].map(([id, name, url, bbox, geo])=>({id, name, url, bbox, geo: geo !== false,
  area: (bbox[2]-bbox[0])*(bbox[3]-bbox[1])}));
const SERVICE_BY_ID = new Map(SERVICES.map(s=>[s.id, s]));
/* The finest (smallest) service wins where boxes overlap, e.g. Livigno inside Lombardy. */
const SERVICES_FINE_FIRST = SERVICES.slice().sort((a,b)=>a.area - b.area);

/* ----- geometry helpers ----- */
function boxHas(b, ll){ return ll.lng >= b[0] && ll.lng <= b[2] && ll.lat >= b[1] && ll.lat <= b[3]; }
function boxMeets(b, lb){ return b[0] <= lb.getEast() && b[2] >= lb.getWest() && b[1] <= lb.getNorth() && b[3] >= lb.getSouth(); }
function inRing(x, y, r){
  let inside = false;
  for(let i=0, j=r.length-1; i<r.length; j=i++){
    const xi = r[i][0], yi = r[i][1], xj = r[j][0], yj = r[j][1];
    if((yi > y) !== (yj > y) && x < (xj-xi)*(y-yi)/(yj-yi) + xi) inside = !inside;
  }
  return inside;
}
function inPoly(x, y, poly){
  if(!inRing(x, y, poly[0])) return false;
  for(let k=1; k<poly.length; k++) if(inRing(x, y, poly[k])) return false;
  return true;
}
function geomHas(g, ll){
  if(!g) return false;
  if(g.type === 'Polygon') return inPoly(ll.lng, ll.lat, g.coordinates);
  if(g.type === 'MultiPolygon') return g.coordinates.some(p=>inPoly(ll.lng, ll.lat, p));
  if(g.type === 'GeometryCollection') return g.geometries.some(x=>geomHas(x, ll));
  return false;
}
function geomBox(g){
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  (function walk(c){
    if(typeof c[0] === 'number'){ b[0]=Math.min(b[0],c[0]); b[1]=Math.min(b[1],c[1]); b[2]=Math.max(b[2],c[0]); b[3]=Math.max(b[3],c[1]); }
    else c.forEach(walk);
  })(g.type === 'GeometryCollection' ? g.geometries.map(x=>x.coordinates) : g.coordinates);
  return b;
}
/* Region files can hold retired regions alongside current ones. */
function currentFeatures(fc){
  return (fc.features || []).filter(f=>{
    const p = f.properties || {};
    if(!f.geometry || !p.id) return false;
    if(p.start_date && String(p.start_date).slice(0,10) > TODAY) return false;
    if(p.end_date && String(p.end_date).slice(0,10) <= TODAY) return false;
    return true;
  }).map(f=>{ f.box = geomBox(f.geometry); return f; });
}

/* ----- saved copies -----
   Everything fetched here is also kept on the device and used when the server
   cannot be reached. The addresses carry the date, so a saved forecast only
   ever answers for its own day. savedAt says when a copy was fetched (ms); a
   fresh answer has none. */
const FC_CACHE = 'bratthet.forecast';
const savedAt = new WeakMap();
const isMissing = e=> /^40[34] /.test(e.message);      // the server answered: not published
async function fetchSaved(url, ms){
  const store = 'caches' in window ? await caches.open(FC_CACHE).catch(()=>null) : null;
  try{
    const j = await fetchJson(url, ms);
    if(store) store.put(url, new Response(JSON.stringify(j), {headers:{'X-Saved':String(Date.now())}})).catch(()=>{});
    return j;
  }catch(err){
    const old = !isMissing(err) && store ? await store.match(url).catch(()=>null) : null;
    if(!old) throw err;
    const j = await old.json();
    savedAt.set(j, +old.headers.get('X-Saved'));
    return j;
  }
}
/* Forecasts for days gone by are no use to anyone. */
async function pruneForecasts(){
  if(!('caches' in window)) return;
  const store = await caches.open(FC_CACHE);
  for(const q of await store.keys()){
    const d = /\d{4}-\d\d-\d\d/.exec(q.url);
    if(d && d[0] < TODAY) await store.delete(q);
  }
}
pruneForecasts().catch(()=>{});
function niceTime(ms){
  const d = new Date(ms);
  return niceDate(isoDay(d)) + ' ' + String(d.getHours()).padStart(2,'0') + ':' + String(d.getMinutes()).padStart(2,'0');
}

/* ----- downloads, each cached as a promise ----- */
const regionCache = new Map(), outlineCache = new Map(), ratingCache = new Map();
const regionFeats = new Map();   // service id -> features, once loaded
let regionNames = null;
function loadRegions(id){
  if(!regionCache.has(id)){
    regionCache.set(id, fetchSaved(EAWS_REGIONS + 'micro-regions/' + id + '_micro-regions.geojson.json', 30000)
      .then(fc=>{ const f = currentFeatures(fc); regionFeats.set(id, f); return f; })
      .catch(err=>{ regionCache.delete(id); throw err; }));
  }
  return regionCache.get(id);
}
function loadOutline(id){
  if(!outlineCache.has(id)){
    outlineCache.set(id, fetchSaved(EAWS_REGIONS + 'outline/' + id + '_outline.geojson.json')
      .then(fc=>(fc.features || []).filter(f=>f.geometry))
      .catch(()=>null));
  }
  return outlineCache.get(id);
}
function loadNames(){
  if(!regionNames){
    regionNames = fetchSaved(EAWS_REGIONS + 'micro-regions_names/en.json').catch(()=>{ regionNames = null; return {}; });
  }
  return regionNames;
}
function levelOf(v){
  if(typeof v === 'number') return v;
  const n = parseInt(v, 10);
  if(!isNaN(n)) return n;
  return DANGER_WORDS[String(v).toLowerCase().replace(/[\s-]/g, '_')] || 0;
}
/* EAWS keys look like "FR-07", "FR-07:high", "FR-07:low:pm". */
function parseEaws(j){
  const out = new Map(), r = (j && j.maxDangerRatings) || {};
  out.savedAt = savedAt.get(j);
  Object.keys(r).forEach(k=>{
    const [rid, ...q] = k.split(':'), v = levelOf(r[k]);
    const o = out.get(rid) || {max:0};
    if(!q.length) o.max = Math.max(o.max, v);
    else if(q.length === 1 && q[0] === 'high') o.hi = v;
    else if(q.length === 1 && q[0] === 'low') o.lo = v;
    if(q.length && !r[rid]) o.max = Math.max(o.max, v);
    out.set(rid, o);
  });
  return out;
}
async function eawsRatings(id, date){
  /* The archive moved one folder down in 2025; try the new place first.
     failed tells "could not ask" apart from "nothing published". */
  const none = new Map();
  for(const base of [EAWS_STATIC + 'eaws_bulletins/' + date + '/', EAWS_STATIC + date + '/']){
    try { return parseEaws(await fetchSaved(base + date + '-' + id + '.ratings.json')); }
    catch(e){ if(!isMissing(e)) none.failed = true; }
  }
  return none;
}
async function varsomRatings(date){
  const j = await fetchSaved(VARSOM_API + 'RegionSummary/Simple/2/' + date + '/' + date);
  const out = new Map();
  out.savedAt = savedAt.get(j);
  (Array.isArray(j) ? j : []).forEach(r=>{
    const list = r.AvalancheWarningList || [];
    const w = list.find(x=>String(x.ValidFrom || '').slice(0,10) === date) || list[0];
    if(!w) return;
    const lvl = levelOf(w.DangerLevel);
    out.set('NO-' + (r.Id != null ? r.Id : w.RegionId),
      {max: lvl > 0 ? lvl : 0, name: r.Name || w.RegionName || '', text: w.MainText || '', src:'Varsom'});
  });
  return out;
}
function loadRatings(id, date){
  const key = id + '|' + date;
  if(!ratingCache.has(key)){
    const p = id === 'NO'
      ? varsomRatings(date)
          .then(m=>([...m.values()].some(r=>r.max) ? m : eawsRatings('NO', date)))
          .catch(()=>eawsRatings('NO', date))       // blocked or down: EAWS mirrors it
      : eawsRatings(id, date);
    ratingCache.set(key, p);
    p.then(m=>{ if(m.failed) ratingCache.delete(key); });      // ask again next time
  }
  return ratingCache.get(key);
}

/* ---------- forecast details: where the danger is ----------
   The ratings above give one number per region. The full bulletins also say
   which aspects and elevations each avalanche problem sits on, and some split
   the level by elevation. Each region becomes
     {levels:[{lvl, lo, hi, asp}], problems:[{type, name, asp, lo, hi, loT, hiT}], sub}
   where asp is a bit mask of the eight aspects (N = 1, clockwise; null = all),
   lo/hi are metres (null = no limit) and loT/hiT keep words like "treeline".
   Sources: Varsom's detail API for Norway, SLF's own CAAML API for
   Switzerland (EAWS's copy is 5 MB), and the EAWS CAAML files for the rest. */
const SLF_CAAML = 'https://aws.slf.ch/api/bulletin/caaml/en/json';
const PROBLEM_NAMES = {
  new_snow:'New snow', wind_slab:'Wind slab', persistent_weak_layers:'Persistent weak layer',
  wet_snow:'Wet snow', gliding_snow:'Gliding snow', cornices:'Cornices'
};
/* These say "nothing in particular", so they never colour terrain. */
const NOT_A_PROBLEM = new Set(['no_distinct_avalanche_problem', 'favourable_situation']);
const ASPECT_BIT = {N:1, NE:2, E:4, SE:8, S:16, SW:32, W:64, NW:128};
function aspectMask(list){
  if(!Array.isArray(list) || !list.length) return null;
  let m = 0;
  list.forEach(a=>{ m |= ASPECT_BIT[String(a).toUpperCase()] || 0; });
  return m && m !== 255 ? m : null;
}
function bound(v){
  if(v == null || v === '') return {m:null, t:null};
  const n = parseFloat(v);
  return isNaN(n) ? {m:null, t:String(v)} : {m:n, t:null};
}
function caamlElevation(e){
  const lo = bound(e && e.lowerBound), hi = bound(e && e.upperBound);
  return {lo:lo.m || null, hi:hi.m, loT:lo.t, hiT:hi.t};   // a lower bound of 0 is no limit
}
function caamlDetails(j){
  const out = new Map();
  out.savedAt = savedAt.get(j);
  ((j && j.bulletins) || []).forEach(b=>{
    const levels = (b.dangerRatings || []).map(d=>{
      const e = caamlElevation(d.elevation);
      return {lvl:levelOf(d.mainValue), lo:e.lo, hi:e.hi, loT:e.loT, hiT:e.hiT, asp:aspectMask(d.aspects)};
    }).filter(l=>l.lvl > 0);
    const problems = (b.avalancheProblems || []).filter(p=>p.problemType && !NOT_A_PROBLEM.has(p.problemType)).map(p=>{
      const e = caamlElevation(p.elevation);
      return {type:p.problemType, name:PROBLEM_NAMES[p.problemType] || p.problemType.replace(/_/g, ' '),
              asp:aspectMask(p.aspects), lo:e.lo, hi:e.hi, loT:e.loT, hiT:e.hiT};
    });
    let sub = null;
    (b.dangerRatings || []).forEach(d=>{
      const s = d.customData && d.customData.CH && d.customData.CH.subdivision;
      if(s === 'minus' || s === 'plus') sub = s;
    });
    (b.regions || []).forEach(r=>{
      /* am/pm bulletins come as two entries for one region: keep both, so the
         higher level and every problem count. */
      const o = out.get(r.regionID);
      if(o){ o.levels.push(...levels); o.problems.push(...problems); o.sub = o.sub || sub; }
      else out.set(r.regionID, {levels:levels.slice(), problems:problems.slice(), sub});
    });
  });
  return out;
}
/* Varsom: ValidExpositions is eight 0/1 characters from N clockwise.
   ExposedHeightFill 1 = above H1, 2 = below H1, 3 = below H2 and above H1,
   4 = between H2 and H1. A height of 0 means "from the sea". */
async function varsomDetails(date){
  const j = await fetchSaved(VARSOM_API + 'RegionSummary/Detail/2/' + date + '/' + date, 30000);
  const out = new Map();
  out.savedAt = savedAt.get(j);
  (Array.isArray(j) ? j : []).forEach(r=>{
    const list = r.AvalancheWarningList || [];
    const w = list.find(x=>String(x.ValidFrom || '').slice(0,10) === date) || list[0];
    if(!w) return;
    const lvl = levelOf(w.DangerLevel);
    const problems = [];
    (w.AvalancheProblems || []).forEach(p=>{
      const ex = String(p.ValidExpositions || '');
      let asp = 0;
      for(let k=0; k<8; k++) if(ex[k] === '1') asp |= 1<<k;
      if(!asp) return;
      const h1 = +p.ExposedHeight1 || null, h2 = +p.ExposedHeight2 || null;
      const base = {type:'varsom-' + p.AvalancheProblemTypeId, name:p.AvalancheProblemTypeName || 'Avalanche problem',
                    asp: asp === 255 ? null : asp, loT:null, hiT:null};
      const fill = +p.ExposedHeightFill;
      if(fill === 2) problems.push({...base, lo:null, hi:h1});
      else if(fill === 3){
        problems.push({...base, lo:h1, hi:null});
        if(h2) problems.push({...base, lo:null, hi:h2});
      }
      else if(fill === 4) problems.push({...base, lo:h2, hi:h1});
      else problems.push({...base, lo:h1, hi:null});
    });
    out.set('NO-' + (r.Id != null ? r.Id : w.RegionId),
      {levels: lvl > 0 ? [{lvl, lo:null, hi:null, asp:null}] : [], problems, sub:null});
  });
  return out;
}
async function slfDetails(date){
  const j = await fetchSaved(SLF_CAAML + '?activeAt=' + date + 'T12:00:00Z', 30000);
  /* Asked for a day it has no bulletin for yet, it hands back the latest one. */
  const b = (j && j.bulletins) || [];
  if(!b.length || !b.every(x=>String(x.validTime && x.validTime.endTime || '').slice(0,10) === date)) return new Map();
  const m = caamlDetails(j);
  /* In the morning SLF already serves tomorrow, due to be replaced by the
     17:00 bulletin before it starts: say so rather than pass it off as final. */
  m.provisional = b.some(x=>x.nextUpdate && x.validTime.startTime && x.nextUpdate <= x.validTime.startTime);
  return m;
}
async function eawsDetails(id, date){
  const none = new Map();
  for(const base of [EAWS_STATIC + 'eaws_bulletins/' + date + '/', EAWS_STATIC + date + '/']){
    try { return caamlDetails(await fetchSaved(base + date + '-' + id + '.json', 30000)); }
    catch(e){ if(!isMissing(e)) none.failed = true; }
  }
  return none;
}
const detailCache = new Map(), detailNow = new Map();   // promises, and what has arrived
function loadDetails(id, date){
  const key = id + '|' + date;
  if(!detailCache.has(key)){
    let p;
    if(id === 'NO') p = varsomDetails(date).then(m=>m.size ? m : eawsDetails('NO', date)).catch(()=>eawsDetails('NO', date));
    else if(id === 'CH') p = slfDetails(date).catch(()=>Object.assign(new Map(), {failed:true}));
    else p = eawsDetails(id, date);
    p = p.catch(()=>Object.assign(new Map(), {failed:true})).then(m=>{
      if(m.failed) detailCache.delete(key); else detailNow.set(key, m);
      return m;
    });
    detailCache.set(key, p);
  }
  return detailCache.get(key);
}
/* Forget what is in memory, so the next question goes to the server again. */
function forgetForecasts(){ ratingCache.clear(); detailCache.clear(); fcTiles.clear(); }
/* Fetch Norway's forecast for today and tomorrow onto the device, for a saved
   area. Gives the time it was fetched, or null if it did not work. */
async function saveForecast(){
  const days = [TODAY, addDays(TODAY, 1)];
  ratingCache.delete('NO|' + days[0]); ratingCache.delete('NO|' + days[1]);
  detailCache.delete('NO|' + days[0]); detailCache.delete('NO|' + days[1]);
  const got = await Promise.all([loadRegions('NO'), loadDetails('NO', days[0]), loadRatings('NO', days[0]),
    loadDetails('NO', days[1]), loadRatings('NO', days[1]), loadNames()]).catch(()=>null);
  return got && !got[1].failed && got[1].size && !got[1].savedAt ? Date.now() : null;
}
/* What the readout and the map ask about a region: which level counts here,
   and which problems this slope sits in. */
function aspectBit(deg){ return 1 << (Math.round(deg/45) % 8); }
/* SLF: the stated level applies to steep slopes that fit both the aspects and
   the elevations given (the core zone). Elsewhere the usual rule of thumb is
   about one level lower, which is not safe: level 1 is not zero. The edges are
   blurry, about one aspect sector and 200 m, so cells that close to the core
   count as core.
   Each edge can be switched off on the forecast class (its cogwheel):
   edges = {el: true/false, asp: true/false}. */
const EDGE_M = 200;
const EDGES_ON = {el:true, asp:true};
function widenAspects(m){ return m == null ? null : (m | (m<<1) | (m>>7) | (m>>1) | (m<<7)) & 255; }
function nearElevation(o, el, edges){
  const m = (edges || EDGES_ON).el ? EDGE_M : 0;
  return (o.lo == null || el >= o.lo - m) && (o.hi == null || el <= o.hi + m);
}
function zoneHits(z, slope, aspect, el, edges){
  if(!nearElevation(z, el, edges)) return false;
  if(z.asp == null || slope < FLAT_BELOW) return true;
  if(!(edges || EDGES_ON).asp) return (z.asp & aspectBit(aspect)) !== 0;
  if(z.aspW === undefined) z.aspW = widenAspects(z.asp);
  return (z.aspW & aspectBit(aspect)) !== 0;
}
/* The highest level given for (about) this elevation, whatever the aspect. */
function levelNear(rec, el, edges){
  let lvl = 0;
  for(const l of rec.levels) if(nearElevation(l, el, edges)) lvl = Math.max(lvl, l.lvl);
  if(!lvl) for(const l of rec.levels) lvl = Math.max(lvl, l.lvl);
  return Math.min(5, lvl);
}
/* The level for a cell: positive in the core zone, negative outside it (the
   level to assume there), 0 when the forecast says nothing detailed. With no
   problems listed (Météo-France puts aspects on the levels instead) the
   levels that carry aspects are the core zones. Where a service rates an
   elevation band on its own and no problem reaches it, that rating stands
   as given rather than being lowered. */
function fcLevelAt(rec, slope, aspect, el, edges){
  if(!rec) return 0;
  const zones = rec.zones || (rec.zones = rec.problems.length ? rec.problems : rec.levels.filter(l=>l.asp != null));
  if(!zones.length) return 0;
  if(zones.some(z=>zoneHits(z, slope, aspect, el, edges))){
    let lvl = 0;
    for(const l of rec.levels) if(zoneHits(l, slope, aspect, el, edges)) lvl = Math.max(lvl, l.lvl);
    return Math.min(5, lvl || levelNear(rec, el, edges));
  }
  const here = levelNear(rec, el, edges);
  if(!here) return 0;
  const split = rec.levels.some(l=>l.lo != null || l.hi != null);
  if(split && !zones.some(z=>nearElevation(z, el, edges))) return -here;
  return -Math.max(1, here - 1);
}
