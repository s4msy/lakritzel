# Veröffentlichen

Forgejo ist die Quelle, GitHub ein Spiegel. Forgejo überträgt Commits, Branches und Tags, aber keine Releases. Die entstehen auf GitHub: Ein Tag wie `v0.21.0` startet dort [veroeffentlichen.yml](.github/workflows/veroeffentlichen.yml), das prüft, beide Images nach ghcr.io lädt und die signierte APK als Release ablegt.

## Neue Fassung

1. In der `package.json` steht die neue Nummer, in `CHANGELOG.md` ein Abschnitt dazu. Bei Patches ist beides schon drin.
2. Einspielen, committen und mit dem Tag hochladen:

   ```bash
   git push
   git tag v0.21.0 && git push origin v0.21.0
   ```

   Oder in Forgejo unter „Releases“ ein Release mit neuem Tag anlegen, dann steht es auch dort.
3. Nach etwa einer Viertelstunde stehen Images und Release bereit. Den Verlauf zeigt auf GitHub der Reiter „Actions“.

Tags entstehen immer in Forgejo. Der Spiegel löscht auf GitHub alles, was es in Forgejo nicht gibt, auch Tags und Branches.

Mehr als drei Tags auf einmal bemerkt GitHub nicht. Dann unter „Actions“ → „Veröffentlichen“ → „Run workflow“ den Tag auswählen.

## Einmal einrichten

### 1. Schlüssel für die App

Android nimmt Updates nur an, wenn sie mit demselben Schlüssel unterschrieben sind. **Geht er verloren, müssen alle die App neu installieren.** Er gehört in deine Sicherung und nie ins Repo.

```bash
mkdir -p ~/lakritzel-schluessel && cd ~/lakritzel-schluessel
docker run --rm -it -u "$(id -u):$(id -g)" -v "$PWD":/k eclipse-temurin:21 \
  keytool -genkeypair -keystore /k/lakritzel.p12 -storetype PKCS12 -alias lakritzel \
  -keyalg RSA -keysize 4096 -validity 36500 -dname "CN=Lakritzel"
base64 -w0 lakritzel.p12 > lakritzel.p12.base64
```

`keytool` fragt nach einem neuen Passwort. Datei und Passwort gehören in den Passwortmanager.

### 2. Repo auf GitHub

1. Ein leeres, öffentliches Repo anlegen, ohne README und Lizenz.
2. Unter Settings → Secrets and variables → Actions zwei „Repository secrets“ anlegen:
   - `LAKRITZEL_KEYSTORE_BASE64`: der Inhalt von `lakritzel.p12.base64`. Die Datei danach löschen.
   - `LAKRITZEL_KEYSTORE_PASSWORT`: das Passwort dazu.
3. Ein [Fine-grained token](https://github.com/settings/personal-access-tokens/new) nur für dieses Repo anlegen, mit „Contents“ und „Workflows“, beide „Read and write“. Es läuft irgendwann ab, dann bleibt der Spiegel stehen.

### 3. Spiegel in Forgejo

**Vorher nachsehen, was öffentlich wird.** Der Spiegel überträgt die ganze Historie samt Namen und E-Mail-Adressen aller Commits:

```bash
git log --all --format='%an <%ae>%n%cn <%ce>' | sort -u    # Namen und Adressen
git log --all --oneline -- .env                             # muss leer sein
```

Dann im Repo unter Einstellungen → Repository → Spiegel-Einstellungen einen Push-Spiegel anlegen:

- **Adresse:** `https://github.com/s4msy/lakritzel.git`
- **Branch-Filter:** leer lassen, sonst kommen nur die passenden Branches an.
- **Benutzername und Passwort:** dein GitHub-Name und das Token
- **Bei neuen Commits synchronisieren:** an

### 4. Images freigeben

Nach dem ersten Durchlauf sind beide Images womöglich noch privat. Auf GitHub im Profil unter „Packages“ `lakritzel` und `lakritzel-satz` öffnen und unter „Package settings“ → „Change visibility“ auf „Public“ stellen. Das gilt dann für alle weiteren Fassungen und lässt sich nicht zurücknehmen.
