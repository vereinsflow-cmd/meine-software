# Datenschutz (DSGVO)

VereinsFlow verarbeitet personenbezogene Daten von Vereinsmitgliedern. Dieses Dokument beschreibt, **welche** Daten das sind, **wie lange**
sie gespeichert werden und **welche Funktionen** die Betroffenenrechte umsetzen. Es ist eine technische Beschreibung und **keine
Rechtsberatung**; die rechtliche Bewertung (Rechtsgrundlagen, Datenschutzbeauftragter, Verarbeitungsverzeichnis) liegt beim Verein.

## Rollen

- **Verantwortlicher** ist der jeweilige **Verein** (Mandant).
- Der **Betreiber der Plattform** verarbeitet die Daten im Auftrag des Vereins – dafür ist ein
  **Auftragsverarbeitungsvertrag** (Art. 28 DSGVO) nötig. Betreibt ein Verein VereinsFlow selbst, entfällt das.

## Welche Daten, wozu

| Datenart                                                                                                                                                                                                                                                           | Zweck                                                                                         | Übliche Rechtsgrundlage (Prüfung durch den Verein)          | Sichtbar für                                                                                                                                                                |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- | ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stammdaten (Name, Anschrift, Kontakt)                                                                                                                                                                                                                              | Mitgliederverwaltung                                                                          | Art. 6 Abs. 1 lit. b (Mitgliedschaft)                       | Nach Recht: Verein, eigene Abteilung, nur eigene Daten                                                                                                                      |
| Geburtsdatum                                                                                                                                                                                                                                                       | Altersgrenzen (Jugend, Mindestalter bei Schichten), Geburtstagsliste                          | lit. b / lit. f                                             | Nur mit Recht „private Daten“ (Vorstand, Abteilungsleiter für eigene Abteilung)                                                                                             |
| Interne Notizen, Funktion                                                                                                                                                                                                                                          | Vereinsorganisation                                                                           | lit. f                                                      | Nur Berechtigte (Recht „private Daten“); für die Person selbst im Datenexport enthalten                                                                                     |
| Teilnahme, Helferschichten, Stunden                                                                                                                                                                                                                                | Organisation und Nachweis von Einsätzen                                                       | lit. b / lit. f                                             | Veranstalter, Betroffene                                                                                                                                                    |
| Anwesenheit bei Terminen (anwesend, entschuldigt, gefehlt – bewusst ohne Gründe oder Freitext); wer zuletzt erfasst hat                                                                                                                                            | Trainingsbetrieb, Nachweise (z. B. Übungsleiter, Zuschüsse)                                   | lit. b / lit. f                                             | Wer Teilnehmerlisten verwalten darf (Vorstand; Abteilungsleitung nur eigene Abteilungen); die Person selbst (Mitgliedsseite, Export)                                        |
| Qualifikationen und Lizenzen (Art, Bezeichnung, Nummer, ausgestellt am, gültig bis, Aussteller, Notiz)                                                                                                                                                             | Einsatz von Übungsleitern und Trainern, Nachweise (Zuschüsse, Übungsleiterpauschale), Fristen | lit. b / lit. f                                             | Wer das Mitglied sehen darf (Vorstand; Abteilungsleitung nur eigene Abteilungen); die Person selbst (Mitgliedsseite, Export); pflegen nur mit Recht „Mitglieder bearbeiten“ |
| Konto (E-Mail, Passwort-Hash)                                                                                                                                                                                                                                      | Anmeldung                                                                                     | lit. b / lit. f                                             | Nur die Person selbst (Hash: niemand)                                                                                                                                       |
| Zwei-Faktor-Anmeldung (Geheimnis verschlüsselt, Wiederherstellungscodes nur als Hash, eingeschaltet am, zuletzt benutzter Zeitschritt)                                                                                                                             | Schutz des Kontos                                                                             | lit. f                                                      | Niemand (das Geheimnis sieht nur die Person selbst beim Einrichten); im Datenexport nur „eingeschaltet ja/nein“                                                             |
| Sitzungen (Gerät, gekürzte IP)                                                                                                                                                                                                                                     | Sicherheit, Übersicht eigener Anmeldungen                                                     | lit. f                                                      | Nur die Person selbst                                                                                                                                                       |
| Änderungsprotokoll (Akteur, gekürzte IP)                                                                                                                                                                                                                           | Nachvollziehbarkeit, Sicherheit                                                               | lit. f                                                      | Berechtigte (Recht „Protokoll lesen“)                                                                                                                                       |
| Einwilligungen (Newsletter, Fotos, …)                                                                                                                                                                                                                              | Nachweis freiwilliger Zustimmung                                                              | Art. 6 Abs. 1 lit. a                                        | Berechtigte; die Person selbst für Newsletter/Foto                                                                                                                          |
| Nachrichten, Benachrichtigungen                                                                                                                                                                                                                                    | Kommunikation                                                                                 | lit. b / lit. f                                             | Absender, Empfänger                                                                                                                                                         |
| Push-Geräte (Adresse und Schlüssel des Abos, Gerätebezeichnung, letzte Zustellung)                                                                                                                                                                                 | Push-Benachrichtigungen auf dem Gerät, nur nach Einschalten durch die Person                  | Art. 6 Abs. 1 lit. a, § 25 Abs. 1 TDDDG                     | Nur die Person selbst; der Server sendet damit (Adresse und Schlüssel nie in Export oder Anzeige)                                                                           |
| Meldungen an die Vereinsverwaltung                                                                                                                                                                                                                                 | Beantwortung von Fragen und Störungen                                                         | lit. b / lit. f                                             | Meldende Person, Vereinsverwaltung (`club:update`)                                                                                                                          |
| Dokumente                                                                                                                                                                                                                                                          | Vereinsunterlagen                                                                             | lit. f                                                      | Nach Zugriffsstufe                                                                                                                                                          |
| Vereinslogo                                                                                                                                                                                                                                                        | Erkennbarkeit des Vereins in der Anwendung (keine Personendaten)                              | lit. f                                                      | Alle aktiven Mitglieder des Vereins; auf der öffentlichen Beitrittsseite auch Besuchern                                                                                     |
| Beitrittsanträge (QR-Code): Name, E-Mail, freiwillig Telefon, Geburtsdatum, Abteilung, Nachricht; Zeitpunkt und Textfassung der Einwilligung, gekürzte IP                                                                                                          | Bearbeitung des Aufnahmeantrags durch den Vorstand                                            | lit. b (vorvertraglich) / lit. a (Einwilligung im Formular) | Vereinsadministrator und Vorstand (`members:create` für den ganzen Verein); die Person selbst im Datenexport, sobald sie Mitglied ist                                       |
| Spender und Spenden: Name und Anschrift (bei Mitgliedern aus den Stammdaten), Art (Person, Firma, Stiftung), Tag, Betrag, Art der Spende, Zahlweg, Zweck, Wunsch zur Zuwendungsbestätigung, bei Sach- und Aufwandsspenden Bezeichnung bzw. Tätigkeit und Nachweise | Aufzeichnung nach § 50 Abs. 7 EStDV, Zuwendungsbestätigungen                                  | Art. 6 Abs. 1 lit. c (steuerliche Pflicht) / lit. b         | Nur mit Recht „Finanzen ansehen“ (vereinsweit: Vorstand, Vereinsadministration); die Person selbst im Datenexport                                                           |
| Kontoauszüge: Umsätze mit Tag, Betrag, Name des Gegenübers, Verwendungszweck, Buchungstext und SEPA-Referenzen; die IBAN des Gegenübers nur maskiert („DE02 •••• 2051“) und als HMAC zum Wiedererkennen, nie im Klartext                                           | Kassenbuch und Zuordnung von Zahlungen (Beiträge), Abgleich mit der Bank                      | Art. 6 Abs. 1 lit. c (Buchführung) / lit. f                 | Nur mit Recht „Finanzen ansehen“ (vereinsweit); Zahlungen auf Beiträge stehen im Datenexport der Person                                                                     |
| Lastschriftmandate: Referenz, Unterschrift am, Kontoinhaber, IBAN (verschlüsselt; angezeigt nur maskiert), BIC und Bank, erster und letzter Einzug, Widerruf                                                                                                       | Einzug der Beiträge per SEPA-Lastschrift                                                      | lit. b (Mitgliedschaft) / Mandat                            | Nur mit Recht „Finanzen ansehen“ (vereinsweit); die IBAN im Klartext nur in der Lastschrift-Datei                                                                           |

