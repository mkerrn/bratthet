/* ---------- tapping a ski tour ----------
   Tap a route for its start, summit, difficulty and links. Many tours share
   the same way up a valley, so a tap there first lists them all. What is
   known differs per source: the route files on GitHub name every tour,
   swisstopo and Kartverket are asked about the tapped spot, and OpenStreetMap
   often has no more than a name.
   Skitourenguru's own risk ratings may not be shown on other sites, so those
   tours link to their page over there instead. */
const TOUR_TAP = 14;        // how close, in pixels, a tap has to be (fingers are wide)
/* The SAC scale as numbered in the route files; 0 means nobody graded it. */
const TOUR_GRADES = ['', 'F', 'F+', 'PD-', 'PD', 'PD+', 'AD-', 'AD', 'AD+', 'D-', 'D', 'D+',
                     'TD-', 'TD', 'TD+', 'ED-', 'ED', 'ED+', 'EX'];
const GRADE_WORDS = {F:'easy', PD:'slightly difficult', AD:'fairly difficult', D:'difficult',
                     TD:'very difficult', ED:'extremely difficult', EX:'exceptionally difficult'};
const OSM_GRADES = {novice:'very easy', easy:'easy', intermediate:'intermediate', advanced:'advanced',
                    expert:'expert', freeride:'freeride', extreme:'extreme'};
const NO_GRADES = {Enkel:'easy', Middels:'medium', Krevende:'demanding', Ekspert:'expert'};
const tourPick = L.layerGroup();      // the chosen route, lit up
let tourTapToken = 0;
let tourHits = [], tourPopup = null;

function gradeText(g){
  const w = GRADE_WORDS[g.replace(/[+-]$/, '')];
  return '<b>' + esc(g) + '</b>' + (w ? ' (' + w + ')' : '');
}
const extLink = (url, text)=> /^https?:\/\//.test(url || '')
  ? '<a href="' + esc(url) + '" target="_blank" rel="noopener">' + text + '</a>' : '';

/* ---------- what was tapped ----------
   Each hit is {title, grade, facts, links, lines}: grade and facts are HTML,
   lines are the route's pieces in order, or null if only the server knows. */
function distToLine(p, lls){
  let best = Infinity, a = map.latLngToLayerPoint(lls[0]);
  for(let i=1;i<lls.length;i++){
    const b = map.latLngToLayerPoint(lls[i]);
    best = Math.min(best, L.LineUtil.pointToSegmentDistance(p, a, b));
    a = b;
  }
  return best;
}
function drawnHits(ll){
  const p = map.latLngToLayerPoint(ll), r = TOUR_TAP;
  const box = L.latLngBounds(map.layerPointToLatLng(p.subtract([r, r])), map.layerPointToLatLng(p.add([r, r])));
  let best = null, bestD = TOUR_TAP;
  TOUR_SOURCES.forEach(src=>{
    if(!src.routes) return;
    const b = tourBoxIn(src, box);
    src.routes.forEach(rt=>{
      if(rt.box[2] < b[0] || rt.box[0] > b[2] || rt.box[3] < b[1] || rt.box[1] > b[3]) return;
      const d = distToLine(p, tourLatLngs(src, rt));
      if(d < bestD){ bestD = d; best = {src, rt}; }
    });
  });
  if(!best) return [];
  const {src, rt} = best;
  return src.tours ? (src.tours.get(rt.id) || []).map(t=> fileHit(src, t)) : [osmHit(rt)];
}

function fileHit(src, t){
  const parts = tourIds(t).map(id=> src.byId.get(id)).filter(Boolean);
  const facts = [];
  if(t.name) facts.push(esc(t.name));
  if(t.type === 1) facts.push('Ends at a hut or another place without road access');
  if(t.type === 2) facts.push('Starts from a hut or another place without road access');
  if(t.type === 3) facts.push('Traverse or round trip');
  if(t.msdd === -1) facts.push('On skis all the way to the top');
  if(t.msdd > 0) facts.push('Skis are left about ' + Math.round(t.msdd) + ' m before the top');
  if(parts.some(r=>r.caution)) facts.push('Has sections that need extra care');
  if(parts.some(r=>r.foot)) facts.push('Partly on foot');
  if(t.massif) facts.push('Area: ' + esc(t.massif));
  if(t.pvol && t.prte) facts.push('Panico guidebook ' + esc(t.pvol) + ', tour ' + esc(t.prte));
  return {
    title:[t.start, t.stop].filter(Boolean).map(esc).join(' → ') || 'Unnamed tour',
    grade:TOUR_GRADES[t.mdiff] ? gradeText(TOUR_GRADES[t.mdiff]) : '',
    facts,
    links:[src.area && extLink('https://www.skitourenguru.com/track-view?area=' + src.area + '&id=' + t.id,
                               'Skitourenguru: today\'s avalanche risk and details'),
           /^\d+$/.test(t.skitour_url || '') && extLink('https://skitour.fr/topos/' + t.skitour_url, 'Description on skitour.fr')],
    lines:parts.map(r=> tourLatLngs(src, r))
  };
}
function osmHit(rt){
  return {
    title:esc(rt.name || 'Unnamed ski tour'),
    grade:OSM_GRADES[rt.grade] ? '<b>' + OSM_GRADES[rt.grade] + '</b>' : '',
    facts:['Drawn by OpenStreetMap contributors'],
    links:[extLink('https://www.openstreetmap.org/way/' + rt.id.slice(1), 'OpenStreetMap')],
    lines:[rt.ll]
  };
}

