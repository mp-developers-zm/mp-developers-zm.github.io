// Offline copy of the system. The version changes with every release, so old copies are cleared.
const VERSION = 'rm-live-cb89e36ebf';
const FILES = [
"./",
"assets/isell_logo.webp",
"assets/mp_logo.webp",
"assets/mulaz_dark.png",
"assets/mulaz_white.png",
"assets/ribbox_dark.png",
"assets/ribbox_white.png",
"css/components.css",
"css/features.css",
"css/gate.css",
"css/layout.css",
"css/motion.css",
"css/pages.css",
"css/print.css",
"css/tokens.css",
"fonts/cormorant-garamond-latin-600-italic.woff2",
"fonts/inter-latin-400-normal.woff2",
"fonts/inter-latin-500-normal.woff2",
"fonts/inter-latin-600-normal.woff2",
"fonts/inter-latin-700-normal.woff2",
"fonts/inter-latin-800-normal.woff2",
"index.html",
"js/core/alerts.js",
"js/core/approve.js",
"js/core/auth.js",
"js/core/banks.js",
"js/core/calc.js",
"js/core/cloud.js",
"js/core/config.js",
"js/core/docs.js",
"js/core/docx.js",
"js/core/files.js",
"js/core/form.js",
"js/core/ledger.js",
"js/core/live-preview.js",
"js/core/live-seed.js",
"js/core/partners.js",
"js/core/pdf.js",
"js/core/seed.js",
"js/core/store.js",
"js/core/sync.js",
"js/core/ui.js",
"js/core/util.js",
"js/main.js",
"js/nav.js",
"js/pages/bills.js",
"js/pages/books.js",
"js/pages/brands.js",
"js/pages/calendar.js",
"js/pages/credit.js",
"js/pages/dashboard.js",
"js/pages/doc-actions.js",
"js/pages/doc-editor.js",
"js/pages/documents.js",
"js/pages/expenses.js",
"js/pages/jobs.js",
"js/pages/kit.js",
"js/pages/leave.js",
"js/pages/letters.js",
"js/pages/money-forms.js",
"js/pages/payroll.js",
"js/pages/pin-pad.js",
"js/pages/receipts.js",
"js/pages/records.js",
"js/pages/reports.js",
"js/pages/schemas.js",
"js/pages/search.js",
"js/pages/settings-users.js",
"js/pages/settings.js",
"js/pages/signin.js",
"js/pages/tender-detail.js",
"js/pages/tenders.js",
"js/sw-register.js",
"js/vendor/html2canvas.js",
"js/vendor/supabase.js",
"manifest.webmanifest"
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// Same-site files only: the database is never cached here.
// Newest version first whenever there is internet; the saved copy only when offline or very slow.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(caches.open(VERSION).then(async (c) => {
    const saved = () => c.match(e.request, { ignoreSearch: true }).then((h) => h || (e.request.mode === 'navigate' ? c.match('index.html') : undefined));
    try {
      const net = await Promise.race([fetch(e.request, { cache: 'no-cache' }), new Promise((_, no) => setTimeout(() => no(new Error('slow')), 6000))]);
      if (net.ok) c.put(e.request, net.clone());
      return net;
    } catch { return (await saved()) || Response.error(); }
  }));
});
