# Notizen

Markdown-Editor im Browser. Jede Notiz ist eine normale `.md`-Datei in einem Git-Repo, dazu liegt immer ein LaTeX-PDF bereit. Ohne Datenbank.

SvelteKit 3 · Svelte 5 · Node 26 · Pandoc · LuaLaTeX · Docker Compose

## Einrichten

1. In Forgejo ein (leeres oder vorhandenes) Repo für die Notizen anlegen und ein Token mit Schreibrecht auf Repositories erzeugen.
2. `cp .env.example .env` und ausfüllen.
   - Passwort-Hash: `python3 -c "import bcrypt,getpass; print(bcrypt.hashpw(getpass.getpass().encode(), bcrypt.gensalt(12)).decode())"`, in **einfache Anführungszeichen** setzen, sonst deutet Compose die `$`-Zeichen.
   - `SESSION_SECRET`: `openssl rand -hex 32`
   - `ORIGIN`: genau die öffentliche Adresse, sonst schlägt die Anmeldung fehl.
3. `docker compose up -d --build`. Durch TeX Live dauert der erste Build einige Minuten.
4. Reverse Proxy auf `127.0.0.1:3010` zeigen lassen (Port über `PORT_HOST`).

Update: `git pull && docker compose up -d --build`

## So arbeitet die App

- **Speichern:** 1,2 Sekunden nach dem Tippen auf die Platte. Etwa 20 Sekunden später, mit Strg+S sofort, folgen Commit und Push. Andere Geräte werden alle `SYNC_MINUTES` abgeholt und beim Zurückkehren in den Tab.
- **Konflikte:** Git führt zusammen, was zusammenpasst. Sonst bleibt die Serverfassung unter dem Namen, die eigene liegt als `Name.konflikt-DATUM.md` daneben. Überschrieben wird nichts.
- **PDF und TeX:** entstehen im Hintergrund nach dem Speichern. „PDF ✓“ heißt: aktuell.
- **Daten:** Volume `daten`, darin `notizen/` (Git-Arbeitskopie) und `export/` (jederzeit neu erzeugbar).

Eine einzelne `# Überschrift` ganz oben wird zum Dokumenttitel. Alles Weitere regelt der Kopfbereich der Notiz, zum Beispiel:

```yaml
---
title: Protokoll
author: Martin
date: 23.12.2026
documentclass: scrreprt
toc: true
fontsize: 12pt
---
```

## Grenzen dieser Version

- Mermaid-Diagramme erscheinen in der Vorschau, im PDF steht ihr Quelltext.
- SVG-, WebP- und Netz-Bilder kommen nicht ins PDF. PNG, JPG und PDF funktionieren.
- Bilder lassen sich noch nicht hochladen, nur aus dem Repo einbinden.
- Keine Offline-Bearbeitung, keine Folien, kein PMD-Export.
- Ein Konto. TeX in Notizen kann Dateien des Containers lesen, also nur eigene Notizen ins Repo lassen.

## Entwickeln

```bash
npm ci
cp .env.example .env    # ausfüllen
npm run dev
npm run check && npm test && npm run build
```

Die Export-Tests brauchen Pandoc, LuaLaTeX, latexmk und `pdftotext`.