/* swisstopo's own lookup. Plenty of its routes have a line but no details. */
async function swissHits(ll){
  const s = map.getSize(), b = map.getBounds();
  const d = await fetchJson('https://api3.geo.admin.ch/rest/services/api/MapServer/identify?' + new URLSearchParams({
    geometryType:'esriGeometryPoint', geometry:ll.lng + ',' + ll.lat, sr:4326,
    imageDisplay:s.x + ',' + s.y + ',96', mapExtent:[b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].join(','),
    tolerance:TOUR_TAP, layers:'all:ch.swisstopo-karto.skitouren', lang:'en',
    returnGeometry:true, geometryFormat:'geojson'}), 8000);
  const p = map.latLngToLayerPoint(ll), at = L.CRS.EPSG3857.project(ll);
  const hits = d.results.map(f=>{
    const a = f.properties || f.attributes, g = f.geometry;
    const lines = (g.type === 'LineString' ? [g.coordinates] : g.coordinates).map(l=> l.map(c=> L.latLng(c[1], c[0])));
    const facts = [];
    if(a.ascent_time_label) facts.push('Ascent time ' + esc(a.ascent_time_label.replace(/^0/, '')));
    if(a.ascent_altitude) facts.push('Up ' + esc(a.ascent_altitude) + ' m' + (a.descent_altitude ? ', down ' + esc(a.descent_altitude) + ' m' : ''));
    return {
      title:a.target_name ? esc(a.target_name) + (a.target_altitude ? ' (' + esc(a.target_altitude) + ' m)' : '') : '',
      sub:a.target_name ? esc(a.name_en || a.name || '') : '',
      grade:a.difficulty_en ? gradeText(a.difficulty_en) + (a.difficulty_de ? ', ' + esc(a.difficulty_de) + ' in German' : '') : '',
      facts, lines, links:[extLink(a.url_sac_en, 'SAC route portal'),
             extLink('https://www.skitourenguru.com/?x=' + Math.round(at.x) + '&y=' + Math.round(at.y) + '&z=14',
                     'This spot on Skitourenguru')],
      d:Math.min(...lines.map(l=> distToLine(p, l)))
    };
  }).sort((x, y)=> x.d - y.d);
  const named = hits.filter(h=>h.title);
  if(named.length || !hits.length) return named;
  return [{...hits[0], title:'Swiss ski route', facts:['swisstopo has no details for this one']}];
}

/* Kartverket's server only finds lines within a few pixels, so it is asked
   about a coarser picture, which makes the same few pixels cover more ground.
   It draws nothing above 1:1,000,000, which limits how coarse. */
async function norwayHits(ll){
  const res = 156543.03 / 2**map.getZoom(), r = Math.min(res*3, 270)*50.5;
  const c = L.CRS.EPSG3857.project(ll);
  const q = await fetch('https://wms.geonorge.no/skwms1/wms.friluftsruter2?' + new URLSearchParams({
    service:'WMS', version:'1.3.0', request:'GetFeatureInfo', layers:'Upreparert', query_layers:'Upreparert', styles:'',
    crs:'EPSG:3857', bbox:[c.x-r, c.y-r, c.x+r, c.y+r].join(','), width:101, height:101, i:50, j:50,
    format:'image/png', info_format:'text/plain', feature_count:5}), {signal:AbortSignal.timeout(8000)});
  if(!q.ok) throw new Error('HTTP ' + q.status);
  const seen = new Set();
  return (await q.text()).split(/\n\s*Feature \d+:/).slice(1).map(txt=>{
    const a = {};
    txt.split('\n').forEach(l=>{ const m = /^\s*(\w+) = '(.*)'\s*$/.exec(l); if(m) a[m[1]] = m[2]; });
    const known = a.rutenavn && a.rutenavn !== 'Ukjent';
    const facts = ['Unprepared ski trail'];
    if(a.merking_d === 'Sesongmerket') facts.push('Marked in season');
    else if(a.merking_d) facts.push('Marking: ' + esc(a.merking_d));
    if(known && a.rutenummer) facts.push('Route number ' + esc(a.rutenummer));
    const by = (a.vedlikeholdsansvarlig || '').split(' | ').pop();
    if(by) facts.push('Looked after by ' + esc(by));
    return {title:known ? esc(a.rutenavn) : a.rutenummer ? 'Ski trail ' + esc(a.rutenummer) : 'Ski trail',
            grade:a.gradering_d ? '<b>' + esc(NO_GRADES[a.gradering_d] || a.gradering_d) + '</b>' : '',
            facts, links:[], lines:null};
  }).filter(h=>{
    const k = h.title + h.facts.join();
    return !seen.has(k) && seen.add(k);
  });
}

