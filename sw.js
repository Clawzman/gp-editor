"use strict";
const CACHE = "gp50-v1", CORE = ["./", "index.html", "css/style.css", "data/data.js", "manifest.webmanifest", "demo/demo.js", "icon-192.png", "icon-512.png", "js/app.js", "js/help.js", "js/panel.js", "js/patch.js", "js/pedal/boot.js", "js/pedal/device_bridge.js", "js/pedal/patchlib.js", "js/pedal/prst.js", "js/pedal/static_api.js", "js/pedal/webmidi_device.js", "js/pedal/webmidi_write.js"];
const FOLDERS = ["Chainbox/", "Knob/", "effects_bg/", ...["NR","PRE","DST","NS","AMP","CAB","EQ","MOD","DLY","RVB","WAH","VOL"].map((d) => `effects_bg/${d}/`)];
self.addEventListener("install", (e) => e.waitUntil((async () => {
  const c = await caches.open(CACHE);
  await Promise.allSettled(CORE.map((u) => c.add(u)));
  for (const dir of FOLDERS) {
    try {
      const r = await fetch(dir); if (!r.ok) continue;
      await c.put(dir, r.clone());
      const files = [...(await r.text()).matchAll(/href="([^"]+\.png)"/gi)].map((m) => dir + m[1]);
      await Promise.allSettled(files.map((u) => c.add(u)));
    } catch {}
  }
  self.skipWaiting();
})()));
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || !e.request.url.startsWith(self.location.origin)) return;
  e.respondWith(fetch(e.request).then((r) => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); } return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true }).then((m) => m || Response.error())));
});
