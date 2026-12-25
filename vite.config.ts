import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { defineConfig } from 'vite';

// Die Sicherheitsrichtlinie verbietet der fertigen App jede Verbindung zu fremden Servern.
const CSP =
  "default-src 'self'; img-src 'self' blob: data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'";

const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };

export default defineConfig({
  base: './',
  define: { __VERSION__: JSON.stringify(version) },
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
    {
      // Schreibt sw.js mit der Liste aller fertigen Dateien und ihrer Prüfsummen.
      name: 'service-worker',
      apply: 'build',
      closeBundle() {
        const files = readdirSync('dist', { recursive: true, withFileTypes: true })
          .filter((f) => f.isFile() && f.name !== 'sw.js')
          .map((f) => `${f.parentPath}/${f.name}`.replaceAll('\\', '/').replace(/^dist\//, ''))
          .sort()
          .map((name) => {
            const hash = createHash('sha256').update(readFileSync(`dist/${name}`)).digest('base64');
            return [name === 'index.html' ? './' : `./${name}`, `sha256-${hash}`];
          });
        const list = JSON.stringify(files);
        const id = createHash('sha256').update(list).digest('hex').slice(0, 12);
        const code = readFileSync('src/sw.template.js', 'utf8')
          .replace('/*FILES*/ []', () => list)
          .replace('/*VERSION*/', id);
        writeFileSync('dist/sw.js', code);
      },
    },
  ],
});
