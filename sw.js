/* Generated from scripts/sw-template.js. Do not edit the deployed file directly. */
const BASE=new URL('./',self.registration.scope);
const PREFIX='led-kazani:'+BASE.pathname+':';
const CACHE=PREFIX+'21797e4543d590';
const FILES=["index.html","style.css","app.js","pwa.js","manifest.webmanifest","data/games.json","calendar.ics","art/shift.svg","icons/apple-touch-icon.png","icons/icon-192.png","icons/icon-512.png","icons/maskable-512.png"];
const SHELL=new URL('index.html',BASE).href;
const ALLOWED=new Set(FILES.map(f=>new URL(f,BASE).href));
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(CACHE);
  await cache.addAll(FILES.map(f=>new Request(new URL(f,BASE),{cache:'reload'})));
  await self.skipWaiting();
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  await Promise.all((await caches.keys()).filter(k=>k.startsWith(PREFIX)&&k!==CACHE).map(k=>caches.delete(k)));
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const req=event.request,u=new URL(req.url);
  if(req.method!=='GET'||u.origin!==BASE.origin||!u.pathname.startsWith(BASE.pathname))return;
  u.search='';u.hash='';
  const href=req.mode==='navigate'&&(u.href===BASE.href||u.href===SHELL)?SHELL:u.href;
  if(!ALLOWED.has(href))return;
  event.respondWith((async()=>{
    const cache=await caches.open(CACHE);
    try {
      const res=await fetch(req);
      if(!res.ok)throw Error('http '+res.status);
      // A broken source or an HTML gateway must never overwrite the usable snapshot.
      if(href.endsWith('/data/games.json')) {
        const d=await res.clone().json();
        if(!Array.isArray(d?.games)||!d.updatedAt)throw Error('invalid schedule');
      }
      await cache.put(href,res.clone());
      return res;
    } catch {
      const old=await cache.match(href);
      return old||new Response('Нет сети и сохранённой копии.',{status:503,headers:{'Content-Type':'text/plain;charset=utf-8'}});
    }
  })());
});
