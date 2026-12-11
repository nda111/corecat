// Before the page first paints (a classic script in the head: pages.js, a module, runs only after). The look: the
// hub's, black (white in the dark), light or dark as the system has it (pages.css).

// Between the server's own pages, the page left fades out (see pages.css); elsewhere (back to a hub, say), it just
// goes. (Cut short, say by a quick click on: nothing to report.)
const OWN = ['/login', '/setup', '/connect', '/account', '/admin'];
addEventListener('pageswap', (e) => {
  const vt = e.viewTransition;
  if (!vt) return;
  for (const p of [vt.ready, vt.finished, vt.updateCallbackDone]) p?.catch(() => {});
  const to = e.activation?.entry?.url;
  if (!to || !OWN.includes(new URL(to).pathname)) vt.skipTransition();
});
addEventListener('pagereveal', (e) => { const vt = e.viewTransition; if (vt) for (const p of [vt.ready, vt.finished, vt.updateCallbackDone]) p?.catch(() => {}); });

// (should a page's script fail, it shows anyway after a while: see reveal in pages.js)
setTimeout(() => document.body?.removeAttribute('data-checking'), 4000);

// Reloaded: the browser holds the page as it was until this one draws, so it comes as it ends up, not rising in
// (rising from nothing, it would blink: there, then gone, then back). Coming from elsewhere, it rises in.
if (performance.getEntriesByType?.('navigation')[0]?.type === 'reload') document.documentElement.classList.add('reloaded');

// The server's pages have no service worker: one another app left at this address (a port that was an app's in 1.x,
// say) would hand these pages its files from its cache. Any there goes, with what it kept, and the page loads once
// more, from the server.
(async () => {
  const workers = await navigator.serviceWorker?.getRegistrations() || [];
  await Promise.all(workers.map((w) => w.unregister()));
  for (const name of await globalThis.caches?.keys() || []) await caches.delete(name); // (the pages keep nothing there)
  if (workers.length) location.reload();
})().catch(() => {});
