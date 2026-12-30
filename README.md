# Lakritzel

Markdown-Editor im Browser. Jede Notiz ist eine normale `.md`-Datei in einem Git-Repo, dazu gibt es auf Klick ein LaTeX-PDF. Ohne Datenbank.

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
4. Reverse Proxy auf `127.0.0.1:3010` zeigen lassen (Port über `PORT_HOST`). Er muss den Kopf `X-Forwarded-For` setzen, Caddy tut das von selbst. Daran erkennt Lakritzel, wer sich falsch anmeldet. Stehen mehrere Proxys hintereinander, gehört ihre Zahl als `XFF_DEPTH` in die `.env`.

Update: `git pull && docker compose build --pull && docker compose up -d`. Mit `--pull` kommen auch neue Basis-Images samt Sicherheitsupdates.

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

- **Speichern:** Jeder Tastendruck landet sofort auf dem Gerät, 1,2 Sekunden nach dem Tippen auch auf dem Server. Etwa 20 Sekunden später, mit Strg+S sofort, folgen Commit und Push. Andere Geräte werden alle `SYNC_MINUTES` abgeholt und beim Zurückkehren in den Tab.
- **Konflikte:** Zusammengeführt wird, was zusammenpasst, beim Speichern wie beim Abgleich mit Git. Sonst bleibt die Serverfassung unter dem Namen, die eigene liegt als `Name.konflikt-DATUM.md` daneben. Überschrieben wird nichts.
- **PDF und TeX:** entstehen erst beim Klick, das dauert meist wenige Sekunden. „PDF ✓“ heißt: Das letzte PDF ist noch aktuell und öffnet sich sofort.
- **Anmeldung:** Nach fünf falschen Passwörtern muss dieser Absender 30 Sekunden warten, danach jedes Mal doppelt so lange, höchstens 15 Minuten. Andere Absender betrifft das nicht. Fehlversuche stehen mit Adresse im Protokoll (`docker compose logs lakritzel`).
- **Nachfragen beim Server:** alle 8 Sekunden, solange sich etwas tut, sonst jede Minute. Beim Zurückkehren in den Tab sofort.
- **Diagramme:** Mermaid kommt als Vektorgrafik ins PDF, gezeichnet mit derselben Mermaid-Version wie im Editor. Enthält ein Diagramm einen Fehler, steht sein Quelltext im PDF und eine Meldung sagt, warum. „TeX“ liefert bei Notizen mit Diagrammen oder eigener Schriftwahl ein ZIP.
- **Satzdienst:** Pandoc, LaTeX und ein Chromium für Diagramme laufen im eigenen Container `lakritzel-satz`, ohne Netz, ohne `.env` und ohne Zugriff auf die Notizen. Er bekommt nur die Notiz und die Dateien, die sie einbindet: Bilder (PNG, JPG, PDF), `.tex`, `.sty`, `.cls`, `.bib`, `.csv`, `.lua` und Schriften, jeweils aus dem Repo.
- **Daten:** Volume `lakritzel_daten`, darin `notizen/` (Git-Arbeitskopie), `freigaben/` (Links und Vorschläge von Gästen), `anmeldung/` (Passkeys und zweiter Faktor, nicht weitergeben), `adressbuch/` (Empfänger und dein Absender) und `export/` (jederzeit neu erzeugbar).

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

## Schreiben

| Ansicht | Wofür |
|---|---|
| Kritzeln | Codefrei schreiben wie in einem Textprogramm. Im Hintergrund entsteht Markdown. |
| Beides | Markdown links, Kritzeln rechts. Beide Seiten sind bearbeitbar und folgen einander. |
| Markdown | Nur der Quelltext |

