# Aufmaß

Web-App fürs iPad: Foto einer Wand öffnen, Maßlinien zeichnen, Maße vor Ort eintragen.
Fotos und Maße bleiben auf dem Gerät. Dieses Repository enthält nur den App-Code.

Stand: Etappe d (Zeichnen, Messmodus, Projekte, Export und Sicherung). Offline-Betrieb und Installation fehlen noch.

## Entwicklung

    npm install
    npm run dev      # lokal starten
    npm test         # Unit-Tests
    npm run build    # Typprüfung und fertige App in dist/

Browsertest (braucht Playwright): `node tests/e2e-a.mjs <Foto> <Ausgabeordner>` (ebenso `e2e-b.mjs`, `e2e-c.mjs`, `e2e-d.mjs`)

Jeder Push auf `main` veröffentlicht die App über GitHub Pages.
