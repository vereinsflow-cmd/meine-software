# ADR-0027: Papierkorb für Dokumente, Veranstaltungen und Aufgaben; Ämter mit Amtszeit; Nachricht melden und Nutzungsregeln

Status: gültig (Dezember 2026)

## Kontext

Drei Lücken aus der Lückenanalyse vom 05.12.2026: Gelöschte Dokumente, Veranstaltungen und Aufgaben ließen sich nicht
zurückholen (nur Mitglieder hatten einen Papierkorb); Ämter wie Vorsitz oder Kassenprüfung standen nur als Freitext
(`Member.clubFunction`) ohne Amtszeit da, wiederkehrende Vereinspflichten musste man jedes Mal neu anlegen; und im Chat
fehlten „Nachricht melden“ und Nutzungsregeln – laut `docs/store/app-inhalte.md` ein möglicher Ablehnungsgrund im Play Store.

## Entscheidung

### Papierkorb

- Löschen bleibt weich (`deletedAt`, wie bisher). Neu ist **eine gemeinsame Seite** `/papierkorb` (Verweis im Kopf von
  Dokumente, Veranstaltungen und Aufgaben) mit „Wiederherstellen“ und „Endgültig löschen“ (Bestätigung). Gelöschte Mitglieder
  bleiben im Papierkorb der Mitgliederliste (eigene Frist und Anonymisierung statt Löschen).
- **Rechte = Löschrechte:** Dokumente mit `documents:manage` (eigene mit `documents:upload`, nur sichtbare Zugriffsstufen),
  Veranstaltungen mit `events:archive` in der Abteilung, Aufgaben mit `tasks:manage` für die Aufgabe. Alles andere ist „nicht
  gefunden“.
- **Endgültig** nach 30 Tagen im Aufbewahrungsjob (`purgeDeletedDocuments` wie bisher, neu `purgeDeletedEventsAndTasks`) oder
  sofort per Hand. Dateien verschwinden erst beim endgültigen Löschen aus der Ablage. Nachweise gehen vor: Belege und
  Spendennachweise bleiben; Veranstaltungen, auf die Nachrichten, Buchungen, Töpfe oder Spenden verweisen, bleiben im
  Papierkorb.
- **Veranstaltungen:** Schichten, Eintragungen und Zusagen bleiben beim Löschen unverändert (Erinnerungen, Kalender, Suche
  und iCal filtern gelöschte Veranstaltungen schon heraus) und kommen mit dem Wiederherstellen zurück; der Status (Entwurf bzw.
  archiviert) bleibt. Beim endgültigen Löschen fallen Schichten, Zusagen und Aufgaben der Veranstaltung mit weg; **angehängte
  Dokumente bleiben** in den Dokumenten (nur die Verknüpfung entfällt) – sonst nähme die Kaskade den Datensatz mit und die
  Datei bliebe ohne Eintrag im Speicher.

### Ämter mit Amtszeit und wiederkehrende Vereinspflichten

- Neues Modell `ClubOffice` (Amt als Text mit Vorschlägen, Mitglied, gewählt am, Amtszeit bis – beides optional). Seite
  `/mitglieder/aemter`; am Mitglied in den Stammdaten. Sehen: `members:read` mit Reichweite Verein oder Abteilung; pflegen:
  `members:update` mit Reichweite Verein (Vorstand, Verwaltung) – **kein neues Recht**. `Member.clubFunction` bleibt
  unverändert daneben.
- **Erinnerung 90 Tage vor Ende:** Hinweis im Dashboard für die Verwaltung und eine Benachrichtigung
  (`OFFICE_TERM_ENDING`) an alle mit `members:update` (Verein) oder `club:update` – Job `reminders`, einmalig über
  `reminderSentAt` (beim Ändern des Endes geleert) und `dedupeKey`.
- **Wiederkehrende Aufgaben:** `Task.recurrence` (monatlich, vierteljährlich, halbjährlich, jährlich; braucht eine Frist). Beim
  Erledigen entsteht die nächste Aufgabe mit verschobener Frist (gibt es den Tag nicht: letzter des Monats), gleicher
  Zuständigkeit und Verknüpfung; `previousTaskId` ist eindeutig – erneutes Öffnen und Erledigen legt keine zweite an.
- **Frist naht:** 7 Tage vorher eine Benachrichtigung (`TASK_DUE`) an die zuständige Person, einmalig über
  `dueReminderSentAt` (beim Ändern der Frist geleert).
- **Vorlagen** beim Anlegen („Kassenprüfung vorbereiten“, „Bestandsmeldung an den Verband“ …) setzen nur Titel und
  Wiederholung – **keine Fristen, keine Rechtsangaben**; die Frist legt der Verein fest.

### Nachricht melden und Nutzungsregeln

- `MessageReport` (Grund: beleidigend, belästigend, unangemessen, Spam, Sonstiges; optional Text ≤ 500; offen/geschlossen).
  „Melden“ an jeder fremden Nachricht, die man lesen kann; je Person höchstens eine offene Meldung je Nachricht.
- **Moderation mit vorhandenem Recht:** `messages:send` mit Reichweite Verein (wer schon jede Nachricht zurückrufen darf;
  Standard: Vereinsadmin und Vorstand). Seite `/nachrichten/meldungen`: Nachricht ansehen, „Ausblenden und schließen“ (der
  vorhandene Rückruf, schließt alle offenen Meldungen der Nachricht) oder „Nachricht lassen und schließen“.
- **Anonymität:** Wer gemeldet hat, zeigt die App niemandem an; der Protokolleintrag hat keinen Akteur; Meldungen über eigene
  Nachrichten sieht ein Moderator nicht; die Benachrichtigung geht nie an die gemeldete Person.
- **Nutzungsregeln:** kurzer Standardtext (`src/lib/chat-rules.ts`), vor dem ersten Schreiben einmal bestätigen (Zeitpunkt und
  Fassung an `ClubMembership`, Muster wie `consentTextVersion`). Der Verein kann einen Zusatz ergänzen
  (`Club.settings.chatRules.addition`); die Fassung ist dann „Standardfassung + Prüfsumme des Zusatzes“ – nach einer Änderung
  wird erneut gefragt. Durchgesetzt in der Server Action des Sendens (`assertChatRulesAccepted`), damit Dienste und
  Hintergrundabläufe unberührt bleiben.
- **Nichts an den Betreiber:** Der Melde-Dialog verweist für Fehler der Software auf „Hilfe & Support“; Inhalte bleiben im
  Verein.
- **Den Text vor dem Store-Start rechtlich prüfen lassen.**

## Folgen

- Eine Migration (`20261206150000_trash_offices_reports`) mit Prüfregeln: Amt 1–100 Zeichen, Ende nicht vor der Wahl;
  Meldung geschlossen ⇔ `closedAt`; eine offene Meldung je Person und Nachricht; Regeln bestätigt ⇔ Fassung gesetzt;
  wiederkehrende Aufgabe ⇒ Frist.
- Datenschutz: Ämter in der Auskunft und bei der Anonymisierung gelöscht; eigene Meldungen und die Bestätigung der Regeln in
  der Auskunft; bei der Kontolöschung wird „gemeldet von“ gelöst und der freie Text geleert.
- Die Demo-Konten haben die Regeln bestätigt (sonst müsste jeder E2E-Test sie zuerst bestätigen).
- Offen: Ob `Member.clubFunction` durch die Ämter ersetzt werden soll, entscheidet der Inhaber (heute bewusst daneben).