Teilen, Umbenennen (Stift) und Löschen (Mülleimer) stehen in der Notizliste neben jeder Notiz, mit der Maus erscheinen sie beim Überfahren. Zu lange Namen laufen dabei durch, am Handy schiebst du sie mit dem Finger zur Seite. Ordner lassen sich dort mit einem Klick auf ihren Namen auf- und zuklappen, so bleibt es bis zum nächsten Klick, auch nach dem Schließen und Abmelden. Jedes Gerät merkt sich seinen eigenen Stand. Beim Öffnen einer Notiz klappt ihr Ordner auf, solange sie offen ist, beim Suchen erscheinen alle Treffer. Am Handy stecken Präsentieren, Vorlage, PDF und TeX im Menü ⋮ oben rechts.

Das Suchfeld über der Liste findet Notizen am Namen und am Inhalt. Mehrere Wörter müssen alle vorkommen, egal wo, in Anführungszeichen zählt die genaue Wortfolge: `"neue Heizung"`. Groß- und Kleinschreibung ist egal, Markdown-Zeichen stören nicht. Unter „Im Text“ führt jede Stelle direkt dorthin, die Treffer sind in der Notiz markiert, bis du weiterschreibst oder das Suchfeld leerst. Gesucht wird auf dem Gerät, also auch ohne Netz und in Text, der noch nicht auf dem Server ist.

„Offene Aufgaben“ über der Liste sammelt alle leeren Kästchen (`- [ ] Müller anrufen`) aus allen Notizen auf einer Seite, sobald es welche gibt. Ein Haken dort ist auch in der Notiz gesetzt, ein Klick auf den Text führt zur Stelle in der Notiz. Abgehaktes bleibt durchgestrichen stehen, bis du die Seite verlässt, ein zweiter Klick nimmt den Haken zurück. Auch das geht ohne Netz. Hakst du auf zwei Geräten in derselben Liste ab, werden beide Haken übernommen.

Gehören die Kästchen einer Notiz nicht dorthin, etwa bei einer Packliste, klickst du in der Übersicht neben ihrem Namen auf „Ausblenden“. Zurück geht es ganz unten auf derselben Seite unter „ausgeblendet“. Dahinter steht eine Zeile im Kopfbereich der Notiz, die du auch selbst schreiben kannst:

```yaml
---
aufgaben: nein
---
```

In „Beides“ rollen beide Seiten gemeinsam, egal auf welcher du scrollst. Die Werkzeugleiste wirkt dort, wo zuletzt geschrieben wurde. In Tabellen, Links, Formeln und Codeblöcken erscheinen unten passende Werkzeuge. Links ins Netz öffnen sich mit Strg+Klick, Links zu anderen Notizen mit einem einfachen Klick. Wer Markdown kennt, tippt es im Kritzeln einfach: `# `, `- `, `[ ] `, `**fett**` und `$x^2$` werden sofort umgesetzt.

Absätze und Überschriften lassen sich linksbündig, zentriert oder rechtsbündig setzen, auch in Folien und PDF. In Tabellen gelten die drei Knöpfe für die ganze Spalte. Markdown selbst kennt keine Ausrichtung, deshalb steht in der Datei die Schreibweise von Pandoc, mit Leerzeile davor:

```
::: center
Dein Text
:::
```

`right` setzt rechts, links ist der Normalfall und braucht nichts. Andere Programme zeigen die `:::`-Zeilen meist als Text. Listen bleiben links, und wo der Dokumenttitel steht, bestimmt die PDF-Vorlage.

Bilder kommen über den Bild-Knopf, per Ziehen oder mit Strg+V in die Notiz. Sie landen im Ordner `images` des Notiz-Repos, der mit dem ersten Bild entsteht. Damit sie auch ins PDF kommen, wird alles zu PNG oder JPG, animierte GIFs werden also zum Standbild. Fotos werden auf 2560 Pixel verkleinert und verlieren Aufnahmedaten wie den Standort. Ein Klick auf ein Bild zeigt unten Knöpfe für Breite, Beschreibung und Austausch. Die Breite steht als `{width=50%}` hinter dem Bild und gilt auch in Folien und PDF. Mit einer Notiz verschwinden auch ihre Bilder aus `images`, sofern keine andere Notiz sie verwendet. Aus dem Papierkorb kommen sie mit zurück. Löschst du nur das Bild aus dem Text, bleibt die Datei im Repo liegen.

