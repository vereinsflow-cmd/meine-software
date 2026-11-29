# ADR-0016: Lastschrift – Mandate, Einzug als SEPA-Datei, Rücklastschriften

Status: gültig (November 2026) · wird mit den Etappen 12 und 13 ergänzt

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

## Folgen

- Das unterschriebene Mandat (Papier oder PDF) bewahrt der Verein selbst auf – mindestens 14 Monate nach dem letzten Einzug.
- Ohne `APP_SECRET` lassen sich die IBANs nicht mehr lesen; es darf sich nach dem Einrichten nicht ändern (wie bei der
  Zwei-Faktor-Anmeldung, docs/OPERATIONS.md).
