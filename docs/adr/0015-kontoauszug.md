# ADR-0015: Kontoauszug – einlesen ohne Doppelte, Vorschläge, ein Klick ins Kassenbuch

Status: gültig (November 2026)

## Kontext

Die meisten Einnahmen und Ausgaben eines Vereins laufen über das Girokonto. Bisher tippte der Kassenwart jeden Umsatz ab –
und musste Beitragszahlungen einzeln den Beiträgen zuordnen (ADR-0014). Banken liefern Umsätze als camt.053 (XML nach
ISO 20022, oft als ZIP mit einer Datei je Tag) oder als CSV in je eigenem Format. Ein Auszug wird oft mehrmals oder mit
überlappenden Zeiträumen geholt; manches steht schon von Hand im Kassenbuch. Die IBAN der Gegenüber sind personenbezogen.

## Entscheidung

- **Einlesen in zwei Schritten:** Datei(en) prüfen (Vorschau: Format, Zeitraum, neu / schon da / übersprungen,
  Kontostand laut Bank, Hinweise), dann einlesen. Erkannt wird am Inhalt: XML → camt.053 (auch camt.052, Fassungen .02 bis
  .08, ZIP wird ausgepackt), sonst CSV – mit Spaltenerkennung über die Kopfzeile (Sparkasse „CSV-CAMT“, Volksbank alt und
  neu, DKB, ING, Commerzbank, Postbank/Deutsche Bank). Text als UTF-8, sonst Windows-1252. Nur gebuchte Umsätze in Euro;
  vorgemerkte, fremde Währungen, Tage vor dem Beginn des Kassenbuchs und in der Zukunft bleiben draußen (mit Hinweis).
  Eigener kleiner XML-Leser ohne DOCTYPE (keine Entitäten), ZIP mit Grenzen – keine neue Abhängigkeit.
- **Keine Doppelten:** Schlüssel je Umsatz = Prüfsumme aus Tag, Betrag, IBAN, Name und Zweck (Leerraum und Groß-/Klein-
  schreibung egal) plus laufende Nummer gleicher Umsätze in der Datei; eindeutig je Konto. Derselbe oder ein überlappender
  Auszug bringt nichts doppelt.
- **Falsches Konto:** Die IBAN des Auszugs (als HMAC) wird mit früheren Auszügen des Kontos verglichen; passt sie zu einem
  anderen Konto, wird nicht eingelesen und das passende Konto angeboten. Barkassen bekommen keine Auszüge.
- **Umsatz = Stand + Buchung:** Was die Bank meldet, bleibt unverändert (Trigger). Ein Umsatz ist zu prüfen, gebucht (genau
  eine geltende Buchung desselben Kontos und Betrags – neu gebucht oder eine vorhandene verknüpft) oder ignoriert (mit
  Grund). Das Storno der Buchung macht ihn wieder „zu prüfen“; „Korrigieren“ behält die Verknüpfung, wenn Konto und Betrag
  gleich bleiben. Ein gebuchter Umsatz wird nie gelöscht – ein Auszug lässt sich nur zurücknehmen, solange nichts gebucht ist.
- **Buchen** übernimmt Betrag, Tag und Konto aus dem Umsatz: als Zahlung auf Beiträge (wie „Zahlung erfassen“, ADR-0014),
  als Einnahme/Ausgabe mit Kategorie (und Abteilung/Veranstaltung), als bezahlte Rechnung (wie „Ins Kassenbuch“) oder durch
  Verknüpfen mit einer vorhandenen Buchung (gleiches Konto und gleicher Betrag).
- **Vorschläge** (reine Rechnung, `modules/bank/match.ts`), der Reihe nach: schon im Kassenbuch (bis 7 Tage daneben) →
  Beitragsnummer im Zweck → IBAN, die schon Beiträge eines Zahlers bezahlt hat → Name des Zahlers (bzw. des Mitglieds im
  Zweck) → offene Rechnung über genau den Betrag → dieselbe Kategorie wie beim letzten Mal (IBAN bzw. Name) → Stichworte
  (Entgelt, Spende, Zinsen). Jeder offene Beitrag und jede Buchung wird nur einem Umsatz vorgeschlagen.
- **„Sicher“** (auf einmal buchbar, „N sichere Vorschläge buchen“): nur eine eindeutige vorhandene Buchung höchstens drei Tage
  daneben, und Beitragszahlungen, deren Betrag genau zu den offenen Beiträgen passt (Beitragsnummer, bekannte IBAN oder Name
  des Zahlers als Gegenüber). Alles andere ist ein Vorschlag, den der Kassenwart im Fenster bestätigt.
- **Abgleich:** Je Konto der letzte Kontostand laut Bank (Schlusssaldo bzw. „Saldo nach Buchung“) gegen das Kassenbuch am
  selben Tag – mit der Zahl der Umsätze, die bis dahin noch zu prüfen sind.
- **Datenschutz:** Die IBAN des Gegenübers wird nie im Klartext gespeichert – nur maskiert („DE02 •••• 2051“) und als
  HMAC-SHA256 (Schlüssel aus `APP_SECRET`, je Verein verschieden) zum Wiedererkennen.

## Folgen

- Rücklastschriften (Rückgabegrund laut Bank wird in Alltagssprache angezeigt) bucht man bis zur Lastschrift-Stufe (Etappe
  11–13) wie eine Ausgabe oder ignoriert sie; das Zurücknehmen der Beitragszahlung kommt mit der Lastschrift.
- Ein Auszug, der neu eingelesen werden muss (z. B. falsches Konto), wird zurückgenommen und neu eingelesen; einzelne
  Umsätze lassen sich nicht löschen, nur ignorieren.
- Beim Wechsel zwischen CSV und camt.053 für dasselbe Konto können Umsätze doppelt erscheinen (die Banken schreiben Namen und
  Zweck verschieden). Der Vorschlag „Schon im Kassenbuch“ fängt das beim Buchen ab; besser bleibt man bei einem Format.
- Gelerntes (IBAN → Zahler, Gegenüber → Kategorie) ergibt sich aus den gebuchten Umsätzen – es gibt keine eigene Regel-
  verwaltung.
