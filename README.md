# Aufmaß

Web-App fürs iPad: Foto einer Wand öffnen, Maßlinien zeichnen, Maße vor Ort eintragen.
Fotos und Maße bleiben auf dem Gerät. Dieses Repository enthält nur den App-Code.

Stand: Etappe b (Zeichnen und Messmodus). Es wird noch nichts gespeichert.

## Entwicklung

    npm install
    npm run dev      # lokal starten
    npm test         # Unit-Tests
    npm run build    # Typprüfung und fertige App in dist/

Browsertest (braucht Playwright): `node tests/e2e-a.mjs <Foto> <Ausgabeordner>` (ebenso `e2e-b.mjs`)

Jeder Push auf `main` veröffentlicht die App über GitHub Pages.
