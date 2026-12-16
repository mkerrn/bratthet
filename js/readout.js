/* ---------- readout ---------- */
/* Always read at the finest elevation level, whatever the zoom, so a tap on a
   zoomed-out map gives the same numbers as one zoomed in. */
const readout = document.getElementById('readout');
function compassName(deg){ return COMPASS[Math.round(deg/45) % 8]; }

/* The sun and wind lines can take a moment, so a newer tap wins. */
let readToken = 0;
map.on('click', e=>{
  if(measuring){ addMeasurePoint(e.latlng); return; }
  const t = tileCoords(e.latlng, DEM_MAX_Z);
  const tok = ++readToken;
  readout.textContent = 'Reading…';
  Promise.all([loadDem(DEM_MAX_Z, t.x, t.y), exposureLine(e.latlng)]).then(([d, ex])=>{
    if(tok !== readToken) return;
    const i = t.py*256 + t.px;
    const s = d.slope[i], a = d.aspect[i], h = d.el[i];
    const fc = forecastLine(e.latlng, {s, a, h});
    const faces = s < FLAT_BELOW
      ? 'Flat'
      : 'Faces <b>' + compassName(a) + '</b> (' + Math.round(a) + '°)';
    readout.innerHTML =
      'Slope <b>' + s.toFixed(0) + '°</b> · ' + faces + ' · <b>' + Math.round(h) + ' m</b>' +
      '<div class="sub">' + e.latlng.lat.toFixed(4) + ', ' + e.latlng.lng.toFixed(4) + '</div>' + ex + fc;
  }).catch(()=>{ if(tok === readToken) readout.innerHTML = 'No elevation data here' + forecastLine(e.latlng); });
});
