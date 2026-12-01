// Service worker: permite instalar o app na tela inicial e abre rápido.
// Arquivos do app: rede primeiro (sempre a versão nova), cache se estiver offline.
// Modelos de reconhecimento facial: cache primeiro (são grandes e não mudam).
const VERSAO = "fd-v4";
const APP = ["./", "index.html", "css/styles.css", "js/config.js", "js/api.js", "js/face.js", "js/app.js",
  "manifest.webmanifest", "icons/icon.svg", "icons/logo.png", "icons/icon-192.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSAO).then((c) => c.addAll(APP)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSAO).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  if (url.hostname === "cdn.jsdelivr.net" && url.pathname.includes("face-api")) {
    e.respondWith(caches.open(VERSAO).then(async (c) => {
      const hit = await c.match(e.request);
      if (hit) return hit;
      const r = await fetch(e.request);
      if (r.ok) c.put(e.request, r.clone());
      return r;
    }));
    return;
  }
  if (url.origin === self.location.origin) {
    e.respondWith(fetch(e.request).then((r) => {
      const copia = r.clone();
      caches.open(VERSAO).then((c) => c.put(e.request, copia));
      return r;
    }).catch(() => caches.match(e.request)));
  }
});
