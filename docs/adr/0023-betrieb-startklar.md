# ADR-0023: Betrieb – Virenscan lehnt im Zweifel ab, Anwendung ohne Tabellenrechte, Sicherung im Compose

Status: gültig (Dezember 2026)

## Kontext

Vor dem ersten Betrieb mit echten Vereinen fehlten drei Dinge, die ein Betreiber ohne IT-Abteilung nicht selbst nachrüstet:
ein Virenscan für Uploads (Vereine nehmen Dateien von Dritten an), eine Datensicherung, die von selbst läuft und verschlüsselt ist,
und HTTPS ohne Handarbeit. Außerdem verband sich die Anwendung als Besitzer der Tabellen mit der Datenbank – eine Lücke in der
Anwendung hätte so auch die Schutz-Trigger der Finanzen (Festschreibung, Aufbewahrung) und des Protokolls abschalten können.

## Entscheidung

- **ClamAV als eigener Dienst**, angesprochen über `INSTREAM` (TCP) aus `src/server/storage/clamav.ts`; eingeschaltet über
  `CLAMAV_HOST`. Ein Scanner-Image mit Signaturen (`clamav/clamav`) statt eines Fremddienstes: Dateien verlassen den Server nicht.
- **Im Zweifel ablehnen:** Ist der Scanner nicht erreichbar, antwortet er nicht oder kann er die Datei nicht prüfen, wird der
  Upload abgelehnt („später noch einmal“). Ein ausgefallener Scanner darf nicht unbemerkt zu ungeprüften Dateien führen.
- **Zwei Datenbank-Rollen:** Migrationen, Verwaltungsbefehle und Sicherung als Besitzer `vereinsflow`; die Anwendung als
  `vereinsflow_app` mit `SELECT/INSERT/UPDATE/DELETE` auf alle Tabellen und Standardrechten für künftige (`ALTER DEFAULT
PRIVILEGES`), ohne Zugriff auf `_prisma_migrations`. Eingerichtet nach jeder Migration (`scripts/db-app-role.ts`). E2E-Tests und
  Produktions-Rauchtest laufen mit derselben Rolle, damit ein fehlendes Recht früh auffällt.
- **Sicherung als Compose-Dienst** im Image `postgres:18` (passendes `pg_dump`): täglich Datenbank und Dateiablage in eine mit
  GnuPG (AES-256, symmetrisch) verschlüsselte Datei, Rotation nach `BACKUP_KEEP_DAYS`; Wiederherstellung in einer Transaktion.
- **Caddy als Proxy** im Compose: automatisches Zertifikat, Umleitung auf HTTPS, Größenlimit, kein Zugriffsprotokoll.
- **Die CI startet den echten Aufbau** (`docker-compose.prod.yml`) bei jeder Änderung: HTTPS, Rolle (Verweigerungen), Cron, ClamAV
  mit EICAR-Testdatei, Sicherung schreiben und zurückspielen.

## Folgen

- Der Server braucht mehr Arbeitsspeicher (ClamAV rund 1,5 GB, beim Nachladen der Signaturen kurz mehr): empfohlen 8 GB.
- In den ersten ein bis zwei Minuten nach dem Start scheitern Uploads, bis clamd seine Signaturen geladen hat.
- Die Sicherung liegt zunächst auf demselben Server; die Kopie außer Haus (Server-Sicherung des Hosters, Storage Box) bleibt
  Aufgabe des Betreibers. Ohne `BACKUP_PASSPHRASE` ist keine Sicherung zu öffnen – sie gehört in den Passwort-Manager.
- Neue Tabellen bekommen ihre Rechte über die Standardrechte, solange sie vom Besitzer angelegt werden (Migrationen tun das).
