# ADR-0023: Betrieb – Virenscan lehnt im Zweifel ab, Anwendung ohne Tabellenrechte, Proxy und Sicherung auf dem Server

Status: gültig (Dezember 2026)

## Kontext

Vor dem ersten Betrieb mit echten Vereinen fehlten Dinge, die ein Betreiber ohne IT-Abteilung nicht selbst nachrüstet: ein Virenscan
für Uploads (Vereine nehmen Dateien von Dritten an), eine Datensicherung, die von selbst läuft und verschlüsselt ist, und HTTPS ohne
Handarbeit. Außerdem verband sich die Anwendung als Besitzer der Tabellen mit der Datenbank – eine Lücke in der Anwendung hätte so auch
die Schutz-Trigger der Finanzen (Festschreibung, Aufbewahrung) und des Protokolls abschalten können.

Parallel entstanden zwei Wege für Proxy und Sicherung: Caddy und Sicherung als Compose-Dienste (Branch `startklar`) sowie das
Server-Paket `deploy/` mit Caddy und `sicherung.sh` direkt auf dem Server (Einrichtungs- und Update-Skript, Anleitung für den Server-Tag).
Zwei Wege hätten sich um die Ports 80/443 gestritten und den Betreiber verwirrt.

## Entscheidung

- **ClamAV als eigener Compose-Dienst**, angesprochen über `INSTREAM` (TCP) aus `src/server/storage/clamav.ts`; eingeschaltet über
  `CLAMAV_HOST` (im Compose fest gesetzt). Ein Scanner-Image mit Signaturen (`clamav/clamav`) statt eines Fremddienstes: Dateien
  verlassen den Server nicht.
- **Im Zweifel ablehnen:** Ist der Scanner nicht erreichbar, antwortet er nicht oder kann er die Datei nicht prüfen, wird der Upload
  abgelehnt („später noch einmal“). Ein ausgefallener Scanner darf nicht unbemerkt zu ungeprüften Dateien führen.
- **Zwei Datenbank-Rollen:** Migrationen, Verwaltungsbefehle und Sicherung als Besitzer `vereinsflow`; die Anwendung als `vereinsflow_app`
  mit `SELECT/INSERT/UPDATE/DELETE` auf alle Tabellen und Standardrechten für künftige (`ALTER DEFAULT PRIVILEGES`), ohne Zugriff auf
  `_prisma_migrations`. Eingerichtet nach jeder Migration (`scripts/db-app-role.ts`, Dienst `migrate`). Die Anwendung bekommt die ganze
  `.env.production` (neue Einstellungen kommen so ohne Änderung am Compose an), nur das Besitzer-Passwort ist für sie leer. E2E-Tests und
  Produktions-Rauchtest laufen mit derselben Rolle, damit ein fehlendes Recht früh auffällt.
- **Proxy und Sicherung bleiben auf dem Server** (Server-Paket `deploy/`): Caddy aus Caddys apt-Quelle mit `deploy/Caddyfile`, tägliche
  Sicherung per systemd-Timer mit `deploy/sicherung.sh` (Datenbank und Dateiablage, Verschlüsselung mit age – nur der öffentliche
  Schlüssel liegt auf dem Server – oder gpg, Prüfung mit `pg_restore --list`, Aufräumen erst nach Erfolg). Die Compose-Dienste für Caddy
  und Sicherung aus `startklar` entfallen. Ein fehlendes `POSTGRES_APP_PASSWORD` trägt `server-einrichten.sh` selbst ein, damit ältere
  Konfigurationen ein Update überstehen.
- **Die CI startet den echten Aufbau** (`docker-compose.prod.yml`) bei jeder Änderung, mit Caddy und dem mitgelieferten Caddyfile davor:
  HTTPS, Rolle (Verweigerungen), Cron, ClamAV mit EICAR-Testdatei, Sicherung mit `sicherung.sh` (age) und Wiederherstellung nach den
  Schritten aus `deploy/README.md`.

## Folgen

- Der Server braucht mehr Arbeitsspeicher (ClamAV rund 1,5 GB, beim Nachladen der Signaturen kurz bis 3 GB): empfohlen 8 GB;
  `server-einrichten.sh` warnt bei weniger.
- Beim ersten Start scheitern Uploads einige Minuten lang, bis ClamAV seine Signaturen geladen hat; `server-einrichten.sh` prüft am Ende
  mit `npm run scan:check`.
- Die Sicherung liegt zunächst auf demselben Server; die Kopie außer Haus bleibt Aufgabe des Betreibers (deploy/README.md). Ohne den
  privaten age-Schlüssel (bzw. die Passphrase) ist keine Sicherung zu öffnen – er gehört in den Passwort-Manager, nicht auf den Server.
- Neue Tabellen bekommen ihre Rechte über die Standardrechte, solange sie vom Besitzer angelegt werden (Migrationen tun das).
