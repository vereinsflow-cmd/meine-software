# Betrieb

Anleitung, um VereinsFlow produktiv zu betreiben. Für die lokale Entwicklung genügt der [Schnellstart in der README](../README.md#schnellstart).
**Den ersten Start Schritt für Schritt** (Server mieten, Domain, Docker, Einrichten) beschreibt [START.md](START.md) – diese Seite erklärt
die Einzelheiten dahinter.

Der komplette Aufbau aus `docker-compose.prod.yml` wird bei jeder Änderung in der CI gestartet und geprüft (Job „Docker-Rauchtest“ in
`.github/workflows/ci.yml`): HTTPS über Caddy, Migrationen, eingeschränkte Datenbank-Rolle, Hintergrundjobs, Virenscanner mit
EICAR-Testdatei sowie eine Sicherung schreiben und zurückspielen.

## Bausteine

```text
Internet ──► proxy (Caddy: HTTPS, Zertifikat, Größenlimit) ──► app (Next.js, Port 3000) ──► db (PostgreSQL 18)
                                                                  │
                                                                  ├──► Dateiablage (Volume storage)
                                                                  ├──► clamav (Virenscanner für jeden Upload)
                                                                  └──► SMTP-Server (Einladungen, Passwort-Reset, Erinnerungen, Sicherheitshinweise)
cron    (alle 15 Minuten) ──► POST http://app:3000/api/cron/run
backup  (täglich)         ──► Datenbank + Dateiablage, verschlüsselt ──► Ordner ./backups
```

| Dienst    | Aufgabe                                                                                    |
| --------- | ------------------------------------------------------------------------------------------ |
| `db`      | PostgreSQL – nur im Compose-Netz erreichbar, kein veröffentlichter Port                    |
| `migrate` | wendet die Migrationen an, richtet die Datenbank-Rolle der Anwendung ein und beendet sich  |
| `app`     | die Anwendung; Port 3000 nur im Compose-Netz und auf `127.0.0.1` des Servers               |
| `proxy`   | Caddy: holt das Zertifikat für `APP_DOMAIN` selbst, leitet `http://` auf `https://` um     |
| `clamav`  | ClamAV (clamd) prüft jeden Upload; `freshclam` im Container hält die Signaturen aktuell    |
| `cron`    | ruft alle 15 Minuten die Hintergrundjobs auf                                               |
| `backup`  | sichert Datenbank und Dateiablage täglich verschlüsselt nach `./backups`                   |
| `tools`   | Verwaltungsbefehle von Hand (Profil `tools`), z. B. ersten Plattform-Administrator anlegen |
| `restore` | spielt eine Sicherung zurück (Profil `tools`)                                              |

- **Servergröße:** ClamAV braucht rund 1,5 GB Arbeitsspeicher, beim Nachladen neuer Signaturen kurz bis zu doppelt so viel. Mit
  Datenbank und Anwendung sind **8 GB RAM** und 2–4 vCPU angemessen (4 GB reichen knapp), dazu 40–80 GB SSD je nach Menge der Dokumente.
- **Ein** Anwendungsprozess reicht für Vereinsgrößen bis in die Tausende Mitglieder. Mehrere Instanzen sind möglich (Sitzungen,
  Rate-Limits und Job-Sperren liegen in der Datenbank) – dann muss die **Dateiablage gemeinsam** genutzt werden (gemeinsames Volume).
- Es gibt **keinen** getrennten Worker: Hintergrundjobs starten per Cron über den HTTP-Endpunkt.
- **Protokolle** jedes Dienstes werden rotiert (höchstens 5 × 10 MB), damit sie die Festplatte nicht füllen.

## Konfiguration

Im Compose-Betrieb steht alles in **`.env.production`** neben `docker-compose.prod.yml`. Am einfachsten legt sie `bash deploy/einrichten.sh`
an: Das Skript fragt Domain und Mailserver ab und erzeugt alle Geheimnisse zufällig (Vorlage zum Nachlesen:
[`.env.production.example`](../.env.production.example)). Die Datei enthält Geheimnisse – nur für den Betreiber lesbar (`chmod 600`), nie
committen.

| Variable                | Pflicht     | Bedeutung                                                                                              |
| ----------------------- | ----------- | ------------------------------------------------------------------------------------------------------ |
| `APP_DOMAIN`            | ja          | Domain ohne `https://`, muss auf den Server zeigen. Daraus entstehen `APP_URL` und das Zertifikat      |
| `ACME_EMAIL`            | ja          | Adresse für Hinweise von Let's Encrypt zum Zertifikat                                                  |
| `POSTGRES_PASSWORD`     | ja          | Passwort des Datenbank-Besitzers (Migrationen, Sicherungen, Verwaltungsbefehle)                        |
| `POSTGRES_APP_PASSWORD` | ja          | Passwort der Anwendungsrolle `vereinsflow_app` (siehe [Datenbank-Rollen](#datenbank-rollen))           |
| `APP_SECRET`            | ja          | Zufällig, mindestens 32 Zeichen – **nie mehr ändern** (siehe unten)                                    |
| `CRON_SECRET`           | ja          | Zufällig, mindestens 16 Zeichen – schützt den Cron-Endpunkt                                            |
| `BACKUP_PASSPHRASE`     | ja          | Passwort der verschlüsselten Sicherungen (mindestens 16 Zeichen) – **im Passwort-Manager aufbewahren** |
| `MAIL_FROM`, `SMTP_*`   | ja          | Absender und Zugang des Mailservers (`SMTP_SECURE=true` bei Port 465, `false` bei 587)                 |
| `SESSION_IDLE_MINUTES`  | nein (60)   | Abmeldung nach Inaktivität                                                                             |
| `SESSION_MAX_DAYS`      | nein (14)   | Höchstdauer einer Sitzung                                                                              |
| `MAX_UPLOAD_MB`         | nein (10)   | Größe je Datei (Caddy lässt Anfragen bis 12 MB durch – bei mehr auch `deploy/Caddyfile` anpassen)      |
| `CLUB_STORAGE_QUOTA_MB` | nein (1024) | Speicherplatz für Dokumente je Verein                                                                  |
| `BACKUP_HOUR`           | nein (3)    | Uhrzeit der täglichen Sicherung (deutsche Zeit)                                                        |
| `BACKUP_KEEP_DAYS`      | nein (14)   | So viele Tage bleiben Sicherungen in `./backups`                                                       |
| `SUPPORT_EMAIL`         | nein        | Technischer Support des Betreibers: erscheint unter „Hilfe & Support“                                  |
| `ANTHROPIC_API_KEY`     | nein        | Rechnungen beim Hochladen auslesen lassen (Rechnung geht an Anthropic: AVV und Datenschutzerklärung!)  |

Die Anwendung selbst (Dienst `app`) bekommt nur, was sie braucht – **nicht** das Passwort des Datenbank-Besitzers und nicht das der
Sicherungen. Fest gesetzt sind dort `APP_URL=https://<APP_DOMAIN>`, `TRUST_PROXY=true` (Caddy setzt `X-Forwarded-For` selbst und
überschreibt Werte von außen), `STORAGE_DIR=/data/storage` und `CLAMAV_HOST=clamav`.

Ohne Compose (eigener Server, eigener Proxy) gelten dieselben Variablen der Anwendung direkt, siehe [`.env.example`](../.env.example):
`APP_URL`, `DATABASE_URL`, `MIGRATION_DATABASE_URL` (Besitzer-Rolle nur für Migrationen), `TRUST_PROXY`, `STORAGE_DIR`, `CLAMAV_HOST`,
`CLAMAV_PORT` (3310).

> **`APP_SECRET` nie mehr ändern, sobald jemand die Zwei-Faktor-Anmeldung nutzt.** Aus `APP_SECRET` werden die Schlüssel abgeleitet,
> mit denen die Zwei-Faktor-Geheimnisse verschlüsselt und die Wiederherstellungscodes geprüft werden. Ein neuer Wert macht beides
> unbrauchbar: Niemand mit Zwei-Faktor kann sich dann noch anmelden, bis jedes Konto einzeln zurückgesetzt ist (siehe
> [unten](#zwei-faktor-anmeldung-zurücksetzen)). Bewahre `APP_SECRET` deshalb wie `BACKUP_PASSPHRASE` im Passwort-Manager auf – getrennt
> von den Sicherungen, aber genauso sorgfältig. Ist der Wert in falsche Hände geraten, ist ein Wechsel trotzdem richtig: Dann alle
> Zwei-Faktor-Anmeldungen zurücksetzen und die Personen bitten, sie neu einzurichten.

**Der Server startet nicht**, wenn `APP_SECRET`/`CRON_SECRET` noch Platzhalter (`dev-only`, `change-me`) enthalten, `APP_URL` kein `https://` hat
oder `MAIL_TRANSPORT` nicht `smtp` ist. Die Meldung im Protokoll nennt jeden Fehler. Ohne Virenscanner (`CLAMAV_HOST`) startet er, warnt
aber im Protokoll. `SEED_PASSWORD` gehört **nicht** in die Produktion.

## Erste Inbetriebnahme

Ausführlich und für Einsteiger: [START.md](START.md). In Kurzform:

```bash
bash deploy/einrichten.sh                                                              # legt .env.production an
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build     # bauen und starten
docker compose -f docker-compose.prod.yml --env-file .env.production run --rm tools npm run scan:check
docker compose -f docker-compose.prod.yml --env-file .env.production exec backup vf-backup jetzt
docker compose -f docker-compose.prod.yml --env-file .env.production run --rm tools \
  npm run admin:create -- --email deine@adresse.de --first-name Vorname --last-name Nachname
```

Danach: anmelden, in der „Systemadministration“ den ersten Verein anlegen und dessen Administrator einladen. Der Vereinsadministrator
füllt Impressum und Datenschutzerklärung aus (Platzhalter in eckigen Klammern) und prüft die Vereinseinstellungen (Aufbewahrungsfristen!).
Prüfen: `https://<domain>/api/health` liefert `{"ok":true}`; eine Test-E-Mail (z. B. „Passwort vergessen“) kommt an.

### Ersten Plattform-Administrator anlegen

Die Anwendung ist eine **geschlossene Plattform**: Konten entstehen nur durch Einladung eines Vereins – es gibt keine offene Registrierung. Der allererste
Benutzer (Plattform-Administrator, der Vereine anlegt, aber **keine Mitgliederdaten sieht**) wird deshalb auf dem Server angelegt:

```bash
docker compose -f docker-compose.prod.yml --env-file .env.production run --rm tools \
  npm run admin:create -- --email deine@adresse.de --first-name Vorname --last-name Nachname
```

Der Befehl legt das Konto an und gibt **einmalig einen Link** aus (24 Stunden gültig), über den du dein Passwort festlegst. Der Link wird
nicht per E-Mail verschickt – so klappt der Start auch, bevor der Mailserver eingerichtet ist. Behandle die Ausgabe wie ein Passwort.
Der Befehl ist wiederholbar: Für ein bestehendes Konto erzeugt er einen neuen Link (z. B. nach vergessenem Passwort vor dem Mailversand).

### Zwei-Faktor-Anmeldung zurücksetzen

Hat jemand Handy **und** Wiederherstellungscodes verloren, setzt normalerweise der Vereinsadministrator die Zwei-Faktor-Anmeldung
zurück („Benutzer und Rollen“ → „⋯“ → „Zwei-Faktor-Anmeldung zurücksetzen“). Für Plattform-Administratoren und Personen, die in
mehreren Vereinen sind, darf das nur der Betreiber:

```bash
docker compose -f docker-compose.prod.yml --env-file .env.production run --rm tools \
  npm run admin:reset-2fa -- --email person@example.org
```

Danach meldet sich die Person nur mit ihrem Passwort an, alle ihre Sitzungen sind beendet, sie bekommt eine E-Mail, und das Protokoll
vermerkt „Zwei-Faktor-Anmeldung zurückgesetzt“ (Akteur: System). **Prüfe vorher auf anderem Weg** (Telefon, persönlich), dass die
Anfrage wirklich von der Person kommt – wer das Zurücksetzen erschleicht, braucht nur noch das Passwort.

## Datenbank-Rollen

Zwei Rollen, damit eine Lücke in der Anwendung nicht die ganze Datenbank öffnet:

| Rolle             | Wer                                             | Darf                                                                                         |
| ----------------- | ----------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `vereinsflow`     | Migrationen, Verwaltungsbefehle, Sicherung      | alles (Besitzer der Tabellen)                                                                |
| `vereinsflow_app` | die laufende Anwendung (`DATABASE_URL` von app) | nur Zeilen lesen, anlegen, ändern, löschen – keine Tabellen ändern, keine Trigger abschalten |

Damit kann die Anwendung die Schutz-Trigger der Finanzen (Festschreibung, Aufbewahrung) und des Protokolls nicht umgehen – auch nicht,
wenn jemand eine Lücke fände. Die Liste der Migrationen (`_prisma_migrations`) sieht sie gar nicht.

Eingerichtet wird die Rolle vom Dienst `migrate` nach jeder Migration (`npm run db:app-role`, [`scripts/lib/app-role.ts`](../scripts/lib/app-role.ts));
der Aufruf ist wiederholbar und gibt auch neuen Tabellen dieselben Rechte. Ohne Compose: einmal mit der Besitzer-Verbindung aufrufen,
`POSTGRES_APP_PASSWORD` setzen, dann die Anwendung mit `postgresql://vereinsflow_app:<Passwort>@…` starten. Die E2E-Tests und der
Produktions-Rauchtest lassen ihren Server ebenfalls mit dieser Rolle laufen.

## HTTPS und Reverse-Proxy

Der Dienst `proxy` (Caddy, Konfiguration [`deploy/Caddyfile`](../deploy/Caddyfile)) holt das Zertifikat für `APP_DOMAIN` bei Let's Encrypt
und erneuert es selbst. Voraussetzungen: Die Domain zeigt per DNS (A-Eintrag, bei IPv6 auch AAAA) auf den Server, und die Ports **80 und
443** sind offen. Caddy leitet `http://` auf `https://` um, komprimiert Antworten und begrenzt Anfragen auf 12 MB (Uploads).
Zugriffsprotokolle schreibt Caddy bewusst nicht (IP-Adressen; die Anwendung protokolliert, was sie braucht, gekürzt).

Wer schon einen eigenen Proxy hat, lässt den Dienst `proxy` weg und leitet auf `127.0.0.1:3000` weiter. Wichtig dabei: Mit
`TRUST_PROXY=true` vertraut die Anwendung dem ersten Wert von `X-Forwarded-For`. Der Proxy **muss** diesen Header selbst setzen (nicht
weiterreichen), sonst kann ein Angreifer sein Rate-Limit umgehen. Beispiel nginx:

```nginx
server {
    listen 443 ssl http2;
    server_name verein.example.org;
    # ssl_certificate ... (z. B. über certbot)

    client_max_body_size 12m;            # MAX_UPLOAD_MB + Spielraum, sonst scheitern Uploads mit 413
    proxy_read_timeout   60s;

    location / {
        proxy_pass         http://127.0.0.1:3000;
        proxy_set_header   Host              $host;
        proxy_set_header   X-Forwarded-For   $remote_addr;   # überschreibt Fremdwerte – wichtig für TRUST_PROXY=true
        proxy_set_header   X-Forwarded-Proto $scheme;
    }
}
```

## Virenscan

Jeder Upload (Dokumente, Belege, Rechnungen, Nachweise zu Spenden, Vereinslogo) geht vor dem Speichern an ClamAV (Dienst `clamav`,
Protokoll `INSTREAM` über TCP, [`src/server/storage/clamav.ts`](../src/server/storage/clamav.ts)):

- **Fund:** Die Datei wird nicht gespeichert; die Person sieht „Der Virenscanner hat darin Schadsoftware gefunden“. Im Protokoll steht die
  Signatur, nie der Dateiname.
- **Scanner nicht erreichbar oder Datei zu groß für clamd:** Die Datei wird **ebenfalls nicht** gespeichert („ließ sich gerade nicht auf
  Viren prüfen … in ein paar Minuten noch einmal“) – lieber kein Upload als ein ungeprüfter.
- **Erster Start:** clamd lädt seine Signaturen ein bis zwei Minuten lang; so lange scheitern Uploads mit dem Hinweis oben.
- **Prüfen**, ob der Scanner arbeitet (harmlose Datei geht durch, die EICAR-Testdatei wird erkannt):

  ```bash
  docker compose -f docker-compose.prod.yml --env-file .env.production run --rm tools npm run scan:check
  ```

Ohne Compose: `CLAMAV_HOST` (und ggf. `CLAMAV_PORT`) auf einen clamd zeigen lassen. Fehlt `CLAMAV_HOST`, werden Uploads ungeprüft
gespeichert und der Server warnt beim Start und beim ersten Upload im Protokoll.

## E-Mail-Versand

- Ein Postfach beim Mail-Anbieter der Domain (z. B. `noreply@…`) mit SMTP-Zugang genügt; `MAIL_FROM` muss zu diesem Postfach passen.
- Damit Mails nicht im Spam landen: Für die Absender-Domain **SPF**, **DKIM** und **DMARC** einrichten (bieten die meisten Mail-Anbieter
  mit einer Anleitung an). Test: „Passwort vergessen“ mit der eigenen Adresse.
- Der Versand läuft über die Warteschlange der Hintergrundjobs; ist der Mailserver gestört, werden Mails später erneut versucht
  (Benachrichtigungen mit E-Mail-Status `PENDING`/`FAILED`).

## Hintergrundjobs (Cron)

Alle **15 Minuten** aufrufen (Erinnerungen, Mail-Warteschlange, Aufbewahrung, Aufräumen, Löschanträge):

```bash
curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" https://verein.example.org/api/cron/run
```

- Im Compose übernimmt das der Dienst `cron` (`docker-compose.prod.yml`). Alternativ Crontab, `systemd`-Timer oder der Aufgabenplaner.
- Der Aufruf ist **idempotent** und durch eine Datenbank-Sperre geschützt: doppelte oder gleichzeitige Läufe schaden nicht.
- Einzelne Jobs: `?jobs=reminders,mail` (unbekannte Namen werden abgelehnt). Antwort: Zahlen und Jobnamen, nie Personendaten.
- Bleibt der Aufruf aus, passiert nichts Schlimmes, aber: keine Erinnerungen, E-Mails bleiben in der Warteschlange, Fristen werden nicht angewendet.

## Datensicherung

Der Dienst `backup` ([`deploy/backup.sh`](../deploy/backup.sh)) sichert **täglich um `BACKUP_HOUR` Uhr** Datenbank (`pg_dump`) und
Dateiablage in **eine verschlüsselte Datei** (GnuPG, AES-256, Passwort `BACKUP_PASSPHRASE`) im Ordner `./backups` neben
`docker-compose.prod.yml`, z. B. `vereinsflow-2026-12-05_0300.tar.gpg`. Sicherungen, die älter als `BACKUP_KEEP_DAYS` Tage sind, löscht er.
Wann die letzte Sicherung lief, steht in `backups/letzte-sicherung.txt`.

```bash
# Sicherung sofort (z. B. vor einem Update)
docker compose -f docker-compose.prod.yml --env-file .env.production exec backup vf-backup jetzt
```

**Zurückspielen** ([`deploy/restore.sh`](../deploy/restore.sh)) ersetzt Datenbank **und** Dateiablage vollständig durch den Stand der
Sicherung. Die Datenbank wird in einem Schritt ersetzt – geht dabei etwas schief, bleibt sie, wie sie war:

```bash
docker compose -f docker-compose.prod.yml --env-file .env.production stop app cron
docker compose -f docker-compose.prod.yml --env-file .env.production run --rm restore vereinsflow-2026-12-05_0300.tar.gpg
docker compose -f docker-compose.prod.yml --env-file .env.production start app cron
```

Ohne Dateinamen zeigt `run --rm restore` die neuesten Sicherungen. Auf einem **neuen Server**: Projekt holen, die alte `.env.production`
(mindestens `APP_SECRET` und `BACKUP_PASSPHRASE`) übernehmen, `up -d` (legt Datenbank und Rolle an), Sicherungsdatei nach `./backups`
kopieren, dann wie oben zurückspielen.

Hinweise:

- **Kopie außer Haus:** `./backups` liegt auf demselben Server – gegen den Verlust des Servers hilft das nicht. Mindestens eine zweite
  Kopie woanders halten: die Server-Sicherung des Hosters einschalten (sichert die ganze Platte samt `./backups`) und/oder den Ordner
  regelmäßig auf einen Speicher an einem anderen Ort kopieren (z. B. `rsync` auf eine Storage Box). Die Dateien sind verschlüsselt, ein
  fremder Speicher sieht keine Inhalte.
- **`BACKUP_PASSPHRASE` und `APP_SECRET` im Passwort-Manager aufbewahren**, nicht nur auf dem Server: Ohne die Passphrase lässt sich keine
  Sicherung öffnen; ohne den alten `APP_SECRET` kann sich nach einer Wiederherstellung niemand mit Zwei-Faktor-Anmeldung anmelden.
- **Wiederherstellen üben** – eine ungeprüfte Sicherung ist keine. Die CI spielt bei jeder Änderung eine Sicherung zurück; auf dem eigenen
  Server einmal im Quartal auf einem Testserver ausprobieren.
- Ein Datenbank-Eintrag ohne Datei führt beim Download zu „nicht gefunden“ (kein Serverfehler); eine Datei ohne Eintrag ist harmlos und wird nicht ausgeliefert.
- **Datenschutz:** Gelöschte Daten leben in Sicherungen bis zu deren Ablauf weiter – deshalb begrenzt `BACKUP_KEEP_DAYS` (empfohlen ≤ 30 Tage)
  und die Verschlüsselung. Nach einer Wiederherstellung sind bereits ausgeführte Löschanträge erneut auszuführen.
- Migrationen sind **nur vorwärts**. Vor jedem Update eine Sicherung; ein Rückgang auf eine ältere Version bedeutet Wiederherstellung.

## Updates

```bash
docker compose -f docker-compose.prod.yml --env-file .env.production exec backup vf-backup jetzt   # erst sichern
git pull
docker compose -f docker-compose.prod.yml --env-file .env.production pull --ignore-buildable      # Caddy, ClamAV, PostgreSQL (Nebenversionen)
docker compose -f docker-compose.prod.yml --env-file .env.production build --pull                  # Anwendung mit aktuellem Node-Basisimage
docker compose -f docker-compose.prod.yml --env-file .env.production up -d                         # Migrationen laufen vor dem Start der neuen Version
```

Ablauf: Sicherung → Update → Log prüfen → Stichprobe (Anmelden, Dashboard, Helferplan, ein Upload). Die CI führt bei jeder Änderung Typprüfung,
Lint, alle Tests, den Produktions-Build und den Docker-Rauchtest aus; halte dich an grüne Stände von `main`. Halte Betriebssystem und
Docker aktuell (automatische Sicherheitsupdates einschalten).

## Überwachung und Protokolle

- Protokolle: `docker compose -f docker-compose.prod.yml --env-file .env.production logs -f app` (ebenso `proxy`, `clamav`, `backup`, `cron`).
  Fehler enthalten den Fehlertyp, nie Personendaten oder Geheimnisse.
- `GET /api/health` prüft Anwendung und Datenbankverbindung (Antwort ohne Details) – für Docker-`HEALTHCHECK` und Überwachung.
- **Von außen überwachen lassen** (z. B. ein kostenloser Uptime-Dienst, der `https://<domain>/api/health` alle paar Minuten abruft und
  bei Ausfall eine Mail schickt). Gleiches lohnt sich für den Cron-Lauf (z. B. _Healthchecks_).
- Beobachtenswert: freier Speicher (`df -h`: Datenbank, Dateiablage, `./backups`), Datum in `backups/letzte-sicherung.txt`, Anteil
  5xx-Antworten, Größe der Mail-Warteschlange (Benachrichtigungen mit E-Mail-Status `PENDING`/`FAILED`).

## Härtung des Servers (Empfehlung)

- Firewall: nur SSH, 80 und 443 (TCP, dazu 443/UDP für HTTP/3) offen. Die Datenbank hat im Compose keinen veröffentlichten Port, die
  Anwendung nur `127.0.0.1:3000`.
- Automatische Sicherheitsupdates, SSH nur mit Schlüssel, Festplattenverschlüsselung wo der Hoster sie anbietet.
- Serveruhr automatisch stellen lassen (NTP): Zwei-Faktor-Codes gelten nur 30 Sekunden (plus/minus einen Schritt).
- Container der Anwendung läuft als unprivilegierter Benutzer, die Datenbank-Rolle der Anwendung hat nur Zeilenrechte (siehe oben).

## Fehlersuche

| Symptom                                                    | Ursache / Lösung                                                                                                           |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Server startet nicht: „Unsichere Produktionskonfiguration“ | Die Meldung nennt jeden Punkt (Platzhalter-Secret, `http://`, `MAIL_TRANSPORT`). Werte in `.env.production` korrigieren    |
| Kein Zertifikat, Browser meldet unsichere Verbindung       | Domain zeigt nicht auf den Server oder Port 80/443 ist zu: DNS und Firewall prüfen, dann `logs proxy`                      |
| Upload: „ließ sich gerade nicht auf Viren prüfen“          | ClamAV startet noch (ein bis zwei Minuten) oder läuft nicht: `logs clamav`, dann `run --rm tools npm run scan:check`       |
| Upload scheitert mit 413                                   | Datei größer als das Proxy-Limit (12 MB in `deploy/Caddyfile`, bei nginx `client_max_body_size`)                           |
| `letzte-sicherung.txt` ist alt                             | `logs backup` lesen; häufig: Festplatte voll oder `BACKUP_PASSPHRASE` fehlt                                                |
| Alle Anmeldungen „zu viele Versuche“                       | `TRUST_PROXY` fehlt: alle Anfragen erscheinen als eine IP. `TRUST_PROXY=true` setzen (Proxy muss `X-Forwarded-For` setzen) |
| Keine E-Mails / Erinnerungen                               | Cron läuft nicht? `SMTP_*` korrekt? Benachrichtigungen mit `emailStatus=FAILED` prüfen; Spam: SPF/DKIM/DMARC               |
| Zwei-Faktor-Codes werden immer abgelehnt                   | Serveruhr geht falsch (Codes gelten nur 30 Sekunden): Zeitabgleich einschalten, z. B. `timedatectl set-ntp true`           |
| Nach Wechsel von `APP_SECRET` kein Zwei-Faktor mehr        | Alten Wert zurückholen; sonst jedes Konto zurücksetzen ([Anleitung](#zwei-faktor-anmeldung-zurücksetzen))                  |
| Sonderzeichen „→“, „Ş“ kaputt (nur Windows-Entwicklung)    | Datenbank nicht in UTF-8 angelegt – siehe [ADR-0008](adr/0008-utf8-ueberall.md)                                            |
| `EPERM`/Symlink-Fehler beim Docker-Build unter Windows     | Standalone-Build braucht Symlink-Rechte; im Container (Linux) tritt das nicht auf                                          |