**Vorabankündigung der Lastschrift:** Vor einem Einzug bekommen Zahler mit E-Mail-Adresse eine E-Mail mit Betrag, Tag,
gekürzter IBAN, Mandatsreferenz und Gläubiger-ID. Die SEPA-Datei für die Bank enthält die IBANs im Klartext – sie wird nur
beim Herunterladen erzeugt (nicht gespeichert), jeder Abruf steht im Änderungsprotokoll.

**Zahlungserinnerungen und Mahnungen:** Für überfällige Beiträge schickt der Kassenwart auf Klick eine E-Mail an den Zahler
(Beitragsnummern, Beträge, Frist, Konto des Vereins – keine Bankdaten des Mitglieds); ohne E-Mail-Adresse druckt der Verein
einen Brief mit der Anschrift aus den Stammdaten. Festgehalten werden je Beitrag Stufe, Weg (E-Mail oder Brief), Frist, wer
und wann – sichtbar nur mit dem Recht „Finanzen ansehen“, aufbewahrt wie der Beitrag.

**Mein Beitrag:** Jedes Mitglied sieht unter „Mein Beitrag“ ausschließlich die eigenen Beitragsdaten (Beitrag, offene und
bezahlte Beiträge, Guthaben, Lastschriftmandat mit maskierter IBAN) – die Auskunft nach Art. 15 DSGVO zu diesem Teil, ohne dass
der Kassenwart sie heraussuchen muss. Beiträge, die ein anderer zahlt, stehen beim Zahler; das Mitglied sieht nur dessen Namen.

**Kassenbericht und Export:** Der Kassenbericht enthält nur Summen. Das Buchungsjournal als CSV-Datei enthält je Buchung
auch den Namen des Gegenübers (Zahler, Empfänger) – herunterladen darf es nur, wer „Finanzen exportieren“ hat, und jeder
Export steht im Änderungsprotokoll. Die Datei liegt danach beim Exportierenden; der Verein regelt, wer sie bekommt
(Kassenprüfer, Steuerberater). Dasselbe gilt für den **DATEV-Export**: Der Buchungstext jeder Zeile enthält den Namen des
Gegenübers (z. B. „Max Mustermann: Mitgliedsbeitrag“), und die Datei geht an die Kanzlei. Berater- und Mandantennummer
stehen nur in den Einstellungen und in der Datei, nicht im Änderungsprotokoll.

