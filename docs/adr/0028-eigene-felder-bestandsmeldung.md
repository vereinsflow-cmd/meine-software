# ADR-0028: Geschlecht, eigene Mitgliederfelder und Bestandsmeldung an Sportverbände

Status: gültig (Dezember 2026)

## Kontext

Sportvereine melden jedes Jahr ihren Mitgliederbestand an den Landessportbund und die Fachverbände – nach Altersgruppe und
Geschlecht, je Sportart. Dafür fehlten das Feld „Geschlecht“ und eine Auswertung. Außerdem wollen Vereine eigene Angaben zu
Mitgliedern erfassen (Trikotgröße, Schlüssel, Lizenznummer), die es als feste Felder nicht gibt.

## Entscheidung

### Geschlecht

- `Member.gender` (Enum `Gender`: männlich, weiblich, divers, ohne Angabe; leer = nicht erfasst). **Freiwillig.**
- Gilt als sensible Angabe wie das Geburtsdatum: sehen und ändern nur mit `members:read_private` für das Mitglied; das
  Protokoll vermerkt nur „geändert“ ohne Wert. In CSV-Export (Spalte „Geschlecht“, nur mit diesem Recht) und -Import
  (m/w/d/x und ausgeschrieben), Auskunft (Art. 15) und Anonymisierung.

### Eigene Felder je Verein

- Definition `MemberCustomField` (Name 1–60 Zeichen, eindeutig je Verein ohne Groß/klein, Typ Text/Zahl/Datum/Ja-Nein/Auswahl,
  Optionen nur bei Auswahl, Pflicht nur im Verwaltungsformular (CSV-Import, Sammelbearbeitung und Selbstpflege prüfen sie
  bewusst nicht, sonst scheitert z. B. ein Import ohne die neue Spalte), Sichtbarkeit, „im Beitrittsantrag abfragen“, Reihenfolge,
  archiviert). Werte in `MemberCustomFieldValue` (eine Zeile je Feld und Mitglied, Text ≤ 500, nach Typ normalisiert) –
  **kein JSON am Mitglied**, damit Filter, Export und Löschung je Feld funktionieren.
- **Pflegen** unter Einstellungen mit `club:update` (kein neues Recht – Felder sind Vereinseinstellung). Höchstens 50 aktive
  Felder. Der Typ ist nach dem Anlegen fest; Auswahl-Optionen in Gebrauch lassen sich nicht entfernen.
- **Kein hartes Löschen mit Werten:** Der Dienst lehnt ab, zusätzlich verhindert es der Fremdschlüssel (NO ACTION; geprüft
  am Ende der Anweisung, damit das Löschen eines ganzen Vereins weiter kaskadiert). Statt löschen: archivieren (Werte bleiben,
  Feld verschwindet aus Formular, Liste und Export).
- **Werte** sieht, wer das Mitglied sehen darf (`members:read`), ändert, wer es bearbeiten darf (`members:update`). Wer nur
  sich selbst sehen darf, sieht keine Felder „nur Verwaltung“. Die Sichtbarkeit „Mitglied darf es ändern“ und „im
  Beitrittsantrag abfragen“ sind als Eigenschaft angelegt; genutzt werden sie mit den Änderungsanträgen (B2.2) bzw. dem
  Beitrittsantrag (Paket C).
- Liste: Filter für Auswahl- und Ja/Nein-Felder (`?feld=<id>:<wert>`). Export/Import: Spalte = Feldname. Protokoll nennt
  nur die geänderten Feldnamen, nie Inhalte. Hinweis in Formular und Einstellungen: keine Gesundheitsdaten oder andere
  besonders schützenswerte Angaben.

### Bestandsmeldung

- Seite `/mitglieder/statistik/bestandsmeldung` mit Stichtag (Standard 1. Januar des laufenden Jahres). Gezählt wird, wer am
  Stichtag Mitglied war: Eintritt am/vor dem Stichtag (oder ohne Eintrittsdatum), kein Austritt vor dem Stichtag. Status
  „ausgetreten“ ohne Austrittsdatum zählt nicht (Zeitpunkt unbekannt). Gelöschte und anonymisierte Mitglieder zählen nicht.
  **Archivierte Mitglieder ohne Austrittsdatum zählen nicht** (Entscheidung des Inhabers, Nachtrag Dezember 2026):
  Archivieren setzt weder Status noch Austrittsdatum, gemeint ist aber meist „nicht mehr dabei“. Die Seite nennt ihre Zahl
  („N archivierte Mitglieder nicht gezählt“), damit der Verein bei Bedarf ein Austrittsdatum nachträgt. Archivierte **mit**
  Austrittsdatum zählen nach den normalen Regeln (für Stichtage vor dem Austritt waren sie Mitglied).
- Tabelle Verein gesamt (jede Person einmal) und je Abteilung („Sportart“ – an der Abteilung optional
  `Department.reportName`, sonst der Name). Mitglieder in mehreren Abteilungen zählen dort mehrfach – auf der Seite
  ausdrücklich gesagt. Abteilung am Stichtag = Zuordnung ohne Beginn oder mit Beginn spätestens am Stichtag.
