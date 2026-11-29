# ADR-0018: Zuwendungsbestätigungen – amtliche Muster, unveränderliches Doppel, Sammelbestätigung, Storno

Status: gültig (November 2026)

## Kontext

Teil 1 der Spenden ([ADR-0013](0013-spenden.md)) erfasst Spenden und berechnet je Spende, ob eine Zuwendungsbestätigung
nötig ist. Ausgestellt wird nach **verbindlichem amtlichem Muster** (§ 50 Abs. 1 EStDV; BMF-Schreiben vom 07.11.2013,
BStBl I S. 1333, zuletzt abgedruckt im EStH 2019, Anhang 37 I; das EStH 2025 verweist weiter darauf): Wortwahl und
Reihenfolge der Textpassagen bleiben, Umformulierungen sind unzulässig; übernommen wird nur, was im Einzelfall
einschlägig ist; die Hinweise zur Haftung und zur Anerkennung stehen immer darauf; keine Danksagung, keine Werbung;
höchstens eine DIN-A4-Seite; der Betrag in Ziffern **und** in Buchstaben. Erlaubt sind eine fortlaufende Nummer, Name und
Anschrift untereinander (Fensterumschlag) und angekreuzte Kästchen. Der Verein bewahrt ein **Doppel** auf (§ 50 Abs. 7
EStDV; elektronisch zulässig). Der Bescheid muss am Tag der Ausstellung gelten (§ 63 Abs. 5 AO); wer unrichtig bestätigt,
haftet (§ 10b Abs. 4 EStG).

## Entscheidung

- **Drei Muster** für Körperschaften nach § 5 Abs. 1 Nr. 9 KStG, Texte wörtlich: Anlage 3 „Bestätigung über
  Geldzuwendungen/Mitgliedsbeitrag“ (Vordruck 034122) für eine Geld- oder Aufwandsspende, Anlage 4 „Bestätigung über
  Sachzuwendungen“ (034123) für eine Sachspende, Anlage 14 „Sammelbestätigung über Geldzuwendungen/Mitgliedsbeiträge“
  (034132) für mehrere Geld- und Aufwandsspenden eines Spenders aus einem Kalenderjahr (Zeitraum 01.01. bis 31.12., im
  laufenden Jahr bis heute; eigenes Blatt „Anlage zur Sammelbestätigung“ mit Datum, Art „Geldzuwendung“, Verzicht ja/nein,
  Betrag und Gesamtsumme). Die Texte stehen an einer Stelle (`src/modules/donations/receipt-document.ts`).
- **Eingesetzt** werden: Aussteller (Name und Anschrift des Vereins), Zuwendender (Name und Anschrift untereinander, Land nur
  außerhalb Deutschlands), Betrag in Ziffern und in Worten („eintausend Euro und fünfzig Cent“), Tag bzw. Zeitraum, genau
  ein Satz zur Freistellung (Freistellungsbescheid bzw. Anlage zum KSt-Bescheid – mit „bzw.“ wie im Muster) **oder** zur
  Feststellung nach § 60a AO, die Zwecke aus den Finanzamt-Angaben (Genitiv „des Sports“, bei § 60a dazu Akkusativ), der Satz
  „kein Mitgliedsbeitrag“ nur, wenn Mitgliedsbeiträge nicht abziehbar sind, Ort (Sitz des Vereins) und Datum, die
  Unterschriftslinie und beide Hinweise. Angekreuzt (☒) wird, was zutrifft – Verzicht auf Erstattung Ja/Nein, Herkunft der
  Sachspende, „Unterlagen zur Wertermittlung liegen vor“; Nichtzutreffendes entfällt. Die Nummer „ZB-2026-0007“ steht über
  dem Titel.
- **Wer ist dran** (Seite „Zuwendungsbestätigungen“ eines Spendenjahres, auch aus „Das steht an“ und der Karte
  „Bestätigungen“): Spenden mit Stand „nötig“ oder „Adresse fehlt“ – derselbe berechnete Status wie in Teil 1; „nicht nötig“
  wird über den Wunsch des Spenders („möchte eine“) zu „nötig“. Je Spender eine Zeile für seine Geld- und Aufwandsspenden
  (eine Spende einzeln, ab zwei die Sammelbestätigung) und eine je Sachspende. Ohne Anschrift: Hinweis mit Link, kein Knopf.