**Kassenprüfer:** Die Rolle „Kassenprüfer“ sieht alle Finanzen des Vereins, ohne etwas zu ändern – und damit
personenbezogene Daten: Namen der Zahler und Spender, bei Spendern die Anschrift, den vollständigen Text ausgestellter
Zuwendungsbestätigungen, Mandatsreferenzen (IBAN nur maskiert), Umsätze vom Kontoauszug mit Gegenüber und
Verwendungszweck, alle Dokumente der Stufe „Nur Finanzen“ und die Dateien aller Rechnungen. Er sieht keine
Mitglieder-Stammdaten und keine E-Mail-Adressen oder Anschriften der Zahler. Der Verein vergibt die Rolle nur an gewählte
Kassenprüfer und nimmt sie nach der Prüfung wieder zurück; wer sie wann bekam, steht im Änderungsprotokoll.

**Nicht erhoben:** keine besonderen Kategorien (Art. 9) als eigene Felder, kein Tracking, keine Analyse- oder Werbedienste, keine
Einbindung externer Inhalte (Schriften, Karten, Skripte). Die Anwendung lädt nichts von Drittanbietern nach.

**Prüfung neuer Passwörter gegen Datenlecks:** Legt jemand ein neues Passwort fest, fragt der Server bei „Pwned Passwords“
(Have I Been Pwned) nach, ob es aus bekannten Datenlecks stammt. Übertragen werden nur die ersten 5 Zeichen eines Hashs des
Passworts – daraus lässt sich weder das Passwort noch die Person ableiten; E-Mail-Adresse, Name und IP-Adresse der Person werden
nicht übertragen, die Anfrage stellt der Server. Es entstehen also keine personenbezogenen Daten beim Dienst (siehe
[SECURITY.md](SECURITY.md#anmeldung-und-sitzungen)).

**Beitritt per QR-Code:** Wer über den Aushang einen Antrag stellt, hat noch kein Konto und sieht nichts vom Verein. Das Pflicht-Kästchen
(„Ich bin einverstanden, dass der Verein meine Angaben speichert, um meinen Antrag zu bearbeiten.“, mit Link zur öffentlichen
Datenschutzerklärung, die Beitrittsanträge samt Fristen beschreibt) wird mit **Zeitpunkt und Textfassung** am Antrag gespeichert
(`consentAt`, `consentTextVersion` = `APPLICATION_CONSENT_VERSION` in `src/lib/membership-application.ts` – bei jeder Änderung des
Kästchen-Texts eine neue Fassung vergeben). Diese Einwilligung gilt **nur der Bearbeitung des Antrags**: Nimmt der Vorstand an, entsteht
das Mitglied mit den Angaben aus dem Antrag, aber **ohne** Einwilligungs-Eintrag – eine „Einwilligung in die Datenverarbeitung“ hat die
Person nie erteilt, und die Mitgliedschaft selbst stützt sich auf lit. b. Der Nachweis bleibt am Antrag, bis dieser gelöscht wird; die
Kenntnisnahme der Datenschutzerklärung erfasst die Einladung, wenn die Person ihr Konto anlegt. Danach folgt die Einladung per E-Mail
(lässt sich unter „Zuletzt entschieden“ erneut senden, solange die Person kein Konto hat). Beim Ablehnen bekommt die Person keine E-Mail. Benachrichtigungen an den Vorstand, E-Mails und Protokolleinträge zu Eingang
und Ablehnung enthalten **keinen Namen** – sie werden länger aufbewahrt als ein abgelehnter Antrag. Ein Antrag gehört zu einem
Mitglied, sobald er angenommen ist: Wird das Mitglied anonymisiert oder das Konto gelöscht, verschwindet er mit (bzw. der Verweis
„entschieden von“ wird gelöst).

**Anwesenheit:** Trainer (Recht „Teilnehmerlisten verwalten“, für Abteilungsleiter nur Termine der eigenen Abteilungen)
haken ab einer Stunde vor Beginn ab, wer da war, wer entschuldigt und wer unentschuldigt fehlte. Getrennt von Zu- und Absagen;
es gibt **kein Feld für Gründe** – „krank“ oder „verletzt“ wären Gesundheitsdaten (Art. 9) und gehören nicht in eine
Anwesenheitsliste. Gespeichert werden Termin, Person, Status, Zeitpunkt und wer zuletzt erfasst hat (das steht nicht im
Datenexport der Person, weil es eine Angabe über jemand anderen ist). Auswertungen und der CSV-Export filtern auf die
Abteilungen des Trainers; jeder Export wird protokolliert (nur die Anzahl). Mitglieder sehen ihre eigene Anwesenheit auf ihrer
Mitgliedsseite. Mitglieder im Papierkorb zählen in Listen und Auswertungen nicht mit; wird ein Mitglied anonymisiert,
entfällt seine Anwesenheit ganz (sonst hinge an der leeren Hülle noch, wann es wo war). Alle übrigen Zeilen entfallen mit
der Frist von 24 Monaten.

**Ehrungen:** Die Liste der runden Mitgliedsjubiläen (`/mitglieder/ehrungen`, Dashboard-Karte „Jubiläen“) wird jedes Mal aus dem
Eintrittsdatum berechnet – es wird nichts zusätzlich gespeichert. Sie zeigt nur Name, Mitgliedsnummer, Eintritt, Jubiläumstag und
Abteilungen, **keine Kontaktdaten**, damit sie sich ausdrucken und in der Versammlung vorlesen lässt. Sichtbar für alle, die Mitglieder
vereinsweit bzw. ihrer Abteilungen sehen dürfen; der CSV-Export braucht das Recht zum Exportieren und wird protokolliert (Jahr, Anzahl,
Spalten). Mitglieder im Papierkorb, im Archiv, gesperrte und vor dem Jubiläum ausgetretene erscheinen nicht. Wer bei einer Ehrung nicht
genannt werden möchte, sagt das dem Verein – die Liste selbst kennt keinen Widerspruch.

**Qualifikationen und Lizenzen:** Auf der Seite eines Mitglieds stehen seine Übungsleiter- und Trainerlizenzen, Erste Hilfe,
Jugendleiter-Card, Rettungsschwimmer- und Schiedsrichterscheine (oder „Sonstige“ mit eigener Bezeichnung), jeweils mit Nummer, Ausstellung,
Gültigkeit, Aussteller und Notiz – alles freiwillig außer der Art. Sichtbar für alle, die das Mitglied sehen dürfen, und für die Person
selbst; eintragen, ändern und entfernen darf nur, wer das Mitglied bearbeiten darf. Jede Änderung steht im Änderungsverlauf, Nummer und
Notiz dort nur als „geändert“. Die Qualifikationen gehören zum Datenexport der Person und entfallen beim Anonymisieren. Qualifikationen
sind keine besonderen Kategorien nach Art. 9; in die Notiz gehören deshalb **keine Gesundheitsangaben**. **Kein Führungszeugnis:**
Beim erweiterten Führungszeugnis (§ 72a SGB VIII) darf der Verein nur festhalten, dass er Einsicht genommen hat, das Datum des
Zeugnisses und ob eine einschlägige Verurteilung vorliegt – mit eigener Löschfrist. Dafür ist diese Liste nicht gedacht: weder Inhalt
noch Kopie und auch kein Einsichtsvermerk.

**Minderjährige:** Für Kinder und Jugendliche ist üblicherweise die Einwilligung der Erziehungsberechtigten nötig. VereinsFlow bildet das
über Einwilligungen ab (Nachweis mit Zeitpunkt und Quelle); die Einholung selbst organisiert der Verein. Ein Beitrittsantrag über den
QR-Code erzeugt deshalb bewusst keine Einwilligung beim Mitglied – auch nicht bei einem Geburtsdatum unter 18 –, und das Formular fragt
nicht nach Erziehungsberechtigten: Bei Minderjährigen sollte der Verein deren Zustimmung vor dem Annehmen selbst einholen.

**Spender und Spenden:** Spenden sind steuerliche Aufzeichnungen des Vereins (§ 50 Abs. 7 EStDV: wer hat was wofür
gegeben) und werden **10 Jahre** aufbewahrt (ab Ende des Jahres der Zuwendung bzw. der Erfassung; Nachweise zu Sach- und
Aufwandsspenden ebenso). Ein Mitglied als Spender hat keine eigene Kopie seiner Daten – Name und Anschrift kommen aus den
Stammdaten. **Wird ein Mitglied anonymisiert** (Löschantrag, Papierkorb nach 30 Tagen, Austritt nach 24 Monaten), kopiert die
Anonymisierung vorher Name und Anschrift in den Spender und **sperrt** ihn (Art. 18 DSGVO, Grund „Mitglied anonymisiert“):
Spenden, Buchungen und Bestätigungen bleiben bis zum Ende der Frist erhalten (Art. 17 Abs. 3 lit. b DSGVO), es lassen sich
aber keine neuen Spenden mehr erfassen; die Oberfläche zeigt „Früheres Mitglied (gesperrt)“. Eine noch fehlende
Zuwendungsbestätigung für einen gesperrten Spender stellt VereinsFlow nicht mehr aus; bittet er ausdrücklich darum, macht der
Verein das von Hand. **Zuwendungsbestätigungen** speichern Name und Anschrift des Spenders so, wie sie gedruckt wurden (das
Doppel, § 50 Abs. 7 EStDV) – sichtbar nur mit „Finanzen ansehen“, aufbewahrt bis Ende des Ausstellungsjahres + 10 Jahre. Andere Spender (Personen, Firmen) lassen sich **sperren** (mit Grund) und **löschen**, solange es keine Spenden von
ihnen gibt; endgültig entfernt die Aufbewahrungsroutine sie erst nach Ablauf der 10 Jahre ([ADR-0022](adr/0022-aufbewahrung.md)). Auskunft für andere
Spender gibt die Spender-Liste (alles Gespeicherte steht in der Zeile). Einträge der Spenden im Änderungsprotokoll enthalten
**keine Namen und Anschriften** (sie bleiben 10 Jahre); bei einer geänderten Spender-Anschrift steht dort nur, welche Felder
sich geändert haben. Vor dem Verschieben eines Mitglieds in den Papierkorb weist VereinsFlow auf noch fehlende
Zuwendungsbestätigungen hin.

## Betroffenenrechte – was die Anwendung bietet

Alle Funktionen finden Angemeldete unter **„Datenschutz“** (Menü „Persönlich“). Wie die Löschung abläuft, erklärt zusätzlich eine
öffentliche Seite ohne Anmeldung: **`/konto-loeschen`** (siehe [Kontolöschung](#kontolöschung)).

| Recht                                          | Umsetzung                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Auskunft und Übertragbarkeit** (Art. 15, 20) | **Datenexport** als JSON: alle eigenen Daten je Verein (Konto, Stammdaten, Einwilligungen, Qualifikationen, Anmeldungen, Anwesenheit, Schichten, Aufgaben, Benachrichtigungen, selbst geschriebene Nachrichten, Meldungen an die Vereinsverwaltung, der eigene Beitrittsantrag solange aufbewahrt, die eigenen Spenden mit Status der Zuwendungsbestätigung, Kalender-Abos, Sitzungen, Push-Geräte (nur Bezeichnung und Zeitpunkte), eigene Protokoll­aktionen). Enthält **nichts über andere Personen** und keine Geheimnisse (Passwort-Hash, Token). Mit Rate-Limit, nie zwischengespeichert.                                                     |
| **Berichtigung** (Art. 16)                     | Profil bearbeiten; Berechtigte pflegen Stammdaten                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| **Löschung** (Art. 17)                         | **Löschantrag** mit Passwort-Bestätigung und **14 Tagen Bedenkzeit** (jederzeit zurückziehbar). Danach: Konto und Sitzungen werden gelöscht, verknüpfte Mitgliedsdatensätze **anonymisiert**, Namen im Änderungsprotokoll **geschwärzt**. Eigene Entwürfe werden gelöscht; gesendete Nachrichten in Gruppen bleiben für die Empfänger lesbar, aber ohne Absender („Früheres Mitglied“) – wie in einer WhatsApp-Gruppe. Wer das nicht möchte, ruft seine Nachrichten vorher zurück. Nicht möglich, wenn die Person **letzter Administrator** ihres Vereins ist – dann zuerst Verantwortung übergeben. Im Einzelnen: [Kontolöschung](#kontolöschung). |
| **Einwilligung widerrufen** (Art. 7)           | Newsletter und Fotoveröffentlichung selbst in „Datenschutz“; jede Änderung wird als neues Ereignis gespeichert (Nachweis bleibt)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| **Einschränkung, Widerspruch** (Art. 18, 21)   | Mitglied sperren (Status „gesperrt“) bzw. Löschantrag; im Einzelfall über den Verein                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

**Buchungen im Kassenbuch** stehen im Datenexport nur, wenn sie dem Mitglied zugeordnet sind (Gegenüber ist das Mitglied).
Buchungen, in denen die Person nur mit ihrem Namen steht (als Gegenüber oder im Buchungstext, ohne Mitgliedszuordnung), werden
**nicht automatisch exportiert**: Namen sind frei wählbar und nicht eindeutig, ein automatischer Abgleich lieferte auch Buchungen
anderer Personen. Bei einer Auskunft muss der Verein solche Buchungen von Hand prüfen (Kassenbuch, Suche nach dem Namen – mit
Recht „Finanzen ansehen“) und der Person gesondert mitteilen.

**Anonymisierung** heißt: Der Datensatz bleibt als leere Hülle („Gelöschtes Mitglied“) bestehen, damit Statistiken (Helferstunden,
Teilnehmerzahlen vergangener Veranstaltungen) und Verweise heil bleiben – aber Name, Kontakt, Adresse, Geburtsdatum, Notizen,
Einwilligungen, Gruppen- und Abteilungszugehörigkeiten und Dokumente der Person sind entfernt bzw. im Papierkorb. Ist ein
Benutzerkonto mit dem Mitglied verknüpft und sein Zugang zum Verein **gesperrt** (so nach Austritt, Archivieren oder Löschen),
entfällt dieser Zugang mit: Name und E-Mail-Adresse des Kontos stehen nicht mehr in der Benutzerverwaltung, Benachrichtigungen und
Kalender-Abos der Person in diesem Verein sind gelöscht, und auch ein abweichender Kontoname wird im Änderungsprotokoll
geschwärzt. Ein **aktiver** Zugang bleibt – den hat der Verein bewusst freigegeben, und so wird nie der letzte
Vereinsadministrator ausgesperrt. Das Konto selbst bleibt bestehen (andere Vereine; löschen kann es die Person per Löschantrag).
In Texten des
Änderungsprotokolls ersetzt „Gelöschtes Mitglied“ den Namen. In Benachrichtigungen anderer Personen geschieht das nur an den
Stellen, an denen die Anwendung selbst den Namen einsetzt („Löschantrag: …“ an den Vorstand, „… hat sich für … eingetragen“ bzw.
„… ausgetragen“ an Schichtverantwortliche, „Frage von …“ bei Meldungen, „… hat dich hinzugefügt“ im Chat). Freie Texte wie
Betreff, Nachrichtenvorschau, Schicht- oder Veranstaltungstitel bleiben unverändert – wie Chat-Nachrichten –, denn den Kontonamen
wählt jede Person selbst. Ausnahme sind steuerliche Aufzeichnungen:
Buchungen und Spenden behalten den Namen, ein Spender zusätzlich die Anschrift (gesperrt, siehe „Spender und Spenden“). Die Umsetzung
(`src/server/privacy/`) läuft in einer Transaktion und ist mehrfach ausführbar.

## Kontolöschung

Was mit einem Löschantrag geschieht, beschreibt für Betroffene auch die **öffentliche Seite `/konto-loeschen`** – ohne Anmeldung
erreichbar, verlinkt von der Anmeldung, den Rechtstexten (Fußzeile, Datenschutzerklärung „Ihre Rechte“) und von „Datenschutz“ in der
Anwendung. Google Play verlangt eine solche Seite für Apps mit Benutzerkonten; ihre Adresse steht in der Play Console (siehe
[OPERATIONS.md](OPERATIONS.md#app-ansicht-android-app-und-iphone)). Sie nennt App und Entwickler („VereinsFlow“), die Schritte in der App
und im Browser, die Bedenkzeit samt Zurückziehen, was gelöscht wird und was aus welchem Grund bleibt, und was ohne Zugang zu tun ist:
Passwort zurücksetzen, sonst an den Verein wenden – und, nur wenn `SUPPORT_EMAIL` gesetzt ist, an den Support des Betreibers. Die Seite
gibt genau die Umsetzung in `src/server/privacy/deletion.ts` und `anonymize.ts` wieder (Fristen aus denselben Konstanten). **Ändert sich
dort etwas, muss `src/app/(legal)/konto-loeschen/page.tsx` mit** – und diese Tabelle:

| Daten                                                                                                                                        | Bei Ausführung des Antrags (nach 14 Tagen)                                                                                                                                                                 | Warum                                                                                                                              |
| -------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Konto: Name, E-Mail-Adresse, Passwort-Hash, Sitzungen, Reset- und Bestätigungs-Token                                                         | gelöscht                                                                                                                                                                                                   | –                                                                                                                                  |
| Mitgliedschaften (Zugang und Rolle je Verein) samt Benachrichtigungen und Kalender-Abo-Links; Push-Geräte; offene Einladungen an die Adresse | gelöscht                                                                                                                                                                                                   | –                                                                                                                                  |
| Mit dem Konto verknüpfte Mitgliedsdatensätze – in **allen** Vereinen der Person                                                              | **anonymisiert:** Name, Mitgliedsnummer, Kontakt, Anschrift, Geburtsdatum, Funktion und Notizen entfernt; Einwilligungen, Abteilungen, Gruppen gelöscht; Anmerkungen bei Zu-/Absagen und Schichten geleert | Die leere Hülle mit Ein-/Austrittsdatum, Teilnahmen, Schichten samt Stunden und Zuständigkeiten hält Statistiken und Verweise heil |
| Dokumente zum Mitgliedsdatensatz (z. B. Aufnahmeantrag)                                                                                      | Papierkorb, nach 30 Tagen samt Datei entfernt                                                                                                                                                              | –                                                                                                                                  |
| Eigene Meldungen an die Vereinsverwaltung                                                                                                    | gelöscht; als Bearbeiter eingetragene Verweise auf das Konto gelöst                                                                                                                                        | freie Texte, möglicher Personenbezug                                                                                               |
| Nachrichten                                                                                                                                  | Entwürfe gelöscht; gesendete bleiben ohne Absender („Früheres Mitglied“); zurückgerufene sieht niemand mehr, sie bleiben aber ohne Absender gespeichert                                                    | für die Empfänger lesbar wie in einer WhatsApp-Gruppe; wer das nicht will, ruft vorher zurück                                      |
| Vom Konto angelegte Inhalte des Vereins (Veranstaltungen, Aufgaben, Dokumente)                                                               | bleiben                                                                                                                                                                                                    | gehören dem Verein                                                                                                                 |
| Rechnungen                                                                                                                                   | bleiben; Verweise „erfasst von“ und „bezahlt markiert von“ gelöst                                                                                                                                          | gesetzliche Aufbewahrungspflichten                                                                                                 |
| Änderungsprotokoll                                                                                                                           | Namen geschwärzt („Gelöschtes Mitglied“); Einträge bleiben bis zur Frist des Vereins (Vorgabe 36 Monate)                                                                                                   | Nachvollziehbarkeit und Sicherheit                                                                                                 |
| Der Löschantrag selbst                                                                                                                       | bleibt: Zeitpunkte, Ergebnis und ein freiwillig angegebener Grund – ohne Name und E-Mail-Adresse                                                                                                           | Nachweis, dass und wann gelöscht wurde                                                                                             |
| Datensicherungen                                                                                                                             | bis zum Ablauf der jeweiligen Sicherung: 14 Tage auf dem Server, 30 Tage in der Kopie außerhalb                                                                                                            | liegen außerhalb der Anwendung (siehe [OPERATIONS.md](OPERATIONS.md#datensicherung))                                               |

Die Verantwortlichen des Datenschutzes (Recht `privacy:manage`) werden über den Antrag benachrichtigt und sehen ihn in „Datenschutz“, müssen
aber nichts tun. **Ohne Anmeldung** (Passwort und E-Mail-Zugang verloren, oder „Kein aktiver Verein“, weil die Mitgliedschaft gesperrt oder
der Verein deaktiviert ist) gibt es keinen Selbstbedienungsweg: Der Verein kann den Zugang entziehen und den Mitgliedsdatensatz löschen
(Papierkorb, danach anonymisiert) – das Konto selbst bleibt dann aber bestehen. Ein Werkzeug, mit dem der Betreiber ein Konto auf eine
Anfrage über `SUPPORT_EMAIL` hin löscht, gibt es noch nicht (siehe [ROADMAP.md](ROADMAP.md#weitere-vorhaben)).

## Aufbewahrung und automatische Löschung

Der Aufbewahrungsjob (`retention`) läuft mit den **Fristen des jeweiligen Vereins** (Vereinseinstellungen). Vorgaben und Grenzen:

| Daten                                                                                          | Vorgabe                                                    | Einstellbar          | Wirkung                                                        |
| ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | -------------------- | -------------------------------------------------------------- |
| Mitglieder im **Papierkorb**                                                                   | 30 Tage                                                    | 7 – 365 Tage         | anonymisiert                                                   |
| **Ausgetretene** Mitglieder                                                                    | 24 Monate                                                  | 0 (nie) – 120 Monate | anonymisiert                                                   |
| **Änderungsprotokoll**                                                                         | 36 Monate                                                  | 6 – 120 Monate       | Einträge gelöscht                                              |
| Gelöschte **Dokumente**                                                                        | 30 Tage                                                    | fest                 | Datei und Datensatz entfernt                                   |
| Ersetztes oder entferntes **Vereinslogo**                                                      | sofort                                                     | fest                 | Datei gelöscht                                                 |
| Erledigte **Meldungen** an die Vereinsverwaltung (Hilfe & Support)                             | 12 Monate nach der letzten Änderung                        | fest                 | gelöscht                                                       |
| Benachrichtigungen                                                                             | gelesen 90, ungelesen 180 Tage                             | fest                 | gelöscht                                                       |
| Abgelaufene oder lange inaktive Sitzungen, Rate-Limit-Zähler, benutzte/abgelaufene Reset-Token | mit Ablauf (Token: nach 7 Tagen)                           | fest                 | gelöscht                                                       |
| Widerrufene Kalender-Abo-Links                                                                 | 30 Tage                                                    | fest                 | gelöscht                                                       |
| **Push-Geräte** mit fehlgeschlagener Zustellung und ohne Erfolg seit 30 Tagen                  | 30 Tage                                                    | fest                 | gelöscht                                                       |
| **Beitrittsanträge** (QR-Code): angenommen oder abgelehnt                                      | 30 Tage nach der Entscheidung                              | fest                 | gelöscht                                                       |
| **Beitrittsanträge**, nie entschieden                                                          | 180 Tage nach dem Eingang                                  | fest                 | gelöscht                                                       |
| **Spenden**, Spender und Nachweise (Sach- und Aufwandsspenden)                                 | 10 Jahre nach Ende des Jahres der Zuwendung bzw. Erfassung | fest (gesetzlich)    | vorher nicht löschbar; danach gelöscht, wie die Finanzen unten |
| **Finanzen** (Kassenbuch, Belege, Beiträge, Mandate, Kontoauszüge)                             | 10 Jahre nach Ende des Jahres der letzten Änderung         | fest, anhaltbar      | bereinigt: Namen, Texte und Belege entfernt; Beträge bleiben   |
| **Anwesenheit** bei Terminen (Training, Probe, Versammlung)                                    | 24 Monate nach dem Termin                                  | fest                 | gelöscht                                                       |

**Finanzen nach Ablauf der Frist** ([ADR-0022](adr/0022-aufbewahrung.md)): Die Aufbewahrungsroutine bereinigt ein Jahr des
Kassenbuchs, sobald seine Fristen abgelaufen sind (auch die seiner Abschlüsse – der Dezember-Abschluss vom Januar zählt zum neuen
Jahr): Buchungstexte, Gegenüber, Notizen, Belege, Abschlüsse und Kassenstürze. Erledigte Beiträge, Zahlungen, Lastschriften, Mandate
und Beitragsläufe verlieren Namen, Texte und Kontodaten; Spenden, Zuwendungsbestätigungen, Spender ohne Spenden und Umsätze vom
Kontoauszug werden gelöscht. Beträge bleiben ohne Personenbezug (Kontostände, Kassenberichte). Während einer Betriebsprüfung oder
eines Rechtsstreits hält der Verein das Bereinigen auf der Seite „Abschluss“ an (§ 147 Abs. 3 Satz 5 AO) – dann bleiben auch die
Einträge der Finanzen im Änderungsprotokoll. Jede Bereinigung steht ohne Inhalte im Protokoll (`FinancePurge`, Änderungsprotokoll).

Gesetzliche Aufbewahrungspflichten (z. B. steuerrechtlich für Rechnungen und Beitragsbelege, i. d. R. 10 Jahre) gehen vor und sind
vom Verein zu beachten: Rechnungen sind Dokumente und landen beim Löschen wie diese im Papierkorb (nach 30 Tagen entfernt) – der Verein
sollte sie deshalb archivieren statt löschen. Löscht jemand sein Konto, bleiben die Rechnungen des Vereins erhalten; nur die Verweise
„erfasst von“ und „bezahlt markiert von“ werden gelöst – ebenso „erfasst von“ bei der Anwesenheit. Die Vorgaben oben sind **Voreinstellungen**, keine Rechtsempfehlung – der Verein legt sie fest.

## Cookie-Konzept

- **Sitzung:** das technisch notwendige **Sitzungs-Cookie** (`vf_session`, in Produktion `__Host-vf_session`) mit zufälliger Kennung. `HttpOnly`,
  `SameSite=Lax`, `Secure` in Produktion. Es enthält keine Personendaten und dient nicht dem Tracking.
- **Zwei-Faktor-Schritt:** Wer die Zwei-Faktor-Anmeldung nutzt, bekommt zwischen Passwort und Code für höchstens **5 Minuten** ein zweites,
  ebenso notwendiges Cookie (`vf_session_2fa`, in Produktion `__Host-vf_session_2fa`). Es ist verschlüsselt, `HttpOnly`, `SameSite=Strict`,
  hält nur fest, dass das Passwort stimmte, und wird nach dem Code, bei „Abbrechen“ oder einer neuen Anmeldung gelöscht.
- **Lokale Speicherung:** der Browser merkt sich die gewählte Darstellung (hell/dunkel) – nur auf dem Gerät, ohne Personenbezug.
- **App-Ansicht (Service Worker):** Er legt auf dem Gerät nur die statische Offline-Seite ab – **keine** Seiten, Vereins- oder Personendaten,
  auch nicht in der Android-App oder auf dem Home-Bildschirm. Ohne Verbindung ist deshalb nichts zu sehen; ein verlorenes Gerät enthält
  nach dem Abmelden nichts Lesbares aus VereinsFlow. Die vorbereitete Erkennung der Android-App (`src/lib/app-mode.ts`) merkt sich im
  Sitzungsspeicher des Tabs höchstens den Wert „android-app“ (ohne Personenbezug, endet mit dem Tab).
- **Push-Benachrichtigungen (Web Push):** freiwillig und standardmäßig aus; sie werden erst nach einem Klick der Person im Profil (und
  der Erlaubnis im Browser) für **dieses Gerät** eingeschaltet – Einwilligung nach Art. 6 Abs. 1 lit. a DSGVO, § 25 Abs. 1 TDDDG. Gespeichert wird
  je Gerät ein Abo (Adresse beim Push-Dienst des Browser-Herstellers, zwei Schlüssel, kurze Gerätebezeichnung aus dem User-Agent, Zeitpunkt
  der letzten Zustellung, Zähler der Fehlversuche). Die Adresse ist ein Geheimnis: Sie wird nie protokolliert, nie ausgeliefert und nur zum
  Senden benutzt; Server und Push-Dienst nehmen nur Adressen der bekannten Dienste an (Google/FCM, Apple, Mozilla, Microsoft). **Inhalt:** Die
  Meldung enthält keine Namen, Personendaten oder Nachrichtentexte, nur einen festen, allgemeinen Satz je Art der Benachrichtigung („Neue
  Nachricht“) und den internen Link (`src/modules/notifications/push-payload.ts`, per Test abgesichert); sie ist nach dem Standard Web Push
  Ende-zu-Ende verschlüsselt, der Hersteller sieht nur Zeit und Empfängergerät. **Ende:** Ausschalten im Profil, Abmelden von diesem Gerät,
  Kontolöschung, Fehlermeldung „Gerät abgemeldet“ des Push-Dienstes (404/410) und die automatische Bereinigung nach 30 Tagen ohne Erfolg
  löschen das Abo. Die Datenschutzerklärung (Punkt 3) nennt das für die Nutzer.
- **Keine Drittanbieter:** keine Analyse, keine Werbung, keine eingebetteten Inhalte. Damit ist **kein Einwilligungsbanner** erforderlich
  (§ 25 Abs. 2 Nr. 2 TDDDG: unbedingt erforderlich für den ausdrücklich gewünschten Dienst).
- Bindet ein Verein später Dienste Dritter ein, ist die Einwilligungsfrage neu zu bewerten.

## Technische und organisatorische Maßnahmen (Art. 32)

Ausführlich in [SECURITY.md](SECURITY.md). Kurzfassung: Mandantentrennung (Kontext, gefilterter Datenbank-Client, zusammengesetzte
Fremdschlüssel), Rollen- und Abteilungsrechte, Argon2id-Passwörter, Zwei-Faktor-Anmeldung (freiwillig), Sitzungs-Timeout, Rate-Limits, unveränderliches
Änderungsprotokoll, gekürzte IP-Adressen, sichere Uploads, Verschlüsselung der Übertragung (HTTPS/HSTS in Produktion), Datensparsamkeit
durch automatische Löschung. **Vom Betreiber zu verantworten:** Verschlüsselung der Datenträger, Datensicherung, Zugriffskontrolle
auf Server und Datenbank, Aktualisierungen (siehe [OPERATIONS.md](OPERATIONS.md)).

## Checkliste für Vereine (Hinweise, keine Rechtsberatung)

1. **Impressum und Datenschutzerklärung** ausfüllen – die Seiten `/impressum` und `/datenschutzerklaerung` enthalten Platzhalter in eckigen Klammern.
2. **Verarbeitungsverzeichnis** (Art. 30) anlegen; die Tabelle „Welche Daten, wozu“ dient als Grundlage.
3. **Auftragsverarbeitungsvertrag** mit dem Betreiber und dem Hosting-/Mail-Anbieter abschließen.
4. Prüfen, ob ein **Datenschutzbeauftragter** zu benennen ist (Schwellenwerte im BDSG), und die zuständige **Aufsichtsbehörde** in die Erklärung eintragen.
5. **Aufbewahrungsfristen** in den Vereinseinstellungen an die eigenen Vorgaben anpassen.
6. **Einwilligungen** (Foto, Newsletter, Minderjährige) einholen und in VereinsFlow festhalten.
7. **Mitarbeitende und Ehrenamtliche** auf das Datengeheimnis verpflichten und Rollen sparsam vergeben („so wenig Rechte wie nötig“).
8. Ablauf für **Datenpannen** (Meldung binnen 72 Stunden, Art. 33) festlegen.