- **Altersgruppen** bis 6, 7–14, 15–18, 19–26, 27–40, 41–60, über 60; **Geschlecht** männlich, weiblich, divers, ohne Angabe –
  so in den veröffentlichten Tabellen der Bestandserhebung, z. B. Landessportbund Hessen,
  https://www.landessportbund-hessen.de/wir-ueber-uns/bestandserhebung/ (Spalten „M 0-6“ … „M 60+“, „D gesamt“, „ohne Angabe
  gesamt“, Stand 01.01.).
- **Berechnung nach Geburtsjahrgang** (Alter = Jahr des Stichtags − Geburtsjahr): Die Richtlinie Bestandserhebung des
  Landessportbunds NRW verlangt die Erfassung „getrennt nach Geschlecht und Geburtsjahrgang“,
  https://vibss.de/fileadmin/Vereinsservice/Bestandserhebung/Richtlinie_Bestandserhebung.pdf. Dieselbe Richtlinie ordnet jedes
  Mitglied genau einer Sportart zu – Vereine, deren Verband das verlangt, müssen die Mehrfachzählung selbst auflösen.
- Ohne Geschlecht → Spalte „ohne Angabe“; ohne Geburtsdatum → Zeile „ohne Geburtsdatum“; darunter die Liste der betroffenen
  Mitglieder mit Verweis zum Bearbeiten.
- Rechte: `members:read` **und** `members:read_private`. Gelten beide vereinsweit, gibt es die ganze Meldung. Gilt eines
  nur für die eigenen Abteilungen (Abteilungsleiter, Nachtrag Dezember 2026), zeigt der Dienst nur die Zeilen der
  geleiteten Abteilungen und nur Mitglieder, die am Stichtag dort waren – **ohne** „Verein gesamt“, ohne fremde Abteilungen
  und ohne „keiner Abteilung zugeordnet“; auch die Liste „Angaben fehlen“ und die Zahl der nicht gezählten Archivierten
  beschränken sich darauf. Die Prüfung liegt im Dienst (engste Reichweite der Rechte), nicht nur in der Seite. CSV
  zusätzlich mit `members:export`; maßgeblich ist die engste Reichweite der drei Rechte (wer nur für die eigenen
  Abteilungen exportieren darf, bekommt nur deren Zeilen; zur Standardrolle Abteilungsleiter siehe Nachtrag unten). Jeder
  Export wird protokolliert (`members.stock_report_exported`, mit Bereich „Verein“ oder „eigene Abteilungen“ und den
  Abteilungsnamen). Druck über den Browser (eigener Seitenstil mit Vereinsname und Stichtag).
- **Kein verbandsspezifisches Dateiformat** (etwa die DOSB-XML-Schnittstelle) – als nächster Schritt in der ROADMAP.

### Nachtrag 06.12.2026: Exportrecht für Abteilungsleiter

- Entscheidung des Inhabers: Die Standardrolle **Abteilungsleiter** bekommt „Mitglieder exportieren“ (`members:export`) mit
  Reichweite **eigene Abteilungen** (`src/server/permissions/defaults.ts`). Bestehende Vereine bekommen das Recht per
  Daten-Migration `20261206220000_department_lead_export` – nur die Systemrolle (`isSystem`, Schlüssel `DEPARTMENT_LEAD`);
  eigene Rollen bleiben unberührt, ein schon vorhandenes Recht (auch mit anderer Reichweite) wird nicht überschrieben.
  Mehrfach ausführbar. Systemrollen lassen sich in der Oberfläche nicht bearbeiten.
- Das Recht wirkt an drei Stellen, überall gilt die **engere** Reichweite aus Lese- und Exportrecht (Filter im Dienst, nicht
  nur in der Seite): Mitgliederliste als CSV (auch die Auswahl der Sammelbearbeitung, `exportMembersCsv`), Ehrungen als CSV
  (`exportAnniversariesCsv`) und Bestandsmeldung als CSV. Die Druck- und Etikettenlisten (ADR-0026) brauchen das Exportrecht
  nicht und sind unverändert.
- Jeder Export wird protokolliert; `members.exported` trägt jetzt zusätzlich die Reichweite („ganzer Verein“, „eigene
  Abteilungen“ oder „nur eigener Datensatz“).
- Tests: `tests/integration/department-lead-export.test.ts` (Export nur Fußball, Zwei-Vereine-Test, engere Reichweite,
  Migration), `anniversaries.test.ts`, `member-fields.test.ts`; E2E `eigene-felder.spec.ts` und `ehrungen.spec.ts`.

## Folgen

- Die Regeln der Landessportbünde unterscheiden sich (Stichtag, Altersgrenzen, Mehrfachzuordnung). Die Seite sagt das; im
  Einzelfall prüfen lassen.
- Eigene Felder sind bewusst schlicht (keine Mehrfachauswahl, keine Berechnungen). Werte sind Text; Zahlen und Daten werden
  beim Filtern nicht als Zahl verglichen (Filter nur für Auswahl und Ja/Nein).
- Die Abteilungszuordnung hat keine Historie (nur `since`): Wer eine Abteilung vor dem Stichtag verlassen hat, fehlt dort
  auch rückwirkend.
