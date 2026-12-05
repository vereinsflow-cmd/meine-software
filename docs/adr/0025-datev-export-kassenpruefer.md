# ADR-0025: DATEV-Export (Buchungsstapel für die Kanzlei) und Standardrolle „Kassenprüfer“

Status: gültig (Dezember 2026)

## Kontext

Vereine mit Steuerberater geben ihre Buchungen an die Kanzlei, und die arbeitet mit DATEV. Das Buchungsjournal als CSV
([ADR-0019](0019-berichte-export.md)) lässt sich dort nur mit Handarbeit einlesen; das DATEV-Format „EXTF Buchungsstapel“
liest die Kanzlei direkt. Dafür braucht jede Buchung ein Konto und ein Gegenkonto aus dem Kontenrahmen der Kanzlei –
VereinsFlow kennt aber nur Geldkonten und Kategorien in Alltagssprache. DATEV führt für Vereine seit 2025 nur noch den
SKR 42 (fünfstellige Konten); der SKR 49 wird nicht mehr gepflegt.

## Entscheidung

- **Datenort:** nur neue Spalten an `FinanceSettings` (Berater- und Mandantennummer, Kontenrahmen, Sachkontenlänge,
  „Anfangsbestände mit ausgeben“), `FinanceAccount` und `FinanceCategory` (je eine Kontonummer). An den Buchungen ändert
  sich nichts – sie bleiben unveränderlich. Der Export nimmt die **aktuelle** Nummer: Eine geänderte Zuordnung wirkt beim
  nächsten Export auch für frühere Jahre.
- **Kontenrahmen und Länge:** SKR 42 oder SKR 49, Sachkontenlänge 4–8 (muss zum Mandantenbestand der Kanzlei passen). Im
  Formular ist SKR 42 mit 5 Stellen vorausgewählt; gespeichert wird erst mit „Speichern“. Beim SKR 49 steht der Hinweis,
  dass DATEV ihn seit 2025 nicht mehr führt.
- **Kontonummern:** Text aus Ziffern, genau so lang wie die Sachkontenlänge, nicht nur Nullen; eine führende Null ist
  erlaubt (SKR 49: `0920`). In der Datei stehen Konten ohne führende Nullen (`920`), wie in den DATEV-Mustern. Zwei
  Geldkonten teilen sich keine Nummer, und keine Kategorie trägt die Nummer eines Geldkontos – geprüft im Formular, im
  Dienst am Stand der Datenbank und (Form, nicht Eindeutigkeit) per CHECK.
- **Vorschläge:** nur für den SKR 42, über den Knopf „Vorschläge einsetzen“, der nur leere Felder füllt. Der Knopf setzt
  keine Nummer, die schon ein anderes Feld trägt: Von mehreren Geldkonten derselben Art (zwei Bankkonten, zwei Kassen –
  auch archivierte) bekommt nur das erste leere den Vorschlag, die übrigen trägt der Verein selbst ein. Zugeordnet wird
  über die Programm-Kennung der Kategorie, sonst über den unveränderten Standardnamen samt Richtung; bei 6–8 Stellen wird
  rechts mit 0 aufgefüllt, bei 4 Stellen gibt es keinen Vorschlag. Nichts wird per Migration vorbelegt. Keines der
  vorgeschlagenen Konten ist ein Automatikkonto (AM/AV). Für den SKR 49 gibt es keine Vorschläge.
- **Zeilen:** je Buchungszeile ein Buchungssatz – Konto ist das Geldkonto, Gegenkonto das Konto der Kategorie. Ein
  positiver Betrag steht im Soll des Geldkontos (`S`), ein negativer im Haben (`H`); der Umsatz steht ohne Vorzeichen. Eine
  aufgeteilte Buchung ergibt mehrere Zeilen mit demselben Belegfeld 1 (Buchungsnummer `2026-0042`).
