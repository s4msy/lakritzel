# Lakritzel

Markdown-Editor im Browser. Jede Notiz ist eine normale `.md`-Datei in einem Git-Repo, dazu liegt immer ein LaTeX-PDF bereit. Ohne Datenbank.

SvelteKit 3 · Svelte 5 · Node 26 · Pandoc · LuaLaTeX · Docker Compose

## Einrichten

1. In Forgejo ein (leeres oder vorhandenes) Repo für die Notizen anlegen und ein Token mit Schreibrecht auf Repositories erzeugen.
2. `cp .env.example .env` und ausfüllen.
   - Passwort-Hash: mit dem Befehl unten erzeugen und in **einfache Anführungszeichen** setzen, sonst deutet Compose die `$`-Zeichen.
     ```bash
     docker run --rm -it python:3-slim sh -c 'pip install -q bcrypt && python -c "import bcrypt,getpass; print(bcrypt.hashpw(getpass.getpass().encode(), bcrypt.gensalt(12)).decode())"'
     ```
   - `SESSION_SECRET`: `openssl rand -hex 32`
   - `ORIGIN`: genau die öffentliche Adresse, sonst schlägt die Anmeldung fehl.
3. `docker compose up -d --build`. Durch TeX Live dauert der erste Build einige Minuten.
4. Reverse Proxy auf `127.0.0.1:3010` zeigen lassen (Port über `PORT_HOST`).

Update: `git pull && docker compose up -d --build`

### Umstieg von 0.1.0 („Notizen“)

Container und Volume heißen jetzt anders. Die `.env` bleibt, wie sie ist. Die Reihenfolge ist wichtig, alles im bisherigen Projektordner und in derselben Shell:

```bash
ALT=$(docker inspect notizen --format '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Name}}{{end}}{{end}}')
echo "$ALT"                               # muss einen Namen zeigen, z. B. notizen_daten
docker compose down                       # ohne -v!
# jetzt den Patch in diesen Ordner entpacken
docker compose create --build
docker run --rm -v "$ALT":/alt:ro -v lakritzel_daten:/neu alpine cp -a /alt/. /neu/
docker compose up -d
```

Das alte Volume bleibt als Sicherung liegen, bis du es mit `docker volume rm` löschst.

## So arbeitet die App

- **Speichern:** 1,2 Sekunden nach dem Tippen auf die Platte. Etwa 20 Sekunden später, mit Strg+S sofort, folgen Commit und Push. Andere Geräte werden alle `SYNC_MINUTES` abgeholt und beim Zurückkehren in den Tab.
- **Konflikte:** Git führt zusammen, was zusammenpasst. Sonst bleibt die Serverfassung unter dem Namen, die eigene liegt als `Name.konflikt-DATUM.md` daneben. Überschrieben wird nichts.
- **PDF und TeX:** entstehen im Hintergrund nach dem Speichern. „PDF ✓“ heißt: aktuell.
- **Satzdienst:** Pandoc und LaTeX laufen im eigenen Container `lakritzel-satz`, ohne Netz, ohne `.env` und ohne Zugriff auf die Notizen. Er bekommt nur die Notiz und die Dateien, die sie einbindet: Bilder (PNG, JPG, PDF), `.tex`, `.sty`, `.cls`, `.bib`, `.csv`, `.lua` und Schriften, jeweils aus dem Repo.
- **Daten:** Volume `lakritzel_daten`, darin `notizen/` (Git-Arbeitskopie) und `export/` (jederzeit neu erzeugbar).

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

## Präsentieren

„Präsentieren“ zeigt die Notiz als Folien. Eine Zeile `---` mit Leerzeile davor beginnt eine neue Folie. Ohne solche Zeilen wird an `#` und `##` geteilt, jede Notiz lässt sich also zeigen. Zu lange Folien verkleinern sich, bis alles passt. Änderungen im Editor erscheinen nach einigen Sekunden.

| Taste | Wirkung |
|---|---|
| → ↓ Leertaste, Bild ab, Klick | weiter |
| ← ↑ Bild auf, Klick links | zurück |
| Zahl und Eingabe | zu dieser Folie |
| F, O, S | Vollbild, Übersicht, Sprecheransicht |
| B oder . | Bild schwarz |

Die Sprecheransicht zeigt Notizen, nächste Folie und Uhr. Beide Fenster müssen im selben Browser offen sein. „Als PDF“ druckt die Folien über den Browser, am besten mit Chrome oder Edge.

Folien aus HedgeDoc laufen weiter:

- `Note:` am Zeilenanfang: Rest der Folie steht nur in der Sprecheransicht.
- `<!-- .element: class="fragment" -->`: Element erscheint erst beim Weiterblättern. Für alle Listen geht es kürzer mit `schrittweise: true` im Kopfbereich.
- `<!-- .slide: data-background="#7a2f14" -->`: Hintergrund, auch ein Bild.
- `----`: gilt als normale nächste Folie, es gibt kein Blättern nach unten.
- `theme` und `transition` aus `slideOptions` haben keine Wirkung.

## Grenzen dieser Version

- Mermaid-Diagramme erscheinen in der Vorschau, im PDF steht ihr Quelltext.
- SVG-, WebP- und Netz-Bilder kommen nicht ins PDF. PNG, JPG und PDF funktionieren.
- Bilder lassen sich noch nicht hochladen, nur aus dem Repo einbinden.
- Keine Offline-Bearbeitung, kein PMD-Export.
- Ein Konto.

## Entwickeln

```bash
npm ci
cp .env.example .env    # ausfüllen
npm run satz &           # LaTeX-Export, läuft hier ohne Abschottung
npm run dev
npm run check && npm test && npm run build
```

Die Export-Tests brauchen Pandoc, LuaLaTeX, latexmk und `pdftotext`.
