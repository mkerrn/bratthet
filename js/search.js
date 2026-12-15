/* ---------- place search ----------
   The field under "Go to" looks a name up in two places at once. Kartverket's
   place-name register has every official Norwegian name, down to small tops,
   cirques and valleys that OpenStreetMap often lacks. Photon searches
   OpenStreetMap worldwide and is built for search-as-you-type, so it covers
   the Alps. Neither needs a key. Typing "lat, lon" skips both and goes there. */
const placeInput = document.getElementById('placeSearch');
const placeHits = document.getElementById('placeHits');
const placeStatus = document.getElementById('placeStatus');
let searchToken = 0, placeList = [], placeActive = -1, placeMarker = null;

/* Move both maps, so a jump made while the 3D view is open is seen there too.
   MapLibre counts zoom one lower than Leaflet (see camFromLeaflet). */
function goTo(lat, lng, zoom){
  map.setView([lat, lng], zoom);
  if(is3d && map3d) map3d.flyTo({center:[lng, lat], zoom:Math.max(0, zoom - 1), essential:true});
}

/* Short English words for the source types, and how close to zoom in.
   Anything not listed shows its own tag and gets the default zoom. */
const KV_TYPES = {
  Fjell:['mountain', 14], Berg:['mountain', 14], Topp:['peak', 14], Høyde:['hill', 14], Haug:['hill', 15], Ås:['ridge', 14],
  Egg:['ridge', 14], Rygg:['ridge', 14], Fjellområde:['mountain area', 11], Fjellside:['mountainside', 14],
  Li:['slope', 14], Fjellvegg:['cliff', 15], Stup:['cliff', 15], Juv:['gorge', 15], Skar:['col', 14],
  Fjellovergang:['pass', 13], Botn:['cirque', 14], Isbre:['glacier', 12], Fonn:['snowfield', 14], Vidde:['plateau', 11],
  Hei:['moorland', 13], Dal:['valley', 13], Dalføre:['valley', 12], Landskapsområde:['area', 12],
  By:['town', 12], Tettsted:['village', 13], 'Statistisk tettsted':['village', 13], Tettbebyggelse:['village', 13],
  'Bygdelag (bygd)':['village area', 12], Grend:['hamlet', 14], Poststed:['village', 13],
  Kommune:['municipality', 10], Fylke:['county', 8],
  Innsjø:['lake', 13], Vann:['lake', 13], Tjern:['tarn', 14], Elv:['river', 13], Bekk:['stream', 15], Foss:['waterfall', 15],
  Turisthytte:['hut', 15], Hotell:['hotel', 15], Alpinanlegg:['ski resort', 13], Skiheis:['ski lift', 15],
  Fjellheis:['lift', 15], Taubane:['cable car', 14], Hyttefelt:['cabin area', 14], Fritidsbolig:['cabin', 16],
  'Seter/støl':['summer farm', 14], Setervoll:['summer farm', 15], Gard:['farm', 15], Kirke:['church', 15],
  Utsiktspunkt:['viewpoint', 15], Fjord:['fjord', 11], Øy:['island', 12], Halvøy:['peninsula', 11]
};
const KV_SKIP = new Set(['Adressenavn', 'Adressetilleggsnavn', 'Matrikkeladressenavn', 'Bruk', 'Eiendom',
  'Bygg for jordbruk, fiske og fangst', 'Enebolig/mindre boligbygg', 'Garasje/hangarbygg', 'Grunnkrets',
  'Valgkrets', 'Skolekrets', 'Vegstrekning', 'Vegkryss', 'Vegsving', 'Busstopp', 'Holdeplass',
  'Kraftledning', 'Kabel', 'Rørledning']);
const OSM_TYPES = {
  'place:city':['city', 12], 'place:town':['town', 12], 'place:village':['village', 13], 'place:hamlet':['hamlet', 14],
  'place:locality':['place', 14], 'place:isolated_dwelling':['place', 15], 'place:island':['island', 12],
  'place:region':['region', 9], 'place:state':['region', 8], 'place:county':['region', 9], 'place:country':['country', 6],
  'natural:peak':['peak', 14], 'natural:volcano':['peak', 14], 'natural:ridge':['ridge', 14], 'natural:arete':['ridge', 14],
  'natural:saddle':['col', 14], 'natural:glacier':['glacier', 12], 'natural:valley':['valley', 13],
  'natural:mountain_range':['range', 11], 'natural:water':['lake', 13],
  'landuse:winter_sports':['ski resort', 13], 'tourism:alpine_hut':['hut', 15], 'tourism:wilderness_hut':['hut', 15],
  'mountain_pass:yes':['pass', 13], 'aerialway:station':['lift station', 15]
};
/* What a ski tourer most likely means: these go above farms, forests and streams of the same name. */
const MAIN_KINDS = new Set(['mountain', 'peak', 'ridge', 'mountain area', 'col', 'pass', 'cirque', 'glacier', 'plateau',
  'valley', 'range', 'town', 'city', 'village', 'village area', 'hamlet', 'municipality', 'region', 'county', 'country',
  'ski resort', 'hut', 'lake', 'fjord', 'island']);