- **Umbuchung:** Ein Paar ergibt genau eine Zeile zwischen den beiden Geldkonten (Soll beim empfangenden Konto, Belegfeld 2
  = Nummer der anderen Hälfte). Die Kategorie „Umbuchung“ braucht deshalb keine Nummer. Das Storno eines Paars ist ein
  eigenes Paar (gefunden über das Original).
- **Storno:** eine eigene Zeile als Gegenbuchung mit umgekehrtem Soll/Haben, keine Generalumkehr; Belegfeld 2 nennt das
  Original. Sie steht im Jahr ihres eigenen Buchungsdatums.
- **Anfangsbestände:** standardmäßig **nicht** im Export – führt die Kanzlei die Eröffnungswerte, stünden sie sonst
  doppelt. Mit dem Schalter „Anfangsbestände mit ausgeben“ kommen sie dazu; nur dann braucht die Programm-Kategorie
  „Anfangsbestand“ ein Konto (kein Vorschlag: 9000 ist im SKR 42 ein Sammelkonto). Wird der Schalter ausgeschaltet, löscht
  das Speichern diese Nummer: Die Zeile ist dann unsichtbar, und eine still weiterlebende Nummer könnte später mit einem
  Geldkonto zusammenstoßen. Wer wieder einschaltet, trägt sie neu ein.
- **Zeitraum:** ein Stapel je Kalenderjahr (`?jahr=`), gefiltert über das Buchungsdatum der Zeile. Das Belegdatum der Datei
  trägt nur Tag und Monat, das Jahr steht im Kopf (Wirtschaftsjahr ab 1. Januar). „Datum von/bis“ im Kopf: Monatserster der
  frühesten und Monatsletzter der spätesten Zeile. Das Belegdatum (`documentDate`) wird nicht exportiert.
- **Festschreibung immer 0** – im Kopf (Feld 21) und in jeder Zeile (Feld 114), ausdrücklich: Leer hieße in DATEV
  „festgeschrieben“, und ein festgeschriebener Stapel lässt sich dort nicht bearbeiten. Der Abschluss in VereinsFlow bleibt
  davon unberührt.
- **Steuer:** keine BU-Schlüssel, Beträge brutto – das Kassenbuch kennt keine Steuersätze. Für umsatzsteuerpflichtige
  Umsätze setzt die Kanzlei den Schlüssel nach dem Import.
- **Kostenstelle 1** nur im SKR 42: der steuerliche Bereich der Zeile (1 ideell, 2 Vermögensverwaltung, 3 Zweckbetrieb,
  4 wirtschaftlicher Geschäftsbetrieb, 9 neutral); leer bei Umbuchung und Anfangsbestand. Im SKR 49 immer leer.
- **Fehlt etwas, gibt es keine Datei:** Die Seite „Berichte“ und die Schnittstelle (409) nennen, was fehlt
  (Berater-/Mandantennummer, Kontenrahmen, Länge, Nummer eines im Jahr bebuchten Kontos oder einer benutzten Kategorie).
  Kein Sammelkonto – falsche Konten wären schlimmer als eine Absage. Ein Jahr ohne Buchungen ergibt keine leere Datei.
- **Format:** Header-Version 700, Kategorie 21, Formatversion 13; Kopfzeile mit 31 Feldern, Überschriften und Datenzeilen
  mit 125 Feldern, Semikolon, CR/LF, höchstens 99.999 Buchungssätze. Textfelder stehen immer in Anführungszeichen (leer
  als `""`), leere Zahlfelder bleiben leer. Kopf-Feld 27 (Sachkontenrahmen) bleibt leer. Dateiname
  `EXTF_Buchungsstapel_<Jahr>.csv`.
- **Zeichensatz Windows-1252 ohne BOM** – die eine Ausnahme zu [ADR-0008](0008-utf8-ueberall.md): DATEV liest EXTF-Dateien
  so. Eigener Kodierer (`src/lib/datev/cp1252.ts`), keine neue Abhängigkeit; was sich nicht abbilden lässt, wird „?“.
