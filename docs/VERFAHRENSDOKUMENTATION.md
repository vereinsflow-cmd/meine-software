# Verfahrensdokumentation Kassenbuch (Fassung 9, November 2026)

Diese Beschreibung erklärt, wie VereinsFlow das Kassenbuch eines Vereins führt – für den Verein selbst, für Kassenprüfer
und für das Finanzamt (GoBD, Rz. 151 ff.). Sie gilt für jeden Verein, der das Kassenbuch in VereinsFlow nutzt; der Verein
ergänzt sie um seine eigene Organisation (wer bucht, wer prüft, wo liegen Papierbelege). Fachbegriffe sollte ein
Steuerberater prüfen. Technische Einzelheiten: [ADR-0010](adr/0010-finanzen-kassenbuch.md), für die Spenden
[ADR-0013](adr/0013-spenden.md).

## 1. Allgemeine Beschreibung

- **Zweck:** Erfassen aller Einnahmen und Ausgaben des Vereins auf seinen Konten (Bankkonten, Barkassen), mit Belegen,
  Monatsabschluss und Kassensturz.
- **System:** VereinsFlow, eine Web-Anwendung. Daten liegen in einer PostgreSQL-Datenbank; jeder Verein sieht nur seine
  eigenen Daten (Mandantentrennung in Anwendung und Datenbank).
- **Beginn:** Der Verein legt fest, ab welchem Tag er in VereinsFlow bucht, und trägt die Anfangsbestände seiner Konten
  zu diesem Tag ein. Frühere Vorgänge gehören in die bisherigen Unterlagen.

## 2. Rollen und Rechte

- **Finanzen ansehen** (`finance:read`): Kontostände, Buchungen, Belege, Rechnungen samt Datei, Abschlüsse sehen.
  Standard: Vorstand, Vereinsadministration, Kassenprüfer.
- **Finanzen bearbeiten** (`finance:manage`): buchen, stornieren, Belege anhängen, Kassensturz, Monatsabschluss, Konten
  und Kategorien pflegen, Spenden erfassen und zuordnen, Spender und Finanzamt-Angaben pflegen. Standard: Vorstand
  (Kassenwart), Vereinsadministration.
- **Finanzen exportieren** (`finance:export`): das Buchungsjournal als CSV-Datei und den DATEV-Buchungsstapel
  herunterladen. Standard: Vorstand, Vereinsadministration, Kassenprüfer.
- **Kassenprüfer** (eigene Standardrolle): sieht alle Finanzen und exportiert sie, kann aber nichts buchen, stornieren,
  abschließen oder einstellen. So bleibt die Prüfung von der Kassenführung getrennt. Der **Prüfvermerk** bleibt auf
  Papier: Der gedruckte Kassenbericht hat dafür die Zeile „Geprüft: Ort, Datum, Unterschrift Kassenprüfer“; einen
  digitalen Prüfvermerk gibt es nicht.
- Die Rechte gelten nur vereinsweit; Abteilungsleitungen und Mitglieder sehen die Finanzen nicht. Wer welche Rolle hat,
  legt der Verein unter „Mitglieder“ fest.

## 3. Buchen

- Jede Buchung hat eine **fortlaufende Nummer je Jahr** („2026-0042“) ohne Lücken, ein Buchungsdatum (Tag, an dem das
  Geld geflossen ist; nicht in der Zukunft), Konto, Betrag, Beschreibung und optional das Gegenüber.
- Der Betrag kann auf **mehrere Kategorien** aufgeteilt werden (Zeilen), jeweils mit Abteilung oder Veranstaltung.
  Kategorien sind in Alltagssprache benannt und einem steuerlichen Bereich zugeordnet (ideeller Bereich,
  Vermögensverwaltung, Zweckbetrieb, wirtschaftlicher Geschäftsbetrieb). Jede Zeile speichert Kategoriename und Bereich
  zum Zeitpunkt der Buchung – spätere Änderungen an der Kategorie verändern frühere Buchungen nicht.