Kritzeln zeigt die Notiz auf einem A4-Blatt. Rechts in der Werkzeugleiste stellst du die Größe ein: Seitenansicht (ganze Seite), Volle Breite, 50 bis 200 % oder „Ohne Blatt“ für fließenden Text. 100 % entspricht der gedruckten Größe. Am Handy beginnt es ohne Blatt, weil die Schrift sonst zu klein wäre. Jedes Gerät merkt sich seine Wahl, für „Kritzeln“ und „Beides“ getrennt. Beim DIN-Brief stehen Absender, Anschrift, Datum, Anrede und Gruß an ihrem Platz auf dem Blatt, ein Klick darauf öffnet das Formular.

Ränder, Schriftgröße und Zeilenabstand sind den mitgelieferten Vorlagen nachgemessen (`src/lib/papier.ts`). Die gestrichelte Linie „Seitenende“ bleibt trotzdem eine Schätzung, denn umbrochen wird erst beim Setzen: LaTeX trennt Silben und schiebt Bilder und Tabellen. Titelseite und Inhaltsverzeichnis zeigt das Blatt nicht, eigene Angaben wie `geometry` oder `fontsize` und installierte Vorlagen erscheinen mit den Maßen von „Standard“. Verbindlich ist das PDF.

Titel, Autor und Datum trägst du über „Titel und Autor“ in der Werkzeugleiste ein. Sie stehen im Kopfbereich, die PDF-Vorlagen benutzen dieselben Angaben.

Die Datei bleibt, wie sie ist: Nur bearbeitete Blöcke (Absatz, Liste, Tabelle) werden neu geschrieben, alles andere behält seinen Wortlaut. Was Kritzeln nicht darstellen kann, etwa LaTeX-Umgebungen, bleibt als Quelltext-Block erhalten.

## Notizen verknüpfen

Tippe `[[` und wähle eine Notiz aus, mit den Pfeiltasten und Eingabe, mit der Maus oder mit dem Finger. Weitere Buchstaben grenzen die Liste ein, Escape schließt sie. Dasselbe geht über den Link-Knopf. Unter der verlinkten Notiz steht dann „Erwähnt in: …“.

- **In der Datei** steht ein gewöhnlicher Markdown-Link, etwa `[Angebot Müller](<Büro/Angebot Müller.md>)`. Er funktioniert auch in Forgejo und anderen Programmen.
- **Link bearbeiten:** Ein Klick öffnet die Notiz. Zum Ändern setzt du die Schreibmarke direkt hinter den Link, dann erscheinen unten „Ändern“ und „Link entfernen“.
- **Umbenennen und verschieben** in Lakritzel passt die Links in allen Notizen an. Stand als Text der alte Name da, wird auch er ersetzt. Wird eine Datei direkt in Git umbenannt, bleiben die Links, wie sie sind. In früheren Fassungen stehen noch die alten Namen.
- **Löschen** nennt vorher die Notizen, in denen noch Links hierher stehen.
- **Im PDF** bleibt nur der Text des Links, weil das Ziel dort nicht erreichbar ist. Gäste können Links zu anderen Notizen nicht öffnen.

## Textvorlagen und Adressbuch

„Neu“ fragt nach einer Vorlage für den Inhalt. **Brief** beginnt als DIN-Brief mit deinem Absender, dem heutigen Datum und dem Empfänger, der Name der Notiz wird zum Betreff. **Protokoll** bringt Datum, Uhrzeit und Gliederung mit.

