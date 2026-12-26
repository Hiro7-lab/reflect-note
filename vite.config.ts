import { createHash } from 'node:crypto';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self' https://*.supabase.co",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

/** ビルド結果の一覧を埋め込んだ Service Worker を出力し、本番HTMLにだけCSPを付ける */
function pwa(): Plugin {
  return {
    name: 'reflect-pwa',
    apply: 'build',
    transformIndexHtml: () => [
      { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' },
    ],
    generateBundle(_o, bundle) {
      // 端末内AIの部品（.wasm）は大きいため、使うときに worker.ts が取得して保存する
      const files = Object.keys(bundle).filter((f) => !f.endsWith('.map') && !f.endsWith('.wasm'));
      const assets = ['./', ...files.filter((f) => f !== 'index.html').map((f) => './' + f),
        './manifest.webmanifest', './icon-180.png', './icon-192.png', './icon-512.png'];
      const hash = createHash('sha256');
      for (const f of files) {
        const b = bundle[f];
        hash.update(f).update(b.type === 'chunk' ? b.code : b.source);
      }
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: `const CACHE = 'reflect-${hash.digest('hex').slice(0, 12)}';
const ASSETS = ${JSON.stringify(assets)};
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS.map((a) => new Request(a, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k.startsWith('reflect-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== self.location.origin) return;
  if (r.mode === 'navigate') {
    e.respondWith(fetch(r).catch(() => caches.match('./')));
    return;
  }
  e.respondWith(caches.match(r).then((hit) => hit || fetch(r)));
});
`,
      });
    },
  };
}

export default defineConfig({ base: './', plugins: [react(), pwa()], worker: { format: 'es' } });
