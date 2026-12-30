#!/usr/bin/env bash
# Richtet Lakritzel auf einem Server mit Docker ein: fragt das Nötige ab, schreibt die .env und startet.
# Eine vorhandene .env bleibt unangetastet.
set -euo pipefail

QUELLE=https://raw.githubusercontent.com/s4msy/lakritzel/main
FASSUNG=${LAKRITZEL_VERSION:-latest}
IMAGE=ghcr.io/s4msy/lakritzel:$FASSUNG
PORT=${PORT_HOST:-3010}

sag() { printf '%s\n' "$*"; }
ende() { printf '\nAbgebrochen: %s\n' "$*" >&2; exit 1; }
# Fragt auch dann am Bildschirm nach, wenn das Skript selbst aus einer Leitung kommt.
frage() { local a; read -rp "$1" a <&3 || ende 'Keine Eingabe.'; a=${a#"${a%%[![:space:]]*}"}; printf '%s' "${a%"${a##*[![:space:]]}"}"; }
geheim() { local a; read -rsp "$1" a <&3 || ende 'Keine Eingabe.'; printf '\n' >&2; printf '%s' "$a"; }

command -v docker >/dev/null || ende 'Docker fehlt. Anleitung: https://docs.docker.com/engine/install/'
docker compose version >/dev/null 2>&1 || ende 'Das Compose-Plugin von Docker fehlt (docker compose).'
docker info >/dev/null 2>&1 || ende 'Docker antwortet nicht. Läuft es, und darfst du es benutzen (sonst mit sudo starten)?'
[ ! -e .env ] || ende 'Hier gibt es schon eine .env, Lakritzel ist also eingerichtet. Aktualisieren: docker compose pull && docker compose up -d'
if [ -t 0 ]; then exec 3<&0; else { exec 3</dev/tty; } 2>/dev/null || ende 'Bitte in einem Terminal starten.'; fi

if [ ! -e docker-compose.yml ]; then
	sag 'Lade docker-compose.yml …'
	curl -fsSL "$QUELLE/docker-compose.yml" -o docker-compose.yml.neu || ende 'docker-compose.yml ließ sich nicht laden.'
	mv docker-compose.yml.neu docker-compose.yml
fi

sag "Hole $IMAGE …"
if ! docker pull -q "$IMAGE" >/dev/null; then
	[ -e Dockerfile ] || ende 'Das Image ließ sich nicht laden.'
	sag 'Kein fertiges Image gefunden, ich baue es aus diesem Ordner. Das dauert einige Minuten.'
	docker build --target app -t "$IMAGE" .
fi

sag
sag 'Unter welcher Adresse rufst du Lakritzel im Browser auf? Zum Beispiel https://notizen.example.com'
sag "Zum Ausprobieren nur an diesem Rechner einfach Eingabe drücken (http://localhost:$PORT)."
while :; do
	ORIGIN=$(frage 'Adresse: ')
	ORIGIN=${ORIGIN:-http://localhost:$PORT}
	ORIGIN=${ORIGIN%/}
	[[ $ORIGIN =~ ^https?://[A-Za-z0-9.:-]+$ ]] && break
	sag 'Bitte mit https:// und ohne Pfad dahinter.'
done
case $ORIGIN in
	https://* | http://localhost*) ;;
	*) sag 'Hinweis: Ohne HTTPS gehen Passkeys, die Installation als App und das Arbeiten ohne Netz nicht.' ;;
esac

sag
sag 'Mit diesem Passwort meldest du dich an, mindestens 10 Zeichen. Es erscheint beim Tippen nicht.'
while :; do
	PASSWORT=$(geheim 'Passwort: ')
	if [ ${#PASSWORT} -lt 10 ]; then sag 'Das ist zu kurz.'; continue; fi
	# bcrypt wertet nur die ersten 72 Bytes aus.
	if [ "$(printf '%s' "$PASSWORT" | wc -c)" -gt 72 ]; then sag 'Das ist zu lang, höchstens 72 Bytes.'; continue; fi
	[ "$PASSWORT" = "$(geheim 'Noch einmal: ')" ] && break
	sag 'Die beiden stimmen nicht überein.'
done
HASH=$(printf '%s' "$PASSWORT" | docker run --rm -i --network none --entrypoint node "$IMAGE" --input-type=module -e \
	'import b from "bcryptjs"; import { readFileSync } from "node:fs"; console.log(b.hashSync(readFileSync(0, "utf8"), 12))')
[[ $HASH =~ ^\$2[aby]\$12\$.{53}$ ]] || ende 'Der Passwort-Hash ließ sich nicht erzeugen.'
unset PASSWORT
GEHEIMNIS=$(docker run --rm --network none --entrypoint node "$IMAGE" -p 'require("crypto").randomBytes(32).toString("hex")')
[ ${#GEHEIMNIS} -eq 64 ] || ende 'Der Sitzungsschlüssel ließ sich nicht erzeugen.'

sag
sag 'In welchem Git-Repo sollen die Notizen liegen? Forgejo, GitHub und andere gehen, das Repo darf leer sein.'
sag 'Zum Beispiel https://git.example.com/name/notizen.git. Ohne Angabe bleiben sie nur auf diesem Server.'
REPO='' ZWEIG=main NUTZER='' TOKEN=''
while :; do
	REPO=$(frage 'Repo: ')
	if [ -z "$REPO" ]; then NUTZER='' TOKEN=''; break; fi
	if [[ ! $REPO =~ ^https?://[^/@[:space:]\']+/[^[:space:]\']+$ ]]; then sag 'Bitte die https-Adresse, ohne Benutzername und Token darin.'; continue; fi
	NUTZER=$(frage 'Benutzername dort: ')
	TOKEN=$(geheim 'Token mit Schreibrecht auf das Repo (erscheint nicht): ')
	if [[ $NUTZER$TOKEN == *\'* ]]; then sag 'Ein Hochkomma kann ich hier nicht speichern.'; continue; fi
	ZWEIG=$(frage 'Branch [main]: ')
	ZWEIG=${ZWEIG:-main}
	if [[ ! $ZWEIG =~ ^[A-Za-z0-9._/-]+$ ]]; then sag 'Diesen Branch-Namen kann ich nicht speichern.'; continue; fi
	sag 'Prüfe den Zugang …'
	# Nur die Namen der Variablen stehen im Befehl, die Werte tauchen in keiner Prozessliste auf.
	if NUTZER=${NUTZER:-git} TOKEN=$TOKEN docker run --rm -e NUTZER -e TOKEN -e GIT_TERMINAL_PROMPT=0 --entrypoint git "$IMAGE" \
		-c credential.helper='!f() { echo "username=$NUTZER"; echo "password=$TOKEN"; }; f' ls-remote "$REPO" >/dev/null; then
		sag 'Lesen klappt. Ob das Token auch schreiben darf, zeigt sich bei der ersten Notiz.'
		break
	fi
	case $(frage 'Das Repo ließ sich nicht öffnen. Trotzdem übernehmen? [j/N] ') in [jJ]*) break ;; esac
done

umask 077
cat >.env <<ENDE
# Angelegt von einrichten.sh. Alle Einstellungen: https://github.com/s4msy/lakritzel/blob/main/.env.example
ORIGIN=$ORIGIN
PORT_HOST=$PORT
LAKRITZEL_VERSION=$FASSUNG

ADMIN_PASSWORD_HASH='$HASH'
SESSION_SECRET=$GEHEIMNIS

GIT_REMOTE_URL='$REPO'
GIT_BRANCH=$ZWEIG
GIT_USERNAME='$NUTZER'
GIT_TOKEN='$TOKEN'
GIT_AUTHOR_NAME=Lakritzel
GIT_AUTHOR_EMAIL=lakritzel@localhost

SYNC_MINUTES=5
ENDE

sag
sag 'Starte Lakritzel. Der erste Start lädt LaTeX für die PDFs, das kann einige Minuten dauern.'
docker compose up -d

sag 'Warte auf die Anmeldeseite …'
for _ in $(seq 60); do
	if [ "$(docker inspect -f '{{.State.Health.Status}}' lakritzel 2>/dev/null)" = healthy ]; then
		sag
		sag "Fertig. Lakritzel läuft auf 127.0.0.1:$PORT."
		case $ORIGIN in
			http://localhost*) sag "Öffne $ORIGIN" ;;
			*)
				sag "Jetzt muss dein Reverse Proxy $ORIGIN dorthin weiterleiten. Mit Caddy genügt im Caddyfile:"
				printf '\n%s {\n\treverse_proxy 127.0.0.1:%s\n}\n' "${ORIGIN#https://}" "$PORT"
				;;
		esac
		exit 0
	fi
	sleep 2
done
ende 'Lakritzel meldet sich nicht. Das Protokoll zeigt der Befehl: docker compose logs lakritzel'
