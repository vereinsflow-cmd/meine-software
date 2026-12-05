#!/usr/bin/env bash
# VereinsFlow – Konfiguration für den Server anlegen (einmal, auf dem Server, im Ordner des Projekts):
#
#   bash deploy/einrichten.sh
#
# Fragt Domain, Mailserver und Kontaktadresse ab und erzeugt alle Geheimnisse (Datenbank-Passwörter, Schlüssel, Passwort
# der Sicherungen) zufällig. Schreibt .env.production – nur für den Besitzer lesbar. Eine vorhandene Datei bleibt, wie sie ist.
# Danach: docs/START.md, Schritt „Starten“.
set -euo pipefail
cd "$(dirname "$0")/.."

target=.env.production
if [ -e "$target" ]; then
	echo "$target gibt es schon – nichts geändert. (Zum Neuanlegen die alte Datei erst umbenennen.)"
	exit 1
fi

# Zufällige Zeichenfolge aus Buchstaben und Ziffern (passt unverändert in Verbindungsadressen und .env-Dateien).
secret() {
	local length=$1 value=""
	while [ "${#value}" -lt "$length" ]; do
		value+=$(head -c 64 /dev/urandom | base64 | tr -dc 'A-Za-z0-9')
	done
	printf '%s' "${value:0:$length}"
}

ask() {
	local prompt=$1 default=${2:-} answer
	read -r -p "$prompt${default:+ [$default]}: " answer
	printf '%s' "${answer:-$default}"
}

# Wert für die .env-Datei: in einfachen Anführungszeichen, damit Leerzeichen, $ und # nichts verändern.
quoted() {
	case "$1" in
	*"'"*)
		echo "Bitte ohne einfaches Anführungszeichen (') – oder den Wert danach von Hand in $target eintragen." >&2
		exit 1
		;;
	esac
	printf "'%s'" "$1"
}

echo "VereinsFlow einrichten – Enter übernimmt den Vorschlag in [Klammern]."
echo

domain=$(ask "Adresse der App ohne https:// (z. B. app.vereinsflow.de)")
[[ "$domain" =~ ^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$ && "$domain" == *.* ]] || {
	echo "Das sieht nicht nach einer Domain aus: \"$domain\""
	exit 1
}
operator=$(ask "Deine E-Mail-Adresse (Hinweise zum Zertifikat, Support)")
[[ "$operator" == *@*.* ]] || {
	echo "Das sieht nicht nach einer E-Mail-Adresse aus: \"$operator\""
	exit 1
}

echo
echo "Mailserver (Zugangsdaten vom E-Mail-Anbieter, z. B. aus dessen Hilfe zu „SMTP“):"
# Absender-Domain: bei app.verein.de die Hauptdomain verein.de
mail_domain=$domain
[[ "$domain" == *.*.* ]] && mail_domain=${domain#*.}
mail_from=$(ask "Absender" "VereinsFlow <noreply@$mail_domain>")
smtp_host=$(ask "SMTP-Server (z. B. smtp.ionos.de)")
smtp_port=$(ask "SMTP-Port (587 = STARTTLS, 465 = SSL)" "587")
[[ "$smtp_port" =~ ^[0-9]+$ ]] || {
	echo "Der Port ist eine Zahl, meist 587 oder 465."
	exit 1
}
smtp_user=$(ask "SMTP-Benutzer (meist die Absender-Adresse)")
read -r -s -p "SMTP-Passwort (wird nicht angezeigt): " smtp_password
echo
smtp_secure=false
[ "$smtp_port" = "465" ] && smtp_secure=true

cat >"$target" <<EOF
# VereinsFlow – Konfiguration für docker-compose.prod.yml, angelegt am $(date '+%d.%m.%Y') mit deploy/einrichten.sh.
# Enthält Geheimnisse: nicht weitergeben, nicht ins Repository. Erklärung aller Werte: docs/OPERATIONS.md

# --- Adresse ---------------------------------------------------------------------------------------------------------
APP_DOMAIN=$domain
ACME_EMAIL=$(quoted "$operator")
SUPPORT_EMAIL=$(quoted "$operator")

# --- Geheimnisse (zufällig erzeugt) ----------------------------------------------------------------------------------
# APP_SECRET und BACKUP_PASSPHRASE zusätzlich im Passwort-Manager aufbewahren: Ohne BACKUP_PASSPHRASE lässt sich keine
# Sicherung öffnen, ohne APP_SECRET funktioniert nach einer Wiederherstellung keine Zwei-Faktor-Anmeldung.
POSTGRES_PASSWORD=$(secret 40)
POSTGRES_APP_PASSWORD=$(secret 40)
APP_SECRET=$(secret 48)
CRON_SECRET=$(secret 32)
BACKUP_PASSPHRASE=$(secret 40)

# --- E-Mail ----------------------------------------------------------------------------------------------------------
MAIL_TRANSPORT=smtp
MAIL_FROM=$(quoted "$mail_from")
SMTP_HOST=$smtp_host
SMTP_PORT=$smtp_port
SMTP_SECURE=$smtp_secure
SMTP_USER=$(quoted "$smtp_user")
SMTP_PASSWORD=$(quoted "$smtp_password")

# --- Sitzungen, Uploads, Sicherung (Vorgaben) ------------------------------------------------------------------------
SESSION_IDLE_MINUTES=60
SESSION_MAX_DAYS=14
MAX_UPLOAD_MB=10
CLUB_STORAGE_QUOTA_MB=1024
BACKUP_HOUR=3
BACKUP_KEEP_DAYS=14

# --- Rechnungen auslesen (optional, Rechnung geht an Anthropic: AVV + Datenschutzerklärung!) -------------------------
ANTHROPIC_API_KEY=
EOF
chmod 600 "$target"

echo
echo "Fertig: $target ist angelegt (nur für dich lesbar)."
echo "Wichtig: APP_SECRET und BACKUP_PASSPHRASE jetzt in deinen Passwort-Manager kopieren:"
echo "  grep -E '^(APP_SECRET|BACKUP_PASSPHRASE)=' $target"
echo "Weiter mit docs/START.md, Schritt 6 (Kurzbefehl vf) und Schritt 7 (Starten)."