- Die **Barkasse** kann an keinem Tag ins Minus rutschen; die Datenbank prüft das beim Speichern.
- Bargeld zur Bank bringen ist eine **Umbuchung** (zwei Buchungen mit gemeinsamer Kennung) – weder Einnahme noch Ausgabe.
- Beim Speichern hält die Datenbank fest, wann und von wem gebucht wurde. Alle Vorgänge stehen zusätzlich im
  Änderungsprotokoll des Vereins.

## 4. Unveränderbarkeit und Korrekturen

- Gespeicherte Buchungen lassen sich **weder ändern noch löschen** – das verhindert die Datenbank selbst (Trigger),
  unabhängig von der Anwendung.
- Eine falsche Buchung wird **storniert**: Eine Gegenbuchung mit eigener Nummer hebt sie genau auf und verweist auf sie;
  jede Buchung kann höchstens einmal storniert werden, ein Storno nicht noch einmal. „Korrigieren“ ist Storno und neue
  Buchung in einem Schritt. Das Storno trägt das Datum der ursprünglichen Buchung, solange deren Monat offen ist, sonst
  den ersten offenen Tag.
- Anfangsbestände werden über „Anfangsbestand korrigieren“ geändert (Storno und neuer Anfangsbestand), solange der Beginn
  des Kassenbuchs nicht abgeschlossen ist.
- **Zahlungen auf Beiträge** (Etappe 8): „Zahlung erfassen“ bucht die Einnahme (Kategorien aus den Zeilen der bezahlten
  Beiträge, ein Überschuss als „Mitgliedsbeiträge – Guthaben“) und ordnet sie den Beiträgen des Zahlers zu; die Buchung
  trägt einen Eigenbeleg mit den Beitragsnummern. Eine falsch erfasste Zahlung wird storniert – das Storno hebt auch ihre
  Zuordnungen auf, die Beiträge sind wieder offen. „Korrigieren“ gibt es dafür nicht (stornieren und neu erfassen). Guthaben
  später zu verrechnen und eine Zuordnung zu lösen ändert das Kassenbuch nicht (das Geld ist schon gebucht).
- **Kontoauszug** (Etappe 9–10): Umsätze des Girokontos werden aus der Datei der Bank (camt.053 oder CSV) eingelesen und
  einzeln gebucht oder mit einer vorhandenen Buchung verknüpft; Tag, Betrag und Konto kommen unverändert aus dem Auszug, der
  Umsatz bleibt mit der Buchung verbunden (Nachweis). Ein Umsatz lässt sich nicht doppelt einlesen; was die Bank gemeldet hat,
  lässt sich nicht ändern. Der Kontostand laut Bank wird mit dem Kassenbuch abgeglichen. Der Kontoauszug selbst bleibt Beleg
  der Zahlung und wird wie bisher aufbewahrt.
- **Lastschrift** (Etappe 11–13): Die Gutschrift eines Einzugs ist eine Einnahme mit einer Zahlung je Lastschrift;
  Beitragsnummern, SEPA-Datei (Prüfsumme) und Vorabankündigung stehen im Programm (Eigenbeleg), der Kontoauszug ist der
  Nachweis. Eine Rücklastschrift wird als eigene Buchung festgehalten (Minderung der Einnahmen, Bankgebühr gesondert) und
  öffnet den Beitrag wieder. Die unterschriebenen Mandate bewahrt der Verein auf (mindestens 14 Monate nach dem letzten
  Einzug).
