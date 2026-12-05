#!/usr/bin/env bash
# VereinsFlow – tägliche Datensicherung (Compose-Dienst "backup", Anleitung: docs/OPERATIONS.md#datensicherung)
#
# Sichert Datenbank (pg_dump) und Dateiablage in EINE verschlüsselte Datei (GnuPG, AES-256, Passwort BACKUP_PASSPHRASE)
# im Ordner ./backups neben docker-compose.prod.yml. Sicherungen, die älter als BACKUP_KEEP_DAYS Tage sind, werden gelöscht.
#
#   ohne Argument: läuft dauerhaft und sichert täglich um BACKUP_HOUR Uhr (Ortszeit TZ)
#   jetzt:         eine Sicherung sofort, z. B.
#                  docker compose -f docker-compose.prod.yml --env-file .env.production exec backup vf-backup jetzt
#
# Läuft im Image postgres:18 – dort gibt es pg_dump (passend zur Datenbank), tar und gpg.
set -euo pipefail
umask 077

BACKUP_DIR=${BACKUP_DIR:-/backups}
KEEP_DAYS=${BACKUP_KEEP_DAYS:-14}
HOUR=${BACKUP_HOUR:-3}
STORAGE=${STORAGE_DIR:-/data/storage}

log() { printf '%s [backup] %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*"; }
fail() {
	log "FEHLER: $*"
	exit 1
}

check_config() {
	[ -n "${BACKUP_PASSPHRASE:-}" ] || fail "BACKUP_PASSPHRASE fehlt (.env.production)"
	[ "${#BACKUP_PASSPHRASE}" -ge 16 ] || fail "BACKUP_PASSPHRASE ist zu kurz (mindestens 16 Zeichen)"
	[[ "$KEEP_DAYS" =~ ^[0-9]+$ ]] && [ "$KEEP_DAYS" -ge 1 ] || fail "BACKUP_KEEP_DAYS muss eine Zahl ab 1 sein"
	[[ "$HOUR" =~ ^[0-9]+$ ]] && [ "$HOUR" -le 23 ] || fail "BACKUP_HOUR muss eine Stunde von 0 bis 23 sein"
	[ -d "$STORAGE" ] || fail "Dateiablage $STORAGE fehlt"
	mkdir -p "$BACKUP_DIR"
}

# Eine Sicherung – in einer Subshell, damit der Arbeitsordner auch bei einem Fehler verschwindet.
backup_once() (
	stamp=$(date '+%Y-%m-%d_%H%M')
	work=$(mktemp -d "$BACKUP_DIR/.arbeit-XXXXXX")
	trap 'rm -rf "$work"' EXIT
	target="$BACKUP_DIR/vereinsflow-$stamp.tar.gpg"

	# Erst die Datenbank, dann die Dateien: Eine Datei, die dazwischen hochgeladen wird, ist ohne Eintrag harmlos.
	pg_dump --format=custom --file="$work/datenbank.dump"
	# tar meldet 1, wenn sich eine Datei während des Lesens ändert (gerade hochgeladen) – das ist kein Fehler der Sicherung.
	tar -C "$STORAGE" -cf "$work/dateien.tar" . || [ $? -eq 1 ]
	tar -C "$work" -cf - datenbank.dump dateien.tar |
		gpg --batch --yes --quiet --pinentry-mode loopback --passphrase-fd 3 \
			--symmetric --cipher-algo AES256 --compress-algo none --output "$target.teil" 3<<<"$BACKUP_PASSPHRASE"
	mv "$target.teil" "$target"

	find "$BACKUP_DIR" -maxdepth 1 -name 'vereinsflow-*.tar.gpg' -mtime "+$KEEP_DAYS" -delete
	date '+%Y-%m-%d %H:%M:%S %Z' >"$BACKUP_DIR/letzte-sicherung.txt"
	log "Sicherung geschrieben: $(basename "$target") ($(du -h "$target" | cut -f1))"
)

seconds_until_next_run() {
	local now next
	now=$(date +%s)
	next=$(date -d "$(printf 'today %02d:00' "$HOUR")" +%s)
	[ "$next" -gt "$now" ] || next=$(date -d "$(printf 'tomorrow %02d:00' "$HOUR")" +%s)
	echo $((next - now))
}

check_config
case "${1:-dauerhaft}" in
jetzt)
	backup_once
	;;
dauerhaft)
	log "Tägliche Sicherung um $(printf '%02d' "$HOUR"):00 Uhr (${TZ:-UTC}), aufbewahrt $KEEP_DAYS Tage, Ordner backups"
	while true; do
		sleep "$(seconds_until_next_run)"
		backup_once || log "FEHLER: Die Sicherung ist fehlgeschlagen – bitte das Protokoll prüfen."
	done
	;;
*)
	echo "Aufruf: vf-backup [jetzt]" >&2
	exit 2
	;;
esac