**Eigene Vorlagen** sind gewöhnliche Notizen im Ordner `Textvorlagen`. Ihre Kästchen zählen nicht zu den offenen Aufgaben. Um eine mitgelieferte anzupassen, leg mit „Neu“ und der Vorlage „Protokoll“ die Notiz `Textvorlagen/Protokoll` an und ändere sie: Sie ersetzt dann die mitgelieferte. Diese Platzhalter füllt Lakritzel beim Anlegen aus, auch unter „Titel und Autor“:

| Platzhalter | Wird zu |
|---|---|
| `{{titel}}` | Name der neuen Notiz |
| `{{datum}}`, `{{uhrzeit}}` | 26. Dezember 2026, 14:30 |
| `{{name}}`, `{{ort}}` | Angaben aus deinem Absender |

**Adressbuch:** Den Empfänger wählst du beim neuen Brief oder später unter „Vorlage“ aus. Gibst du dort eine neue Anschrift ein, fragt Lakritzel, ob sie ins Adressbuch soll, ebenso bei deinem Absender. Der Knopf „Adressbuch“ daneben öffnet alle Einträge zum Ändern und Löschen.

- Das Adressbuch liegt im Volume unter `adressbuch/`, nicht im Notiz-Repo. Gelöschte Adressen sind dort also wirklich weg. In fertigen Briefen bleiben sie stehen.
- Gäste sehen das Adressbuch nie, in einem geteilten Brief aber dessen Absender und Empfänger.
- Ohne Netz lässt sich daraus auswählen, ändern erst wieder mit Netz. „Abmelden“ entfernt es vom Gerät.

## Frühere Fassungen und Papierkorb

Beides liest Lakritzel aus der Git-Historie. Es reicht also so weit zurück wie das Repo, auch vor Lakritzel, und schließt Änderungen und Löschungen anderer Geräte ein.

- **Fassungen** (oben neben TeX, am Handy im Menü ⋮) zeigt alle früheren Stände der geöffneten Notiz, auch unter früheren Namen. „Unterschiede zu heute“ markiert, was mit der alten Fassung zurückkäme und was wegfiele. Was in einem Zug entstand, also mit weniger als 10 Minuten Pause, steht als eine Zeile da, der Rest unter „Zwischenstände“.
- **Fassung zurückholen** setzt den alten Text samt Bildern in die Notiz ein. Der bisherige Text bleibt als Fassung erhalten, Strg+Z nimmt den Schritt zurück.
- **Papierkorb** (Mülleimer unten in der Notizliste) zeigt gelöschte Notizen und stellt sie samt Bildern am alten Platz wieder her. Freigabelinks kommen nicht mit zurück.
- **Gleicher Name:** Gibt es unter dem Namen einer gelöschten Notiz schon eine neue, steht die alte nicht im Papierkorb, sondern unter „Fassungen“ der neuen. Liegt unter dem Namen eines Bildes inzwischen ein anderes, kommt das alte mit einer Nummer zurück.
- **Endgültig löschen** gibt es nicht. Auch gelöschte Texte bleiben in Git, bis jemand die Historie des Repos umschreibt.

## Vom Handy teilen

Unter Android steht die installierte App im Teilen-Menü, so wie andere Apps auch. Links, Texte und Fotos landen in einer neuen Notiz oder am Ende einer bestehenden. Lakritzel merkt sich die bestehende Notiz, die du zuletzt gewählt hast, ein Merkzettel ist also gleich wieder eingestellt.