- **Erinnerungen und Ausbuchen** (Etappe 14): Erinnerungen und Mahnungen ändern das Kassenbuch nicht; jede steht mit Stufe,
  Weg und Frist unveränderlich beim Beitrag und im Änderungsprotokoll. Eine Mahngebühr ist ein eigener Beitrag und wird wie
  jeder Beitrag erst mit der Zahlung gebucht. „Ausbuchen“ hält fest, dass der offene Rest eines Beitrags nicht mehr zu
  bekommen ist (Betrag, Grund, wer, wann) – ohne Buchung, denn das Kassenbuch zeichnet nur Zahlungen auf.

## 5. Belege

- Zu jeder Einnahme und Ausgabe gehört ein Beleg: eine Datei (Foto oder PDF, beim Buchen oder später angehängt) oder ein
  **Eigenbeleg** (kurzer Text: was bezahlt wurde und warum es keinen Beleg gibt). Bezahlte Eingangsrechnungen werden mit
  „Ins Kassenbuch“ gebucht und hängen dann als Beleg an der Buchung.
- Hochgeladene Belege sind Dokumente der Stufe „Nur Finanzen“. Dateien werden beim Hochladen auf Typ und Inhalt geprüft
  und unter einem zufälligen Namen gespeichert.
- **Aufbewahrung:** Hängt ein Dokument an einer Buchung, bleibt es bis zum 31.12. des achten Jahres nach dem Buchungsjahr
  gesperrt (kein Papierkorb, kein Löschen) – geprüft in der Datenbank. Entfernt wird ein Beleg mit dem Jahr seiner Buchung
  (Abschnitt 9), also nach 10 Jahren. Ein Beleg lässt sich nur entfernen, solange der
  Monat der Buchung nicht abgeschlossen ist; die Rechnung, die eine Buchung bezahlt, bleibt immer angehängt.
- Papierbelege bewahrt der Verein zusätzlich nach seinen eigenen Regeln auf (Ort: ______________________).

## 6. Kassensturz

- Die Barkasse wird regelmäßig gezählt (mindestens vor jedem Monatsabschluss). VereinsFlow vergleicht den gezählten
  Betrag mit dem Kassenbuch; eine Differenz muss begründet werden und wird als Buchung „Kassendifferenz“ festgehalten.
- Kassenstürze lassen sich nicht ändern oder löschen.

## 7. Monatsabschluss

- Monate werden der Reihe nach abgeschlossen, frühestens am Tag nach Monatsende; eine Checkliste weist auf fehlende
  Belege, ausstehende Kassenstürze und nicht gebuchte bezahlte Rechnungen hin.
- Beim Abschluss speichert die Datenbank die Kontostände, die Zahl der Buchungen, die höchste Nummer und eine
  **Prüfsumme** (SHA-256 über alle Buchungen und Zeilen des Monats, verkettet mit der Prüfsumme des Vormonats). Die Seite
  „Abschluss“ rechnet die Prüfsummen bei jedem Aufruf nach.
- Danach ist der Monat **festgeschrieben**: keine neuen Buchungen in diesem Zeitraum, kein Entfernen von Belegen. Ein
  Abschluss lässt sich nicht zurücknehmen. Der Abschluss des Dezembers ist der Jahresabschluss.
- **Kassenbericht und Datenzugriff** (Etappe 17–18): Den Kassenbericht eines Jahres (Kontenentwicklung, Einnahmen und
  Ausgaben je Kategorie, je steuerlichem Bereich, je Abteilung und Veranstaltung) rechnet VereinsFlow bei jedem Aufruf aus
  den Buchungen; er heißt „vorläufig“, bis der Dezember abgeschlossen ist. Für Kassenprüfer, Steuerberater und
  Außenprüfung lässt sich das Buchungsjournal eines Jahres als CSV-Datei herunterladen (maschinell auswertbar, je
  Buchungszeile eine Zeile mit Storno-Verweis und Zahl der Belege) – nur mit dem Recht „Finanzen exportieren“; jeder Export
  steht im Änderungsprotokoll.
