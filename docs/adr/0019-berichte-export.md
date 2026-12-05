# ADR-0019: Berichte und Export – Kassenbericht aus den Buchungen, Buchungsjournal als CSV

Status: gültig (November 2026)

## Kontext

Vorstand, Kassenprüfer und Mitgliederversammlung brauchen jedes Jahr einen Kassenbericht; Kassenprüfer und Steuerberater
die Buchungen in auswertbarer Form (GoBD: Datenzugriff, maschinelle Auswertbarkeit). Ein gemeinnütziger Verein trennt
vier Bereiche – ideeller Bereich, Vermögensverwaltung, Zweckbetrieb, wirtschaftlicher Geschäftsbetrieb; für den
wirtschaftlichen Geschäftsbetrieb gilt eine Freigrenze (§ 64 Abs. 3 AO: Einnahmen einschließlich Umsatzsteuer bis
45.000 € im Jahr, ab 2026 bis 50.000 €). Die Kassenwarte sind Ehrenamtliche; der Bericht muss ohne Nacharbeit stimmen.

## Entscheidung

- **Seite „Berichte“** (Reiter der Finanzen) je Geschäftsjahr ab Beginn des Kassenbuchs: Kennzahlen (Einnahmen,
  Ausgaben, Überschuss bzw. Fehlbetrag, Bestand), **Kontenentwicklung** je Konto und zusammen (Anfangsbestand + Einnahmen −
  Ausgaben + Umbuchungen = Endbestand; Konten ohne Bestand und Bewegung fehlen), Einnahmen und Ausgaben **je Kategorie**,
  **je Bereich** mit der Freigrenze (überschritten: Hinweis auf Körperschaft- und Gewerbesteuer und den Steuerberater),
  **je Abteilung** und **je Veranstaltung** (nur mit Buchungen), **nachrichtlich** Sach- und Aufwandsspenden des Jahres und
  offene Beiträge und Rechnungen (Stand heute).
- **Gerechnet wie die Übersicht** (`yearSummary`): Ein Storno zählt dorthin, wohin das Original gehörte; Einnahme-Kategorien
  zählen immer zu den Einnahmen (eine Rücklastschrift mindert sie); neutrale Zeilen (Umbuchungen) sind weder Einnahme noch
  Ausgabe; Anfangsbestände – auch die Eröffnung im ersten Jahr – stehen beim Anfangsbestand. Eine reine Funktion
  (`buildCashReport`) aus wenigen Abfragen; nichts wird gespeichert.
- **Vorläufig oder endgültig:** endgültig, wenn das Jahr vorbei und bis 31.12. abgeschlossen ist (Monatsabschluss, der
  Dezember ist der Jahresabschluss); sonst „vorläufig“ mit dem Tag des letzten Abschlusses.
- **Kassenbericht drucken:** ein schlichtes A4-Blatt wie ein selbst getipptes (Arial, Linien, nummerierte Abschnitte),
  am Ende Unterschriftslinien für Kassenwart und Kassenprüfer.
- **Export:** das Buchungsjournal eines Jahres als CSV – je Buchungszeile eine Zeile (Buchungs- und Belegdatum, Nummer,
  Art, Konto, Text, Gegenüber, Kategorie, Bereich, Abteilung, Veranstaltung, Eingang, Ausgang, Zahl der Belege,
  Storno-Verweis, Notiz); Semikolon, UTF-8 mit BOM. Beträge ohne Vorzeichen als „Eingang“ bzw. „Ausgang“ (Komma, ohne
  Tausenderpunkt) – ein „-“ am Zellenanfang würde der Formelschutz der CSV-Ausgabe zu Text machen.
- **Rechte und Protokoll:** ansehen und drucken mit `finance:read`, exportieren mit `finance:export`; jeder Export steht im
  Änderungsprotokoll (Jahr und Zahl der Zeilen, keine Inhalte).

## Folgen

- Das **DATEV-Format** (Buchungsstapel) braucht je Kategorie und Konto ein Sachkonto (SKR 42/49) sowie Berater- und
  Mandantennummer – erledigt mit [ADR-0025](0025-datev-export-kassenpruefer.md).
- Eine eigene Standardrolle für die Kassenprüfung (ansehen und exportieren, nichts ändern) – erledigt mit
  [ADR-0025](0025-datev-export-kassenpruefer.md) als Rolle „Kassenprüfer“. Eigene Rollen lassen sich in der Oberfläche
  weiterhin nicht anlegen.
- Vorjahresvergleich und Töpfe (Budgets je Abteilung, Stufe 19) folgen.
- Die Freigrenze steht je Jahr im Code (`commercialLimitCents`); ändert der Gesetzgeber sie, kommt ein Jahr dazu.