- **Voraussetzung:** Android mit Chrome (auf Samsung-Geräten auch Samsung Internet), Lakritzel über HTTPS installiert („App installieren“) und einmal geöffnet. Vanadium (GrapheneOS), Firefox und andere legen meist nur eine Verknüpfung an, die im Teilen-Menü nicht erscheint. iPhones können es gar nicht.
- **Neu installieren:** Was im Teilen-Menü steht, legt Android beim Installieren fest. War Lakritzel schon vor 0.18.2 installiert, entferne die App vom Handy und installiere sie neu. Achte vorher darauf, dass alles übertragen ist. Ohne Neuinstallation kann es Tage dauern.
- **Lakritzel fehlt im Teilen-Menü?** Öffne in Chrome `about://webapks`. Steht Lakritzel dort nicht, ist es nur eine Verknüpfung auf dem Startbildschirm. Die kann nichts empfangen: entfernen und im Browsermenü „Installieren“ wählen, nicht „Verknüpfung erstellen“.
- **„Kann nicht hinzugefügt werden“:** Öffne `/manifest.webmanifest` unter deiner Adresse in einem privaten Tab. Dort muss Text mit `"name": "Lakritzel"` stehen. Kommt die Anmeldeseite oder ein Fehler, fehlt die Datei im Build oder ein Proxy hält sie zurück.
- **Links** stehen mit dem Titel der Seite in der Notiz, eine markierte Textstelle als Zitat darunter.
- **Fotos** werden auf 2560 Pixel verkleinert und verlieren ihren Aufnahmeort. HEIC kann der Browser nicht lesen.
- **Ohne Netz** geht alles genauso. Notiz und Fotos liegen auf dem Gerät und gehen hinaus, sobald wieder Netz da ist.
- **Abgemeldet:** Das Geteilte wartet auf dem Gerät und erscheint nach der Anmeldung.

## Ohne Netz

Nach der ersten Anmeldung liegen alle Notizen auch auf dem Gerät. Lakritzel startet dann ohne Netz, Lesen, Schreiben, Anlegen, Abhaken und Präsentieren funktionieren weiter. Neben dem Titel steht „Offline gesichert“. Sobald der Server wieder erreichbar ist, gehen die Änderungen von selbst hinaus. Chrome und Edge holen das auch nach, wenn Lakritzel geschlossen ist, andere Browser beim nächsten Öffnen.

Beim Öffnen steht die Notizliste vom letzten Mal sofort da, der Abgleich läuft danach im Hintergrund.

Antwortet der Speicher des Browsers nicht, versucht Lakritzel es auf einem zweiten Weg und lädt sich notfalls einmal selbst neu. Hilft beides nicht, arbeitet es direkt mit dem Server weiter und sagt das in einem Hinweis. Sobald der Speicher wieder antwortet, bringt Lakritzel ihn auf den neuesten Stand.

Eine Konfliktkopie entsteht nur, wenn sonst Text verloren ginge: nicht für einen Stand, den der Server schon hatte, und nicht, wenn die andere Fassung alles enthält. Jeder Ausfall steht als „Meldung aus dem Browser“ im Protokoll (`docker compose logs lakritzel`).

- **Voraussetzung:** HTTPS, sonst erlauben Browser keinen Start ohne Netz. Am Handy am besten über das Browsermenü installieren („App installieren“).
- **Nur mit Netz:** PDF, TeX, Vorlagen, frühere Fassungen, Papierkorb, Bilder in den Editor einfügen, umbenennen, löschen, abmelden.
- **Bilder** sind ohne Netz zu sehen, wenn sie auf diesem Gerät schon einmal angezeigt wurden.
- **Anderswo gelöscht oder umbenannt:** Hast du dieselbe Notiz unterwegs bearbeitet, taucht sie unter dem alten Namen wieder auf. So geht dein Text nicht verloren.
- **Auf dem Gerät** liegen die Notizen unverschlüsselt im Speicher des Browsers und lassen sich ohne Netz auch ohne Anmeldung lesen. „Abmelden“ entfernt sie. Wer im Browser die Websitedaten löscht, verliert, was noch nicht übertragen war.

## Anmeldung absichern

Das Schild-Symbol unten in der Notizliste öffnet die Sicherheitsseite. Liegt die letzte Anmeldung länger als 15 Minuten zurück, musst du dich dort erst bestätigen.