- **DATEV-Export für die Kanzlei** ([ADR-0024](adr/0024-datev-export-kassenpruefer.md)): Dieselben Buchungen eines
  Kalenderjahres gibt es als DATEV-Buchungsstapel (Format EXTF, Windows-1252) – je Buchungszeile ein Buchungssatz mit dem
  Geldkonto als Konto und dem Konto der Kategorie als Gegenkonto, eine Umbuchung als ein Satz zwischen den beiden
  Geldkonten, ein Storno als eigene Gegenbuchung mit Verweis auf das Original. Die Kontonummern pflegt der Kassenwart unter
  „Konten und Kategorien“ → „DATEV-Export“; sie stehen an Konten und Kategorien, nicht an den Buchungen. **Eine geänderte
  Zuordnung wirkt deshalb auch auf einen neuen Export früherer Jahre** – die Buchungen selbst ändern sich nie. Die Datei
  ist **nicht festgeschrieben** (Festschreibung 0), damit die Kanzlei Steuerschlüssel nachtragen kann; der Abschluss in
  VereinsFlow gilt unabhängig davon. Anfangsbestände stehen nur in der Datei, wenn der Verein das einschaltet (sonst
  stünden sie bei einer Kanzlei, die die Eröffnungswerte führt, doppelt). Fehlt eine Angabe oder eine Kontonummer, gibt es
  keine Datei, sondern eine Liste dessen, was fehlt. Jeder gelungene Export und jede Änderung der DATEV-Einstellungen
  steht im Änderungsprotokoll (Jahr und Zahl der Buchungssätze bzw. Kontenrahmen und Zahl der Nummern – ohne Berater- und
  Mandantennummer).

## 8. Spenden (Aufzeichnung nach § 50 Abs. 7 EStDV)

Spenden sind eine **Nebenaufzeichnung** neben dem Kassenbuch: Sie halten fest, wer was wofür gegeben hat. Das Kassenbuch
bleibt die einzige Aufzeichnung des Geldes.

- **Geldspende:** Jede Geldspende ist genau eine Zeile einer Einnahme der Kategorie „Spenden“ im Kassenbuch. „Spende
  erfassen“ bucht die Einnahme (mit Nummer, wie jede Buchung) und legt die Spende in einem Schritt an; eine schon gebuchte
  Spenden-Einnahme wird über „Als Spende kennzeichnen“ einem Spender zugeordnet. Betrag, Tag der Zuwendung (= Buchungstag)
  sowie Abteilung bzw. Veranstaltung übernimmt die Datenbank aus der Buchung und lässt sie an der Spende nicht ändern; ein
  anderer Zweck geht nur über „Korrigieren“ der Buchung. Spenden-Einnahmen ohne Spender zählen als „Spender fehlt“ mit.
- **Zahlweg:** Bei jeder Geldspende steht, wie der Spender gezahlt hat (Überweisung, bar übergeben, PayPal o. ä.) – auch
  wenn bar übergebenes Geld später vom Verein auf das Girokonto eingezahlt wird. Davon hängt ab, ob eine
  Zuwendungsbestätigung nötig ist.
- **Sach- und Aufwandsspenden** haben keine Buchung (es ist kein Geld geflossen). Sie stehen nur bei den Spenden, mit den
  Grundlagen des Werts: Sachspende mit genauer Bezeichnung (Alter, Zustand, Kaufpreis) und Herkunft; Aufwandsspende mit
  Tätigkeit, Zeitraum, Grundlage des Anspruchs (Satzung bzw. Vereinsordnung, Vorstandsbeschluss, schriftlicher Vertrag),
  Tag der Einräumung, Fälligkeit und Verzicht sowie der Bestätigung, dass der Anspruch vorher feststand (mit Zeitpunkt und
  Person). Die Datenbank prüft die Reihenfolge der Tage. Nachweise (Rechnung, Gutachten, Abrechnung, Verzichtserklärung)
  hängen als Datei oder Vermerk an der Spende.
