# VereinsFlow starten – Schritt für Schritt

Diese Anleitung bringt VereinsFlow auf einen eigenen Server im Internet. Rechne mit ein bis zwei Stunden. Programmieren musst du
nicht, aber du tippst Befehle in ein Terminal. Befehle in grauen Kästen genau so übernehmen; Teile in `<spitzen Klammern>` ersetzt du
durch deine Werte (ohne die Klammern). Die Einzelheiten hinter jedem Schritt stehen in [OPERATIONS.md](OPERATIONS.md).

## Was du vorher brauchst

1. **Einen Server (VPS) in Deutschland** mit **Ubuntu 24.04**, **8 GB Arbeitsspeicher**, 2–4 vCPU und mindestens 80 GB SSD (zum Beispiel
   bei Hetzner, netcup oder IONOS). Buche die **Server-Sicherung** des Anbieters dazu – sie ist deine zweite Kopie aller Daten.
2. **Eine Domain**, unter der VereinsFlow erreichbar sein soll, z. B. `app.<deine-domain>.de`.
3. **Ein E-Mail-Postfach für den Versand**, z. B. `noreply@<deine-domain>.de`, mit SMTP-Zugang: Servername, Port (587 oder 465),
   Benutzername und Passwort. Das gibt es meist beim Anbieter der Domain.
4. **Einen Passwort-Manager** (z. B. Apple Passwörter, Bitwarden, 1Password).
5. **Einen SSH-Schlüssel** auf deinem Mac. Falls du noch keinen hast, im Terminal des Macs:

   ```bash
   ssh-keygen -t ed25519
   ```

   Den öffentlichen Teil zeigt `cat ~/.ssh/id_ed25519.pub` – diese eine Zeile hinterlegst du beim Anlegen des Servers.

**Verträge zur Auftragsverarbeitung (AVV):** Mit dem Server-Anbieter und dem Mail-Anbieter schließt du je einen AV-Vertrag ab (meist ein
Klick im Kundenkonto). Für die Vereine bist du selbst Auftragsverarbeiter – dafür brauchst du einen AV-Vertrag mit jedem Verein. Lass
diesen Vertrag und deine Datenschutzerklärung von einer Anwältin oder einem Anwalt prüfen.

## Schritt 1: Server anlegen

Beim Anbieter einen Server mit **Ubuntu 24.04**, Standort **Deutschland**, deinem **SSH-Schlüssel** und eingeschalteter **Sicherung**
anlegen. Notiere die **IPv4-Adresse** (z. B. `203.0.113.10`) und, falls angezeigt, die IPv6-Adresse.

## Schritt 2: Domain auf den Server zeigen lassen

Beim Anbieter der Domain in der DNS-Verwaltung einen Eintrag anlegen:

| Typ    | Name  | Wert                                                    |
| ------ | ----- | ------------------------------------------------------- |
| `A`    | `app` | IPv4-Adresse des Servers                                |
| `AAAA` | `app` | IPv6-Adresse des Servers (nur wenn der Server eine hat) |

Prüfen auf dem Mac (es kann einige Minuten, selten Stunden dauern, bis die Adresse erscheint):

```bash
host app.<deine-domain>.de
```

## Schritt 3: Am Server anmelden und vorbereiten

```bash
ssh root@<IPv4-Adresse>
```

Ab jetzt laufen alle Befehle **auf dem Server**. Erst alles aktualisieren und Docker installieren:

```bash
apt update && apt upgrade -y
```

```bash
apt install -y docker.io docker-compose-v2 git
```

Dann die Firewall: nur SSH, HTTP und HTTPS offen lassen.

```bash
ufw allow OpenSSH && ufw allow 80/tcp && ufw allow 443 && ufw --force enable
```

Sicherheitsupdates spielt Ubuntu von selbst ein (das ist ab Werk eingeschaltet).

## Schritt 4: VereinsFlow holen

```bash
git clone https://github.com/vereinsflow-cmd/meine-software.git /opt/vereinsflow
```

```bash
cd /opt/vereinsflow
```

## Schritt 5: Einrichten

```bash
bash deploy/einrichten.sh
```

Das Skript fragt nach der Domain, einer Mail-Adresse für Hinweise zum Zertifikat, dem Absender und den Zugangsdaten des Mailservers.
Alle Passwörter und Schlüssel erzeugt es selbst und schreibt alles in die Datei `.env.production`.

