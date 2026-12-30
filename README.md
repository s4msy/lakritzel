# Lakritzel

Ein Markdown-Editor für Leute, die kein Markdown können müssen, zum Selbsthosten. Du schreibst wie in einem Textprogramm, im Hintergrund entstehen normale `.md`-Dateien in deinem eigenen Git-Repo. Auf Klick wird daraus ein PDF mit LaTeX, ein Brief nach DIN 5008 oder eine Präsentation. Der Name kommt von **La**TeX und **Kritzel**n.

![Eine Notiz in der Ansicht „Kritzeln“](docs/bilder/kritzeln.png)

- **Codefrei schreiben** auf einem A4-Blatt, oder direkt in Markdown, oder beides nebeneinander. Mit Tabellen, Formeln und Mermaid-Diagrammen.
- **PDF mit LaTeX**, mit Vorlagen für Bericht und DIN-Brief samt Adressbuch und zehn Schriften. Eigene Pandoc-Vorlagen lassen sich nachladen.
- **Präsentieren** mit Sprecheransicht. Folien aus HedgeDoc laufen weiter.
- **Teilen mit Gästen** über einen Link, ohne Konto. Du entscheidest, welche Vorschläge in die Notiz kommen.
- **Offline**: Im Browser wie in der App schreibst du ohne Netz weiter, abgeglichen wird später.
- **Nichts geht verloren**: frühere Fassungen und Papierkorb kommen aus der Git-Historie.
- **Keine Datenbank**, ein Konto, Anmeldung mit Passwort, Passkey oder Code aus einer Authenticator-App.

Lakritzel ist für eine Person mit Gästen gedacht, nicht für Teams mit vielen Konten. Oberfläche und Anleitung sind deutsch.

| Brief nach DIN 5008 | Am Handy |
|---|---|
| ![DIN-Brief](docs/bilder/brief.png) | ![Lakritzel am Handy](docs/bilder/handy.png) |

Wie alles bedient wird, steht im [Handbuch](docs/handbuch.md).

## Server oder App?

| | Server | Android-App |
|---|---|---|
| Läuft auf | eigenem Server mit Docker, bedient im Browser | Handy ab Android 14, ohne Server |
| Braucht | ein Git-Repo (empfohlen) | ein Git-Repo |
| PDF, Folien-PDF, Gäste, Adressbuch | ja | nur mit einem verbundenen Lakritzel-Server |

Beide arbeiten mit demselben Repo, du kannst also eines davon oder beides benutzen.

## Server einrichten

