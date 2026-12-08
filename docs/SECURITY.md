# Sicherheit

Dieses Dokument beschreibt, **was** VereinsFlow schützt, **wo** das im Code geschieht und **was nicht** abgedeckt ist. Die Tests
sind Teil der Zusicherung: Wo „getestet“ steht, gibt es einen automatischen Test, der bei einer Verschlechterung fehlschlägt.

Sicherheitslücken bitte **nicht** öffentlich melden, sondern vertraulich an die Betreiber (Kontakt: siehe Impressum der
Installation).

## Schutzziele und Bedrohungen

| Bedrohung                                                    | Gegenmaßnahme                                                                                                             | Abschnitt                                           |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Ein Verein sieht oder ändert Daten eines anderen (IDOR)      | Kontext aus der Sitzung, gefilterter Datenbank-Client, zusammengesetzte Fremdschlüssel; „nicht gefunden“ statt „verboten“ | [Mandanten](#mandantentrennung)                     |
| Rechteausweitung innerhalb eines Vereins                     | Rechte mit Reichweite, Prüfung immer im Dienst, Rollen serverseitig                                                       | [Rechte](#rechte)                                   |
| Passwort erraten / Konto übernehmen                          | Argon2id, Passwortregeln, Rate-Limits je Konto und IP, konstante Antwortzeit, keine Konto-Aufzählung, Zwei-Faktor (TOTP)  | [Anmeldung](#anmeldung-und-sitzungen)               |
| Sitzung stehlen oder fixieren                                | Zufallstoken, nur Hash gespeichert, `HttpOnly`/`Secure`/`__Host-`, Inaktivitäts- und Höchstdauer                          | [Anmeldung](#anmeldung-und-sitzungen)               |
| Fremde Seite löst Aktionen im Namen des Benutzers aus (CSRF) | `SameSite=Lax`, Herkunftsprüfung, Server Actions mit eingebautem Schutz                                                   | [Web](#webangriffe)                                 |
| Skripteinschleusung (XSS)                                    | React-Escaping, keine `innerHTML`-Nutzung, CSP mit Nonce, Nachrichten nur als Text                                        | [Web](#webangriffe)                                 |
| SQL-Einschleusung                                            | Nur Prisma mit Parametern; Roh-SQL nur mit gebundenen Werten; unsichere Varianten im Tenant-Client gesperrt               | [Web](#webangriffe)                                 |
| Schädliche oder getarnte Uploads                             | Positivliste, Inhaltsprüfung, zufälliger Speicherort, Download nur als Anhang mit `nosniff` und `sandbox`                 | [Uploads](#uploads)                                 |
| Missbrauch durch Massenanfragen                              | Rate-Limits (Anmeldung, Reset, Einladung, Upload, Export, Support-Meldung, Beitrittsantrag, Cron, Kalender-Feed)          | [Rate-Limits](#rate-limits)                         |
| Zugang über den öffentlichen Beitrittslink (QR-Code)         | Link ist kein Zugangsschlüssel; Zugang erst nach Bestätigung durch den Vorstand; Honigtopf, Rate-Limits, erneuerbar       | [Beitritt](#öffentliches-beitrittsformular-qr-code) |
| Manipulation des Protokolls                                  | Datenbank-Trigger: Änderungsprotokoll ist unveränderlich                                                                  | [Protokoll](#protokoll-und-nachvollziehbarkeit)     |
| Unsichere Konfiguration in Produktion                        | Start verweigert bei Platzhalter-Geheimnissen, `http://` oder Mail-Transport ≠ `smtp`                                     | [Betrieb](#konfiguration-und-geheimnisse)           |
| Datenabfluss über Logs                                       | Keine Personendaten, Passwörter oder Token in Logs; IP nur gekürzt gespeichert                                            | [Logs](#logs-und-fehler)                            |

## Mandantentrennung

Ausführlich in [ARCHITECTURE.md](ARCHITECTURE.md#mandantentrennung-das-wichtigste). Kurz: drei Schichten (Kontext, gefilterter Client,
zusammengesetzte Fremdschlüssel). **Getestet** in jedem Fachbereich mit zwei Vereinen (`tests/integration/*.test.ts`,
`tests/unit/tenant-scope.test.ts`) und Ende-zu-Ende (Nachrichten, Dokumente, Veranstaltungen, Mitglieder anderer Vereine → 404).

## Rechte

- Rechte-Katalog und Standardrollen: `src/server/permissions/`. Reichweiten: Verein, Abteilung, eigene Daten.
- Serverseitig in **jedem** Dienst (`assertCan`); Listen werden über `scopeFilter` von vornherein eingeschränkt.
- Abteilungsleiter verwalten nur Objekte ihrer Abteilung, Hochladende nur ihre eigenen Dokumente (Beispiel für einen echten Fund
  aus den Tests: Ein pauschales „Leitung verwalten“ hätte Abteilungsleitern erlaubt, fremde Leitungen zu entfernen – jetzt je Abteilung geprüft).
- **Nachrichten:** `messages:send` hat jede Rolle, die Reichweite entscheidet: Verein = jede Gruppe, Abteilung = die geleiteten
  Abteilungen und deren Veranstaltungen – jeweils auch als Ankündigung und per E-Mail. Außerdem schreibt **jede** Rolle (auch OWN:
  Helfer, Mitglied) in Gruppen, zu denen sie selbst gehört, dort aber nur einfache Nachrichten (ohne Ankündigung und E-Mail) und
  höchstens 30 je Stunde (Entwürfe: 100 Speichervorgänge je Stunde). Geprüft wird beim Speichern und erneut beim Senden anhand der
  echten Zugehörigkeit (dieselbe Abfrage wie für die Empfänger). Alle gesendeten Nachrichten (Lesestatistik, Rückruf) verwaltet nur
  der Verein; alle anderen nur ihre eigenen.
- **Finanzen:** Beträge und offene Zahlungen nur mit `finance:read`, Rechnungen erfassen/ändern/als bezahlt markieren nur mit
  `finance:manage` (Standard: Vereinsadministrator und Vorstand). Der Dokumentendienst liefert die Rechnungsangaben nur mit dem Recht aus;
  ohne es fehlen sie ganz (nicht nur in der Oberfläche). Die Summe auf dem Dashboard zählt auch Belege höherer Zugriffsstufe; in der
  Dokumentenablage und auf dem Dashboard öffnet den Beleg trotzdem nur, wer das Dokument sehen darf. **Ausnahme mit Absicht:** Unter
  „Finanzen › Rechnungen“ (`/api/finanzen/rechnungen/[id]/datei`) und bei den Belegen des Kassenbuchs öffnet jeder mit `finance:read`
  die Datei, unabhängig von der Zugriffsstufe des Dokuments – das gilt auch für eigene Rollen mit `finance:read`.
- **Kassenprüfer** (Standardrolle `AUDITOR`, [ADR-0025](adr/0025-datev-export-kassenpruefer.md)): die Rechte der Rolle Helfer, dazu
  `finance:read` und `finance:export` vereinsweit – kein `finance:manage`, keine Mitgliederliste, kein Änderungsprotokoll, keine
  Dokumentenverwaltung. Er **sieht personenbezogene Finanzdaten**: Zahler und Spender mit Namen, Spender mit Anschrift, den
  vollständigen Text ausgestellter Zuwendungsbestätigungen, Mandatsreferenzen, IBAN nur maskiert, Umsätze vom Kontoauszug mit
  Gegenüber und Verwendungszweck, alle Dokumente der Stufe „Nur Finanzen“ und die Dateien aller Rechnungen. Er sieht **keine**
  Mitglieder-Stammdaten und keine E-Mail-Adressen oder Anschriften der Zahler (die Liste der Erinnerungen liefert Nur-Lesern nur
  „hat eine E-Mail-Adresse: ja/nein“), keine SEPA-Datei und keine Erinnerungsbriefe. Schreiben kann er an den Finanzen nichts:
  `tests/integration/auditor-actions.test.ts` ruft **jede** Server Action der Finanzen und jede schreibende Finanz-Route als
  Kassenprüfer auf und erwartet „keine Berechtigung“ – neue Actions sind automatisch dabei. Namen von Mitgliedern sind in den
  Finanzseiten nur dann Links zur Mitgliederseite, wenn man sie öffnen darf. Bestehende Vereine bekommen die Rolle per Migration
  (ohne Zuweisung; eine schon vorhandene oder angepasste Rolle bleibt unangetastet). Bekannte Eigenheit: Hat eine eigene
  Rolle `finance:read` nur mit Reichweite „Abteilung“, zeigt das Menü „Finanzen“ zwar an, die Seiten melden aber „Kein Zugriff“ –
  Finanzrechte wirken nur vereinsweit (`src/modules/finance/access.ts`); keine Standardrolle ist so eingestellt.
- **Anwesenheit** (`src/modules/events/attendance.ts`): Erfassen, Auswerten und CSV-Export nur mit `events:manage_participants`,
  bezogen auf die Abteilung des Termins – Vorstand und Administratoren im ganzen Verein, Abteilungsleiter nur bei Terminen der
  eigenen Abteilungen. Auf die Liste kommen nur Personen mit Zu- oder Absage, bereits erfasste oder Mitglieder aus derselben
  Reichweite (sonst „nicht gefunden“); Auswertung und Export filtern schon in der Abfrage. Erfassen erst ab einer Stunde vor
  Beginn und nur bei veröffentlichten oder abgeschlossenen Terminen, gespeichert unter einer Sperre je Termin. Mitglieder sehen nur
  ihre eigene Anwesenheit. Speichern und Export stehen im Protokoll (Zahlen, keine Namen). Geprüft in `tests/integration/attendance.test.ts`.
- **Ehrungen** (`src/modules/members/anniversaries.ts`): nur mit `members:read` in der Reichweite Verein oder Abteilung –
  Abteilungsleiter sehen dieselben Mitglieder wie in der Mitgliederliste, wer nur die eigenen Daten sieht, keine Ehrungen. Liste
  und Druckansicht zeigen keine Kontaktdaten; der CSV-Export braucht zusätzlich `members:export` und wird protokolliert.
- Der **letzte Vereinsadministrator** kann weder entfernt noch herabgestuft werden; der **letzte Plattform-Administrator** kann sich
  nicht löschen.

## Öffentliches Beitrittsformular (QR-Code)

„Mitglied werden per QR-Code“ ist die einzige Stelle, an der Fremde ohne Konto etwas in einen Verein schreiben
(`src/modules/membership-applications`, Seite `(auth)/beitreten/[token]`, im Proxy freigegeben).

- **Der Link ist kein Zugangsschlüssel.** Wer ihn kennt, sieht nur Vereinsname, Logo und die Namen der aktiven Abteilungen und kann
  einen Antrag einreichen – nichts lesen, nichts ändern. Deshalb steht der Schlüssel (32 Zufallsbytes, base64url) bewusst **im Klartext**
  am Verein (`Club.joinToken`) statt als Hash: Er muss für Nachdrucke des Aushangs wieder anzeigbar sein. Aufgelöst wird er nur für
  aktive Vereine (`src/server/tenancy/join-token.ts`, Formatprüfung vor dem Datenbankzugriff); jeder Fehler sieht gleich aus („Dieser
  Link ist nicht (mehr) gültig …“, ohne Vereinsangaben).
- **Zugang erst nach Bestätigung.** Ein Antrag legt weder Konto noch Mitglied an. Erst wenn jemand mit `members:create` in der
  Reichweite **Verein** (Vereinsadministrator, Vorstand) annimmt, entsteht das Mitglied und über den vorhandenen Einladungsweg
  (`issueInvitation`) eine Einladung mit der festen Rolle „Mitglied“ – der niedrigsten, damit das Annehmen keine Rechte über ein
  normales Mitglied hinaus vergibt. Abteilungsleitungen entscheiden keine Anträge. Das Annehmen ist atomar (bedingter Übergang
  „offen → angenommen“ in der Transaktion): Zwei gleichzeitige Klicks legen nur ein Mitglied an. Gibt es die E-Mail-Adresse im Verein
  schon – als Mitglied (auch im Archiv), mit Zugang oder mit einer **offenen Einladung** –, wird nichts angelegt: `issueInvitation`
  zöge eine vorhandene Einladung sonst still zurück, womöglich eine mit höherer Rolle, und der Vorstand widerriefe damit Einladungen,
  was er sonst nicht darf. Die Prüfung läuft unter einer **Sperre je Verein und Adresse** (`lockUntilCommit`, Advisory-Lock bis zum
  Ende der Transaktion): Werden zwei Anträge derselben Person gleichzeitig angenommen, wartet die zweite Transaktion und bekommt die
  Dubletten-Meldung. Die Antragskarte zeigt solche Hindernisse schon vorab an.
- **Einladung erneut senden** (angenommener Antrag, Mitglied ohne Konto): dieselbe Regel wie das Annehmen, Rolle fest „Mitglied“, an
  die aktuelle Adresse des Mitglieds; ersetzt nur die eigene Einladung dieses Mitglieds, nie eine fremde. So braucht der Vorstand
  kein `users:invite`, wenn die Einladung nicht verschickt werden konnte oder nach 7 Tagen abgelaufen ist.
- **Erneuern und schließen.** „Neuen Code erzeugen“ ersetzt den Schlüssel sofort – alte Aushänge und bereits geöffnete Formulare
  werden abgewiesen. „Beitritt schließen“ leert ihn; offene Anträge bleiben.
- **Begrenzte Plätze.** Jeder Code nimmt nur so viele Anträge an, wie der Verein beim Einrichten festlegt (`joinLimit`, gezählt in
  `joinUsed`). Belegt wird unter einer Sperre je Verein (`pg_advisory_xact_lock`) mit erneuter Prüfung von Schlüssel und freien
  Plätzen – auch gleichzeitige Anträge überschreiten die Grenze nie. Honigtopf-Treffer zählen nicht; abgelehnte Anträge geben ihren
  Platz zurück, aber nur, wenn sie über den aktuellen Code kamen (`MembershipApplication.joinLinkCreatedAt`). Öffentlich ist nur
  „voll oder nicht“ – keine Zahlen.
- **Missbrauch:** Zod-Prüfung aller Felder (Längen wie die Datenbank-CHECKs), Einwilligung Pflicht, gewünschte Abteilung nur aus
  diesem Verein. **Honigtopf**-Feld `website` (unsichtbar, nicht fokussierbar): ausgefüllt → vorgetäuschter Erfolg, nichts gespeichert.
  **Rate-Limits:** 5 Anträge je Anschluss und Stunde (IPv4-Adresse bzw. IPv6-/64-Netz; zählt auch Roboter im Honigtopf), 30 je
  Verein und Tag (Fehleingaben zählen nicht) – jeweils mit eigener Meldung samt Wartezeit statt „Bitte warte einen Moment“.
- **Server Action ohne Anmeldung:** Next.js prüft `Origin` gegen den Host; die Action nimmt nur den Schlüssel und die Formularfelder
  und vertraut keinem Vereinsbezug aus dem Browser. Die Seite ist `noindex` und sendet keinen Referrer.
- **Logo ohne Anmeldung:** eigene Route `/api/beitreten/<Schlüssel>/logo` (nur mit gültigem Link, sonst 404), sonst ausgeliefert wie das
  Mitglieder-Logo (`nosniff`, `sandbox`-CSP, `same-origin`, 120 Abrufe je IP und Stunde).
- **QR-Code** als SVG-Pfad aus der Matrix des Pakets `qrcode` – kein eingeschleustes Markup (`dangerouslySetInnerHTML`), kein Bild von
  einem fremden Dienst.
- **Protokoll:** Eingang (Akteur „System“, gekürzte IP), Annehmen, Ablehnen, Einrichten/Erneuern/Schließen des Links – ohne den Schlüssel
  und bei Eingang und Ablehnung ohne Namen. Geprüft in `tests/integration/membership-applications.test.ts` und `tests/e2e/beitritt.spec.ts`.

## Anmeldung und Sitzungen

- **Passwörter:** Argon2id (19 MiB, 2 Durchläufe – Mindestprofil der OWASP-Empfehlung), Länge 10–128, keine häufigen oder
  einfachen Folgen, kein Name oder E-Mail-Teil im Passwort. Es gibt keine Passwort-Hinweise oder -Fragen.
- **Bekannte Datenlecks:** Jedes neue Passwort (Einladung annehmen, Passwort zurücksetzen oder ändern, Ersteinrichtung) wird gegen
  „Pwned Passwords“ von Have I Been Pwned geprüft und abgelehnt, wenn es dort vorkommt (`src/server/auth/breached-passwords.ts`).
  k-Anonymität: Der Server schickt nur die ersten 5 Zeichen des SHA-1-Hashs, mit Auffüllung der Antwort (`Add-Padding`);
  verglichen wird auf dem Server – Passwort, vollständiger Hash, E-Mail und IP der Person verlassen ihn nicht. Geprüft wird nur,
  wenn die übrigen Regeln erfüllt sind. Ist der Dienst gestört (Zeitlimit 3 s), gilt das Passwort ohne diese Prüfung und das
  Protokoll bekommt eine Warnung (ohne Passwort und Hash) – ein fremder Dienst soll niemanden aussperren.
  `PASSWORD_BREACH_CHECK=false` schaltet die Prüfung ab; Tests tun das und arbeiten mit einer Attrappe.
- **Keine Konto-Aufzählung:** Unbekannte E-Mail und falsches Passwort liefern dieselbe Meldung und – über einen Blind-Hash – die
  gleiche Antwortzeit. „Passwort vergessen“ antwortet immer gleich.
- **Sperren:** 8 Fehlversuche je Konto und 30 je IP in 15 Minuten führen zu einer Wartezeit (Rate-Limit in der Datenbank).
- **Sitzung:** 256-Bit-Zufallstoken; die Datenbank kennt nur den SHA-256-Hash. Cookie `HttpOnly`, `SameSite=Lax`, in Produktion
  `Secure` und `__Host-`-Präfix. Beim Anmelden entsteht immer eine **neue** Sitzung (keine Fixierung); beim Passwortwechsel werden
  andere Sitzungen beendet. Inaktivität (Vorgabe 60 Minuten) und Höchstdauer (14 Tage) prüft der Server bei jeder Anfrage.
- **Einladungen und Reset-Links:** Einmal-Token, nur als Hash gespeichert, begrenzte Gültigkeit, nach Gebrauch ungültig; gleichzeitiges Einlösen gelingt genau einmal (getestet).
- **Zwei-Faktor-Anmeldung (TOTP, freiwillig je Konto, Pflicht für Plattform-Administratoren)** – `src/server/auth/two-factor.ts`,
  `totp.ts`, `recovery-codes.ts`, `login-challenge.ts`, `src/server/security/secret-box.ts`:
  - **Pflicht für Plattform-Administratoren** (seit 05.12.2026, [ADR-0024](adr/0024-zwei-faktor-pflicht-plattform.md)): Ohne
    eingeschaltete Zwei-Faktor-Anmeldung leiten alle Seiten der Systemadministration auf „Mein Konto“ (`/system/konto`) um, wo sie
    eingerichtet wird; ihre Server Actions und Fachfunktionen antworten mit `FORBIDDEN` (`src/server/platform/access.ts`, frisch aus
    der Datenbank – Ausschalten wirkt sofort, auch in einer offenen Sitzung). Die Konto-Seite braucht keinen Verein.
  - **Verfahren:** RFC 6238 (HMAC-SHA1, 6 Ziffern, 30 Sekunden), geprüft mit ±1 Zeitschritt; nur `node:crypto`, kein Zusatzpaket.
    Getestet mit den Prüfwerten aus RFC 4226 (Anhang D) und RFC 6238 (Anhang B).
  - **Geheimnis:** 160 Bit, verschlüsselt mit AES-256-GCM (`totpSecretEnc`). Der Schlüssel wird per HKDF aus `APP_SECRET` abgeleitet
    (eigene Unterschlüssel für Verschlüsselung und HMAC), die Benutzer-ID ist als AAD eingebunden – in ein anderes Konto kopiert,
    lässt sich der Wert nicht entschlüsseln. Angezeigt wird es nur der Person selbst während der Einrichtung (QR-Code als SVG-Pfad
    vom Server, Schlüssel zum Abtippen). **`APP_SECRET` darf sich danach nicht mehr ändern** (siehe [OPERATIONS.md](OPERATIONS.md#konfiguration)).
  - **Einschalten** erst mit dem aktuellen Passwort **und** dem ersten richtigen Code; dabei enden alle anderen Sitzungen. Das Passwort
    verhindert, dass jemand mit einer kurz übernommenen Sitzung (offener Vereins-PC, gestohlenes Cookie) sein eigenes Handy einträgt und
    die Person damit dauerhaft aussperrt. Eine angefangene Einrichtung ändert an der Anmeldung nichts (geprüft wird nur `totpEnabledAt`).
  - **Kein zweimaliger Code:** Der zuletzt angenommene Zeitschritt steht in `totpLastStep`; angenommen wird nur ein späterer, geprüft und
    gespeichert in einer bedingten Anweisung (`updateMany … totpLastStep < Schritt`). Derselbe oder ein älterer Code wird abgelehnt –
    auch bei gleichzeitigen Anfragen gewinnt genau eine (getestet).
  - **Wiederherstellungscodes:** 10 Stück `XXXXX-XXXXX` (Crockford-Base32, je 50 Bit), nur einmal angezeigt, gespeichert als HMAC-SHA256
    (an die Benutzer-ID gebunden). Einlösen entfernt den Hash in einer Anweisung (`array_remove … WHERE hash = ANY(…)`): Ein Code gelingt
    genau einmal, auch gleichzeitig (getestet). Nutzung → Protokoll und E-Mail. Neue Codes nur mit Passwort und Code.
  - **Anmeldung in zwei Schritten:** Nach dem richtigen Passwort entsteht noch **keine** Sitzung (keine „letzte Anmeldung“, kein
    Protokolleintrag). Stattdessen ein Cookie für 5 Minuten (`…_2fa`, AES-GCM-verschlüsselt mit `{uid, next, pwd, exp}`, `HttpOnly`,
    `SameSite=Strict`, in Produktion `Secure` und `__Host-`), dann `/anmelden/bestaetigen`. `pwd` ist ein Fingerabdruck des
    Passwort-Hashs (HMAC, gekürzt): Nach einem Passwortwechsel oder -reset endet jede offene Code-Eingabe sofort, auch mit einem
    aufbewahrten Cookie. Erst der richtige Code startet die Sitzung
    (Protokoll „Anmeldung mit Zwei-Faktor“), das Rücksprungziel prüft erneut `safeRedirectPath`. „Abbrechen“ löscht das Cookie.
    „Gerät merken“ gibt es bewusst nicht.
  - **Fehlversuche:** 5 je Konto in 15 Minuten, 20 je Konto und Tag, 30 je IP in 15 Minuten. Jeder Versuch wird **vor** der Prüfung
    atomar gezählt (`INSERT … ON CONFLICT`), sonst kämen viele gleichzeitige Anfragen alle noch an der Grenze vorbei (getestet mit 20
    gleichzeitigen Codes: höchstens 5 werden geprüft). Ein Erfolg leert den 15-Minuten-Zähler des Kontos; beim Tages- und beim
    IP-Zähler nimmt er nur seinen eigenen Versuch zurück – die Fehlversuche des Tages laufen von selbst ab. Beim Erreichen einer
    Grenze einmal Protokoll (`auth.2fa_locked`) und eine E-Mail an die Person – das Passwort ist dann vermutlich bekannt.
    Einrichten, Ausschalten und neue Codes: 10 Versuche je Konto in 15 Minuten und 20 je Tag, ebenso vorab gezählt. Das
    Zurücksetzen (Verein oder Betreiber) leert Zwei-Faktor-Daten, Sitzungen und Protokoll in einer Transaktion, danach die
    Anmelde-Sperren; die E-Mail geht erst nach dem Speichern.
  - **Ausschalten** nur mit Passwort **und** Code (oder Wiederherstellungscode). Ein **Passwort-Reset lässt die Zwei-Faktor-Anmeldung
    eingeschaltet** – wer nur das E-Mail-Postfach kontrolliert, kommt nicht ins Konto.
  - **Zurücksetzen durch den Verein** („Benutzer und Rollen“ → „⋯“): nur mit `users:manage`, nur für Personen, deren Rechte man selbst
    vollständig hat, nie das eigene Konto. Das Konto gilt plattformweit: Ist die Person auch in einem anderen Verein oder
    Plattform-Administrator, darf es nur der Betreiber (`npm run admin:reset-2fa`). Geprüft wird das erst nach „ist überhaupt etwas
    eingerichtet?“ – sonst verriete die Meldung bei jeder Person, ob sie auch woanders ist. Fremde Vereine → „nicht gefunden“. Danach enden alle
    Sitzungen der Person, sie bekommt eine E-Mail, das Vereinsprotokoll vermerkt `user.2fa_reset`.
  - Jede Änderung (ein, aus, neue Codes, Code benutzt, gesperrt, zurückgesetzt) steht im Protokoll und meldet sich per E-Mail.
  - Geprüft in `tests/unit/totp.test.ts`, `secret-box.test.ts`, `recovery-codes.test.ts`, `tests/integration/two-factor*.test.ts`,
    Ende-zu-Ende in `tests/e2e/zwei-faktor.spec.ts`.

## Webangriffe

- **CSRF:** Cookie `SameSite=Lax`; Server Actions prüfen die Herkunft (Next.js); Route Handler mit Schreibzugriff laufen durch
  `apiHandler` → `assertSameOrigin` (Origin bzw. `Sec-Fetch-Site`). Getestet, u. a. Upload mit fremdem `Origin` → 403.
- **XSS:** Inhalte werden über React escaped; es gibt kein `dangerouslySetInnerHTML`. Nachrichten und Notizen sind **reiner Text**
  (getestet: `<img onerror>` erscheint als Text). Zusätzlich setzt `src/proxy.ts` je Anfrage eine **Content-Security-Policy mit Nonce**
  (`script-src 'self' 'nonce-…' 'strict-dynamic'`, `worker-src 'self'`, `manifest-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`,
  `form-action 'self'`, in Produktion `upgrade-insecure-requests`). `worker-src 'self'` ist nötig, weil der Service Worker sonst unter
  `script-src` fiele, wo `'strict-dynamic'` das `'self'` aufhebt – es erlaubt nur Worker von der eigenen Adresse. **Inline-Stile sind erlaubt** (`style-src 'self' 'unsafe-inline'`): Bibliotheken für Meldungen und Dialoge fügen
  ihre Stile zur Laufzeit ein und können keinen Nonce tragen (mit strengem `style-src` blieben Meldungen ungestaltet und Dialoge ohne Scroll-Sperre
  – aufgefallen erst im Produktions-Rauchtest). Die eigentliche XSS-Grenze, `script-src`, bleibt streng: kein `unsafe-inline`, kein `unsafe-eval`
  (getestet gegen den Produktions-Build, `tests/prod-smoke`).
- **Weitere Header:** `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy` (Kamera, Mikrofon,
  Standort aus), `Cross-Origin-Opener-Policy: same-origin`, in Produktion HSTS (2 Jahre, `includeSubDomains`, `preload`).
- **Service Worker und App-Ansicht** (`public/sw.js`): nur von der eigenen Adresse, Bereich `/`, registriert nur im Produktions-Build.
  Er beantwortet ausschließlich GET-Seitenaufrufe der eigenen Adresse (nicht `/api/…`) – immer über das Netz, ohne Netz mit der
  statischen Offline-Seite – und legt **nichts außer dieser Seite** ab: keine angemeldeten Seiten, keine Antworten der Schnittstellen,
  keine Daten (geprüft in `tests/unit/service-worker.test.ts` und im Browser, auch gegen den Produktions-Build). Weiterleitungen und
  Fehlerantworten reicht er unverändert durch; Server Actions, Formulare, Downloads und alle anderen Anfragen fasst er nicht an.
  Navigation Preload bleibt bewusst aus: Damit lüde der Browser `/api/…`-Aufrufe, die der Service Worker nicht beantwortet, ein zweites
  Mal – Mitglieder- und Datenexport stünden doppelt im Protokoll und verbrauchten doppelt ihr Rate-Limit. Neue
  Fassungen übernehmen sofort (`Cache-Control: no-cache`, `updateViaCache: "none"`). Öffentlich ohne Anmeldung sind nur `/sw.js`,
  `/offline.html` und `/.well-known/assetlinks.json` (Paketname und Zertifikats-Fingerabdrücke der Android-App – öffentliche Angaben).
- **Push-Benachrichtigungen (Web Push)** (`src/app/api/push/`, `src/server/jobs/push-queue.ts`, `src/server/push/web-push.ts`):
  - _Herkunft und Anmeldung:_ Anmelden, Abmelden und Abfragen laufen durch `apiHandler` (Herkunftsprüfung/CSRF), verlangen eine gültige Sitzung, sind
    je Person rate-limitiert und validieren mit Zod. Die Benutzer-ID kommt aus der Sitzung, nie aus der Anfrage; das Abo ist über den Endpunkt eindeutig
    (idempotent), höchstens zehn Geräte je Person.
  - _SSRF-Schutz:_ Der Server ruft die Adresse eines Abos selbst auf. Deshalb werden nur `https://`-Adressen der Push-Dienste der Browser-Hersteller
    angenommen (Google/FCM, Mozilla, Apple, Microsoft), ohne Zugangsdaten und ohne fremden Port; die Datenbank prüft zusätzlich `https://`
    (CHECK). Getestet in `tests/unit/push-schemas.test.ts`.
  - _Geheimnis Endpunkt:_ Die Adresse erlaubt jedem, dem Gerät Meldungen zu schicken. Sie wird nie protokolliert (Fehler des Push-Pakets werden auf den
    Statuscode reduziert, bevor sie weitergereicht werden), nie in einer URL übertragen und nur an das Gerät zurückgegeben, das sie selbst
    mitgeschickt hat (die Abfrage „ist dieses Gerät an“ antwortet nur ja/nein); weder Datenexport noch Oberfläche zeigen sie. Der private VAPID-Schlüssel
    bleibt im Server (`getPublicPushKey()` liefert nur den öffentlichen).
  - _Inhalt:_ keine Namen, Personendaten oder Texte – nur ein fester Satz je Art der Benachrichtigung und der interne Link (Test
    `tests/unit/push-payload.test.ts` prüft, dass Titel und Text der Benachrichtigung nie in die Nachricht gelangen). Das Ziel der Meldung ist immer die eigene
    Adresse (`APP_URL`); der Service Worker öffnet nur Adressen der eigenen Herkunft.
  - _Versand:_ dieselben Prüfungen wie bei E-Mail (gesperrte/gelöschte Personen, beendete Mitgliedschaft, Verein nicht aktiv), zusätzlich nichts für bereits Gelesenes.
    Push-Dienst meldet 404/410: Abo wird gelöscht. Abmelden von VereinsFlow entfernt das Gerät als Empfänger (geteilte Geräte). Ein neuer Träger desselben
    Endpunkts (gemeinsam genutztes Gerät) übernimmt das Abo – niemand bekommt Meldungen einer anderen Person.
- **Öffentliche Seiten** (`PUBLIC_PATHS` in `src/proxy.ts`): Anmeldung, Registrierung, Passwort vergessen/zurücksetzen, Impressum,
  Datenschutzerklärung und die Anleitung zur Kontolöschung `/konto-loeschen` (Google Play verlangt sie ohne Anmeldung), dazu Einladungslinks
  unter `/einladung/`. Die Liste gilt exakt – Unterpfade und ähnlich lautende Adressen führen zur Anmeldung (getestet in
  `tests/unit/proxy.test.ts`). `/konto-loeschen` enthält nur allgemeinen Text, die öffentliche Adresse der Installation und – falls gesetzt –
  die Support-Adresse des Betreibers (`SUPPORT_EMAIL`), keine Vereins- oder Personendaten, und bekommt dieselbe CSP mit Nonce wie jede Seite.
- **SQL-Einschleusung:** Alle Abfragen laufen über Prisma (parametrisiert). Wo Roh-SQL nötig ist (Advisory-Locks, Aufbewahrung,
  Anonymisierung), sind Werte gebunden (`$queryRaw`/`$executeRaw` mit Template-Literal). Der Tenant-Client sperrt `…Unsafe`-Varianten.
- **Open-Redirect:** Rücksprungziele nach der Anmeldung (auch nach dem Zwei-Faktor-Code) und Benachrichtigungs-Links sind nur interne
  Pfade (Prüfung in der Anwendung **und** per Datenbank-CHECK: beginnt mit `/`, zweites Zeichen weder `/` noch `\`, keine
  Steuerzeichen). Bis 14.10.2026 ließ die Datenbankregel wegen der LIKE-Maskierung `/\…` durch; korrigiert mit der Migration
  `20261014120200_notification_link_check_fix`, ebenso für die Seitenangabe von Support-Meldungen (siehe [DATA_MODEL.md](DATA_MODEL.md)).
- **Eingaben:** Jede Server Action und jeder Route Handler validiert mit Zod, am Server – die Prüfung im Browser ist nur Komfort.

## Uploads

Umsetzung: `src/lib/uploads.ts`, `src/server/storage/`, `src/modules/documents/service.ts`, Routen unter `src/app/api/dokumente`.

- **Positivliste:** PDF, PNG, JPEG, GIF, WebP, DOCX, XLSX, PPTX, ODT, ODS, ODP, TXT, CSV. **Nicht** erlaubt: Ausführbares, HTML, SVG (kann
  Skripte enthalten), Office-Dateien mit Makros (`.doc`, `.xls`, `.docm`, …), Archive.
- **Inhaltsprüfung:** Der Typ wird an der **Signatur** erkannt; Endung und Inhalt müssen zusammenpassen. Der vom Browser gemeldete
  Typ wird ignoriert – der ausgelieferte Typ stammt aus der Positivliste (getestet mit absichtlich falschem Typ).
- **Dateiname:** wird nur zur **Anzeige** bereinigt (Pfadanteile, Steuer- und Richtungszeichen wie U+202E, unter Windows verbotene Zeichen, Länge). Er bestimmt nie den Speicherort.
- **Speicherort:** zufälliger 32-stelliger Schlüssel je Verein, außerhalb von `public/`, Pfad wird geprüft (kein Ausbrechen aus dem Verzeichnis), Schreiben mit `wx` (nie überschreiben).
- **Größe:** Obergrenze `MAX_UPLOAD_MB` (Vorabprüfung über `Content-Length`, bevor der Inhalt gelesen wird) und **Speicherkontingent** je Verein (`CLUB_STORAGE_QUOTA_MB`).
- **Rate-Limit:** 30 Uploads je Benutzer und Stunde.
- **Download:** immer über die geprüfte Route; Anmeldung, Verein und Zugriffsstufe werden **bei jedem Abruf** geprüft. Header:
  `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: sandbox; default-src 'none'`,
  `Cache-Control: private, no-store`. Fremde oder nicht sichtbare Dokumente → 404.
- **Zugriffsstufen:** „Alle Mitglieder“, „Nur Vorstand“ (Recht `documents:manage`), „Nur Verwaltung“ (Recht `club:update`). Wer eine Stufe
  nicht sieht, kann sie auch nicht vergeben.
- **Löschen:** weiches Löschen, nach 30 Tagen entfernt die Aufbewahrungsroutine Datei und Datensatz.
- **Vereinslogo** (`src/lib/club-logo.ts`, `src/app/api/vereine/[clubId]/logo`): nur **PNG, JPEG, WebP** (kein SVG, kein GIF), höchstens
  1 MB, Signatur passend zur Endung, **Bildmaße aus dem Dateikopf** 16–4096 Pixel (Schutz vor Dekompressionsbomben; unlesbarer Kopf →
  abgelehnt), keine bewegten Bilder, Virenscan, Rate-Limit 20 je Person und Stunde, ändern nur mit `club:update`.
  Ausgeliefert nur an **aktive Mitglieder des Vereins aus der Adresse** (sonst 404, kein Ausweichen auf den eigenen Verein), **inline**
  mit Typ aus der Positivliste, `nosniff`, `sandbox`-CSP, `Cross-Origin-Resource-Policy: same-origin` und `private`-Cache (lang nur bei
  passender Version – ein neues Logo hat eine neue Adresse). Die Datenbank prüft Typ, Größe und Schlüsselformat zusätzlich (CHECK).
  Hinweis: Metadaten im Bild (z. B. EXIF bei JPEG) werden nicht entfernt – ein Logo sollte keine Personen oder Standortdaten zeigen.
- **Virenscan:** Jede Datei (Dokumente, Belege, Rechnungen, Nachweise, Vereinslogo) geht vor dem Speichern an ClamAV
  (`src/server/storage/clamav.ts`, Protokoll `INSTREAM`; im Betrieb der Compose-Dienst `clamav`, eingeschaltet über `CLAMAV_HOST`).
  Bei einem Fund wird nichts gespeichert; das Protokoll nennt die Signatur, nie den Dateinamen. **Fällt der Scanner aus** (nicht
  erreichbar, keine Antwort nach 30 Sekunden, Datei zu groß für clamd), wird der Upload ebenfalls abgelehnt – nie ungeprüft gespeichert.
  Ohne `CLAMAV_HOST` (Entwicklung) bleibt es ungeprüft; in Produktion warnt der Server dann beim Start und beim ersten Upload.
  Getestet mit einem nachgebauten clamd (Fund, Ausfall, Zeitüberschreitung) und in der CI mit echtem ClamAV und der EICAR-Testdatei.

## DATEV-Export

Der Buchungsstapel für die Kanzlei ([ADR-0025](adr/0025-datev-export-kassenpruefer.md)) braucht `finance:export`, die
Einstellungen dazu `finance:manage`; Berater- und Mandantennummer sieht nur, wer die Einstellungen ändern darf, und sie
stehen nie im Änderungsprotokoll. Anders als die CSV-Exporte bekommt der Buchungstext **kein Hochkomma** vor `=`, `+`, `-`
oder `@` – es stünde danach in DATEV im Text. Stattdessen kommt ein **Leerzeichen** davor; Steuerzeichen und Umbrüche
werden entfernt, Anführungszeichen verdoppelt, Belegfelder auf Buchstaben, Ziffern und `$ & % * + - /` beschränkt. Das Jahr
der Adresse muss aus genau vier Ziffern bestehen; der Dateiname entsteht nur aus dem geprüften Jahr. Die Antwort trägt
`nosniff` und `no-store`.

## Rate-Limits

Zähler liegen in PostgreSQL (`RateLimitBucket`), also gemeinsam für alle Server-Instanzen und ohne Zusatzdienst. Begrenzt sind:
Anmeldung (je Konto und IP), Zwei-Faktor-Codes (je Konto, je Konto und Tag, je IP), Passwort-Reset (anfordern und einlösen), Passwortwechsel, Einladungen, Datei-Upload, Vereinslogo (20 je Person und Stunde), Datenexport, Finanz-Exporte (CSV und DATEV zusammen 20 in 10 Minuten je Person und Verein – jeder Abruf schreibt einen Protokolleintrag),
Löschantrag, Support-Meldungen (10 je Person und Stunde), Push-Geräte anmelden (20), abmelden (60) und abfragen (120, je Person und Stunde), Beitrittsanträge (5 je IP und Stunde, 30 je Verein und Tag), das Logo der
Beitrittsseite (120 je IP und Stunde), Kalender-Feed und der Cron-Endpunkt. **IP-Grenzen zählen je Anschluss** (`rateLimitIp`): IPv4 als ganze
Adresse, IPv6 als /64-Netz – ein IPv6-Anschluss hat meist ein ganzes /64 und könnte seine Adresse darin für jeden Versuch wechseln.
**Hinter einem Reverse-Proxy** muss `TRUST_PROXY=true` gesetzt sein, sonst sehen alle
Anfragen wie eine IP aus – und nur dann, wenn der Proxy `X-Forwarded-For` selbst setzt und Fremdwerte überschreibt.

## Protokoll und Nachvollziehbarkeit

- `AuditLog` ist per Datenbank-Trigger **unveränderlich** (kein UPDATE; DELETE nur in der Aufbewahrungsroutine).
- Erfasst werden Anmeldungen (auch mit Zwei-Faktor), jede Änderung an der Zwei-Faktor-Anmeldung, Rechteänderungen, Änderungen an
  Mitgliedern, Veranstaltungen, Anwesenheit, Schichten, Aufgaben, Nachrichten, Dokumenten, Einwilligungen und Datenschutz-Vorgängen sowie Exporte. Sensible Werte (E-Mail, Telefon, Adresse, Notizen) werden nur als „geändert“ vermerkt.
- Ansicht für Berechtigte unter „Änderungsprotokoll“, filterbar nach Bereich, Person, Zeitraum und Text.

## Konfiguration und Geheimnisse

- Alle Geheimnisse (`APP_SECRET`, `CRON_SECRET`, Datenbank- und SMTP-Zugang) kommen aus der Umgebung, nie aus dem Code. `.env` steht in `.gitignore`.
- **Der Server startet in Produktion nicht**, wenn `APP_SECRET` oder `CRON_SECRET` noch den Platzhalter der Vorlage enthalten, `APP_URL` nicht mit `https://`
  beginnt oder `MAIL_TRANSPORT` nicht `smtp` ist (sonst landeten Reset-Links im Server-Protokoll). Geprüft beim Start (`src/instrumentation.ts`).
- Geheimnisse werden mit `timingSafeEqual` verglichen (Cron-Token); Token für Einladungen, Reset und Kalender-Abo nur als **Hash** gespeichert.
- Aus `APP_SECRET` werden per HKDF eigene Schlüssel abgeleitet (`src/server/security/secret-box.ts`): für die verschlüsselten
  Zwei-Faktor-Geheimnisse, das Cookie des Zwei-Faktor-Schritts und die Prüfwerte der Wiederherstellungscodes. Wer `APP_SECRET` ändert,
  macht alle eingerichteten Zwei-Faktor-Anmeldungen unbrauchbar (siehe [OPERATIONS.md](OPERATIONS.md#konfiguration)).
- Der Seed (Demo-Konten mit bekanntem Passwort) **verweigert die Ausführung in Produktion**.
- **Datenbank-Rollen:** Die laufende Anwendung verbindet sich als `vereinsflow_app` und darf nur Zeilen lesen und schreiben. Tabellen
  ändern, Trigger abschalten (Festschreibung der Finanzen, unveränderliches Protokoll) oder die Migrationsliste lesen kann sie nicht –
  das darf nur der Besitzer `vereinsflow` (Migrationen, Sicherung). Die E2E-Tests laufen mit derselben Rolle, die CI prüft die
  Verweigerung (`scripts/lib/app-role.ts`, [OPERATIONS.md](OPERATIONS.md#datenbank-rollen)).
- Im Compose bekommt die Anwendung das Passwort des Datenbank-Besitzers nicht zu sehen (`POSTGRES_PASSWORD` ist für sie leer).
- **Sicherungen** (`deploy/sicherung.sh`) verschlüsselt der Server mit age – auf dem Server liegt nur der öffentliche Schlüssel, öffnen
  kann sie nur, wer den privaten hat (Mac, Passwort-Manager) – oder mit einer Passphrase (gpg, AES-256). Ohne Einstellung bleiben sie
  unverschlüsselt, und das Skript warnt bei jedem Lauf ([deploy/README.md](../deploy/README.md#verschlüsseln)).

## Logs und Fehler

- Fehler an Benutzer sind allgemein („Etwas ist schiefgelaufen“); Details stehen nur im Server-Protokoll – als Fehlertyp, ohne Personendaten, Passwörter, Token oder Dateiinhalte.
- IP-Adressen werden nur **gekürzt** (Präfix) gespeichert (Protokoll, Sitzungen).
- Der Mailversand ist von der Antwort entkoppelt: „Passwort vergessen“ antwortet immer gleich und schnell, ob die Adresse existiert oder nicht; ein langsamer Mailserver bremst nichts.

## Abhängigkeiten und Lieferkette

- Versionen sind in `package-lock.json` festgelegt; native Pakete mit Build-Skripten sind ausdrücklich freigegeben (`allowScripts` in
  `package.json`, je Version). Nach einem Update solcher Pakete (z. B. Prisma) die Freigabe auf die neue Version ziehen – sonst laufen
  deren Skripte still nicht mehr; `npm install-scripts ls` zeigt, was fehlt.
- Empfehlung für den Betrieb: regelmäßig `npm audit` ausführen und Updates einspielen; die CI führt Typprüfung, Lint und alle Tests bei jeder Änderung aus, Dependabot schlägt Aktualisierungen vor.
- **Behobener Befund (seit 08.12.2026):** `npm audit` meldete drei Hinweise (hoch) zu `effect` 3.20.0 (ReDoS in
  `Schema.TemplateLiteral`, GHSA-7589-6fvf-x4pw): über das **Prisma-Kommandozeilenwerkzeug** (`prisma` → `@prisma/config`,
  das `effect` genau auf 3.20.0 festlegt) und über `@hookform/resolvers` (nur dessen Anbindung an Effect, die VereinsFlow nicht
  nutzt – Formulare prüfen mit zod). Ausnutzbar war das nicht: Das Laufzeit-Image enthält das Prisma-Werkzeug nicht, und die
  Effect-Anbindung wird nie geladen. Behoben mit `"overrides": { "effect": "3.22.6" }` in `package.json` (gleiche Hauptversion,
  korrigierte Fassung); `npm audit` meldet seitdem 0 Hinweise. Der Vorschlag von `npm audit fix --force`, auf Prisma 6
  zurückzugehen, ist falsch. **Die Zeile wieder entfernen**, sobald eine Prisma-Version `effect` ≥ 3.22.1 selbst mitbringt
  (`npm view @prisma/config@<version> dependencies.effect`). Bitte bei jedem Update erneut `npm audit` prüfen.

## Nicht abgedeckt (bewusst benannt)

- Push: Der Push-Dienst des Browser-Herstellers sieht Zeit und Empfängergerät jeder Meldung (nicht den Inhalt, der ohnehin nur ein allgemeiner Satz ist); die Meldung steht auf dem Sperrbildschirm, wenn das Gerät so eingestellt ist. Wer das nicht will, schaltet Push im Profil aus.
- Zwei-Faktor-Anmeldung ist freiwillig – außer für Plattform-Administratoren; ein Verein kann sie (noch) nicht für alle oder für
  Administratoren vorschreiben.
- Keine Datenbank-Zeilensicherheit (Row-Level-Security) als vierte Schicht – siehe [ADR-0002](adr/0002-mandantentrennung.md); die drei vorhandenen Schichten sind getestet.
- Keine automatische Verschlüsselung der Dateiablage; empfohlen ist ein verschlüsselter Datenträger auf dem Server.
- Die tägliche Sicherung liegt zunächst auf demselben Server (`/var/backups/vereinsflow`); eine Kopie an einem anderen Ort einzurichten ist
  Aufgabe des Betreibers (siehe [deploy/README.md](../deploy/README.md#kopie-außerhalb-des-servers)).
- Kein Schutz vor Angriffen auf Netzwerkebene (DDoS): dafür Reverse-Proxy oder Anbieter-Dienste einsetzen.
- Penetrationstest durch Dritte: nicht durchgeführt.
