/** Meldet den Service Worker an und informiert über Offline-Bereitschaft und neue Versionen. */
export function setupOffline(onReady: () => void, onUpdate: (apply: () => void) => void): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  const sw = navigator.serviceWorker;

  const offer = (worker: ServiceWorker) =>
    onUpdate(() => {
      sw.addEventListener('controllerchange', () => location.reload(), { once: true });
      worker.postMessage('aktivieren');
    });

  sw.register('./sw.js', { updateViaCache: 'none' }).then(
    (reg) => {
      if (reg.waiting && sw.controller) offer(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const worker = reg.installing;
        worker?.addEventListener('statechange', () => {
          // Ohne bisherige Version ist es die Erstinstallation, kein Update.
          if (worker.state === 'installed' && sw.controller) offer(worker);
        });
      });
      document.addEventListener('visibilitychange', () => {
        // Ohne Netz schlägt die Suche fehl, das ist in Ordnung.
        if (document.visibilityState === 'visible') reg.update().catch(() => {});
      });
    },
    (e: unknown) => console.error(e),
  );
  void sw.ready.then(onReady);
}