- **Texte:** Buchungstext ist die Beschreibung, mit dem Gegenüber davor, wenn eines eingetragen ist; Umbrüche werden
  Leerzeichen, höchstens 60 Zeichen. Beginnt er mit `=`, `+`, `-` oder `@`, kommt ein **Leerzeichen** davor – kein
  Hochkomma wie in den CSV-Exporten, das würde den Text in DATEV verfälschen. Belegfelder enthalten nur Buchstaben,
  Ziffern und `$ & % * + - /`.
- **Rechte, Protokoll, Abrufgrenze:** Einstellungen ändern mit `finance:manage` (eigener Protokolleintrag „DATEV-Einstellungen
  geändert“), exportieren mit `finance:export`. Jeder gelungene Export steht im Änderungsprotokoll mit Jahr und Zahl der
  Buchungssätze – ohne Berater- und Mandantennummer, ohne Inhalte. Wer nur lesen darf, sieht die beiden Nummern nicht.
  CSV- und DATEV-Export zusammen: höchstens 20 Abrufe in 10 Minuten je Benutzer und Verein.

## Entscheidung: Standardrolle „Kassenprüfer“

Kassenprüfer sollen alles sehen und nichts ändern können. Bisher ging das nur, indem man ihnen die Vorstandsrolle gab –
mit allen Schreibrechten. [ADR-0019](0019-berichte-export.md) hatte die Rolle als offen benannt.

- **Rolle `AUDITOR`, Name „Kassenprüfer“,** sechste Standardrolle, am Ende der Liste. Rechte: alles, was die Rolle Helfer
  darf, dazu `finance:read` und `finance:export` vereinsweit (16 Rechte). Kein `finance:manage`, keine Mitgliederliste,
  kein Änderungsprotokoll, keine Dokumentenverwaltung. Es gibt kein neues Recht.
- **Helfer-Rechte als Grundlage, weil ein Benutzer je Verein genau eine Rolle hat** (`ClubMembership.roleId`): Ein
  Helfer, der Kassenprüfer wird, behält so seine eigenen Aufgaben. Ein Abteilungsleiter oder Vorstandsmitglied verliert
  als Kassenprüfer dagegen die bisherigen Rechte – das ist gewollt (wer prüft, führt nicht) und steht in der Hilfe.
  Einen Umbau auf mehrere Rollen je Benutzer gibt es nicht.
- **Bestehende Vereine** bekommen die Rolle per Daten-Migration (`20261205110000_auditor_role`), ohne Zuweisung. Die
  Migration stellt die 16 Katalogzeilen selbst sicher (der Katalog wird sonst nur beim Anlegen eines Vereins
  abgeglichen) und vergibt Rechte nur an eine Rolle, die sie in diesem Lauf anlegt: Eine schon vorhandene oder
  angepasste Rolle und eigene Rollen bleiben unangetastet. Die Rechteliste steht damit doppelt (SQL und `defaults.ts`);
  `tests/integration/auditor-role.test.ts` vergleicht beide.
- **Rechnungsdateien:** Wer die Finanzen ansehen darf, öffnet unter „Finanzen › Rechnungen“ die Datei jeder Rechnung –
  unabhängig von der Zugriffsstufe des Dokuments, wie schon bei den Belegen des Kassenbuchs. Eigene Route
  `/api/finanzen/rechnungen/[id]/datei`; die Dokumentenablage und das Dashboard prüfen weiter die Zugriffsstufe. Das
  gilt auch für eigene Rollen mit `finance:read` (breiterer Dateizugriff als bisher).