/* ---------- the popup ---------- */
function tourDetail(i){
  const h = tourHits[i];
  const links = h.links.filter(Boolean);
  return (tourHits.length > 1 ? '<button type="button" class="linkbtn" data-tour="list">‹ All ' + tourHits.length + ' tours here</button><br>' : '') +
    '<b>' + h.title + '</b>' + (h.sub ? '<br>' + h.sub : '') +
    '<br>Difficulty: ' + (h.grade || 'not graded') +
    h.facts.map(f=> '<br>' + f).join('') +
    links.map(l=> '<br>' + l).join('') +
    (h.lines && joinTour(h.lines) ? '<br><button type="button" class="linkbtn" data-tour="measure" data-i="' + i + '">Measure: profile, climb and time</button>' : '');
}
function tourList(){
  return '<b>' + tourHits.length + ' tours here</b><ul class="tour-list">' + tourHits.map((h, i)=>
    '<li><button type="button" class="linkbtn" data-tour="show" data-i="' + i + '">' + h.title + '</button>' +
    (h.grade ? ' · ' + h.grade.replace(/ \(.*/, '') : '') + (h.sub ? '<br>' + h.sub : '') + '</li>').join('') + '</ul>';
}
function lightTour(i){
  tourPick.clearLayers();
  const h = i === null ? null : tourHits[i];
  if(!h || !h.lines) return;
  const st = {pane:'tourPane', interactive:false};
  L.polyline(h.lines, {...st, color:'#fff', weight:8, opacity:.9}).addTo(tourPick);
  L.polyline(h.lines, {...st, color:'#ff3d00', weight:4, opacity:1}).addTo(tourPick);
}
function showTour(i){
  const box = document.createElement('div');
  box.className = 'tour-info';
  box.innerHTML = i === null ? tourList() : tourDetail(i);
  /* Stopped here because the swap below removes the button from the page, and
     Leaflet would then take the click for one on the map and close the popup. */
  box.onclick = e=>{
    const b = e.target.closest('button[data-tour]');
    if(!b) return;
    e.stopPropagation();
    if(b.dataset.tour === 'list') showTour(null);
    else if(b.dataset.tour === 'show') showTour(+b.dataset.i);
    else {
      const pts = joinTour(tourHits[+b.dataset.i].lines);
      map.closePopup(tourPopup);
      measureLine(pts);
    }
  };
  tourPopup.setContent(box);
  lightTour(i);
}
/* The pieces of a route are listed in order but each can be drawn either way.
   Gives null if they do not join up, as a measured line would then jump. */
function joinTour(lines){
  const gap = (a, b)=> map.distance(a, b), end = l=> l[l.length-1];
  let out = lines[0].slice();
  if(lines.length > 1){
    const n = lines[1], near = p=> Math.min(gap(p, n[0]), gap(p, end(n)));
    if(near(out[0]) < near(end(out))) out.reverse();
  }
  for(const l of lines.slice(1)){
    const next = gap(end(out), end(l)) < gap(end(out), l[0]) ? l.slice().reverse() : l;
    if(gap(end(out), next[0]) > 50) return null;
    out = out.concat(next);
  }
  return out;
}

map.on('click', e=>{
  const tok = ++tourTapToken;
  if(measuring || !map.hasLayer(tourLayer) || map.getZoom() < TOUR_ZOOM) return;
  const ll = e.latlng;
  const ask = (tiles, f)=> L.latLngBounds(tiles.options.bounds).contains(ll) ? f(ll).catch(()=> null) : [];
  Promise.all([drawnHits(ll), ask(tourTiles.ch, swissHits), ask(tourTiles.no, norwayHits)]).then(r=>{
    if(tok !== tourTapToken || measuring || !map.hasLayer(tourLayer)) return;
    tourStatus.textContent = r.includes(null) ? 'Could not look up the route you tapped. Try again later.' : '';
    tourHits = r.flatMap(h=> h || []);
    if(!tourHits.length) return;
    tourPopup = L.popup({maxWidth:270, maxHeight:260, offset:[0, -2]}).setLatLng(ll);
    showTour(tourHits.length > 1 ? null : 0);
    tourPick.addTo(map);
    tourPopup.openOn(map);
  });
});
map.on('popupclose', e=>{ if(e.popup === tourPopup) tourPick.remove(); });
tourLayer.on('remove', ()=>{ tourTapToken++; if(tourPopup) map.closePopup(tourPopup); });