- **Passkey:** Anmelden mit Finger, Gesicht oder PIN, ohne Passwort und ohne Code. Braucht HTTPS. Ein Passkey gehört zur Adresse in `ORIGIN`: Ändert sich der Hostname, lege neue an.
- **Code zum Passwort (TOTP):** Nach dem Passwort fragt Lakritzel nach einem Code aus einer Authenticator-App. Solange das aus ist, genügt das Passwort allein, auch wenn es Passkeys gibt. Falsche Codes bremsen wie falsche Passwörter. Zusätzlich gibt es nach fünf falschen Codes eine Pause von 1 bis 15 Minuten für alle, gegen die Notfallcodes und Passkeys helfen.
- **Notfallcodes:** Beim Einschalten erscheinen zehn Codes. Jeder ersetzt einmal den Code aus der App. Bewahre sie außerhalb des Handys auf.
- **Android-App:** „App verbinden“ zeigt einmalig einen Verbindungscode für die App. Damit darf sie nur PDF, Vorlagen, Freigabelinks und Adressbuch benutzen und Notizen lesen, nicht ändern. Ein neues Passwort und „Alle anderen Geräte abmelden“ sperren sie wieder aus.
- **Gerät verloren:** Seinen Passkey entfernen und „Alle anderen Geräte abmelden“. Notizen, die dort für unterwegs gespeichert sind, löscht das nicht.

### Ausgesperrt

Sind Passkeys, App und Notfallcodes weg, setzt du auf dem Server alles auf „nur Passwort“ zurück:

```bash
docker compose exec lakritzel rm /data/anmeldung/zugang.json
docker compose restart lakritzel
```

Danach sind alle Passkeys und der zweite Faktor gelöscht und alle Geräte abgemeldet. Richte beides gleich neu ein. Hast du das Passwort vergessen, setzt du in der `.env` einen neuen Hash und startest mit `docker compose up -d` neu.

## Teilen mit Gästen

Das Teilen-Symbol neben einer Notiz erstellt einen Link, den Gäste ohne Konto öffnen. Er zeigt nur diese eine Notiz mit ihren Bildern, gilt 30 Tage (einstellbar) und lässt sich jederzeit beenden. Der geheime Teil steht hinter `#`, deshalb taucht er in keinem Server-Protokoll auf. Links aus der Zeit vor 0.11.1 gelten weiter. Für Bilder setzt Lakritzel beim Gast ein Cookie.

| Link | Gäste können |
|---|---|
| Mitschreiben | Lesen, schreiben und Änderungen vorschlagen |
| Lesen | Den aktuellen Stand sehen |
| Präsentation ansehen | Nur die Folien sehen, ohne Sprechernotizen (bei `type: slide`) |

- **Sync:** Was Gäste schreiben, bleibt in ihrem Browser, bis sie auf Sync drücken. Das schickt ihre Änderungen und holt den aktuellen Stand. Vorschläge sammeln sich, bis du entscheidest.
- **Änderungen:** Der Knopf ± neben Sync hebt hervor, was der Gast geändert hat und was von dir neu ist.
- **Verlauf:** Links unter der Notiz stehen die letzten 10 Syncs, mit denen der Gast etwas geändert hat, samt Stand (wartet, angenommen, abgelehnt). Ein Klick zeigt die Änderung. Andere Gäste sieht er dort nicht.
- **Annehmen:** Ein Hinweis über der Notiz und eine Zahl am Teilen-Symbol zeigen wartende Vorschläge. Erst beim Annehmen entsteht ein Commit, mit „Anna (Gast)“ als Autor, hochgeladen über deinen Zugang. Den Namen gibt der Gast selbst ein, er ist nicht geprüft.
- **Ablehnen:** Deine Notiz bleibt, wie sie ist. Beim Gast verschwinden die Änderungen mit dem nächsten Sync, vorher kann er seine Fassung herunterladen.
- **Dieselbe Stelle geändert:** Der Vorschlag zeigt dort die Fassung des Gastes und deine als entfernt. Du entscheidest.
- **Grenzen:** Gäste können keine Bilder einfügen. Umbenennen in Lakritzel nimmt den Link mit, Löschen beendet ihn. Wird die Datei direkt in Git umbenannt, endet der Link.