- **Nur-Leser in der Oberfläche:** Namen von Mitgliedern sind in den Finanzseiten nur noch dann Links, wenn man die
  Mitgliederseite öffnen darf; „Adresse eintragen“ bei Spendern erscheint nur mit dem Recht, Mitglieder zu bearbeiten;
  „Das steht an“ zeigt Lesern keinen blauen Knopf. Die Liste der Erinnerungen liefert E-Mail-Adresse und Anschrift der
  Zahler nur noch mit `finance:manage`, sonst nur „hat eine E-Mail-Adresse“.
- **Absicherung:** Rechte prüft wie immer der Dienst. `tests/integration/auditor-actions.test.ts` zählt alle Server
  Actions der Finanz-Module auf und ruft jede als Kassenprüfer auf – erwartet wird „keine Berechtigung“; dazu die
  schreibenden Routen (Beleg, Kontoauszug, Spendennachweis, SEPA-Datei).
- **Nicht enthalten:** ein digitaler Prüfvermerk (bräuchte ein eigenes Modell, ein Recht und Regeln – es bleibt bei der
  Unterschriftszeile auf dem gedruckten Kassenbericht), ein vollständiges Zählprotokoll des Kassensturzes, ein
  Finanz-Filter für das Änderungsprotokoll (der Kassenprüfer sieht das Protokoll nicht), SEPA-Datei und
  Erinnerungsbriefe für Leser. Die Werbe-Website nennt weiterhin fünf Rollen.
- **Bekannte Eigenheit (unverändert):** Hat eine eigene Rolle `finance:read` nur mit Reichweite „Abteilung“, zeigt das
  Menü „Finanzen“ an, die Seiten melden aber „Kein Zugriff“ – Finanzrechte wirken nur vereinsweit. Keine Standardrolle
  ist so eingestellt.

## Quellen

DATEV-Entwicklerseiten „DATEV-Format“ (Einstieg, Header, Buchungsstapel, Zeichensatz), DATEV-Hilfe 1003221, 1036228,
1080697, 9211447 und 9211450, SKR-42-Kontenrahmen „Gültig für 2026“, das Ruby-Gem `ledermann/datev` (Feldtypen in
`lib/datev/base/booking.rb`, Beispieldatei `examples/EXTF_Buchungsstapel.csv`).

## Folgen

- (+) Die Kanzlei liest die Buchungen eines Jahres ohne Abtippen ein; der Verein pflegt dafür einmal die Kontonummern.
- (−) **Nicht gegen ein echtes DATEV geprüft:** Das DATEV-Prüfprogramm stand nicht zur Verfügung. Vor dem ersten Einsatz
  eine Testdatei an die Kanzlei geben. Unbestätigt sind insbesondere Kopf-Feld 27 leer, die Kostenstelle 9 für neutrale
  Zeilen und die Direktbuchung auf einzelne Konten.
- (−) Ändert der Verein Kontonummern, unterscheidet sich ein neuer Export alter Jahre vom früheren; im Protokoll steht
  nur, dass exportiert wurde.
- (−) Keine Steuerschlüssel, nur Kalenderjahr als Wirtschaftsjahr, kein Monatsexport, Vorschläge nur für den SKR 42.
- Der Buchungstext enthält den Namen des Gegenübers (Zahler, Empfänger) – siehe [PRIVACY](../PRIVACY.md).
- Die Spalten sind neu an bestehenden Tabellen; es gibt kein neues Modell und keine Änderung an den Sperr-Triggern.
- (+) Kassenprüfer bekommen ein eigenes Konto ohne Schreibrechte; der Verein muss ihnen nicht mehr die Vorstandsrolle
  geben.
- (−) Der Kassenprüfer sieht personenbezogene Finanzdaten (Zahler, Spender mit Anschrift, Kontoauszüge) – siehe
  [PRIVACY](../PRIVACY.md) und [SECURITY](../SECURITY.md); technisch eingeschränkt wird das nicht.
- (−) Ändert sich die Rechteliste in `defaults.ts`, braucht es wieder eine Migration für bestehende Vereine.
