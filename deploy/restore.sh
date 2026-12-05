#!/usr/bin/env bash
# VereinsFlow – Sicherung zurückspielen (Compose-Dienst "restore", Profil "tools"; Anleitung: docs/OPERATIONS.md#datensicherung)
#
#   docker compose -f docker-compose.prod.yml --env-file .env.production stop app cron
#   docker compose -f docker-compose.prod.yml --env-file .env.production run --rm restore vereinsflow-2026-12-05_0300.tar.gpg
#   docker compose -f docker-compose.prod.yml --env-file .env.production start app cron
#
# ERSETZT Datenbank und Dateiablage vollständig durch den Stand der Sicherung. Die Datenbank wird in einem Schritt ersetzt:
# Geht dabei etwas schief, bleibt sie, wie sie war.
set -euo pipefail
umask 077

BACKUP_DIR=${BACKUP_DIR:-/backups}
STORAGE=${STORAGE_DIR:-/data/storage}
# Benutzer der Anwendung im Container (siehe Dockerfile) – ihm gehören die Dateien der Ablage.
APP_UID=10001

file=${1:-}
if [ -z "$file" ]; then
	echo "Aufruf: vf-restore <Datei aus dem Ordner backups>"
	echo "Neueste Sicherungen:"
	find "$BACKUP_DIR" -maxdepth 1 -name 'vereinsflow-*.tar.gpg' -printf '  %f\n' | sort -r | head -5
	exit 2
fi
case "$file" in
/*) path=$file ;;
*) path=$BACKUP_DIR/$file ;;
esac
[ -f "$path" ] || {
	echo "Datei nicht gefunden: $path"
	exit 1
}
[ -n "${BACKUP_PASSPHRASE:-}" ] || {
	echo "BACKUP_PASSPHRASE fehlt (.env.production)"
	exit 1
}

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

echo "Sicherung wird entschlüsselt …"
gpg --batch --quiet --pinentry-mode loopback --passphrase-fd 3 --decrypt "$path" 3<<<"$BACKUP_PASSPHRASE" |
	tar -C "$work" -xf -
[ -f "$work/datenbank.dump" ] && [ -f "$work/dateien.tar" ] || {
	echo "Die Sicherung ist unvollständig (Datenbank oder Dateien fehlen)."
	exit 1
}

echo "Datenbank wird ersetzt …"
pg_restore --clean --if-exists --single-transaction --dbname="${PGDATABASE:-vereinsflow}" "$work/datenbank.dump"

echo "Dateiablage wird ersetzt …"
find "$STORAGE" -mindepth 1 -delete
tar -C "$STORAGE" -xf "$work/dateien.tar"
chown -R "$APP_UID:$APP_UID" "$STORAGE"

echo "Fertig: Stand von $(basename "$path") ist wiederhergestellt. Jetzt die Anwendung wieder starten (start app cron)."