Links und Vorschläge liegen im Volume unter `freigaben/`, nicht im Notiz-Repo.

## Vorlagen für das PDF

„Vorlage“ zeigt, wie das PDF aussehen kann, und fragt Angaben wie Empfänger oder Betreff in einem Formular ab. Dabei sind **Standard**, **Bericht** (mit Titelseite, auf Basis von [Eisvogel](https://github.com/Wandmalfarbe/pandoc-latex-template)) und **DIN-Brief**. Die Auswahl steht im Kopfbereich der Notiz, etwa `vorlage: din-brief`.

Briefe über mehrere Seiten tragen auf jeder Seite unten rechts „Seite 1 von 2“, auch auf der ersten. Ein einseitiger Brief bekommt keine Seitenzahl. Anschriftfeld, Leerzeilen und Ränder folgen der DIN 5008 (Form B): sechs Zeilen Anschrift ab 62,7 mm, zwei Leerzeilen vor und nach dem Betreff, eine zwischen Absätzen, drei für die Unterschrift. Eine längere Anschrift beginnt weiter oben, bis zu acht Zeilen passen ins Fenster.

Weitere Vorlagen kommen als ZIP oder von einer öffentlichen Git-Adresse. Hinter `#` lässt sich ein Tag oder Branch angeben. Sie liegen im Volume unter `vorlagen/`. Aktualisiert wird nur auf Knopfdruck.

Es genügt eine gewöhnliche Pandoc-Vorlage mit genau einer `.latex`-Datei. Mit einer `vorlage.json` daneben bekommt sie ein Formular:

```json
{
	"name": "Übungsblatt",
	"beschreibung": "Kopf mit Kurs und Abgabedatum",
	"felder": [
		{ "name": "kurs", "titel": "Kurs" },
		{ "name": "gruppe", "titel": "Mitglieder", "art": "zeilen" },
		{ "name": "loesung", "titel": "Lösungen zeigen", "art": "ja" },
		{ "name": "niveau", "titel": "Niveau", "art": "auswahl", "auswahl": ["leicht", "schwer"] }
	],
	"vorgaben": { "fontsize": "12pt" }
}
```

Die Felder kommen in der Vorlage als `$kurs$` an. `vorlage.latex` ist die Pandoc-Vorlage. Fehlt sie, gilt Pandocs eigene mit den `vorgaben`. Klassen, Schriften und Logos dürfen daneben liegen, `vorschau.png` ist das Bild in der Auswahl. Pakete müssen in TeX Live enthalten sein, das der Satzdienst mitbringt.

## Schriften

Unter „Vorlage“ steht auch die Auswahl der Schrift. Sie gilt für die ganze Notiz, im PDF und auf dem Blatt. Ohne eigene Wahl bleibt es bei der Schrift der Vorlage: die LaTeX-Schrift bei Standard und DIN-Brief, Atkinson Hyperlegible beim Bericht.

| Schrift | Im Kopfbereich | Vergleichbar mit |
|---|---|---|
| LaTeX-Schrift (Latin Modern) | `schrift: latin-modern` | |
| Atkinson Hyperlegible | `schrift: atkinson` | |
| Liberation Sans | `schrift: liberation-sans` | Arial |
| Liberation Serif | `schrift: liberation-serif` | Times New Roman |
| Carlito | `schrift: carlito` | Calibri |
| Caladea | `schrift: caladea` | Cambria |
| Inter, Figtree | `schrift: inter`, `schrift: figtree` | |
| Source Serif, Fraunces | `schrift: source-serif`, `schrift: fraunces` | |

- **Für neue Notizen:** „Auch für neue Notizen verwenden“ merkt sich die Schrift. „Neu“ trägt sie dann ein, außer die Textvorlage nennt selbst eine. Den Haken wieder entfernen setzt das zurück.
- **Unverändert** bleiben Formeln, Code, Diagramme, Folien und die Ansicht „Ohne Blatt“.
- **Fehlende Zeichen** wie → oder ✓ kommen im PDF aus der LaTeX-Schrift oder DejaVu Sans.
- **Installierte Vorlagen** übernehmen die Schrift, wenn sie Pandocs `$mainfont$` kennen. Sonst sagt eine Meldung Bescheid.
- **Ohne Netz** zeigt das Blatt jede Schrift, die auf diesem Gerät schon einmal zu sehen war.
- Wer `mainfont` selbst in den Kopfbereich schreibt, übergeht die Auswahl.

Alle Schriften sind frei. Die Dateien für das PDF liegen samt Lizenz in `schriften/`, dieselben für den Browser in `src/lib/schriften/`.

## Präsentieren

„Präsentation“ in der Werkzeugleiste macht eine Notiz zur Präsentation, ein zweiter Klick nimmt das zurück. Dahinter steht `type: slide` im Kopfbereich, Folien aus HedgeDoc haben den Eintrag schon. Nur bei solchen Notizen erscheinen „Präsentieren“ und „Folien-PDF“.

„Präsentieren“ zeigt die Notiz als Folien. Eine Zeile `---` mit Leerzeile davor beginnt eine neue Folie. Ohne solche Zeilen wird an `#` und `##` geteilt, jede Notiz eignet sich also dafür. Zu lange Folien verkleinern sich, bis alles passt. Änderungen im Editor erscheinen nach einigen Sekunden, nach längerer Ruhe spätestens nach einer halben Minute.

| Taste | Wirkung |
|---|---|
| → ↓ Leertaste, Bild ab, Klick | weiter |
| ← ↑ Bild auf, Klick links | zurück |
| Zahl und Eingabe | zu dieser Folie |
| F, O, S | Vollbild, Übersicht, Sprecheransicht |
| B oder . | Bild schwarz |

Die Sprecheransicht zeigt Notizen, nächste Folie und Uhr. Beide Fenster müssen im selben Browser offen sein. „Folien-PDF“ neben „Präsentieren“ druckt die Folien über den Browser, am besten mit Chrome oder Edge.

Folien aus HedgeDoc laufen weiter:

- `Note:` am Zeilenanfang: Rest der Folie steht nur in der Sprecheransicht.
- `<!-- .element: class="fragment" -->`: Element erscheint erst beim Weiterblättern. Für alle Listen geht es kürzer mit `schrittweise: true` im Kopfbereich.
- `<!-- .slide: data-background="#7a2f14" -->`: Hintergrund, auch ein Bild.
- `----`: gilt als normale nächste Folie, es gibt kein Blättern nach unten.
- `theme` und `transition` aus `slideOptions` haben keine Wirkung.

## Grenzen dieser Version

- Bilder, die nur verlinkt sind (`https://…`), kommen nicht ins PDF. Selbst ins Repo gelegte SVG- und WebP-Dateien ebenso wenig.
- Tabellen: keine verbundenen Zellen und keine Absätze in Zellen, das kennt Markdown nicht. Ebenso fehlen Schriftwechsel mitten im Text, Schriftgröße, Farbe und Unterstreichen.
- Kein PMD-Export.
- Ein Konto. Andere schreiben als Gast über einen Link mit.

## Entwickeln

```bash
npm ci
cp .env.example .env    # ausfüllen
npm run satz &           # LaTeX-Export, läuft hier ohne Abschottung
npm run dev
npm run check && npm test && npm run build
```

Die Export-Tests brauchen Pandoc, LuaLaTeX, latexmk, `pdftotext` und Chromium oder Chrome (sonst Pfad in `CHROMIUM`).
