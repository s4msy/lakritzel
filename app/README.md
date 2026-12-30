# Lakritzel als Android-App

Derselbe Editor wie im Browser, aber ohne Lakritzel-Server: Die App holt das Notiz-Repo selbst aufs Handy und gleicht direkt mit Forgejo, GitHub oder einem anderen Git-Server ab. Beim ersten Start fragt sie nur nach Adresse und Token.

## Aufbau

| Ort | Was |
|---|---|
| `../src` | Oberfläche, gemeinsam mit dem Server |
| `src/lib/api.ts`, `src/lib/umgebung.ts` | Treten beim Bauen an die Stelle der gleichnamigen Dateien in `../src/lib`. Nur hier unterscheidet sich die App. |
| `src/routes/einrichten` | Adresse und Token |
| `android/kern` | Git und Dateien in Java mit JGit, ohne eine Zeile Android |
| `android/app` | Hülle: WebView (Capacitor), verschlüsseltes Token, Bilder aus dem Repo |

- **Dateien:** Jede Notiz ist eine `.md`-Datei im privaten Speicher der App, dazu die ganze Git-Historie. IndexedDB wird nicht benutzt.
- **Abgleich:** 20 Sekunden nach der letzten Änderung, beim Öffnen, beim Wegwischen und auf Knopfdruck, bei offener App außerdem alle 5 Minuten. Es gelten dieselben Regeln wie auf dem Server: Eine Kopie entsteht nur, wenn sonst Text verloren ginge.
- **Token:** verschlüsselt mit einem Schlüssel aus dem Schlüsselspeicher von Android. Es geht nur an den eingetragenen Server, nur über HTTPS, und kommt nie zurück in die Oberfläche.
- **Bei geschlossener App:** Android startet den Abgleich gleich nach dem Weglegen und danach etwa stündlich, sobald Netz da ist (`Nebenbei.java`). Widersprüche bleiben liegen, bis die App wieder offen ist, denn die Regeln dafür stehen in der Oberfläche.
- **Teilen-Menü:** `MainActivity` legt Geteiltes in den Eingang (`Eingang.java`), die Seite `/ablegen` fragt nach dem Ziel.
- **Lakritzel-Server (freiwillig, ab 0.20.0):** für PDF, TeX, Vorlagen, Gäste und Adressbuch. Verbunden wird mit einem Code von dessen Sicherheitsseite, er liegt verschlüsselt wie das Token. Notizen gehen immer über Git: Vor PDF und Teilen gleicht erst die App ab, dann der Server.
- **Nicht dabei:** die Sprecheransicht (braucht ein zweites Fenster). Vorlagen installieren geht nur im Browser auf dem Server.

Android 14 oder neuer.

## Bauen

Node 26, Java 21 und das Android-SDK (Plattform 37).

```bash
npm ci                                   # im Hauptordner
cd app && npm ci
npm run android                          # Oberfläche bauen und ins Android-Projekt kopieren
cd android && ./gradlew assembleProbe    # app/build/outputs/apk/probe/app-probe.apk
```

`probe` ist nur zum Entwickeln: eine eigene App „Lakritzel Test“, unterschrieben mit dem öffentlichen `test.keystore`.

Die echte App baut GitHub bei jedem Versions-Tag, siehe [VEROEFFENTLICHEN.md](../VEROEFFENTLICHEN.md). Am eigenen Rechner geht es mit dem Schlüssel in `LAKRITZEL_KEYSTORE` (Pfad) und `LAKRITZEL_KEYSTORE_PASSWORT`:

```bash
./gradlew assembleRelease                # app/build/outputs/apk/release/app-release.apk
```

Server und App tragen dieselbe Nummer, sie steht nur in der `package.json` im Hauptordner.

## Testen

```bash
npm run check && npm test                # in app/
cd android && ./gradlew -p kern test    # Git-Kern gegen `git http-backend`, ohne Android-SDK
```

Die ganze App am Rechner, mit demselben Git-Kern, unter http://localhost:4173. Das Token liegt dabei im Klartext unter `android/kern/build/werkbank`:

```bash
npm run build && cd android && ./gradlew -p kern werkbank
```
