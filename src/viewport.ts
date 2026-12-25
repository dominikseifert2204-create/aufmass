/**
 * iPadOS meldet installierten Web-Apps nach dem Drehen oder der Tastatur manchmal eine zu große
 * Höhe. Dann läge die Werkzeugleiste unterhalb des Bildschirms. Die Breite stimmt, deshalb
 * begrenzt die dazu passende Bildschirmseite die Höhe.
 */
export function appHeight(inner: { w: number; h: number }, screen: { w: number; h: number }): number {
  const long = Math.max(screen.w, screen.h);
  const short = Math.min(screen.w, screen.h);
  return Math.min(inner.h, inner.w > short + 1 && inner.w >= long - 1 ? short : long);
}

export function keepHeight(): void {
  const apply = () => {
    const h = appHeight({ w: innerWidth, h: innerHeight }, { w: screen.width, h: screen.height });
    document.documentElement.style.setProperty('--app-height', `${h}px`);
  };
  // Direkt nach dem Ereignis sind die Werte teils noch alt.
  const later = () => {
    apply();
    for (const ms of [100, 400, 1000]) setTimeout(apply, ms);
  };
  for (const t of ['resize', 'orientationchange', 'pageshow', 'focusout'] as const) addEventListener(t, later);
  document.addEventListener('visibilitychange', later);
  visualViewport?.addEventListener('resize', later);
  // Die Tastatur kann die Seite verschoben zurücklassen.
  addEventListener('focusout', () => setTimeout(() => scrollTo(0, 0), 100));
  later();
}
