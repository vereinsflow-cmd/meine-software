# ADR-0022: Aufbewahrung der Finanzen – nach Ablauf der Frist bereinigen statt löschen

Status: gültig (November 2026)

## Kontext

Bücher, Abschlüsse und Belege muss ein Verein aufbewahren (§ 147 AO: Bücher und Abschlüsse 10 Jahre, Buchungsbelege
8 Jahre, jeweils ab Ende des Kalenderjahres; das Doppel einer Zuwendungsbestätigung nach § 50 Abs. 7 EStDV). Bis dahin
sperrt VereinsFlow diese Daten – auch gegen einen Löschantrag (Art. 17 Abs. 3 lit. b DSGVO). Danach gibt es keinen Grund
mehr für Namen, Texte, Kontodaten und Belege; sie müssen weg (Art. 5 Abs. 1 lit. e DSGVO). Die Datenbank hatte dafür seit
Etappe 1 einen Bereinigungsmodus (`vereinsflow.finance_purge`), aber keine Routine, die ihn nutzt.

Ganz löschen geht nicht: Ein Kontostand von heute ist die Summe aller Buchungen seit Beginn des Kassenbuchs; Guthaben und
offene Posten hängen an Zahlungen und Zuordnungen; die Prüfsummen der Abschlüsse sind verkettet.

## Entscheidung

- **Bereinigen statt löschen.** Nach Ablauf der Frist verschwinden Namen, Texte, Kontodaten und Belege; Beträge, Daten,
  Kategorien, Bereiche und Verknüpfungen bleiben. Kontostände, Guthaben, Kassenberichte und die Abschlüsse der Folgejahre
  stimmen weiter. An die Stelle eines Textes tritt „Bereinigt“ (`PURGED_TEXT`).
- **Frist:** 10 Jahre ab Ende des Jahres der letzten Änderung – je Datensatz berechnet (`*_retention_year()` in der
  Datenbank: z. B. beim Beitrag Fälligkeit, Zeitraum, Zahlungen, Erinnerungen, Lastschriften). Belege gehen mit dem Jahr,
  zu dessen Büchern sie gehören (also nach 10 statt 8 Jahren): Eine gebuchte Rechnung steckt in der Prüfsumme ihres
  Abschlusses, und ein Jahr wird für den Verein so vorhersehbar als Ganzes bereinigt.
- **Kassenbuch, Jahr für Jahr von alt nach neu:** Buchungstext, Gegenüber (Name und Mitglied), Notizen der Zeilen und die
  Verknüpfung zur gebuchten Rechnung werden leer; Belege (Dateien und Eigenbelege), Monatsabschlüsse und Kassenstürze des
  Jahres werden gelöscht. Ein Jahr kommt erst dran, wenn auch alle seine Abschlüsse und Kassenstürze gehen dürfen (der
  Dezember-Abschluss vom Januar zählt zum neuen Jahr – das Jahr wartet dann ein Jahr länger); bis dahin warten auch die
  Folgejahre. So wird die Kette der Prüfsummen nur von vorn gekürzt, und die Seite „Abschluss“ rechnet sie weiter nach.
- **Beiträge** (nur erledigte – bezahlt, gestrichen, ausgebucht; ein offener bleibt, bis er erledigt ist), ihre Zeilen,
  **Zahlungen**, Gründe gelöster Zuordnungen, **Lastschriften**, **Mandate** und **Beitragsläufe**: Namen, Texte,
  Berechnung, Kontodaten und Gründe werden „Bereinigt“. Ein Mandat, das seit über 10 Jahren nicht genutzt wurde, ist längst
  verfallen (36 Monate) und wird dabei widerrufen; die SEPA-Datei eines alten Einzugs lässt sich danach nicht mehr bauen.
- **Spenden, Zuwendungsbestätigungen (Doppel), Spendennachweise und Spender ohne Spenden** werden gelöscht – sie hängen an
  keinem Kontostand (die Buchung einer Geldspende bleibt im Kassenbuch, ohne Text). **Umsätze vom Kontoauszug** und leere
  Einlesungen ebenso.
- **Dateien:** Belege, Spendennachweise und gebuchte Rechnungen, an denen danach nichts mehr hängt, löscht die Routine
  gleich endgültig (erst die Datei, dann den Datensatz; scheitert die Datei, bleibt der Datensatz im Papierkorb und die
  übliche Bereinigung des Papierkorbs versucht es erneut). Andere Dokumente aus „Dokumente“ verlieren nur die Verknüpfung.
- **Wer bereinigt:** die Aufbewahrungsroutine (Hintergrundjob `retention`, empfohlen alle 15 Minuten; `purgeFinance` in
  `src/server/jobs/finance-retention.ts`, aus `applyRetention`), je Verein in einer Transaktion unter einer Sperre des Vereins. Die Trigger prüfen jede Änderung noch
  einmal: nur im Bereinigungsmodus, nur nach Ablauf der Frist, nur die genannten Spalten. Der Stichtag ist
  `finance_purge_year()` – heute, im Bereinigungsmodus der Tag, den die Routine mitgibt (`vereinsflow.purge_today`); so
  prüfen die Tests einen Tag in 12 Jahren, ohne die Uhr zu stellen.
- **Anhalten:** Während einer Betriebsprüfung, eines Rechtsstreits oder solange Unterlagen für eine noch offene Steuer
  gebraucht werden (§ 147 Abs. 3 Satz 5 AO), hält der Kassenwart das Bereinigen mit Grund an
  (`FinanceSettings.retentionHold*`, Seite „Abschluss“). Dann bleibt alles aus den Finanzen – auch ihre Einträge im
  Änderungsprotokoll. Anhalten und Fortsetzen stehen im Änderungsprotokoll.
- **Nachweis:** Jedes Jahr, in dem etwas bereinigt wurde, hinterlässt einen Eintrag in `FinancePurge` (nur Anzahlen, nur
  hinzufügen) und im Änderungsprotokoll („Nach Ablauf der Aufbewahrungsfrist bereinigt“). Die Seite „Abschluss“ zeigt je
  Jahr des Kassenbuchs, bis wann es aufbewahrt wird, ob es bereinigt ist, und die letzten Bereinigungen.

## Folgen

- Bis 2037 bereinigt die Routine nichts (die ersten Daten sind von 2026); sie läuft trotzdem bei jedem Lauf mit und ist billig,
  solange nichts fällig ist.
- Beiträge, Zahlungen und Mandate bleiben ohne Namen mit dem Mitglied verknüpft (Betrag, Fälligkeit, Stand), solange es
  das Mitglied gibt; wird es nach dem Austritt anonymisiert, ist auch das ohne Personenbezug. Ganz zu löschen hieße, Guthaben
  und Zahlungsstände späterer Jahre zu verändern – bewusst nicht.
- Belege bleiben 2 Jahre länger als die gesetzlichen 8 Jahre. Wer einen Beleg früher loswerden will, legt das Dokument
  nach Ablauf seiner Frist in den Papierkorb; die Datei geht dann mit dem Jahr.
- Ein offener Beitrag bleibt mit Namen, bis er bezahlt, gestrichen oder ausgebucht ist.
- Rechnungen und andere Dokumente, die in „Dokumente“ liegen und nicht gebucht wurden, bereinigt die Routine nicht – das
  bleibt Sache des Vereins.