- **Ausstellen** (heute, mit Rückfrage): nur mit vollständigen Finanzamt-Angaben, gültigem Bescheid und vollständiger
  Anschrift des Vereins; der Spender ist nicht gesperrt; keine Spende ist storniert oder schon bestätigt; eine Sachspende aus
  dem Privatvermögen oder ohne Angaben zur Herkunft nur mit vermerkten Unterlagen zur Wertermittlung. Nummer aus dem
  Nummernkreis RECEIPT, lückenlos je Ausstellungsjahr – ein Storno verbraucht keine Nummer, die stornierte bleibt sichtbar.
- **Doppel:** der gedruckte Inhalt als HTML (alle Werte maskiert) mit SHA-256 in `DonationReceipt`, unveränderlich
  (Trigger); die Druckansicht setzt es unverändert ein und zeigt, ob die Prüfsumme stimmt. Positionen
  (`DonationReceiptItem`) halten Betrag, Tag und Verzicht wie gedruckt. Die Datenbank prüft: Spende des Spenders, nicht
  storniert, Spender nicht gesperrt, Sach nur auf Sach, Tag im Zeitraum, Summe = Betrag (am Ende der Transaktion – eine fertige
  Bestätigung lässt sich nicht erweitern).
- **Sperre:** je Spende höchstens eine geltende Bestätigung (eindeutiger Index auf den aktiven Positionen). Eine bestätigte
  Spende ist gesperrt – nur die Notiz bleibt änderbar; sie lässt sich nicht stornieren oder zurücknehmen, ihre Buchung nicht
  stornieren oder korrigieren. Erst die Bestätigung stornieren.
- **Storno** (mit Grund): Die Bestätigung gilt nicht mehr – das Doppel bleibt mit „Storniert“ quer über dem Blatt und ohne
  Druckknöpfe; die Spenden sind wieder frei (ändern, neue Bestätigung mit neuer Nummer). Der Hinweis bittet, das Original
  vom Spender zurückzufordern.
- **Zweitschrift:** druckt das Doppel mit dem Vermerk „Zweitschrift“ und steht im Änderungsprotokoll.
- **Unterschrift von Hand** (wer für den Verein Zahlungen annehmen darf, R 10b.1 Abs. 3 EStR). Das maschinelle Verfahren
  (R 10b.1 Abs. 4 EStR: Anzeige beim Finanzamt, eingescannte Unterschrift, nicht für Sach- und Aufwandsspenden) kommt später.
- **Aufbewahrung:** Doppel bis Ende des Ausstellungsjahres + 10 Jahre – löschen nur mit dem Verein oder danach durch die
  Aufbewahrungsroutine; Nachweise einer Spende mindestens bis Ende des Jahres ihrer Bestätigung + 10 (K10).
- **Rechte und Protokoll:** ansehen mit `finance:read`, erstellen, stornieren und Zweitschrift mit `finance:manage`;
  Sperre `finance:donations` wie alle Änderungen an Spenden. Protokolleinträge ohne Namen und Anschriften (K16).

## Folgen

- Kein PDF und kein Versand per E-Mail: gedruckt, von Hand unterschrieben, übergeben. Elektronischer Versand setzt das
  maschinelle Verfahren voraus.
- Bestätigt werden nur Spenden, keine Mitgliedsbeiträge (bei Vereinen mit abziehbaren Beiträgen kann das später kommen).
- Für einen gesperrten Spender (z. B. anonymisiertes früheres Mitglied) gibt es in VereinsFlow keine neue Bestätigung; bittet
  er ausdrücklich darum, stellt der Verein sie bis auf Weiteres von Hand nach dem amtlichen Muster aus.
- Ändert das BMF die Muster, ändern sich nur die Texte in `receipt-document.ts`; ausgestellte Doppel bleiben, wie sie waren.
- Zuwendungsempfängerregister und elektronische Übermittlung an die Finanzverwaltung sind nicht Teil dieser Etappe.
