# ADR-0016: Lastschrift – Mandate, Einzug als SEPA-Datei, Rücklastschriften

Status: gültig (November 2026)

## Kontext

Viele Vereine ziehen Beiträge per SEPA-Basislastschrift ein. Dafür braucht der Verein eine Gläubiger-Identifikationsnummer
der Bundesbank und je Zahler ein unterschriebenes Mandat; vor jedem Einzug erfährt der Zahler Betrag und Tag
(Vorabankündigung, gesetzlich 14 Tage, kürzer nur bei Vereinbarung). Die Bank bekommt eine Datei im Format pain.008.
IBANs der Mitglieder sind personenbezogene Daten.

## Entscheidung (Etappe 11: Einstellungen und Mandate)

- **Einstellungen** in den Finanzeinstellungen: Gläubiger-ID (geprüft wie eine IBAN, Prüfziffer über Kennung + Land + „00“),
  Name des Vereins für die Kontoauszüge der Mitglieder (SEPA-Zeichensatz, Umlaute ausgeschrieben, höchstens 70 Zeichen),
  Einzugskonto (Bankkonto des Kassenbuchs) mit seiner IBAN – verschlüsselt (AES-256-GCM, an den Verein gebunden), BIC aus der
  Bankleitzahl der Bundesbank-Datei – und die Tage der Vorabankündigung (1–30, Standard 14).
- **Mandat** je Zahler (`SepaMandate`): Referenz (automatisch „M-2026-0012“ aus dem lückenlosen Nummernkreis oder wie auf
  dem Papier, eindeutig im Verein), Tag der Unterschrift, Kontoinhaber, IBAN verschlüsselt (an Verein und Referenz
  gebunden), dazu maskiert und als HMAC (wie beim Kontoauszug – so erkennt die Bank-Seite Zahlungen und Rückgaben wieder),
  Bank und BIC aus der Bankleitzahl. Höchstens ein geltendes Mandat je Mitglied.
- **Unveränderlich:** Ein Mandat lässt sich nicht ändern (neues Konto = neues Mandat) und nicht löschen; „widerrufen“ ist
  endgültig (mit Grund). Nach 36 Monaten ohne Einzug verfällt es (SEPA-Regelwerk) – die Karte „Beitrag“ sagt das.
- Mandate stehen auf der Karte „Beitrag“ des Zahlers; Zahlweg Lastschrift ohne Mandat wird dort angemerkt.

## Entscheidung (Etappe 12: Einzug)

- **Plan je Einzugstag** (`/finanzen/lastschrift`): offene Beiträge mit Zahlweg Lastschrift, die bis zu diesem Tag fällig
  sind – nur mit geltendem, nicht verfallenem Mandat des Zahlers, nicht „angehalten“, nicht unter dem Mindestbetrag und
  nicht schon in einem Einzug. Was nicht geht, steht mit Grund daneben. Frühester Tag: heute + Tage der
  Vorabankündigung, auf den nächsten Bankarbeitstag (TARGET: ohne Wochenende, Neujahr, Karfreitag, Ostermontag, 1. Mai,
  25./26. Dezember).
- **Einzug erstellen** (Nummer „L-2026-0003“ aus dem lückenlosen Nummernkreis): genau der Plan mit seinem Prüfwert, unter
  der Sperre „Beiträge“; je Beitrag eine Lastschrift (Kennung = Beitragsnummer, bei einem zweiten Versuch mit Zusatz),
  Erstlastschrift solange das Mandat noch nie eingereicht wurde, sonst Folgelastschrift. Ein Beitrag steht höchstens in
  einer offenen Lastschrift (Datenbank).
- **SEPA-Datei** pain.008.001.08 (Basislastschrift CORE, je Art ein Sammelauftrag, Texte im SEPA-Zeichensatz, ohne BIC
  „NOTPROVIDED“). Sie entsteht bei jedem Herunterladen gleich neu aus den Mandaten (IBANs nie im Klartext gespeichert);
  eine Prüfsumme hält fest, dass die eingereichte Datei dieselbe bleibt. Jeder Abruf steht im Änderungsprotokoll.
- **Vorabankündigung** per E-Mail an Zahler mit Adresse (Betrag, Tag, Mandatsreferenz, Gläubiger-ID); wer keine Adresse hat,
  steht auf der Seite – den informiert der Verein selbst.
- **Eingereicht** vermerkt der Kassenwart nach dem Hochladen (erst nach dem Herunterladen möglich); danach gilt das Mandat
  als genutzt (Erst- bzw. letzter Einzug). **Verwerfen** geht nur vorher.
- **Gutschrift:** eine Einnahme über alle offenen Lastschriften des Einzugs mit **einer Zahlung je Lastschrift** (ADR-0014;
  eine Einnahme darf dafür mehrere Zahlungen tragen, zusammen höchstens ihren Betrag). Ist ein Beitrag inzwischen anders
  bezahlt, wird das Geld Guthaben. Gebucht von Hand oder über „Bank“: Eine Gutschrift über genau den offenen Betrag um den
  Tag des Einzugs ist ein sicherer Vorschlag (der Umsatz wird gleich verknüpft).

## Entscheidung (Etappe 13: Rücklastschrift)

- Gebucht als Ausgabe auf dem Einzugskonto: die Lastschrift mindert die Kategorien ihres Beitrags (in den Berichten
  **Minderung der Einnahmen**, keine Ausgabe – Zeilen in Einnahme-Kategorien zählen immer zu den Einnahmen), eine Gebühr
  der Bank geht an „Bankgebühren“. Die Zahlung gilt dann nicht mehr (Trigger), der Beitrag ist wieder offen und
  **angehalten** – er wird nicht von selbst neu eingezogen (der Kassenwart klärt das mit dem Zahler).
- Bei „Konto falsch/aufgelöst/gesperrt“, „kein Mandat“, „verstorben“ (AC01, AC04, AC06, AC13, AG01, BE05, MD01, MD07)
  wird das Mandat widerrufen; bei Widerspruch (MD06) oder fehlender Deckung (AM04) bleibt es.
- Auf Wunsch wird die Gebühr dem Zahler als eigener Beitrag („Rücklastschriftgebühr zu B-…“) berechnet.
- Über „Bank“: eine Belastung mit der Kennung bzw. Mandatsreferenz einer eingegangenen Lastschrift ist ein Vorschlag
  (sicher, wenn die Bank einen Grund meldet), mit derselben IBAN ein Vorschlag zum Prüfen. Ohne Kontoauszug: „Rücklastschrift
  …“ auf der Seite des Einzugs.
- Das Storno einer gebuchten Rücklastschrift macht das Geld wieder zum Guthaben des Zahlers (neue Zahlung in der Gutschrift
  ohne Zuordnung).

## Folgen

- Das unterschriebene Mandat (Papier oder PDF) bewahrt der Verein selbst auf – mindestens 14 Monate nach dem letzten Einzug.
- Ohne `APP_SECRET` lassen sich die IBANs nicht mehr lesen; es darf sich nach dem Einrichten nicht ändern (wie bei der
  Zwei-Faktor-Anmeldung, docs/OPERATIONS.md).
- Eine Rücklastschrift-Gebühr, die der Verein weiterberechnet, ist ein eigener Beitrag (Kategorie „Sonstige Einnahmen“,
  Zahlweg Überweisung).
- Mandatsänderungen (neue IBAN unter derselben Referenz) gibt es nicht – ein neues Konto ist ein neues Mandat mit
  Erstlastschrift.
