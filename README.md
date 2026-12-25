# WoKabelHeft

Web-App fürs iPad: Foto einer Wand öffnen, Maßlinien zeichnen, Maße vor Ort eintragen.
Fotos und Maße bleiben auf dem Gerät. Dieses Repository enthält nur den App-Code.

Installation auf dem iPad: Adresse in Safari öffnen, Teilen > Zum Home-Bildschirm. Danach läuft die App offline.

## Entwicklung

    npm install
    npm run dev      # lokal starten
    npm test         # Unit-Tests
    npm run build    # Typprüfung und fertige App in dist/

Browsertest (braucht Playwright): `node tests/e2e-a.mjs <Foto> <Ausgabeordner>` (ebenso `e2e-b.mjs`, `e2e-c.mjs`, `e2e-d.mjs`, `e2e-e.mjs`, `e2e-f.mjs`, `e2e-g.mjs`, `e2e-h.mjs`, `e2e-i.mjs`, `e2e-j.mjs`)

Jeder Push auf `main` veröffentlicht die App über GitHub Pages.
