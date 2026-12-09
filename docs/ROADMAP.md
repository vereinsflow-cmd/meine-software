# Roadmap

Stand nach der ersten großen Ausbaustufe. Reihenfolge = Empfehlung; jeder Punkt lässt sich einzeln umsetzen, weil die Fachdienste vom
Web-Rahmen getrennt sind (siehe [ARCHITECTURE.md](ARCHITECTURE.md#erweiterbarkeit)).

## Zuerst empfohlen

| Vorhaben                            | Warum                                                                        | Schon vorbereitet                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ----------------------------------- | ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Zwei-Faktor-Pflicht je Verein**   | Ein Verein soll sie für Administratoren (oder alle) vorschreiben können      | Zwei-Faktor-Anmeldung (TOTP) seit 14.10.2026 freiwillig je Konto; `totpEnabledAt` zeigt, wer sie eingeschaltet hat                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| **Öffentliche Veranstaltungsseite** | „Öffentlich“-Veranstaltungen sollen auf der Vereins-Webseite verlinkbar sein | `Event.visibility = PUBLIC`; Kalender-Export je Termin                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| **Finanzen** (siehe unten)          | Beiträge und Kasse sind der nächste große Verwaltungsaufwand                 | Rechnungen; alle 22 Stufen gebaut (Kassenbuch, Belege, Abschluss, Beiträge, Familien, Beitragslauf, Zahlungen, Kontoauszug mit Vorschlägen, Lastschrift mit Mandaten, SEPA-Datei und Rücklastschriften, Erinnerungen und Mahnungen, Spenden mit Zuwendungsbestätigungen, Kassenbericht und Export als CSV und im DATEV-Format, Töpfe je Abteilung und Veranstaltung, Reiter „Finanzen“ im Dashboard, „Mein Beitrag“ für Mitglieder, Bereinigen nach Ablauf der Aufbewahrungsfrist, Standardrolle „Kassenprüfer“ – ansehen und exportieren, nichts ändern); offen: digitaler Prüfvermerk |

## Zuletzt umgesetzt (06.12.2026)

- **Exportrecht für Abteilungsleiter:** Die Standardrolle Abteilungsleiter lädt Mitgliederliste, Ehrungen und
  Bestandsmeldung als CSV – nur für die eigenen Abteilungen, protokolliert; bestehende Vereine per Daten-Migration
  ([ADR-0028](adr/0028-eigene-felder-bestandsmeldung.md), Nachtrag).
- **Umfragen und Terminfindung:** neuer Bereich „Umfragen“ – Umfrage mit einer oder mehreren Antworten oder Terminfindung
  mit ja / vielleicht / nein; an den ganzen Verein, eine Abteilung oder die Teilnehmer einer Veranstaltung; namentlich oder
  anonym, Ergebnis sofort, nach eigener Abstimmung, nach dem Ende oder nur für den Ersteller; Hinweis im Dashboard,
  Benachrichtigung, aus dem besten Termin eine Veranstaltung anlegen; neues Recht „Umfragen erstellen“
  ([ADR-0032](adr/0032-umfragen-terminfindung.md)).
- **Rundschreiben auch an Mitglieder ohne Konto:** beim Verfassen per E-Mail (Mail-Warteschlange, Absender „Verein über
  VereinsFlow“, Antworten an den Verein, Abmeldelink, kein Tracking) und/oder als Serienbrief nach DIN 5008 Form B mit
  Etiketten; Zustellübersicht je Nachricht; Abmeldung am Mitglied sichtbar und änderbar
  ([ADR-0031](adr/0031-rundschreiben-ohne-konto.md)).
- **Vollständiger Beitrittsantrag:** Anschrift, Geschlecht, Beitragsart, eigene Felder, Bestätigung der Satzung; bei
  Minderjährigen Erziehungsberechtigte mit Bestätigung; Lastschrift schon im Antrag (Vereinseinstellung, Standard aus);
  beim Annehmen wird alles ins Mitglied übernommen, Mandat und Beitragsangaben mit Finanzrecht sofort, sonst bereit für die
  Kasse ([ADR-0030](adr/0030-vollstaendiger-beitrittsantrag.md)).
- **Mehrere Mitglieder auf einmal, Selbstpflege:** Auswahl in der Mitgliederliste mit Aktionsleiste (Abteilung, Status,
  Beitragsart, eigenes Feld, Einladung, Etiketten, CSV), Vorschau und Bericht; Mitglieder beantragen Änderungen an
  Anschrift, Kontakt, Geschlecht und eigenen Feldern sowie einen Kontowechsel für die Lastschrift, der Verein gibt frei
  ([ADR-0029](adr/0029-sammelbearbeitung-selbstpflege.md)).
- **Geschlecht, eigene Felder, Bestandsmeldung:** freiwilliges Feld „Geschlecht“; eigene Mitgliederfelder je Verein (Text,
  Zahl, Datum, Ja/Nein, Auswahl; Sichtbarkeit, Filter, Import/Export); Bestandsmeldung an Landessportbund/Fachverband nach
  Altersgruppe, Geschlecht und Sportart mit Druck und CSV ([ADR-0028](adr/0028-eigene-felder-bestandsmeldung.md)).
  Nachtrag: Abteilungsleiter sehen die Meldung für ihre eigenen Abteilungen; archivierte Mitglieder ohne Austrittsdatum
  zählen nicht mit.
- **Papierkorb, Ämter, Melden:** Papierkorb für Dokumente, Veranstaltungen und Aufgaben (wiederherstellen, nach 30 Tagen
  endgültig); Ämter mit Amtszeit und Erinnerung 90 Tage vorher; wiederkehrende Aufgaben mit Vorlagen und Erinnerung vor der
  Frist; „Nachricht melden“ und Nutzungsregeln im Chat ([ADR-0027](adr/0027-papierkorb-aemter-melden.md)).
- **GiroCode, Austritt in der App, Listen:** QR-Code zum Überweisen unter „Mein Beitrag“ und auf Erinnerungsbriefen; Mitglieder
  erklären den Austritt selbst (Verein stellt Termin und Frist ein und bestätigt); Telefonliste, Geburtstagsliste,
  Teilnehmerliste und Adressetiketten (3 × 8, 2 × 7) zum Drucken bzw. als CSV ([ADR-0026](adr/0026-girocode-austritt-listen.md)).
  Die Demo zeigt den GiroCode (Kassenbuch mit Beispiel-IBAN und offenen Beiträgen im Seed).

## Davor umgesetzt (05.12.2026)

- **Startklar für den Betrieb:** Virenscan (ClamAV) für jeden Upload – bei Fund oder Ausfall wird nichts gespeichert –, eine
  Datenbank-Rolle der Anwendung nur mit Zeilenrechten, Protokoll-Rotation und Sicherheitsupdates (Next.js, React, Prisma). Zusammen
  mit dem Server-Paket [deploy/](../deploy/README.md) (Einrichtungsskript, Caddy mit HTTPS, tägliche Sicherung, Updates) startet die
  CI den kompletten Produktionsaufbau bei jeder Änderung – samt Sicherung und Wiederherstellung.

## Davor umgesetzt (14.10.2026)

- **Zwei-Faktor-Anmeldung (TOTP):** freiwillig je Konto unter „Mein Profil“, mit 10 Wiederherstellungscodes; zurücksetzen kann sie der
  Vereinsadministrator, bei Plattform-Administratoren und Personen in mehreren Vereinen nur der Betreiber (`npm run admin:reset-2fa`).
  Einzelheiten in [SECURITY.md](SECURITY.md#anmeldung-und-sitzungen). **Offen:** die Pflicht je Verein (siehe oben). Plattform-Administratoren
  richten sie seit 05.12.2026 unter „Mein Konto“ der Systemadministration ein – auch ohne Verein, und für sie ist sie Pflicht.
- **Anwesenheit:** Trainer haken ab einer Stunde vor Beginn ab, wer da war, wer entschuldigt und wer unentschuldigt fehlte – getrennt von
  Zu- und Absagen, bewusst ohne Gründe. Auswertung mit CSV-Export unter „Veranstaltungen“ → „Anwesenheit“, die eigene Anwesenheit auf
  der Mitgliedsseite; gelöscht 24 Monate nach dem Termin (siehe [PRIVACY.md](PRIVACY.md#welche-daten-wozu)).
- **Ehrungen:** runde Mitgliedsjubiläen (10, 25, 40, 50, 60, 70, 75 Jahre) je Jahr unter „Mitglieder“ → „Ehrungen“, gerechnet ab dem
  Eintrittsdatum, mit Druckliste, CSV-Export und Dashboard-Karte „Jubiläen“. Offen: eigene Stufen je Verein.

## Weitere Vorhaben

- **Bestandsmeldung als Verbandsdatei:** Export im Format des jeweiligen Meldeportals (z. B. die DOSB-Bestandsdaten-XML-
  Schnittstelle) statt nur CSV und Druck (ADR-0028).
- **Nachrichten planen:** Versand zu einem späteren Zeitpunkt (`MessageStatus.SCHEDULED` existiert; es fehlt der Job und die Auswahl im Formular).
- **Dokumentordner:** Das Modell `DocumentFolder` besteht; die Oberfläche nutzt bisher Kategorien.
- **E-Mail-Adresse ändern** mit Bestätigung (Token-Typ `EMAIL_CHANGE` besteht).
- **Löschanfragen ohne Anmeldung:** Wer sich nicht mehr anmelden kann, schreibt an `SUPPORT_EMAIL` (so steht es auf `/konto-loeschen`). Es
  fehlt ein Werkzeug für den Betreiber – etwa `npm run account:delete -- --email …` wie `admin:create` –, das daraufhin einen regulären
  Löschantrag anlegt (Bedenkzeit, E-Mail an die Adresse, Prüfung auf den letzten Administrator) und so dieselbe Löschung auslöst.
- **Eigene Rollen** in der Oberfläche definieren (das Datenmodell trennt Rollen und Rechte bereits je Verein; die Oberfläche zeigt bisher die Standardrollen und lässt Benutzer ihnen zuordnen).
- **Helferschichten:** Schicht-Vorlagen und wiederkehrende Schichten, Tausch zwischen Helfern, Warteliste je Schicht, Jahresbericht Helferstunden.
- **App für Android und iPhone** (entschieden, in drei Stufen): Die App ist die Web-Anwendung selbst – kein zweiter Programmstand, keine
  eigene Schnittstelle. Rechte, Mandantentrennung, Sitzungsregeln und Protokoll gelten dadurch unverändert.
  1. **Installierbar und app-tauglich** – _umgesetzt (29.09.2026)_: Manifest `display: "standalone"`, sichere Bereiche (Kamera-Aussparung,
     Home-Indikator), Service Worker mit Offline-Seite (speichert keine Daten), `/.well-known/assetlinks.json` für die Android-App
     (siehe [OPERATIONS.md](OPERATIONS.md#app-ansicht-android-app-und-iphone)).
  2. **Android-App** als Trusted Web Activity (Bubblewrap, Paket `com.vereinsflow.app`), lädt `https://vereins-flow.app`; im Play Store.
     Die dafür verlangte öffentliche Seite zur Kontolöschung (`/konto-loeschen`, Link für die Play Console) ist _umgesetzt (30.09.2026)_
     (siehe [PRIVACY.md](PRIVACY.md#kontolöschung)).
  3. **Push-Benachrichtigungen** – _umgesetzt (30.09.2026)_: Standard-Web-Push mit VAPID (Paket `web-push`, kein Firebase) zusätzlich zu Benachrichtigungscenter und
     E-Mail. `Notification` bleibt die einzige Quelle; ein Versandkanal mehr, nicht ein zweites System. Die Nachricht enthält **keine**
     Personendaten, Namen oder Inhalte – nur einen kurzen, allgemeinen Text und den internen Pfad (sie erscheint auf dem Sperrbildschirm und
     läuft über den Push-Dienst des Browser-Herstellers). Auf dem iPhone ab iOS 16.4 für die Web-App auf dem Home-Bildschirm.
     Umgesetzt: Tabelle `PushSubscription` je Gerät, `Notification.pushStatus`, Job `push` (Wiederholung, Bereinigung erloschener Abos), Schalter im
     Profil, Service Worker, Format „Declarative Web Push“ (iOS 18.4+); Betrieb: [OPERATIONS.md](OPERATIONS.md#push-benachrichtigungen), Datenschutz:
     [PRIVACY.md](PRIVACY.md#cookie-konzept). Noch offen: Gruppierung/Ersetzen mehrerer Meldungen, Push-Einstellungen je Art der Benachrichtigung.

  Auf dem iPhone gibt es die Web-App auf dem Home-Bildschirm und – als Xcode-Projekt unter `ios/`, noch nicht im App Store – eine Hülle mit Webansicht ([ios/README.md](../ios/README.md)); ihr fehlt noch Push über Apples Dienst (APNs). In der App gibt
  es keine Preise und keine Kauflinks. Erst für eine **native** App (eigene Oberfläche statt Web-Anwendung) bräuchte es einen versionierten
  API-Zugang mit Token-Anmeldung, der denselben `TenantContext` aufbaut.

- **Mehrsprachigkeit:** Die Oberfläche ist Deutsch (Zeichenketten stehen im Code). Für weitere Sprachen müssen sie in Sprachdateien wandern.
- **Barrierefreiheit von Hand prüfen:** ein Durchgang mit Screenreader (NVDA, VoiceOver) und ausschließlich mit der Tastatur. Die automatische Prüfung (axe, WCAG 2.1 A/AA) läuft bereits in den E2E-Tests (`tests/e2e/a11y.spec.ts`), findet aber nur einen Teil der Probleme.
- **Beobachtbarkeit:** strukturierte Protokolle, Metriken (Anfragen, Jobdauer, Warteschlangen), Fehlerberichte.
- **Vereinsdaten-Export** (Umzug zu einem anderen Anbieter, Kündigung) als vollständiger, maschinenlesbarer Export je Verein.
- **Zeilensicherheit (Row-Level-Security)** in PostgreSQL als vierte Schicht der Mandantentrennung (siehe [ADR-0002](adr/0002-mandantentrennung.md)).

## Finanzen – Entwurf

Ziel: Mitgliedsbeiträge, Kassenbuch und Spendenbescheinigungen, mandantenfähig und revisionssicher. **Umgesetzt:** Eingangsrechnungen
(Modell `Invoice` zu einem Dokument) mit Betrag, Fälligkeit und „bezahlt“ samt Dashboard-Karte „Offene Zahlungen“ (27.09.2026); seit
04.10.2026 der eigene Bereich **Finanzen** mit Übersicht („Cockpit“), **Kassenbuch** (Konten, Kategorien mit Bereich, Buchungen mit
Aufteilung, Storno/Korrektur, Umbuchung, Barkasse nie im Minus – Regeln in der Datenbank, siehe
[ADR-0010](adr/0010-finanzen-kassenbuch.md)) und Rechnungsliste (siehe [DESIGN.md](DESIGN.md#finanzen-cockpit)); dazu **Belege** an
Buchungen (Datei oder Eigenbeleg, 8 Jahre gesperrt, Filter „Ohne Beleg“), bezahlte Rechnungen „Ins Kassenbuch“, **Monatsabschluss**
mit Checkliste und verketteter Prüfsumme, **Kassensturz** mit Zählhilfe sowie Konten und Kategorien verwalten; **Beiträge**: Beitragsarten
mit Sätzen „ab“, Ermäßigungen/Befreiungen, Zahler, **Familien** mit Familienbeitrag und „Wer zahlt was“ tagesgenau ([ADR-0011](adr/0011-mitgliedsbeitraege.md)); **Beitragslauf** in drei
Schritten (Prüfen, Vorschau, Erstellen) mit Nummern, Nachlauf, „rückgängig“ und „Offene Beiträge“ ([ADR-0012](adr/0012-beitragslauf.md)); **Spenden, Teil 1** (07.10.2026,
Etappe 15): Seite „Spenden-Cockpit“, Spender (Mitglieder und andere), Geldspenden als Zeile im Kassenbuch, Sach- und Aufwandsspenden mit
Nachweisen, Spendendose, „Als Spende kennzeichnen“, Status der Bestätigung je Spende, Listen „Alle Spenden“ und „Spender“, Finanzamt-Angaben
und Beleg für den vereinfachten Nachweis bis 300 € ([ADR-0013](adr/0013-spenden.md)); **Spenden, Teil 2** (29.11.2026, Etappe 16):
Zuwendungsbestätigungen nach den amtlichen Mustern (Geld/Aufwand, Sach, Sammelbestätigung) mit lückenlosen Nummern, unveränderlichem
Doppel, Druckansicht, Zweitschrift und Storno ([ADR-0018](adr/0018-zuwendungsbestaetigungen.md)); das maschinelle Verfahren ohne
eigenhändige Unterschrift folgt später. Der weitere Bauplan
(22 Stufen: Beiträge, Beitragslauf, Kontoauszug und automatische Zuordnung, Lastschrift, Rücklastschriften,
Erinnerungen, Spenden und Zuwendungsbestätigungen, Berichte, Export, Töpfe, „Mein Beitrag“, Aufbewahrung) ist gebaut – zuletzt die
Aufbewahrungsroutine (29.11.2026, Etappe 22): nach Ablauf der Frist bereinigen statt löschen, Anhalten mit Grund, Fristen je Jahr auf der
Seite „Abschluss“ ([ADR-0022](adr/0022-aufbewahrung.md)). Der Rest dieses Entwurfs hält die Entscheidungen fest, damit sie später
nicht neu erfunden werden. Rechnungen sind dabei ausdrücklich **keine** Buchungen: Sie lassen sich ändern und auf „wieder offen“ setzen; das
Kassenbuch mit Stornoregel und Abschlusssperre übernimmt bezahlte Rechnungen auf Knopfdruck („Ins Kassenbuch“) als Buchung mit Beleg.

### Grundregeln

- **Geld = ganze Cent** (`Int`/`BigInt`), Währung EUR, nie Fließkommazahlen. Steuersätze und Rundung sind explizit.
- **Nur hinzufügen, nicht ändern:** Buchungen werden nicht überschrieben, sondern durch **Gegenbuchung** (Storno) korrigiert. Ein
  Abschluss (Monat/Jahr) sperrt den Zeitraum per Datenbank-Trigger – wie beim Änderungsprotokoll.
- **Mandantenbezogen** wie alles andere: `clubId`, zusammengesetzte Fremdschlüssel, Eintrag in `MODEL_SCOPE`.
- **Eigene Rechte** (`finance:read`, `finance:manage`, `finance:export`) statt `club:update` – so kann der Kassenwart ohne Vereinsadministrator arbeiten.
- **Alles protokolliert** (`finance.*`-Aktionen im Änderungsprotokoll); Bankdaten (IBAN) **verschlüsselt** gespeichert (Schlüssel aus `APP_SECRET`, dasselbe Verfahren wie für Zwei-Faktor-Geheimnisse).
- **Aufbewahrungspflichten gehen vor Löschung:** Buchungsbelege müssen (in Deutschland i. d. R. 10 Jahre) aufbewahrt werden. Ein Löschantrag führt dann zur
  **Sperrung** der betroffenen Finanzdaten bis zum Fristende statt zur Löschung (Art. 17 Abs. 3 lit. b DSGVO); die Anonymisierung muss das berücksichtigen.

### Modelle (Vorschlag)

| Modell            | Inhalt                                                                                                                                 |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `FeeType`         | Beitragsart: Name, Betrag (Cent), Intervall (einmalig, monatlich, vierteljährlich, jährlich), optional Abteilung, Altersbereich, aktiv |
| `MemberFee`       | Zuordnung Mitglied ↔ Beitragsart mit Gültigkeitszeitraum, abweichendem Betrag und Begründung (Ermäßigung)                              |
| `Charge`          | Forderung: Mitglied, Beitragsart, Zeitraum, Betrag, Fälligkeit, Status (offen, bezahlt, storniert, ausgebucht), Nummer                 |
| `Payment`         | Zahlungseingang: Betrag, Datum, Weg (Überweisung, Lastschrift, bar), Verwendungszweck, Zuordnung zu Forderungen                        |
| `SepaMandate`     | Lastschriftmandat: Mandatsreferenz, Unterschriftsdatum, IBAN (verschlüsselt), Status                                                   |
| `LedgerAccount`   | Kostenstelle/Konto: Art (Einnahme/Ausgabe), optional Abteilung oder Veranstaltung                                                      |
| `LedgerEntry`     | Buchung: Datum, Betrag, Konto, Text, Gegenpartei, Beleg (`Document`), Bezug zu Veranstaltung/Abteilung, Stornoverweis, gesperrt bis    |
| `DonationReceipt` | Zuwendungsbestätigung: Spender, Betrag, Datum, Nummer, Art                                                                             |

Beiträge nach Abteilung und Altersgruppe ergeben sich aus den vorhandenen Daten (Abteilungszugehörigkeit, Geburtsdatum am Berliner Tag). Der
Beitragslauf ist kein Job, sondern startet von Hand (Prüfen, Vorschau, Erstellen) unter einer Sperre des Vereins und mit Idempotenz-Schlüssel (u. a. Zeitraum und Prüfwert der Vorschau); kein Tag wird zweimal berechnet – ein doppelter Lauf erzeugt keine doppelten Beiträge ([ADR-0012](adr/0012-beitragslauf.md)).

### Umsetzungsschritte

1. Rechte, Modelle, Migration (Trigger für Abschlusssperre und Stornoregel), `MODEL_SCOPE`, Audit-Labels. **Erledigt;** das Recht
   `finance:export` ist angelegt und wird mit dem Export (Schritt 5) genutzt.
2. Beitragsarten und Zuordnung; Beitragslauf mit Vorschau (wie beim CSV-Import: erst zeigen, dann ausführen). **Erledigt**
   ([ADR-0011](adr/0011-mitgliedsbeitraege.md), [ADR-0012](adr/0012-beitragslauf.md)).
3. Zahlungseingang erfassen und zuordnen; offene Posten; Erinnerungsschreiben (Vorlage, per Nachricht/E-Mail). **Erledigt:**
   Liste „Offene Beiträge“, Zahlungen mit Teilzahlung, Guthaben und Storno ([ADR-0014](adr/0014-zahlungen.md)),
   Kontoauszug (camt.053/CSV) mit Vorschlägen und Abgleich ([ADR-0015](adr/0015-kontoauszug.md)), Erinnerungen und Mahnungen
   per E-Mail oder Brief, Mahngebühr und Ausbuchen ([ADR-0017](adr/0017-erinnerungen.md)).
4. Kassenbuch mit Belegen (vorhandene Dokumentenablage, neue Zugriffsstufe „Nur Finanzen“). **Erledigt**
   ([ADR-0010](adr/0010-finanzen-kassenbuch.md)).
5. SEPA-Lastschriftdatei (pain.008) und CSV/DATEV-Export; Jahresübersicht je Abteilung/Veranstaltung. **Erledigt:**
   Lastschrift mit Mandaten, Einzug, SEPA-Datei, Vorabankündigung und Rücklastschriften ([ADR-0016](adr/0016-lastschrift.md)),
   Kassenbericht je Jahr mit Bereichen, Abteilungen und Veranstaltungen sowie Buchungsjournal als CSV
   ([ADR-0019](adr/0019-berichte-export.md)), DATEV-Buchungsstapel je Kalenderjahr mit Kontonummern an Konten und
   Kategorien ([ADR-0025](adr/0025-datev-export-kassenpruefer.md)).
6. Zuwendungsbestätigungen. **Erledigt:** Spenden erfassen (Teil 1, [ADR-0013](adr/0013-spenden.md)) und die Bestätigungen als
   A4-Druckansicht nach amtlichem Muster (Teil 2, [ADR-0018](adr/0018-zuwendungsbestaetigungen.md)), nicht als PDF.
7. Tests wie bei den Schichten: Mandantentrennung, parallele Buchungen, Abschlusssperre, Rundung, Aufbewahrung vs. Löschantrag.

## Bekannte Grenzen (Stand heute)

- Finanzen bisher mit Kassenbuch, Rechnungen, Beiträgen, Zahlungen, Kontoauszug, Lastschrift, Erinnerungen und Spenden samt Zuwendungsbestätigungen, Kassenbericht, CSV- und DATEV-Export und Aufbewahrungsroutine (DATEV ohne Steuerschlüssel, nur Kalenderjahr, noch nicht mit einer Kanzlei erprobt) und der Rolle „Kassenprüfer“ (ohne digitalen Prüfvermerk und ohne vollständiges Zählprotokoll), Zwei-Faktor-Anmeldung nur freiwillig, keine öffentliche Veranstaltungsseite – siehe oben.
- App: installierbar, mit Offline-Seite und Push-Benachrichtigungen (Web Push, Einrichtung durch den Betreiber nötig); die Android-App und die iPhone-App gibt es als Projekte (`android/`, `ios/`), in den Stores sind sie noch nicht; ohne Verbindung zeigt die App bewusst keine Daten. Push ist je Gerät ein- oder ausgeschaltet, nicht je Art der Benachrichtigung; auf dem iPhone geht es nur für die Web-App auf dem Home-Bildschirm, in der iPhone-App (`ios/`) noch gar nicht.
- Ein echter Betrieb mit Vereinen steht noch aus: Der Produktionsaufbau (Docker Compose mit Virenscan und eingeschränkter
  Datenbank-Rolle, davor Caddy mit HTTPS, Sicherung per `deploy/sicherung.sh`) wird in der CI bei jeder Änderung gestartet und
  geprüft; ein Testserver läuft bisher im vereinfachten Aufbau (Anleitung für den Server: [deploy/README.md](../deploy/README.md)).
- Die Oberfläche ist nur Deutsch; Zeiten stets in `Europe/Berlin` (auch für Vereine in anderen Zeitzonen).
- Die Barrierefreiheit ist beim Bau berücksichtigt (Beschriftungen, Tastatur, Fokus, Fehlertexte, Farbe nie als einziger Hinweis) und wird automatisch mit axe
  geprüft (WCAG 2.1 A/AA, hell und dunkel, keine Verstöße auf den Hauptseiten). Ein Durchgang mit Screenreader und reiner Tastaturbedienung ist **nicht** erfolgt.
- E-Mails (Text und schlichtes HTML) gibt es nur auf Deutsch.
- Suche ist eine einfache Teilstring-Suche (kein Volltextindex); bei sehr großen Datenbeständen wäre ein Index (`pg_trgm`) sinnvoll.