- **Zweck:** frei verwendbar, eine Abteilung, eine Veranstaltung oder ein anderer fester Zweck (Text). Ein nachträglich
  geänderter Text-Zweck steht mit altem und neuem Wert im Änderungsprotokoll.
- **Korrekturen:** Eine Geldspende ist storniert, sobald ihre Buchung storniert ist; „Korrigieren“ übernimmt die Spende auf
  die neue Buchung. Sach- und Aufwandsspenden werden mit Grund storniert und nie gelöscht. „Kennzeichnung zurücknehmen“
  löst nur die Zuordnung einer Geldspende, die Buchung bleibt.
- **Abgeschlossene Monate:** Spenden bleiben dort erfass- und zuordenbar (die Buchungen selbst bleiben unverändert); neue
  Geldspenden lassen sich wie jede Buchung nur im offenen Zeitraum buchen.
- **Finanzamt-Angaben** (Finanzamt, Steuernummer, Art und Datum des Bescheids, letzter Veranlagungszeitraum, begünstigte
  Zwecke) stehen in den Einstellungen der Finanzen. VereinsFlow rechnet daraus taggenau, bis wann der Verein
  Zuwendungsbestätigungen ausstellen darf (§ 63 Abs. 5 AO), und warnt 90 Tage vorher.
- **Vereinfachter Nachweis bis 300 €:** Für Überweisungen bis 300 € je Zuwendung druckt der Verein den „Beleg für den
  vereinfachten Zuwendungsnachweis“ aus den Finanzamt-Angaben; der Spender legt ihn zusammen mit seinem Kontoauszug vor
  (§ 50 Abs. 4 EStDV). Der Text ist ein eigener Vorschlag, kein amtliches Muster.
- **Zuwendungsbestätigungen** (Etappe 16) entstehen nach den amtlichen Mustern (Geld- bzw. Aufwandsspende, Sachspende,
  Sammelbestätigung) mit einer lückenlosen Nummer je Ausstellungsjahr und nur, solange der Bescheid gilt. Das Doppel
  (§ 50 Abs. 7 EStDV) speichert VereinsFlow elektronisch – der gedruckte Inhalt mit Prüfsumme, unveränderlich. Eine
  falsche Bestätigung wird mit Grund storniert (das Doppel bleibt, die Nummer auch); danach lässt sich die Spende ändern und
  neu bestätigen. Solange eine Spende bestätigt ist, lässt sie sich nicht ändern oder stornieren – auch ihre Buchung nicht.
  Unterschrieben wird von Hand; eine Zweitschrift ist als solche gekennzeichnet und steht im Änderungsprotokoll.
- **Zuwendungsbestätigungen** (lückenlose Nummern, unveränderliches Doppel, Storno, Zweitschrift) folgen mit Teil 2 und
  werden dann hier beschrieben. Bis dahin zeigt VereinsFlow je Spende, ob eine Bestätigung nötig ist; der Verein stellt sie
  wie bisher außerhalb aus und bewahrt das Doppel selbst auf.

## 9. Datensicherheit und Aufbewahrung

- Anmeldung mit persönlichem Konto; Rechte werden bei jedem Zugriff geprüft. Downloads laufen über eine geprüfte Route.
- Datensicherung durch den Betreiber nach [OPERATIONS.md](OPERATIONS.md): täglich Datenbank und Dateiablage, mindestens
  7–30 Tage aufbewahrt, Wiederherstellung regelmäßig getestet.
