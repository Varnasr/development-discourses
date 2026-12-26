/**
 * service-worker.js - offline support for Development Discourses
 *
 * Strategy:
 *   - App shell (HTML/CSS/JS/icons): cache-first, updated in the background.
 *   - Data (data/*.json): network-first, falling back to cache when offline.
 * Bump CACHE_VERSION to invalidate old caches on the next visit.
 *
 * The shell is cache-first, so this is not optional housekeeping: a returning
 * visitor keeps the cached HTML, CSS and JS until a bump evicts them. The
 * 2026-09-23 change added markup (#linkNote, #altUrls, .detail-topics) that
 * only the new JS fills and only the new CSS styles, so leaving the version
 * alone would have paired new markup with old script on every device that had
 * already visited. Nothing would error; the link-health line would simply not
 * appear, and only a first-time visitor would ever see the feature. Hence v4.
 * v6 (2026-10-14): the site moved to devdiscourses.impactmojo.in at the root;
 * index.html and resource.html changed their canonical and footer links.
 * v8 (2026-10-31): both pages gained a contact line in the footer.
 * v10 (2026-11-08): every resource has its own static page, resource/<id>.html,
 * and js/resource.js, js/app.js, js/litmap.js and resource.html changed to match.
 * A cached script that still linked to resource.html?id= would pair old links
 * with new pages.
 * v11 (2026-11-21): the redesign. index.html, resource.html, css/style.css and
 * all three scripts changed together, and js/theme.js is new. Old CSS under
 * the new markup would render an unstyled page.
 * v14 (2026-12-25): the ImpactMojo top bar, its icon and its fonts, in site-chrome/.
 * js/theme.js and js/dyslexia-font.js are gone, because the bar does both jobs.
 * v17 (2026-12-25): the ImpactMojo menu names the brochure, the roadmap and two more sites.
 */

const CACHE_VERSION = 'dd-v21';
const SHELL_CACHE = CACHE_VERSION + '-shell';
const DATA_CACHE = CACHE_VERSION + '-data';

const SHELL_ASSETS = [
  './',
  './index.html',
  './resource.html',
  './css/impactmojo-kit.css',
  './css/style.css',
  './js/app.js',
  './js/resource.js',
  './js/litmap.js',
  './site-chrome/site-chrome.css',
  './site-chrome/site-chrome.js',
  './site-chrome/favicon.png',
  './site-chrome/logo.png',
  './site-chrome/fonts/inter-var.woff2',
  './site-chrome/fonts/source-serif-4-var.woff2',
  './site-chrome/fonts/amaranth-700.woff2',
  './manifest.webmanifest',
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then(cache => cache.addAll(SHELL_ASSETS))
      .then(() => self.skipWaiting())
      .catch(() => {})
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(
      keys.filter(k => !k.startsWith(CACHE_VERSION)).map(k => caches.delete(k))
    )).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Only handle same-origin requests; let the browser deal with fonts/CDNs.
  if (url.origin !== self.location.origin) return;

  const isData = url.pathname.includes('/data/') && url.pathname.endsWith('.json');

  if (isData) {
    // Network-first for data so the library stays fresh.
    event.respondWith(
      fetch(req)
        .then(res => {
          const copy = res.clone();
          caches.open(DATA_CACHE).then(c => c.put(req, copy));
          return res;
        })
        .catch(() => caches.match(req))
    );
    return;
  }

  // Cache-first for the app shell.
  event.respondWith(
    caches.match(req).then(cached => {
      const network = fetch(req)
        .then(res => {
          const copy = res.clone();
          caches.open(SHELL_CACHE).then(c => c.put(req, copy));
          return res;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});
