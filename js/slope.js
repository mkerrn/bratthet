/* ---------- slope layer, computed from terrarium elevation tiles ---------- */
const DEM_MAX_Z = 13;
const DEM_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
/* The computed layers credit the elevation data they are made from. */
const DEM_CREDIT = 'Elevation: <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md">Mapzen terrain tiles</a>';
const demCache = new Map();     // "z/x/y" -> {el, slope, cell}
let demFailed = false;

function demTileUrl(z,x,y){ return DEM_URL.replace('{z}',z).replace('{x}',x).replace('{y}',y); }

/* One decode per elevation tile. Elevation is kept as well as slope, because
   the runout model needs heights, not just angles. */
function loadDem(z,x,y){
  const key = z+'/'+x+'/'+y;
  if(demCache.has(key)) return Promise.resolve(demCache.get(key));
  const p = new Promise((resolve,reject)=>{
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = ()=>{
      const c = document.createElement('canvas'); c.width = c.height = 256;
      const cx = c.getContext('2d', {willReadFrequently:true});
      cx.drawImage(img,0,0,256,256);
      let d;
      try { d = cx.getImageData(0,0,256,256).data; }
      catch(err){ demFailed = true; reject(err); return; }
      const el = terrariumDecode(d);
      const cell = tileCell(z,y);
      const sa = slopeAspect(el, cell);
      const rec = {el:el, slope:sa.slope, aspect:sa.aspect, cell:cell};
      demCache.set(key, rec);
      resolve(rec);
    };
    img.onerror = ()=>{ demFailed = true; reject(new Error('elevation tile failed')); };
    img.src = demTileUrl(z,x,y);
  });
  return p;
}
function loadSlope(z,x,y){ return loadDem(z,x,y).then(d=>d.slope); }

/* A tile and its eight neighbours as [{dx, dy, d}], null where a tile
   failed. load is loadDem or anything that resolves to the same record. */
function demParts(z,x,y,load){
  const jobs = [];
  for(let dy=-1; dy<=1; dy++) for(let dx=-1; dx<=1; dx++){
    jobs.push((load || loadDem)(z, x+dx, y+dy).then(d=>({dx,dy,d})).catch(()=>null));
  }
  return Promise.all(jobs);
}

/* The 3×3 block around a tile (see blockFromTiles in runout-core.js). Not
   cached: the tiles are, and each layer caches its own result. */
async function demBlock(z,x,y){
  return blockFromTiles(await demParts(z,x,y));
}

/* Alpha for slopes outside the forecast's core zone: there, but quieter. */
const FC_FAINT = 110;
const SlopeLayer = L.GridLayer.extend({
  createTile: function(coords, done){
    const tile = document.createElement('canvas');
    tile.width = tile.height = 256;
    const ctx = tile.getContext('2d');
    const dz = Math.max(0, coords.z - DEM_MAX_Z);
    const pz = coords.z - dz, px = coords.x >> dz, py = coords.y >> dz;

    /* A forecast class needs the region of every cell as well. */
    const fc = bands.some(b=>b.fc) ? fcTile(pz, px, py).catch(()=>null) : null;
    Promise.all([loadDem(pz, px, py), fc]).then(([d, fr])=>{
      const sl = d.slope, as = d.aspect, el = d.el;
      const work = document.createElement('canvas'); work.width = work.height = 256;
      const wc = work.getContext('2d');
      const img = wc.createImageData(256,256);
      const rgb = bands.map(b=>hexToRgb(b.color));
      const dangerRgb = fr ? DANGER.map(x=>x && hexToRgb(x.c)) : null;
      for(let i=0;i<256*256;i++){
        const rec = fr && fr.idx[i] >= 0 ? fr.recs[fr.idx[i]] : null;
        let c = null, a = 255;
        for(let j=0;j<bands.length;j++){
          const m = bandMatch(bands[j], sl[i], as[i], el[i], rec);
          if(!m) continue;
          if(m === true) c = rgb[j];
          else if(m > 0) c = dangerRgb[m];
          else { c = dangerRgb[-m]; a = FC_FAINT; }   // outside the forecast's core zone
          break;
        }
        if(!c) continue;
        img.data[i*4]   = c[0];
        img.data[i*4+1] = c[1];
        img.data[i*4+2] = c[2];
        img.data[i*4+3] = a;
      }
      wc.putImageData(img,0,0);
      const sw = 256/Math.pow(2,dz);
      const sx = (coords.x - (px<<dz))*sw, sy = (coords.y - (py<<dz))*sw;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(work, sx, sy, sw, sw, 0, 0, 256, 256);
      done(null, tile);
    }).catch(()=>{ done(null, tile); });

    return tile;
  }
});
const slope = new SlopeLayer({maxZoom:18, opacity:0.65, tileSize:256, pane:'slopePane', attribution:DEM_CREDIT});
document.getElementById('slopeOpacity').oninput = e=> slope.setOpacity(e.target.value/100);