- Bücher und Abschlüsse werden 10 Jahre aufbewahrt, Belege 8 Jahre (jeweils ab Ende des Kalenderjahres). Spenden und
  ihre Nachweise werden 10 Jahre aufbewahrt: Ein Nachweis bleibt mindestens bis zum 31.12. des zehnten Jahres nach dem
  Jahr der Zuwendung bzw. der Erfassung (das spätere) gesperrt; hängt dasselbe Dokument auch an einer Buchung, gilt die
  längere Frist. Sach- und Aufwandsspenden lassen sich vorher nicht löschen. Einträge der Finanzen im Änderungsprotokoll
  bleiben 10 volle Jahre (sie enthalten bei den Spenden keine Namen und Anschriften). Personenbezogene Angaben in
  Buchungen und Spenden (Name des Gegenübers bzw. Spenders) bleiben bis zum Ende der Frist erhalten (Art. 17 Abs. 3 lit. b
  DSGVO); wird ein Mitglied anonymisiert, bleiben Name und Anschrift als gesperrte Momentaufnahme beim Spender.
- **Nach Ablauf der Frist** ([ADR-0022](adr/0022-aufbewahrung.md)) bereinigt VereinsFlow die Daten von selbst,
  10 Jahre ab Ende des Jahres ihrer letzten Änderung: Ein Jahr des Kassenbuchs kommt dran, wenn auch alle seine Abschlüsse
  und Kassenstürze ihre Frist hinter sich haben (der Dezember-Abschluss vom Januar zählt zum neuen Jahr), und nur nach den
  Jahren davor. Dann werden Buchungstexte, Gegenüber, Notizen und die Verknüpfung zur gebuchten Rechnung geleert und Belege,
  Monatsabschlüsse und Kassenstürze des Jahres gelöscht – Nummern, Tage, Beträge, Konten, Kategorien und Bereiche bleiben,
  sodass Kontostände, Kassenberichte und die Prüfsummen der späteren Abschlüsse weiter stimmen. Erledigte Beiträge,
  Zahlungen, Lastschriften und Mandate verlieren Namen, Texte und Kontodaten; Spenden, Zuwendungsbestätigungen (Doppel),
  Spender ohne Spenden und Umsätze vom Kontoauszug werden gelöscht. Statt eines Textes steht dann „Bereinigt“.
- **Anhalten:** Solange Unterlagen noch gebraucht werden (Betriebsprüfung, Rechtsstreit, offene Steuerfestsetzung – § 147
  Abs. 3 Satz 5 AO), hält der Kassenwart das Bereinigen auf der Seite „Abschluss“ mit Grund an; dann bleibt alles. Die Seite
  zeigt je Jahr, bis wann es aufbewahrt wird und wann es bereinigt wurde. Jede Bereinigung steht mit ihren Anzahlen (ohne
  Inhalte) im Änderungsprotokoll.

## 10. Änderungen an dieser Dokumentation

| Fassung | Datum      | Änderung                                                       |
| ------- | ---------- | -------------------------------------------------------------- |
| 1       | 05.10.2026 | Erste Fassung: Buchen, Storno, Belege, Kassensturz, Abschluss. |
| 2       | 07.10.2026 | Spenden als Nebenaufzeichnung, Aufbewahrung der Nachweise.     |
| 3       | 29.11.2026 | Zahlungen auf Beiträge, Guthaben, Storno einer Zahlung.        |
| 4       | 29.11.2026 | Kontoauszug einlesen, Umsätze buchen und abgleichen.           |
| 5       | 29.11.2026 | Lastschrift: Einzug, Gutschrift, Rücklastschrift.              |
| 6       | 29.11.2026 | Erinnerungen, Mahngebühr, Ausbuchen.                           |
| 7       | 29.11.2026 | Zuwendungsbestätigungen: Doppel, Storno, Zweitschrift.         |
| 8       | 29.11.2026 | Kassenbericht, Export des Buchungsjournals.                    |
| 9       | 29.11.2026 | Bereinigen nach Ablauf der Aufbewahrungsfrist, Anhalten.       |
| 10      | 05.12.2026 | DATEV-Export (Buchungsstapel), Kontonummern, Festschreibung 0. |
| 11      | 05.12.2026 | Rolle Kassenprüfer (ansehen, exportieren); Prüfvermerk Papier. |