**Wichtig:** Zwei Werte daraus gehören zusätzlich in deinen Passwort-Manager – ohne sie lässt sich keine Sicherung öffnen, und nach einem
Umzug könnte sich niemand mit Zwei-Faktor-Anmeldung mehr anmelden:

```bash
grep -E '^(APP_SECRET|BACKUP_PASSPHRASE)=' .env.production
```

## Schritt 6: Kurzbefehl `vf` anlegen

Der volle Docker-Befehl ist lang. Mit dem Kurzbefehl `vf` geht alles Weitere schneller:

```bash
echo "alias vf='docker compose -f /opt/vereinsflow/docker-compose.prod.yml --env-file /opt/vereinsflow/.env.production'" >> ~/.bashrc && source ~/.bashrc
```

## Schritt 7: Starten

```bash
vf up -d --build
```

Beim ersten Mal dauert das 5–10 Minuten. Danach zeigt `vf ps`, was läuft: Alle Dienste sollten `running` bzw. `healthy` sein; `migrate`
mit `exited (0)` ist richtig (er richtet die Datenbank ein und beendet sich).

Im Browser `https://app.<deine-domain>.de/api/health` öffnen – dort muss `{"ok":true}` stehen. Klappt das nicht, helfen
`vf logs proxy` (Zertifikat, Domain) und `vf logs app`.

## Schritt 8: Virenscanner prüfen

Der Virenscanner braucht nach dem Start ein bis zwei Minuten, bis er bereit ist. Dann:

```bash
vf run --rm tools npm run scan:check
```

Erwartet: „Virenscanner unter clamav:3310 arbeitet: harmlose Datei durchgelassen, Testvirus erkannt …“.

## Schritt 9: Erste Sicherung

VereinsFlow sichert jede Nacht um 3 Uhr von selbst. Die erste Sicherung machst du jetzt von Hand und schaust, ob sie da ist:

```bash
vf exec backup vf-backup jetzt
```

```bash
ls -lh /opt/vereinsflow/backups
```

## Schritt 10: Dein Administrator-Konto

```bash
vf run --rm tools npm run admin:create -- --email <deine@adresse.de> --first-name <Vorname> --last-name <Nachname>
```

Der Befehl zeigt einen Link (24 Stunden gültig). Öffne ihn und lege dein Passwort fest. Behandle den Link wie ein Passwort.

## Schritt 11: E-Mail testen

Auf der Anmeldeseite „Passwort vergessen“ wählen und deine Adresse eingeben. Die Mail muss in ein paar Minuten ankommen. Landet sie
im Spam-Ordner: beim Mail-Anbieter **SPF**, **DKIM** und **DMARC** für die Domain einschalten (dort gibt es meist eine Anleitung).

## Schritt 12: Ersten Verein anlegen

Anmelden → „Systemadministration“ → Verein anlegen → dessen Administrator einladen. Der Vereinsadministrator füllt Impressum und
Datenschutzerklärung aus (Platzhalter in eckigen Klammern) und prüft die Vereinseinstellungen.

## Schritt 13: Überwachung einrichten (empfohlen)

Bei einem kostenlosen Überwachungsdienst (z. B. UptimeRobot) die Adresse `https://app.<deine-domain>.de/api/health` alle 5 Minuten
prüfen lassen. Fällt VereinsFlow aus, bekommst du eine Mail.

## Im Alltag

| Was                      | Befehl                                              |
| ------------------------ | --------------------------------------------------- |
| Läuft alles?             | `vf ps`                                             |
| Protokoll der Anwendung  | `vf logs --tail=100 app`                            |
| Wann lief die Sicherung? | `cat /opt/vereinsflow/backups/letzte-sicherung.txt` |
| Sicherung sofort         | `vf exec backup vf-backup jetzt`                    |
| Virenscanner prüfen      | `vf run --rm tools npm run scan:check`              |

**Update auf eine neue Version** – immer erst sichern:

```bash
cd /opt/vereinsflow && vf exec backup vf-backup jetzt
```

```bash
git pull && vf pull --ignore-buildable && vf build --pull && vf up -d
```

**Sicherung zurückspielen** (ersetzt alle Daten durch den Stand der Sicherung – nur im Notfall):

```bash
vf stop app cron
```

```bash
vf run --rm restore <Dateiname aus dem Ordner backups>
```

```bash
vf start app cron
```

Ohne Dateinamen zeigt `vf run --rm restore` die neuesten Sicherungen an. Mehr dazu: [OPERATIONS.md](OPERATIONS.md#datensicherung).
