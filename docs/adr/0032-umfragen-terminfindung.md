# ADR-0032: Umfragen und Terminfindung

Status: gültig (Dezember 2026)

## Kontext

Vereine fragen ständig Meinungen ab („Wohin geht der Ausflug?“) und suchen Termine für Feiern, Sitzungen oder Training.
Bisher lief das über Messenger-Gruppen oder fremde Terminfinder – außerhalb von VereinsFlow, ohne Bezug zu Abteilung oder
Veranstaltung und mit Personendaten bei Dritten.

## Entscheidung

- **Neuer Bereich „Umfragen“** (`/umfragen`, Menü unter Kommunikation, Suche, Symbol Wahlurne) mit zwei Arten:
  **Umfrage** (Text-Antworten, eine oder mehrere erlaubt) und **Terminfindung** (Optionen = Datum und Uhrzeit, Antwort je
  Option ja / vielleicht / nein). Modelle `Poll`, `PollOption`, `PollVote` (Migration `20261206200000_polls`).
- **Zielgruppe wie bei Nachrichten**, aber nur ganzer Verein, Abteilung oder zugesagte Teilnehmer einer Veranstaltung
  (Prüfregel `Poll_audience_chk`). Die Zielgruppe wird beim Abstimmen neu ermittelt (wer später der Abteilung beitritt,
  darf noch abstimmen). Beim Erstellen werden alle aus der Zielgruppe mit Konto benachrichtigt (`POLL_CREATED`, auch Push
  mit allgemeinem Text); im Dashboard steht „N offene Umfragen warten auf deine Stimme“.
- **Frist und Ende:** Jede Umfrage hat ein Ende (`closesAt`); danach ist sie beendet. Vorzeitig beenden setzt `closedAt`.
  Die eigene Antwort lässt sich bis zum Ende ändern oder zurücknehmen.
- **Ergebnis-Sichtbarkeit** (`resultVisibility`): sofort für alle / nach eigener Abstimmung / erst nach dem Ende / nur für
  den Ersteller. Wer die Umfrage verwalten darf (siehe Rechte), sieht das Ergebnis immer.
- **Namentlich (Standard) oder anonym.** Anonym heißt: Alle sehen nur Zahlen – auch der Ersteller. Gespeichert wird
  trotzdem, wer abgestimmt hat (`PollVote.userId`), nur um Doppelabgabe zu verhindern; so steht es auch im Formular.
  Namen werden bei anonymen Umfragen nirgends ausgegeben. **Abstimmungen werden nie protokolliert** (sonst stünde im
  Protokoll, wer wann abgestimmt hat); protokolliert werden nur Erstellen, vorzeitiges Beenden und Löschen
  (`poll.created`, `poll.closed`, `poll.deleted`, `poll.retention_purged`).
- **Unverbindlich:** Formular und Umfrage-Seite sagen deutlich „Für verbindliche Beschlüsse und Wahlen nicht geeignet.“
- **Terminfindung → Veranstaltung:** Nach dem Ende bietet die Seite je Termin „Veranstaltung am … anlegen“ an (mit Recht
  `events:create`). Der Link öffnet den vorhandenen Ablauf `/veranstaltungen/neu?titel=…&datum=…&uhrzeit=…` vorbefüllt
  (Ende zwei Stunden später); angelegt wird wie immer als Entwurf. „Bester Termin“ = die meisten Ja, bei Gleichstand die
  meisten Vielleicht; solange die Umfrage läuft, heißt dieselbe Markierung „Aktuell vorn“. Gleichzeitige Stimmabgaben
  derselben Person (Doppelklick, zwei Tabs) laufen über eine Transaktionssperre nacheinander.
- **Rechte:** neues Recht `polls:create` „Umfragen erstellen“ – Vereinsadministrator und Vorstand mit Reichweite Verein,
  Abteilungsleiter mit Reichweite Abteilung (nur geleitete Abteilungen und deren Veranstaltungen). Bestehende Vereine
  bekommen es per Daten-Migration (nur Systemrollen; eigene Rollen unverändert). Abstimmen darf jedes Mitglied der
  Zielgruppe mit aktivem Konto; dafür braucht es kein Recht. Verwalten (Ergebnis immer, beenden, löschen): Ersteller,
  `polls:create` mit Reichweite Verein, bei Reichweite Abteilung die Leitung der betroffenen Abteilung. Alles im Dienst
  (`src/modules/polls/service.ts`); fremde und nicht sichtbare Umfragen sind „nicht gefunden“.
- **Datenschutz:** Stimmen sind Personendaten. Auskunft (Art. 15): eigene Stimmen (auch anonyme – es sind die eigenen
  Daten) und selbst erstellte Umfragen. Anonymisierung eines Mitglieds löscht seine Stimmen im Verein; mit der
  Mitgliedschaft bzw. dem Konto entfallen sie per Fremdschlüssel. Selbst erstellte Umfragen bleiben bei Kontolöschung,
  der Verweis auf den Ersteller wird gelöst. Löschen einer Umfrage löscht Optionen und Stimmen. **Beendete Umfragen löscht
  der Aufbewahrungsjob 12 Monate nach dem Ende** (`POLL_RETENTION_MONTHS`, Produktentscheidung, keine gesetzliche Frist);
  Verwalter können sie jederzeit vorher löschen.

## Folgen

- Kein Export der Einzelstimmen (bewusst, auch nicht bei namentlichen Umfragen) – das Ergebnis steht auf der Seite.
- Die Zielgruppe „Helfer einer Veranstaltung“ gibt es bei Umfragen nicht; bei Bedarf später ergänzen (Prüfregel anpassen).
- Ob und auf welcher Rechtsgrundlage ein Verein Umfragen nutzt, ist im Einzelfall zu prüfen (siehe `docs/PRIVACY.md`).
- Die 12 Monate sind eine feste Frist im Code; soll sie je Verein einstellbar werden, gehört sie in die
  Aufbewahrungseinstellungen.
