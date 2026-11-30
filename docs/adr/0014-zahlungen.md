# ADR-0014: Zahlungen auf Beiträge – Einnahme im Kassenbuch, Zuordnung zu Beiträgen, Rest als Guthaben

Status: gültig (November 2026)

## Kontext

Der Beitragslauf (ADR-0012) erstellt Beiträge mit Nummer. Kommt Geld an – überwiesen, bar übergeben, später per
Lastschrift –, muss dreierlei stimmen: Das Kassenbuch enthält die Einnahme (Zuflussprinzip, ADR-0010), der Beitrag gilt als
(teilweise) bezahlt, und zu viel Gezahltes geht nicht verloren. Mitglieder zahlen selten genau passend: zwei Quartale auf
einmal, einen runden Betrag, zu wenig, für die ganze Familie. Kassenwarte sind Ehrenamtliche und machen Fehler (falsches
Mitglied, falscher Beitrag), die sich nachvollziehbar beheben lassen müssen.

## Entscheidung

- **Zahlung = Einnahme im Kassenbuch** (`FeePayment` → genau eine `LedgerEntry`, 1:1). „Zahlung erfassen“ bucht sie;
  „Beiträgen zuordnen“ (Kassenbuch „⋯“) macht eine schon gebuchte Einnahme zur Zahlung – dann zählt nur ihr Beitragsgeld
  (Zeilen in „Mitgliedsbeiträge“, „Aufnahmegebühren“ oder der Kategorie einer Beitragsart). Die Bank-Stufe (Etappe 9–10)
  ordnet Kontoauszüge über denselben Weg zu.
- **Zuordnung** (`ChargeAllocation`): Teil einer Zahlung → Beitrag **desselben Zahlers**. Zahlungsstand (`paidCents`) und
  Status des Beitrags setzt allein die Datenbank aus den geltenden Zuordnungen (Trigger; der Wächter des Beitrags lässt
  Zahlungsstand und „bezahlt“ nur Triggern zu). Nie überzahlt, nie mehr zugeordnet als die Zahlung hat.
- **Reihenfolge:** Erst – auf Wunsch, vorgewählt – vorhandenes Guthaben (älteste Zahlung zuerst), dann das neue Geld; beides
  an den gewählten Beitrag, dann an die übrigen offenen des Zahlers nach Fälligkeit. Der Rest wird **Guthaben**. Dieselbe
  reine Funktion (`planPayment`) rechnet die Vorschau im Fenster und beim Speichern.
- **Kategorien der Buchung** aus den Zeilen der bezahlten Beiträge (Kategorie und Abteilung je Gruppe); eine Teilzahlung
  füllt die Gruppen der Reihe nach (erst Grundbeitrag, dann Zusatzbeitrag), gerechnet als „bezahlt danach − davor“ – so
  ergeben alle Zahlungen eines Beitrags am Ende genau seine Zeilen. Ein Rest (Guthaben) steht als „Mitgliedsbeiträge“.
- **Guthaben** = Summe der geltenden Zahlungen eines Zahlers minus `paidCents` seiner Beiträge (nichts gespeichert).
  „Guthaben verrechnen“ ordnet es offenen Beiträgen zu (`fromCredit`) – ohne neue Buchung, das Geld steht schon im
  Kassenbuch (darum auch in abgeschlossenen Monaten).
- **Fehler beheben:** „Lösen“ (mit Grund) nimmt eine Zuordnung zurück – der Beitrag ist wieder offen, das Geld Guthaben.
  War das Geld gar nicht für den Verein bzw. falsch erfasst: **Storno** im Kassenbuch – der Trigger hebt die Zahlung auf und
  löst ihre Zuordnungen. „Korrigieren“ gibt es für Zahlungen nicht (die neue Buchung wüsste nichts von den Beiträgen):
  stornieren und neu erfassen.
- **Eigenbeleg** automatisch: „Zahlung auf Beitrag B-2026-0412 – Forderung im Programm, Zahlungseingang laut Kontoauszug“
  (bar: „bar erhalten“). Ein Kontoauszug oder eine Quittung lässt sich zusätzlich anhängen.
- **Sperren:** Alles, was Zuordnungen ändert (Zahlung, Guthaben, Lösen, Storno einer Einnahme), nimmt zuerst die Sperre
  „Beiträge“ des Vereins (dieselbe wie Beitragslauf und Streichen), dann den Nummernkreis. In der Datenbank: erst Zahlung,
  dann Beitrag (Zeilensperren); Zahlung anlegen und Storno derselben Buchung warten aufeinander (Sperre je Buchung).

## Folgen

- Beitragslauf rückgängig und Streichen gehen nur ohne Zahlung – erst „Lösen“ (das Geld bleibt Guthaben).
- Eine Zahlung zu einem ausgebuchten Beitrag lässt sich nicht stornieren oder lösen (Etappe 14 regelt das Ausbuchen).
- Die Kategorie von Guthaben ist „Mitgliedsbeiträge“, auch wenn es später einen Beitrag einer anderen Kategorie deckt –
  für einen Verein mit Einnahmen-Überschuss-Rechnung zählt der Zufluss; der Unterschied ist klein und nachvollziehbar.
- Zahler ist immer der Zahler des Beitrags (Elternteil, Familie). Wer für jemand anderen überweist, wird als Zahlung des
  Zahlers erfasst; der Name steht dann im Verwendungszweck des Kontoauszugs.
- Zahlungen und Zuordnungen werden nie gelöscht; gelöst bleibt mit Zeitpunkt, Person und Grund sichtbar.
