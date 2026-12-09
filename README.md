# VereinsFlow

Moderne, sichere Vereinsverwaltung als Mehrmandanten-Anwendung (SaaS): **ein Verein = ein Mandant**. Mitglieder, Abteilungen,
Veranstaltungen mit **Anwesenheit**, **Helferschichten** (mit Schutz vor Überbuchung und Doppelbelegung), Aufgaben, Kalender, Nachrichten,
Dokumente und **Finanzen** (Kassenbuch, Rechnungen, Mitgliedsbeiträge) – mit Rollen und Rechten, Änderungsprotokoll und
DSGVO-Funktionen. Oberfläche durchgehend Deutsch, mobil nutzbar, barrierefrei gebaut.

> **Stand:** Das erste Ziel (MVP) ist erreicht und in weiten Teilen darüber hinaus ausgebaut. Ehrlich benannt sind die
> Lücken unter [Bekannte Grenzen](#bekannte-grenzen) – vor allem: Der **DATEV-Export** ist noch nicht mit einer
> Kanzlei erprobt, die **Zwei-Faktor-Anmeldung** ist freiwillig (ein Verein kann sie noch nicht vorschreiben), und eine
> **öffentliche Veranstaltungsseite** fehlt. Für den Betrieb auf einem eigenen Server: [deploy/README.md](deploy/README.md).

## Funktionsumfang

| Bereich                            | Stand     | Kern                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ---------------------------------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Anmeldung, Konto, Einladungen      | fertig    | Sitzungen mit Inaktivitäts- und Höchstdauer, Passwort-Reset, Einladungen per Link, Rate-Limits, Profil und Sitzungsübersicht                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| **Zwei-Faktor-Anmeldung (TOTP)**   | fertig    | Freiwillig je Konto mit Code aus einer Authenticator-App und 10 Wiederherstellungscodes; jeder Code gilt nur einmal, Rate-Limits; zurücksetzen durch den Verein oder den Betreiber                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| **Vereinslogo**                    | fertig    | Eigenes Logo je Verein neben dem Namen (Kopfzeile, Vereinswechsler, Menü, Profil), auf dem gedruckten Helferplan oben rechts; PNG/JPEG/WebP bis 1 MB, Inhalts- und Größenprüfung, sonst Anfangsbuchstaben                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Mandanten, Rollen, Rechte          | fertig    | Superadministrator (Plattform) sowie Vereinsadmin, Vorstand, Abteilungsleiter, Helfer, Mitglied und Kassenprüfer (Finanzen nur ansehen und exportieren); Rechte mit Reichweite Verein / Abteilung / nur eigene Daten                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Mitglieder                         | fertig    | Anlegen, Bearbeiten, Archivieren, Papierkorb, Suche/Filter/Sortierung, CSV-Import mit Vorschau, CSV-Export, Statistik, Notizen, Einwilligungen, Änderungshistorie, Austritt in der App erklären (Verein bestätigt), Telefon- und Geburtstagsliste, Adressetiketten (3 × 8, 2 × 7), Ämter mit Amtszeit und Erinnerung 90 Tage vor dem Ende; Geschlecht (freiwillig), eigene Felder je Verein (Typen, Sichtbarkeit, Filter, Import/Export), Bestandsmeldung an Sportverbände nach Altersgruppe, Geschlecht und Sportart (Druck, CSV); mehrere Mitglieder auf einmal bearbeiten und einladen (Vorschau, Bericht); Mitglieder beantragen Änderungen ihrer Daten und einen Kontowechsel, der Verein gibt frei |
| **Ehrungen**                       | fertig    | Runde Mitgliedsjubiläen (10, 25, 40, 50, 60, 70, 75 Jahre) je Jahr, gerechnet ab dem Eintritt; Druckliste für die Versammlung, CSV-Export, Dashboard-Karte „Jubiläen“                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| **Qualifikationen**                | fertig    | Lizenzen und Nachweise je Mitglied (Übungsleiter- und Trainerlizenz, Erste Hilfe, Juleica, Rettungsschwimmer, Schiedsrichter, Sonstige) mit Nummer, Aussteller und Gültigkeit; Hinweis „läuft in N Tagen ab“ bzw. „abgelaufen“, Rechte wie beim Mitglied                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| **Mitglied werden per QR-Code**    | fertig    | Beitrittslink als QR-Code mit A4-Aushang und begrenzter Zahl an Anmeldungen (beim Einrichten festgelegt); öffentliches Antragsformular (Handy zuerst, Honigtopf, Rate-Limits); Vorstand nimmt an oder lehnt ab – erst dann Mitglied und Einladung per E-Mail; vollständiger Antrag mit Anschrift, Geschlecht, Beitragsart, eigenen Feldern, Erziehungsberechtigten bei Minderjährigen und wahlweise Lastschrift (ADR-0030)                                                                                                                                                                                                                                                                               |
| **Verein einrichten**              | fertig    | Assistent in sechs Schritten für neue Vereine (Vereinsdaten, Logo, Abteilungen, Mitglieder, Vorstand, Abschluss) mit Hinweis im Rahmen bis zum Abschluss; leere lokale Version mit Ersteinrichtung                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Abteilungen und Gruppen            | fertig    | Abteilungen, Gruppen, Leiter, Zuordnung von Mitgliedern                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Veranstaltungen                    | fertig    | Status-Ablauf, Anmeldung mit Limit und Warteliste, Duplizieren, Serientermine, Absage mit Benachrichtigung                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| **Anwesenheit**                    | fertig    | Trainer haken ab, wer da war, entschuldigt oder unentschuldigt fehlte (ohne Gründe); Auswertung je Abteilung, Gruppe und Zeitraum mit CSV-Export; nach 24 Monaten gelöscht                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| **Helferschichten**                | fertig    | Überbuchungs- und Doppelbelegungsschutz (Datenbank-Sperren), Mindestalter, Zuweisung durch Veranstalter, Stundenerfassung, Ampel-Zustände, Druckansicht, CSV-Export, Erinnerungen                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Aufgaben und Checklisten           | fertig    | Aufgaben mit Zuständigen, Fälligkeit, Priorität, Status, Wiederholung (monatlich bis jährlich) und Vorlagen für Vereinspflichten, Erinnerung vor der Frist; Checklisten je Veranstaltung; Papierkorb für Dokumente, Veranstaltungen und Aufgaben (30 Tage)                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Kalender                           | fertig    | Monat, Woche, Tag, Liste; iCal-Export je Termin und persönlicher Kalender-Abo-Link (widerrufbar)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Nachrichten und Benachrichtigungen | fertig    | Chats wie bei WhatsApp je Gruppe (Verein, Abteilung, Teilnehmer, Helfer) – jeder schreibt in seine Gruppen; Entwürfe, Ankündigungen, Rückruf, Lesestatistik, „Nachricht melden“ mit Seite für den Vorstand, Nutzungsregeln vor dem ersten Schreiben; Rundschreiben auch an Mitglieder ohne Konto per E-Mail (mit Abmeldelink) oder Serienbrief nach DIN 5008 mit Etiketten, Zustellübersicht (ADR-0031); Benachrichtigungscenter, E-Mail mit Warteschlange, Push aufs Gerät                                                                                                                                                                                                                              |
| Umfragen und Terminfindung         | fertig    | Umfrage (eine oder mehrere Antworten) oder Terminfindung (ja / vielleicht / nein) an Verein, Abteilung oder Teilnehmer einer Veranstaltung; namentlich oder anonym, Ergebnis sofort / nach eigener Abstimmung / nach dem Ende / nur für den Ersteller; Antwort bis zum Ende änderbar; Hinweis im Dashboard; aus dem besten Termin eine Veranstaltung anlegen; unverbindlich, nicht für Beschlüsse und Wahlen (ADR-0032)                                                                                                                                                                                                                                                                                  |
| Dokumente                          | fertig    | Sicherer Upload (Positivliste, Inhaltsprüfung), Zugriffsstufen, Speicherkontingent, Download nur über geprüfte Route                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| **Hilfe & Support**                | fertig    | Ansprechpartner des Vereins, Meldeformular für Fehler, Fragen und Vorschläge (mit Antwort und Status), durchsuchbare Bedienungsanleitung passend zur Rolle                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Dashboard                          | fertig    | Vier Reiter mit rollenabhängigen Karten (Kennzahlen mit Verlauf, Termine, freie Schichten, Aufgaben, Geburtstage, Jubiläen, Offene Zahlungen, Benachrichtigungen); mit „Anpassen“ selbst einstellbar (ein- und ausblenden, Reihenfolge, Größe)                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Änderungsprotokoll                 | fertig    | Unveränderlich (Datenbank-Trigger), filterbar; sensible Werte nur als „geändert“                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Datenschutz (DSGVO)                | fertig    | Datenexport, Löschantrag mit Bedenkzeit, Einwilligungen, Anonymisierung, Aufbewahrungsfristen je Verein; öffentliche Anleitung „Konto löschen“ (`/konto-loeschen`, ohne Anmeldung – für Google Play)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| **App für Android und iPhone**     | in Arbeit | Installierbar mit eigenem App-Fenster (Manifest `standalone`), sichere Bereiche für Kamera-Aussparung und Home-Indikator, Offline-Seite per Service Worker (speichert keine Daten), Digital Asset Links für die Android-App, **Push-Benachrichtigungen** (Web Push, je Gerät im Profil einschaltbar; ohne Namen und Inhalte). Android-App als Projekt in [`android/`](android/README.md) (Trusted Web Activity, API 36), iPhone-App als Xcode-Projekt in [`ios/`](ios/README.md) (Hülle mit Webansicht, noch ohne Push); die Veröffentlichung in Play Store und App Store folgt                                                                                                                          |
| **Finanzen**                       | im Aufbau | Übersicht („Cockpit“), Kassenbuch mit Belegen, Storno und Umbuchung, Rechnungen („Offene Zahlungen“), Monatsabschluss und Kassensturz, Beiträge mit Familien und Beitragslauf, Spenden erfassen, Kassenbericht, CSV- und DATEV-Export für den Steuerberater, Rolle „Kassenprüfer“ (alles ansehen und exportieren, nichts ändern); weitere Stufen im [Bauplan](docs/ROADMAP.md#finanzen--entwurf)                                                                                                                                                                                                                                                                                                         |

## Technik im Überblick

| Baustein   | Wahl                                                                                                                              |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Framework  | Next.js 16 (App Router, Server Actions, `proxy.ts`), React 19, TypeScript 5.9 (strict)                                            |
| Oberfläche | Tailwind CSS 4, shadcn/ui (Radix), lucide-react, React Hook Form + Zod 4                                                          |
| Datenbank  | PostgreSQL 18, Prisma 7 (Migrationen, UUIDv7, eigene SQL-Migrationen für Prüfregeln und Trigger)                                  |
| Anmeldung  | Eigene Sitzungen (gehashte Token in der Datenbank), Argon2id – begründet in [ADR-0001](docs/adr/0001-eigene-authentifizierung.md) |
| Tests      | Vitest (Unit und Integration gegen echte PostgreSQL), Playwright (Ende-zu-Ende, Desktop und Smartphone)                           |
| Betrieb    | Docker Compose (Entwicklung), Dockerfile (Produktion), GitHub Actions                                                             |

Abweichungen von den üblichen Standardlösungen und ihre Gründe stehen in den [Architekturentscheidungen](docs/adr/README.md)
(z. B. eigene Authentifizierung statt Auth.js, Rate-Limit in PostgreSQL statt Redis, lokale Dateiablage statt S3).

## Schnellstart

Voraussetzungen: **Node.js 22 oder neuer** (entwickelt mit 24), npm, und entweder **Docker** oder das mitgelieferte
Embedded-PostgreSQL.

> **Kurzweg (ohne Docker):** Nach den Schritten 1 und 2 genügt **ein Befehl** – `npm run dev:all`, unter Windows ein
> Doppelklick auf **`Start-VereinsFlow.cmd`**, auf dem Mac auf **`Start-VereinsFlow.command`**. Er startet die Datenbank, legt fehlende Tabellen an (beim allerersten Mal
> auch die Demo-Daten) und startet die Anwendung; der Doppelklick (bzw. `npm run dev:all -- --open`) öffnet zusätzlich den
> Browser. Läuft VereinsFlow schon, wird nichts doppelt gestartet; eine hängende Kopie aus diesem Ordner wird beendet und neu
> gestartet. Was im Fenster steht, landet auch in `.local/start.log`. Das Fenster bleibt offen, solange man VereinsFlow
> benutzt; mit Strg+C wird alles sauber beendet. Die Schritte 3 bis 6 unten beschreiben dasselbe von Hand.

> **Leere Version (wie für einen neuen Verein):** `npm run dev:all -- --leer`, Doppelklick auf
> **`Start-VereinsFlow-leer.command`** (Mac) bzw. **`Start-VereinsFlow-leer.cmd`** (Windows). Ohne Demo-Daten, mit eigener
> Datenbank (`.local/pgdata-leer`, Port 5433), eigenen Dateien und eigenem Build-Ordner auf **Port 3001** – läuft neben der
> Vorschau. Sie beginnt **bei jedem Start wieder ganz leer** (die Daten vom letzten Mal werden gelöscht, auch wenn sie
> noch in einem anderen Fenster läuft). Beim Öffnen legt man unter `/einrichten` Verein und Administrator-Konto an (nur solange es noch kein
> Konto gibt, gesteuert über `FIRST_RUN_SETUP`); danach führt der Assistent „Verein einrichten“ (`/einrichtung`) durch
> Vereinsdaten (Pflicht: Kontakt-E-Mail und Anschrift), Logo, Abteilungen, Mitglieder, Vorstand und Abschluss – bis zum
> Abschluss ist die übrige App für den Administrator gesperrt.

1. **Abhängigkeiten installieren**

   ```bash
   npm install
   ```

2. **Konfiguration anlegen** – die Vorlage enthält Werte für die lokale Entwicklung

   ```bash
   # macOS / Linux
   cp .env.example .env
   ```

   ```powershell
   # Windows (PowerShell)
   Copy-Item .env.example .env
   ```

3. **Datenbank starten** – entweder mit Docker (PostgreSQL und Mailpit für Test-Mails)

   ```bash
   docker compose up -d
   ```

   …oder ohne Docker mit der eingebetteten Datenbank (Fenster offen lassen; Beenden mit Strg+C)

   ```bash
   npm run db:embedded
   ```

4. **Tabellen anlegen**

   ```bash
   npm run db:deploy
   ```

5. **Demo-Daten einspielen** (zwei getrennte Vereine mit Benutzern in allen Rollen)

   ```bash
   npm run db:seed
   ```

6. **Anwendung starten**

   ```bash
   npm run dev
   ```

7. **Anmelden** unter <http://localhost:3000> mit einem der Demo-Zugänge (Passwort: Wert von `SEED_PASSWORD` in `.env`,
   Vorlage: `Vereinsflow-Demo-2026!`):

   | Rolle                               | E-Mail                            |
   | ----------------------------------- | --------------------------------- |
   | Vereinsadmin                        | `admin@demo-verein.local`         |
   | Vorstand                            | `vorstand@demo-verein.local`      |
   | Abteilungsleiter (Fußball)          | `abteilung@demo-verein.local`     |
   | Helfer                              | `helfer@demo-verein.local`        |
   | Mitglied                            | `mitglied@demo-verein.local`      |
   | Kassenprüfer (ohne Mitgliedsprofil) | `kassenpruefer@demo-verein.local` |
   | Mitglied in zwei Vereinen           | `mehrfach@demo-verein.local`      |
   | Vereinsadmin eines anderen Vereins  | `admin@anderer-verein.local`      |
   | Superadministrator (Plattform)      | `superadmin@vereinsflow.local`    |

   Diese Zugänge sind **ausschließlich für die lokale Entwicklung**. Das Seed-Skript verweigert die Ausführung in
   Produktion. Der Superadministrator richtet vor der Systemadministration die Zwei-Faktor-Anmeldung ein (Pflicht für
   Plattform-Administratoren, dafür braucht es eine Authenticator-App).

Mit `docker compose up -d` läuft zusätzlich **Mailpit**: Setze in `.env` `MAIL_TRANSPORT=smtp`, dann erscheinen alle
E-Mails (Einladungen, Passwort-Reset, Erinnerungen) unter <http://localhost:8025>. Mit dem Standard `log` stehen sie in der
Server-Konsole.

**Datenbank zurücksetzen** (löscht alle Daten und spielt die Demo-Daten neu ein): `npm run db:reset`.

### Fehlermeldung „ECONNREFUSED“ oder „Can't reach database server“

Das heißt: **Die Datenbank läuft nicht** (oder nicht dort, wo `DATABASE_URL` in `.env` hinzeigt). Die eingebettete
Datenbank ist ein eigener Prozess, der nur so lange läuft, wie sein Fenster offen ist – nach einem Neustart des Rechners
oder dem Schließen des Fensters ist sie aus. Lösung: `npm run dev:all` (bzw. `Start-VereinsFlow.cmd` / `Start-VereinsFlow.command`) starten; das holt
die Datenbank automatisch hoch. Wer sie lieber einzeln startet: `npm run db:embedded` in einem **eigenen** Fenster
offen lassen (oder `docker compose up -d`) und erst dann `npm run dev` bzw. `npm run db:seed` ausführen.

## Befehle

| Befehl                            | Wirkung                                                                       |
| --------------------------------- | ----------------------------------------------------------------------------- |
| `npm run dev:all`                 | Alles starten: Datenbank + Tabellen + Anwendung (`-- --open`: Browser öffnen) |
| `npm run dev:all -- --seed`       | Wie `dev:all`, spielt dazu die Demo-Daten ein, falls sie fehlen               |
| `npm run dev:all -- --leer`       | Leere Version für einen neuen Verein (Port 3001, eigene Datenbank)            |
| `npm run dev`                     | Nur der Entwicklungsserver (Port 3000; die Datenbank muss schon laufen)       |
| `npm run build` / `npm start`     | Produktions-Build und -Start                                                  |
| `npm run typecheck`               | TypeScript-Prüfung                                                            |
| `npm run lint`                    | ESLint (inkl. Regel zur Mandantentrennung)                                    |
| `npm run format` / `format:check` | Prettier anwenden / prüfen                                                    |
| `npm run test:unit`               | Schnelle Unit-Tests                                                           |
| `npm run test:integration`        | Integrationstests gegen PostgreSQL                                            |
| `npm test`                        | Unit- und Integrationstests                                                   |
| `npm run test:e2e`                | Ende-zu-Ende-Tests im Browser (Desktop und Smartphone)                        |
| `npm run check`                   | Typen, Lint und alle Tests                                                    |
| `npm run db:migrate`              | Neue Migration erstellen und anwenden (Entwicklung)                           |
| `npm run db:deploy`               | Vorhandene Migrationen anwenden (auch Produktion)                             |
| `npm run db:seed` / `db:reset`    | Demo-Daten einspielen / Datenbank zurücksetzen und neu befüllen               |
| `npm run db:studio`               | Datenbank im Browser ansehen                                                  |
| `npm run jobs:run`                | Hintergrundjobs einmal ausführen (Erinnerungen, Mailversand, Aufbewahrung, …) |
| `npm run admin:create`            | Ersten Plattform-Administrator anlegen (Produktion: siehe Betrieb)            |
| `npm run admin:reset-2fa`         | Zwei-Faktor-Anmeldung eines Kontos zurücksetzen (siehe Betrieb)               |
| `npm run test:prod-smoke`         | Rauchtest gegen den Produktions-Build (vorher `npm run build`)                |

## Tests

- **Unit** (`tests/unit`): reine Logik – Berechtigungen, Zeit und Zeitzonen, Schichtregeln, Beitragsberechnung, Dateiprüfung,
  iCal, Zwei-Faktor-Codes (Prüfwerte aus RFC 4226 und 6238), Jubiläen, Architekturregeln.
- **Integration** (`tests/integration`): die Fachdienste gegen eine echte PostgreSQL, je Testdatei eine frische Datenbank.
  Sie prüfen unter anderem Mandantentrennung, Überbuchungs- und Doppelbelegungsschutz (auch bei gleichzeitigen Zugriffen),
  Kassenbuch-Regeln (Storno, Monatsabschluss, Belege), Beitragslauf, Zwei-Faktor-Anmeldung (jeder Code gelingt genau einmal),
  Anwesenheit, Datenexport und -löschung sowie Dateizugriff. Jede
  Testdatei kopiert eine Vorlage-Datenbank (`vf_test_template`), die zu Beginn jedes Laufs neu entsteht – deshalb nie zwei
  Integrationsläufe gleichzeitig gegen dieselbe PostgreSQL starten.
- **Barrierefreiheit** (`tests/e2e/a11y.spec.ts`): axe-core prüft alle Hauptseiten (öffentlich und angemeldet, mehrere Rollen, hell und dunkel,
  geöffneter Dialog) nach WCAG 2.1 A/AA. Das findet nur einen Teil der Probleme – ein Durchgang mit Screenreader und Tastatur bleibt nötig.
- **Ende-zu-Ende** (`tests/e2e`): Playwright startet einen eigenen Server (Port 3100) mit eigener Datenbank `vf_e2e`, die vor
  jedem Lauf neu aufgebaut wird – die Entwicklungsdatenbank bleibt unberührt. Für einen zweiten, gleichzeitigen Lauf aus einem
  anderen Ordner: `E2E_PORT=3400 E2E_DATABASE=vf_e2e_zwei npx playwright test` (die Extra-Datenbank wird danach gelöscht,
  Details in `AGENTS.md`).

Die Tests brauchen einen laufenden PostgreSQL (siehe Schnellstart, Schritt 3). Die Verbindung für die Test-Datenbanken kommt
aus `TEST_DATABASE_ADMIN_URL` (Vorgabe: `postgresql://vereinsflow:vereinsflow@localhost:5432/postgres`).

```bash
npx playwright install chromium     # einmalig: Browser für die E2E-Tests
npm run test:e2e                    # Desktop und Smartphone
npx playwright test --project=mobil
```

Ist Edge oder Chrome bereits installiert, geht es ohne Download: `PLAYWRIGHT_CHANNEL=msedge npm run test:e2e`
(PowerShell: `$env:PLAYWRIGHT_CHANNEL = "msedge"`).

Screenshots der wichtigsten Seiten zur optischen Kontrolle: `SCREENSHOTS=1 npx playwright test screenshots --project=desktop`
(Ergebnis in `.local/screens`).

**Produktions-Rauchtest:** Die E2E-Tests laufen gegen den Dev-Server, dessen Sicherheitsrichtlinie (CSP) großzügiger ist. Was erst im
Produktionsbetrieb auffällt – blockierte Stile oder Skripte, `__Host-`-Cookies, Sicherheits-Header, die Startprüfung der Konfiguration –
prüft ein eigener Lauf gegen den echten Build (eigene Datenbank `vf_prod_smoke`, Port 3300):

```bash
npm run build
npm run test:prod-smoke
```

## Projektstruktur

```text
prisma/            Schema, Migrationen (inkl. SQL-Prüfregeln und Trigger), Seed
src/app/           Seiten und Route Handler (Next.js App Router) – dünn, ohne Fachlogik
src/modules/       Fachlogik je Bereich: service.ts (Regeln), actions.ts (Server Actions), schemas.ts (Zod), components/
src/server/        Infrastruktur: Anmeldung, Mandanten-Kontext, Rechte, Datenbank, Jobs, Mail, Speicher, Datenschutz
src/lib/           Reine Hilfen ohne Server-Abhängigkeit (Datum/Zeit, Formatierung, Dateiprüfung, Schicht-Ampel, …)
src/components/    Wiederverwendbare Oberflächenbausteine (ui = shadcn, shared, layout)
tests/             unit, integration, e2e, prod-smoke
scripts/           Hilfsprogramme: Starter (dev:all), eingebettete Datenbank, Hintergrundjobs, ersten Plattform-Administrator
                   anlegen, Zwei-Faktor-Anmeldung zurücksetzen, Tabellen für Postleitzahlen und Bankleitzahlen erzeugen
docs/              Architektur, Sicherheit, Datenschutz, Betrieb, Roadmap, Entscheidungen
website/           Werbe-Website (statisch, mit eigenen Werkzeugen – siehe website/README.md)
Dockerfile, docker-compose*.yml, .github/   Betrieb (Container) und CI
```

Die Schichten und ihre Regeln (wer was importieren darf) beschreibt [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md); ein
Architekturtest sowie eine ESLint-Regel erzwingen sie.

## Dokumentation

- [Architektur](docs/ARCHITECTURE.md) – Schichten, Mandantentrennung, Rechte, Zeit, Jobs, Fehlerbehandlung
- [Datenmodell](docs/DATA_MODEL.md) – Entitäten und Beziehungen
- [Sicherheit](docs/SECURITY.md) – Schutzmaßnahmen und was nicht abgedeckt ist
- [Datenschutz (DSGVO)](docs/PRIVACY.md) – Datenarten, Fristen, Betroffenenrechte, Cookie-Konzept
- [Betrieb](docs/OPERATIONS.md) – Produktion, Docker, Reverse-Proxy, Virenscan, Cron, Datensicherung, Datenbank-Rollen
- [Server-Tag](deploy/README.md) – Schritt für Schritt auf den eigenen Server (IONOS VPS): Einrichtung, HTTPS mit Caddy, Sicherung, Updates
- [Android-App](android/README.md) – Bauen, Signieren und Testen der App für Google Play
- [Store-Eintrag](docs/store/README.md) – Texte, Grafiken und Formularantworten für Google Play; iPhone als Web-App
- [Oberfläche und Gestaltung](docs/DESIGN.md) – Größen, Farben, Hervorhebungen, Seitenleiste, Ansichten prüfen
- [Verfahrensdokumentation Kassenbuch](docs/VERFAHRENSDOKUMENTATION.md) – wie das Kassenbuch geführt wird (GoBD), für Verein,
  Kassenprüfer und Finanzamt
- [Roadmap](docs/ROADMAP.md) – Bauplan der Finanzen, Zwei-Faktor-Pflicht, App für Android und iPhone mit Push, weitere Ideen
- [Architekturentscheidungen](docs/adr/README.md)
- [Werbe-Website](website/README.md) – Vorschau, Prüfung und Veröffentlichung der Startseite

## Bekannte Grenzen

Diese Punkte sind bekannt und bewusst offen – sie stehen nicht „still“ in der Oberfläche, sondern sind dort als
„in Vorbereitung“ gekennzeichnet oder hier beschrieben:

- **Finanzen** – gebaut sind alle 22 Stufen der Roadmap (Kassenbuch, Rechnungen, Abschluss, Beiträge, Zahlungen, Kontoauszug,
  Lastschrift, Erinnerungen, Spenden mit Zuwendungsbestätigungen, Berichte, Töpfe, „Mein Beitrag“, Aufbewahrung). Dazu kommt der
  **DATEV-Export** (Buchungsstapel je Kalenderjahr): ohne Steuerschlüssel (die Kanzlei setzt sie), nur Kalenderjahr,
  Vorschläge nur für SKR 42; nicht gegen ein echtes DATEV geprüft – vor dem ersten Einsatz mit der Kanzlei testen. Die
  Rolle **Kassenprüfer** sieht alle Finanzen und exportiert sie, ändert aber nichts ([ADR-0025](docs/adr/0025-datev-export-kassenpruefer.md)).
  Dabei gibt es keinen digitalen Prüfvermerk (unterschrieben wird der gedruckte Kassenbericht) und kein vollständiges
  Zählprotokoll des Kassensturzes; jede Person hat genau eine Rolle – wer Kassenprüfer wird, gibt die bisherige ab.
- **Zwei-Faktor-Anmeldung** – freiwillig je Konto; ein Verein kann sie (noch) nicht für alle oder für Administratoren
  vorschreiben. Reine Plattform-Administratoren ohne Verein können sie in der Oberfläche noch nicht einrichten.
- **Öffentliche Veranstaltungsseite** – die Sichtbarkeit „öffentlich“ kennzeichnet Veranstaltungen nur; eine Seite für Gäste
  ohne Anmeldung gibt es noch nicht.
- **Betrieb** – der Produktionsaufbau (Docker Compose mit Virenscan, eingeschränkter Datenbank-Rolle; davor Caddy mit HTTPS,
  tägliche Sicherung per `deploy/sicherung.sh`) wird in der CI bei jeder Änderung gestartet und geprüft, lief aber noch nicht mit
  echten Vereinen. Ein Testserver läuft (vereinfachter Aufbau ohne Virenscan und Sicherung).
- **App und Push-Benachrichtigungen** – VereinsFlow lässt sich als App installieren (Android: „App installieren“, iPhone: „Zum
  Home-Bildschirm“), zeigt ohne Netz eine Offline-Seite und schickt auf Wunsch **Push-Benachrichtigungen** (Web Push mit VAPID, kein
  Firebase): Sie sind je Gerät im Profil einschaltbar, enthalten nie Namen oder Nachrichtentext (nur „Neue Nachricht“ und den Link) und
  laufen erst, wenn der Betreiber `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` und `VAPID_SUBJECT` gesetzt hat. Auf dem iPhone geht Push nur für
  die Web-App auf dem Home-Bildschirm (ab iOS 16.4). Die Android-App ([`android/`](android/README.md), Trusted Web Activity) und die
  iPhone-App ([`ios/`](ios/README.md), Hülle mit Webansicht – dort gibt es noch kein Push) sind als Projekte da, aber noch nicht in den Stores. Ohne Verbindung zeigt die App bewusst keine Daten (nichts wird auf dem Gerät gespeichert). Plan:
  [docs/ROADMAP.md](docs/ROADMAP.md), Betrieb: [docs/OPERATIONS.md](docs/OPERATIONS.md#app-ansicht-android-app-und-iphone) und
  [Push](docs/OPERATIONS.md#push-benachrichtigungen).
- **Konto löschen ohne Anmeldung** – Die öffentliche Seite `/konto-loeschen` erklärt die Löschung in App und Browser. Wer sich nicht
  mehr anmelden kann (oder nur „Kein aktiver Verein“ sieht), kann sie nicht selbst auslösen: Der Verein entzieht dann den Zugang und
  löscht die Mitgliedsdaten, das Konto selbst bleibt aber bestehen. Für solche Anfragen nennt die Seite die Support-Adresse
  (`SUPPORT_EMAIL`, falls gesetzt); ein Werkzeug, mit dem der Betreiber das Konto daraufhin löscht, fehlt noch
  (siehe [docs/PRIVACY.md](docs/PRIVACY.md#kontolöschung)).
- **Rechtstexte** – Impressum und Datenschutzerklärung sind Platzhalter und müssen vom Verein ausgefüllt werden.

## Datenquellen

- **Postleitzahlen und Ortsnamen** („Ort automatisch ergänzen“ in Vereins- und Mitgliedsadressen):
  [GeoNames](https://www.geonames.org), Lizenz [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.de) –
  bereinigt um Großkunden und Ortsteile, erzeugt mit `node scripts/build-postal-codes.mjs` nach
  `src/server/geo/postal-codes-de.json` (liegt der Anwendung bei, keine Anfrage an fremde Dienste). Die Namensnennung
  steht auch im Impressum.
- **Banken und Bankleitzahlen** (Vorschläge im Feld „Bank“ der Finanzen): Quelle: Deutsche Bundesbank,
  [Bankleitzahlendatei](https://www.bundesbank.de/de/aufgaben/unbarer-zahlungsverkehr/serviceangebot/bankleitzahlen/download-bankleitzahlen-602592)
  (gültig vom 07.09.2026 bis 06.12.2026) – erzeugt mit `node scripts/build-bank-codes.mjs` nach
  `src/server/banks/bank-codes-de.json` (liegt der Anwendung bei). Bezeichnungen und Orte bleiben unverändert; ausgewählt
  werden nur gültige, nicht technische Bankleitzahlen. Die Bundesbank gibt die Datei viermal im Jahr neu heraus (gültig ab
  Anfang März, Juni, September und Dezember) – ab diesem Tag das Skript erneut ausführen; es passt die Gültigkeit hier, im
  Impressum und in `src/server/banks/bank-codes.ts` selbst an. Die Quellenangabe steht auch im Impressum.
- **Fotos der Abteilungskarten** (Fußball, Handball, Badminton, Tennis, Tischtennis, Dart, Volleyball, Basketball):
  [Unsplash](https://unsplash.com), [Unsplash-Lizenz](https://unsplash.com/de/lizenz) – Fotografen und Bearbeitung in
  [`docs/THIRD-PARTY-NOTICES.md`](docs/THIRD-PARTY-NOTICES.md). Liegen der Anwendung bei (`public/bilder/abteilungen/`),
  kein Abruf bei Unsplash.

## Lizenz

Noch nicht festgelegt.
