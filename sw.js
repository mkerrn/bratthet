/* ---------- service worker: the site without a signal ----------
   Keeps a copy of the site's own files, and answers map and elevation tiles
   from the areas saved by js/offline.js. Everything else (forecast, snow,
   heatmap, search) is left alone and simply fails without a network. */
const SHELL = 'bratthet.shell';
const TILES = 'bratthet.tiles';        // same name in js/offline.js
const CDN = 'https://cdnjs.cloudflare.com/';
const TOPO = /^(https:\/\/cache\.kartverket\.no\/v1\/wmts\/1\.0\.0\/topo\/default\/webmercator\/)(\d+)\/(\d+)\/(\d+)\.png$/;
const DEM = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/';
/* Files index.html does not name itself. */
const EXTRA = ['data/huts.json', 'data/skitours.json', 'js/runout-worker.js', 'icons/icon-192.png'];

/* The file list is read out of index.html, so a new script or stylesheet is
   kept offline without anyone having to remember a list here. */
async function saveShell(){
  const cache = await caches.open(SHELL);
  const page = await fetch('./', {cache:'no-cache'});
  if(!page.ok) throw new Error('page ' + page.status);
  const html = await page.clone().text();
  const files = [...html.matchAll(/<(?:script|link)[^>]+(?:src|href)="([^"]+)"/g)].map(m=>m[1]);
  await Promise.all([...new Set(files.concat(EXTRA))].map(async f=>{
    const r = await fetch(f, {cache:'no-cache', mode:'cors'});
    if(!r.ok) throw new Error(f + ' ' + r.status);
    await cache.put(f, r);
  }));
  await cache.put('./', page);
}
self.addEventListener('install', e=> e.waitUntil(saveShell().then(()=>self.skipWaiting())));
self.addEventListener('activate', e=> e.waitUntil(self.clients.claim()));

/* The site's own files come from the network when there is one, so a new
   version shows up at once. One bar of signal can hang for a minute, so the
   saved copy takes over after a few seconds. */
async function ownFile(e){
  const req = e.request, nav = req.mode === 'navigate';
  const key = nav ? './' : req.url;
  const cache = await caches.open(SHELL);
  const net = fetch(req).then(async r=>{
    if(r.ok && (!nav || new URL(req.url).pathname === new URL('./', self.registration.scope).pathname))
      await cache.put(key, r.clone());
    return r;
  });
  e.waitUntil(net.catch(()=>{}));
  const saved = await cache.match(key, {ignoreVary:true});
  if(!saved) return net;
  const slow = new Promise(ok=> setTimeout(()=>ok(saved), 4000));
  return Promise.race([net.catch(()=>saved), slow]);
}

/* cdnjs addresses carry the version, so a file never changes. */
async function cdnFile(req){
  const cache = await caches.open(SHELL);
  const saved = await cache.match(req.url, {ignoreVary:true});
  if(saved) return saved;
  const r = await fetch(req.url, {mode:'cors'});
  if(r.ok) await cache.put(req.url, r.clone());
  return r;
}

async function savedTile(req){
  const cache = await caches.open(TILES);
  const saved = await cache.match(req.url, {ignoreVary:true});
  if(saved) return saved;
  try{ return await fetch(req); }
  catch(err){
    const big = await enlarged(cache, req.url).catch(()=>null);
    if(big) return big;
    throw err;
  }
}
/* Zoomed in past what was saved: cut the piece out of a coarser saved tile
   and enlarge it, which is blurry but better than a blank map. */
async function enlarged(cache, url){
  const m = TOPO.exec(url);
  if(!m || typeof OffscreenCanvas === 'undefined') return null;
  const z = +m[2], y = +m[3], x = +m[4];
  /* Far outside a saved area only very coarse tiles exist; those would be a
     meaningless smear, so they are not stretched more than eight times. */
  for(let up=1; up<=7 && up<=z; up++){
    if(up > 3 && z-up < 10) break;
    const hit = await cache.match(m[1] + (z-up) + '/' + (y>>up) + '/' + (x>>up) + '.png', {ignoreVary:true});
    if(!hit) continue;
    const img = await createImageBitmap(await hit.blob());
    const n = 1<<up, w = img.width/n, h = img.height/n;
    const c = new OffscreenCanvas(256, 256);
    c.getContext('2d').drawImage(img, (x % n)*w, (y % n)*h, w, h, 0, 0, 256, 256);
    return new Response(await c.convertToBlob(), {headers:{'Content-Type':'image/png'}});
  }
  return null;
}

self.addEventListener('fetch', e=>{
  const url = e.request.url;
  if(e.request.method !== 'GET') return;
  if(url.startsWith(self.registration.scope)) e.respondWith(ownFile(e));
  else if(url.startsWith(CDN)) e.respondWith(cdnFile(e.request));
  else if(TOPO.test(url) || url.startsWith(DEM)) e.respondWith(savedTile(e.request));
});