Du brauchst einen Rechner mit [Docker](https://docs.docker.com/engine/install/) samt Compose (x86-64, rund 3 GB Platz), für den Betrieb im Netz außerdem einen Reverse Proxy mit HTTPS.

**1. Repo für die Notizen anlegen.** Ein leeres, privates Repo bei Forgejo, GitHub oder einem anderen Git-Server, dazu ein Token, das hineinschreiben darf:

- **Forgejo:** Einstellungen → Anwendungen, Lese- und Schreibrecht für „repository“.
- **GitHub:** ein [Fine-grained token](https://github.com/settings/personal-access-tokens/new) nur für dieses Repo, mit „Contents: Read and write“.

**2. Skript starten.** Es fragt Adresse, Passwort und Repo ab, schreibt die `.env` und startet Lakritzel:

```bash
mkdir lakritzel && cd lakritzel
curl -fsSLO https://raw.githubusercontent.com/s4msy/lakritzel/main/einrichten.sh
bash einrichten.sh
```

**3. Reverse Proxy** auf `127.0.0.1:3010` zeigen lassen. Mit Caddy genügt:

```
notizen.example.com {
	reverse_proxy 127.0.0.1:3010
}
```

Der Proxy muss den Kopf `X-Forwarded-For` setzen, Caddy tut das von selbst. Daran erkennt Lakritzel, wer sich falsch anmeldet. Stehen mehrere Proxys hintereinander, gehört ihre Zahl als `XFF_DEPTH` in die `.env`. Verlangt der Proxy selbst eine Anmeldung (Pangolin, Authelia), braucht die Android-App eine Ausnahme für `/api/*`. Lakritzel prüft dort jede Anfrage selbst.

### Ohne Skript

Lade [docker-compose.yml](docker-compose.yml) und [.env.example](.env.example) in einen Ordner, benenne die zweite in `.env` um, fülle sie aus und starte mit `docker compose up -d`.

- **`ORIGIN`** ist genau die öffentliche Adresse, sonst schlägt die Anmeldung fehl.
- **`SESSION_SECRET`** liefert `openssl rand -hex 32`.
- **`ADMIN_PASSWORD_HASH`** liefert der folgende Befehl. Er gehört in **einfache Anführungszeichen**, sonst deutet Compose die `$`-Zeichen.

```bash
read -rsp 'Passwort: ' P; echo; printf %s "$P" | docker run --rm -i --entrypoint node ghcr.io/s4msy/lakritzel --input-type=module \
  -e 'import b from "bcryptjs"; import { readFileSync } from "node:fs"; console.log(b.hashSync(readFileSync(0, "utf8"), 12))'
```

### Aktualisieren

```bash
docker compose pull && docker compose up -d
```

Was neu ist, steht im [Änderungsprotokoll](CHANGELOG.md). Mit `LAKRITZEL_VERSION=0.21.0` in der `.env` bleibst du auf einer bestimmten Fassung.

### Sichern

Die Notizen liegen in deinem Git-Repo. Adressbuch, Freigabelinks, Passkeys und installierte Vorlagen gibt es nur im Volume `lakritzel_daten`, es gehört also in deine Sicherung, ebenso die `.env`:

```bash
docker run --rm -v lakritzel_daten:/data:ro -v "$PWD":/ziel alpine tar czf /ziel/lakritzel-daten.tgz -C /data .
```

## Android-App

Lade die APK vom [neuesten Release](https://github.com/s4msy/lakritzel/releases/latest) aufs Handy, öffne sie und erlaube die Installation aus dieser Quelle. Beim ersten Start fragt sie nach Repo und Token wie oben.

Updates meldet auf Wunsch [Obtainium](https://github.com/ImranR98/Obtainium): dort `https://github.com/s4msy/lakritzel` hinzufügen. Aufbau und Eigenheiten der App stehen in [app/README.md](app/README.md).

## Selbst bauen und entwickeln

```bash
git clone https://github.com/s4msy/lakritzel.git && cd lakritzel
cp .env.example .env            # ausfüllen
docker compose up -d --build    # Images selbst bauen, der erste Bau dauert einige Minuten
```

Ohne Docker, mit Node 26:

```bash
npm ci
npm run satz &                  # LaTeX-Export, läuft hier ohne Abschottung
npm run dev
npm run check && npm test && npm run build
```

Die Export-Tests brauchen Pandoc, LuaLaTeX, latexmk, `pdftotext` und Chromium oder Chrome (sonst Pfad in `CHROMIUM`). Gebaut ist Lakritzel mit SvelteKit 3, Svelte 5, Pandoc und LuaLaTeX. Wie eine neue Fassung entsteht, steht in [VEROEFFENTLICHEN.md](VEROEFFENTLICHEN.md).

Entwickelt wird auf einem eigenen Forgejo, GitHub ist ein Spiegel davon. Fehler und Wünsche sind hier als Issue willkommen. Pull Requests kann ich nicht direkt über GitHub annehmen, den Vorschlag darin aber von Hand übernehmen.

## Lizenz

[AGPL-3.0-or-later](LICENSE), Copyright 2026 s4msy. Du darfst Lakritzel benutzen, ändern und weitergeben. Wer eine geänderte Fassung weitergibt oder anderen übers Netz anbietet, muss auch deren Quelltext anbieten.

Mitgeliefertes behält seine eigene Lizenz: die Schriften die SIL Open Font License (`schriften/`, `src/lib/schriften/`), die Vorlage „Bericht“ auf Basis von [Eisvogel](https://github.com/Wandmalfarbe/pandoc-latex-template) die BSD-Lizenz (`vorlagen/bericht/LICENSE`). Die Lizenzen der eingebauten Pakete liegen im fertigen Programm als `lizenzen.md` und in der App zusätzlich als `lizenzen-java.txt`.
