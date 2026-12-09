# ADR-0026: GiroCode zum Überweisen, Austritt in der App erklären, Listen und Adressetiketten

Status: gültig (Dezember 2026)

## Kontext

Drei kleine Lücken aus der Lückenanalyse vom 05.12.2026: Wer überweist, tippt IBAN und Verwendungszweck von Hand ab; den
Austritt kann ein Mitglied nur schriftlich beim Vorstand erklären; und für Kabine, Aushang oder Briefversand fehlen
druckbare Listen (Telefon, Geburtstage, Teilnehmer) und Adressetiketten.

## Entscheidung

### GiroCode (EPC-QR)

- Reine Funktion `buildGiroCode` (`src/lib/girocode.ts`) nach EPC069-12, Version 002: Zeichensatz UTF-8, `SCT`, BIC leer,
  Empfänger ≤ 70 Zeichen, IBAN ohne Leerzeichen, Betrag `EUR12.34` nur bei offenem Betrag, Verwendungszweck unstrukturiert
  ≤ 140 Zeichen. Zeilenumbrüche und Steuerzeichen werden zu Leerzeichen. Gezeichnet wird mit der vorhandenen
  `QrCode`-Komponente (SVG-Pfad, kein Bild).
- **Wo:** „Mein Beitrag“ (Betrag = offene Beiträge zum Überweisen, Zweck = dieselben Nummern wie im Text) und die
  Erinnerungsbriefe (Betrag = offene Beiträge plus Mahngebühr). Kein Code ohne Vereins-IBAN oder für Beiträge, die per
  Lastschrift eingezogen werden. Erinnerungs-E-Mails bekommen kein Bild, sondern einen Satz mit Link zu „Mein Beitrag“.
- **Demo (Nachtrag 06.12.2026):** Der Seed hinterlegt in jeder Demo ein Kassenbuch und als Vereinskonto eine öffentlich
  verbreitete Beispiel-IBAN (DE89 3704 0044 0532 0130 00) mit der Beispiel-Gläubiger-ID DE98ZZZ09999999999; die
  Entwicklungs-Demo erstellt außerdem den Beitragslauf des laufenden Zeitraums, sodass „Mein Beitrag“ den Code zeigt.
  Die E2E-Datenbank bekommt das Kassenbuch mit den bisherigen `ensureLedger`-Werten; den Weg „Kassenbuch einrichten“
  prüft `einrichtung.spec.ts` in einem neuen Verein, den Leerzustand der zweite Verein des Seeds.

### Austritt selbst erklären

- **Einstellung** in `Club.settings.resignation` (wie die Aufbewahrungsfristen): an/aus (Standard **aus**), Termin
  (Ende Kalenderjahr / Quartal / Monat / sofort), Frist (0–24 Wochen oder Monate), Hinweistext. Die Regeln stehen in der
  Satzung des Vereins – VereinsFlow schreibt keine vor; der Verein stellt sie ein und lässt sie im Einzelfall prüfen.
- **Rechnung** (`src/lib/resignation.ts`): Tag der Erklärung (Berliner Kalendertag) plus Frist (Monate: gibt es den Tag
  nicht, der letzte des Monats), dann das nächste Ende des Zeitraums. Das Ergebnis ist der **letzte Tag** der
  Mitgliedschaft – dieselbe Bedeutung wie `Member.leftAt`.
- **Modell** `MemberResignation` (offen / bestätigt / zurückgenommen), höchstens eine offene je Mitglied (Teilindex),
  Regeltext zum Zeitpunkt der Erklärung gespeichert. Erklären darf jedes Mitglied für sich selbst, wenn der Verein es
  eingeschaltet hat – **kein neues Recht**. Bestätigen darf, wer das Mitglied ändern darf (`members:update` im Bereich).
- **Bestätigen** setzt `leftAt` = Austrittsdatum. Ist der Tag erreicht, gleich auch den Status „ausgetreten“ (sperrt den
  Zugang wie beim Ändern von Hand, nie den letzten Administrator). Liegt er in der Zukunft, bleibt die Person bis dahin
  Mitglied mit Zugang; der neue Job `members` setzt den Status am Tag danach (der Status-Verlauf `MemberStatusChange`
  bekommt den Austrittstag über den vorhandenen Trigger). Beiträge rechnet die Beitragsberechnung schon ab `leftAt` richtig.
- **Benachrichtigung:** Eingangsbestätigung sofort per E-Mail und in der App; Hinweis an alle, die das Mitglied ändern
  dürfen (Vorstand bzw. Leitung seiner Abteilung). Zurücknehmen geht, solange nicht bestätigt.
- **Datenschutz:** Die Erklärungen stehen in der Auskunft (Art. 15) und werden mit der Anonymisierung gelöscht.

### Listen und Adressetiketten

- Telefonliste (Druck + CSV), Geburtstagsliste (Druck), Adressetiketten (Druck) unter „Mitglieder → Drucken & Exportieren“;
  Teilnehmerliste (Zusagen, optional mit Spalte „Unterschrift“; Druck + CSV) an der Veranstaltung.
- **Rechte:** Telefonliste und Etiketten nur mit Lese- und Kontaktrecht für den ganzen Verein oder die eigenen Abteilungen
  (eine Liste nur mit sich selbst gibt es nicht); Geburtstage wie die Dashboard-Karte (`canSeeBirthdays`); Teilnehmerliste
  wie die Teilnehmeransicht (`events:manage_participants`). Inhalte jeweils über `scopeFilter`.
- **Geburtstagsliste:** nur Tag und Monat; das Alter nur bei runden Geburtstagen (10, 20, 30 …) – ein Aushang verrät so
  weniger als die Dashboard-Karte, die das Alter immer zeigt.
- **Etiketten:** eigenständige Komponente `AddressLabels` mit einer Liste von Empfängern (später für Rundschreiben),
  Bögen 3 × 8 (70 × 37 mm) und 2 × 7 (99,1 × 38,1 mm), Druck-CSS in Millimetern mit Seitenrand 0, Anschrift nach DIN 5008
  (Land nur außerhalb Deutschlands, in Großbuchstaben). Wer keine vollständige Anschrift hat, steht darunter
  („Ohne vollständige Anschrift: 3“). Angebrochene Bögen: freie Etiketten am Anfang.
- **Protokoll:** jeder Abruf wie der Mitglieder-Export (`members.list_printed`, `event.participants_exported`; Art und
  Anzahl, keine Inhalte).

## Folgen

- Ein Job mehr (`members`); er ist idempotent und läuft mit den übrigen.
- Die Ränder der Etikettenbögen sind aus A4 und den Etikettenmaßen gerechnet; Bögen verschiedener Hersteller weichen ab –
  die Oberfläche rät zu einem Probedruck in „Tatsächlicher Größe“.
- Ob und mit welcher Frist ein Austritt in Textform per App wirksam erklärt werden kann, regelt die Satzung; im Zweifel
  im Einzelfall prüfen lassen.
