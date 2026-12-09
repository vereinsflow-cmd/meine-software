# ADR-0030: Vollständiger Beitrittsantrag

Status: gültig (Dezember 2026)

## Kontext

Der Beitritt per QR-Code (Etappe „Mitglied werden“) fragte nur Name, E-Mail, Telefon, Geburtsdatum, Abteilung und eine
Nachricht ab. Alles Weitere – Anschrift, Beitragsart, Zahlweg, Bankverbindung, bei Kindern die Eltern – trug der Vorstand
danach von Hand nach. Vereine wollen einen Antrag, der die Aufnahme vollständig vorbereitet, ohne dass Fremde mehr über den
Verein erfahren oder ohne Prüfung Daten im Mitgliederbestand landen.

## Entscheidung

- **Neue Angaben am Antrag** (`MembershipApplication`): Anschrift (Straße, PLZ, Ort, Land als Code), Geschlecht (freiwillig,
  männlich/weiblich/divers/ohne Angabe), gewünschte Beitragsart (Grundbeiträge des Vereins, nur Name öffentlich), Zahlweg,
  eigene Felder mit „Im Beitrittsantrag abfragen“ (ADR-0028; im Antrag immer freiwillig, Prüfung nach Typ wie im
  Mitgliederformular), Bestätigung „Satzung gelesen“ (Zeitpunkt).
- **Vereinseinstellung** in `Club.settings.joinForm` (Einstellungen → „Beitrittsantrag“, Recht `club:update`, protokolliert
  als `club.join_form_updated`): Anschrift Pflicht (Standard ja), Lastschrift schon im Antrag anbieten (**Standard aus**),
  Hinweistext (z. B. zur Beitragsordnung), Link zur Satzung (nur http/https; gesetzt = Pflicht-Bestätigung).
- **Minderjährige** (Geburtsdatum: am Antragstag unter 18): Name, E-Mail und Telefon einer erziehungsberechtigten Person
  sind Pflicht, eine zweite Person freiwillig, dazu eine Bestätigung mit Textfassung (`GUARDIAN_CONSENT_VERSION`). Ohne
  Geburtsdatum wird nicht nachgefragt (die Angabe bleibt freiwillig). Gespeichert am Antrag (JSON), beim Annehmen ins neue
  Modell **`MemberGuardian`** (Name, E-Mail, Telefon, Reihenfolge) – Grundlage für einen späteren Familienzugang, aber
  **ohne Konto und ohne Rechte**. Sichtbar beim Mitglied in „Kontakt und Anschrift“ (Recht `members:read_contact`).
- **Lastschrift im Antrag** (nur wenn eingeschaltet **und** die Lastschrift des Vereins eingerichtet ist): Kontoinhaber, IBAN
  (Prüfziffer), Mandatstext mit Gläubiger-ID des Vereins, Zustimmung mit Zeitpunkt und Textfassung
  (`APPLICATION_MANDATE_VERSION`). Die IBAN steht verschlüsselt am Antrag (AES-GCM, an Verein **und** Antrag gebunden), dazu
  maskiert; nie im Protokoll.
- **Aufnahme** übernimmt Anschrift, Geschlecht, eigene Felder (nur noch aktive, erneut geprüft) und Erziehungsberechtigte
  immer. **Beitragsart, Zahlweg und Mandat** nur, wenn die annehmende Person `finance:manage` hat – dann in derselben
  Transaktion: feste Beitragsart ab heute, Zahlweg, Mandat mit Unterschriftsdatum = Tag der Zustimmung im Antrag; die
  verschlüsselte IBAN am Antrag wird gelöscht. Ohne Finanzrecht liegen die Angaben bereit („Mandat liegt bereit – die Kasse
  legt es an“): Kassen-Nutzer bekommen eine Benachrichtigung (ohne Namen) und übernehmen sie beim Mitglied mit „Angaben
  übernehmen“. Begründung: Beitrags- und Bankdaten ändert sonst auch nur, wer die Finanzen verwalten darf.
  Lässt sich die verschlüsselte IBAN nicht mehr lesen (etwa nach einem Schlüsselwechsel), scheitert die Übernahme nicht:
  Die Bankdaten werden verworfen, der Zahlweg wird „Überweisung“, die Oberfläche bittet, das Mandat neu einzuholen
  (Protokoll `finance.application_mandate_unreadable`). `mandateId` am Antrag verweist mit zusammengesetztem
  Fremdschlüssel `(clubId, mandateId)` auf das angelegte Mandat (NO ACTION – Mandate werden nur widerrufen, nie gelöscht).
- **Ablehnen** löscht die Bankdaten sofort (Kontoinhaber, IBAN, Mandatstext); der übrige Antrag wie bisher nach 30 Tagen.
- **Prüfansicht** unter „Beitrittsanträge“ zeigt alle Angaben vor dem Annehmen, Erziehungsberechtigte mit Zeitpunkt der
  Bestätigung.
- Der Text des Einwilligungs-Kästchens (`APPLICATION_CONSENT_VERSION`) bleibt unverändert – die neuen Bestätigungen haben
  eigene Fassungen.
- Spam- und Missbrauchsschutz (Honigtopf, Rate-Limits, Plätze je QR-Code) unverändert; Prüfungen, die von der
  Vereinseinstellung abhängen, laufen nach der IP-Grenze, verbrauchen also keine Plätze.

## Folgen

- Vereine sollten **mit ihrer Bank klären**, ob ein online im Antrag erteiltes Lastschriftmandat für sie genügt, und den
  Mandatstext im Einzelfall prüfen lassen. Deshalb ist die Lastschrift im Antrag standardmäßig aus.
- Bereitliegende Bankdaten verfallen mit dem Antrag 30 Tage nach der Annahme (Aufbewahrungsroutine) – danach muss das Mandat
  wie bisher auf Papier eingeholt werden.
- Erziehungsberechtigte lassen sich bisher nur über den Antrag anlegen; Pflege in der Verwaltung und ein Familienzugang
  folgen später.
- Bestehende Tests mussten die Anschrift ausfüllen, weil sie jetzt standardmäßig Pflicht ist.