/* OSM also has shops, roads and buildings; those only bury the places. */
const OSM_KEEP = new Set(['place', 'natural', 'landuse', 'tourism', 'mountain_pass', 'aerialway', 'leisure', 'boundary', 'waterway']);

function kvHits(q){
  const url = 'https://api.kartverket.no/stedsnavn/v1/navn?sok=' + encodeURIComponent(q) +
              '&fuzzy=true&utkoordsys=4326&treffPerSide=15';
  return fetchJson(url, 8000).then(d=> (d.navn || [])
    .filter(n=> n.representasjonspunkt && n.stedstatus === 'aktiv' && !KV_SKIP.has(n.navneobjekttype))
    .map(n=>{
      const t = KV_TYPES[n.navneobjekttype] || [n.navneobjekttype.toLowerCase(), 14];
      const where = [(n.kommuner || [])[0]?.kommunenavn, (n.fylker || [])[0]?.fylkesnavn].filter(Boolean);
      return {name:n.skrivemåte, kind:t[0], zoom:t[1], where:where.join(', '),
              lat:n.representasjonspunkt.nord, lng:n.representasjonspunkt['øst']};
    }));
}

function photonHits(q){
  const c = map.getCenter();
  const url = 'https://photon.komoot.io/api/?q=' + encodeURIComponent(q) + '&limit=15&lang=en' +
              '&lat=' + c.lat.toFixed(3) + '&lon=' + c.lng.toFixed(3);
  return fetchJson(url, 8000).then(d=> (d.features || [])
    .filter(f=> f.properties.name && OSM_KEEP.has(f.properties.osm_key))
    .map(f=>{
      const p = f.properties, [lng, lat] = f.geometry.coordinates;
      const t = OSM_TYPES[p.osm_key + ':' + p.osm_value] || [p.osm_value.replace(/_/g, ' '), 13];
      const where = [p.city !== p.name && p.city, p.state, p.countrycode].filter(Boolean);
      /* Photon's extent is [west, north, east, south]. */
      const ext = p.extent ? L.latLngBounds([p.extent[3], p.extent[0]], [p.extent[1], p.extent[2]]) : null;
      return {name:p.name, kind:t[0], zoom:t[1], where:where.join(', '), lat, lng, ext};
    }));
}

