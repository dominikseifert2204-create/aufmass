import { defineConfig } from 'vite';

// Die Sicherheitsrichtlinie verbietet der fertigen App jede Verbindung zu fremden Servern.
const CSP =
  "default-src 'self'; img-src 'self' blob: data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'";

export default defineConfig({
  base: './',
  build: { target: 'safari16', modulePreload: { polyfill: false } },
  plugins: [
    {
      name: 'csp',
      apply: 'build',
      transformIndexHtml: () => [
        {
          tag: 'meta',
          attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP },
          injectTo: 'head-prepend',
        },
      ],
    },
  ],
});