/* Lower case, accents off (but not æøå, which are letters of their own), punctuation as spaces. */
function normName(t){
  return t.toLowerCase().replace(/[\u00e0-\u00e5\u00e7-\u00ef\u00f1-\u00f6\u00f9-\u00fd]/g,
    c=> c === 'å' || c === 'ø' ? c : c.normalize('NFD')[0]).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/* "61.63, 8.31" or "61.63 8.31", latitude first as in most apps. */
function parseCoords(q){
  const m = q.match(/^\s*(-?\d{1,2}(?:\.\d+)?)\s*[, ]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/);
  if(!m) return null;
  const lat = +m[1], lng = +m[2];
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? {lat, lng} : null;
}

function showPlaces(list){
  placeList = list;
  placeActive = -1;
  placeHits.innerHTML = list.map((h, i)=>
    '<li role="option" id="placeHit' + i + '" data-i="' + i + '"><b>' + esc(h.name) + '</b>' +
    '<span>' + esc([h.kind, h.where].filter(Boolean).join(' · ')) + '</span></li>').join('');
  placeHits.hidden = !list.length;
  placeInput.setAttribute('aria-expanded', String(!!list.length));
}

function markActive(i){
  placeActive = i;
  [...placeHits.children].forEach((li, j)=> li.classList.toggle('on', j === i));
  if(i >= 0){
    placeHits.children[i].scrollIntoView({block:'nearest'});
    placeInput.setAttribute('aria-activedescendant', 'placeHit' + i);
  } else placeInput.removeAttribute('aria-activedescendant');
}

function clearPlaceMarker(){ if(placeMarker){ map.removeLayer(placeMarker); placeMarker = null; } }

function pickPlace(h){
  clearPlaceMarker();
  let zoom = h.zoom, lat = h.lat, lng = h.lng;
  /* Large features (regions, resorts, ranges) come with a box: fit it, but
     never closer than the type's own zoom. */
  if(h.ext && h.ext.getNorth() !== h.ext.getSouth()){
    zoom = Math.min(zoom, map.getBoundsZoom(h.ext));
    ({lat, lng} = h.ext.getCenter());
  }
  goTo(lat, lng, zoom);
  placeMarker = L.circleMarker([h.lat, h.lng], {radius:7, color:'#12232c', weight:2,
    fillColor:getComputedStyle(document.documentElement).getPropertyValue('--snow').trim(),
    fillOpacity:1, interactive:false}).addTo(map);
  placeMarker.bindTooltip(esc(h.name), {permanent:true, direction:'top', offset:[0, -8]}).openTooltip();
  showPlaces([]);
  placeStatus.textContent = '';
  /* On a phone the panel covers the map, so get it and the keyboard out of the way. */
  if(matchMedia('(max-width:640px)').matches){
    placeInput.blur();
    if(!panel.classList.contains('closed')) document.getElementById('panelHead').click();
  }
}

function runSearch(){
  const q = placeInput.value.trim();
  const token = ++searchToken;
  if(q.length < 2){ showPlaces([]); placeStatus.textContent = ''; return; }
  const ll = parseCoords(q);
  if(ll){
    showPlaces([{name:ll.lat.toFixed(5) + ', ' + ll.lng.toFixed(5), kind:'coordinates', where:'', zoom:14, ...ll}]);
    placeStatus.textContent = '';
    return;
  }
  placeStatus.textContent = 'Searching…';
  Promise.allSettled([kvHits(q), photonHits(q)]).then(([kv, ph])=>{
    if(token !== searchToken) return;
    if(kv.status === 'rejected' && ph.status === 'rejected'){
      showPlaces([]);
      placeStatus.textContent = 'Search failed. Check the connection and try again.';
      return;
    }
    const a = kv.value || [], b = ph.value || [];
    const inNorway = regionFor(map.getCenter()).key === 'no';
    /* Kartverket's fuzzy search also returns near-misses ("Verbekk" for
       "Verbier"), so rank by how the name matches what was typed, with the
       source that knows the area best first among equals, and leave the
       near-misses out when anything better was found. */
    const nq = normName(q);
    const rank = h=>{
      const n = normName(h.name);
      if(n.startsWith(nq)) return 0;
      if((' ' + n).includes(' ' + nq)) return 1;
      return n.includes(nq) ? 2 : 3;
    };
    let all = (inNorway ? a.concat(b) : b.concat(a))
      .map(h=>({...h, rank:rank(h), minor:MAIN_KINDS.has(h.kind) ? 0 : 1}));
    all.sort((x, y)=> x.rank - y.rank || x.minor - y.minor);
    if(all.length && all[0].rank < 3) all = all.filter(h=> h.rank < 3);
    /* Both sources often know the same place: keep the first of a pair
       with the same name less than 1.5 km apart. */
    const out = [];
    for(const h of all){
      const dup = out.some(o=> o.name.toLowerCase() === h.name.toLowerCase() &&
                               map.distance([o.lat, o.lng], [h.lat, h.lng]) < 1500);
      if(!dup) out.push(h);
      if(out.length >= 10) break;
    }
    showPlaces(out);
    placeStatus.textContent = out.length ? '' : 'No places found.';
  });
}

placeInput.addEventListener('input', debounce(runSearch, 300));
placeInput.addEventListener('keydown', e=>{
  const n = placeList.length;
  if(e.key === 'ArrowDown' && n){ markActive((placeActive + 1) % n); e.preventDefault(); }
  else if(e.key === 'ArrowUp' && n){ markActive((placeActive - 1 + n) % n); e.preventDefault(); }
  /* Enter on an emptied field means "done with that place": drop its label.
     Checked before the hit list, which may still hold results from the text
     that was just deleted (the search waits for typing to pause). */
  else if(e.key === 'Enter' && !placeInput.value.trim()){ clearSearch(); e.preventDefault(); }
  else if(e.key === 'Enter' && n){ pickPlace(placeList[Math.max(0, placeActive)]); e.preventDefault(); }
  else if(e.key === 'Escape') clearSearch();
});
function clearSearch(){
  searchToken++;
  placeInput.value = '';
  showPlaces([]);
  placeStatus.textContent = '';
  clearPlaceMarker();
}
/* The search input's own clear button fires "search" with an empty value. */
placeInput.addEventListener('search', ()=>{ if(!placeInput.value) clearSearch(); });
placeHits.addEventListener('click', e=>{
  const li = e.target.closest('li');
  if(li) pickPlace(placeList[+li.dataset.i]);
});
