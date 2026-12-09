# ADR-0029: Mehrere Mitglieder auf einmal bearbeiten; Mitglieder ändern eigene Daten mit Freigabe

Status: gültig (Dezember 2026)

## Kontext

Vereine pflegen Mitglieder oft in Gruppen (alle Neuen in eine Abteilung, alle Jugendlichen einladen, Trikotgröße für eine
Mannschaft). Bisher ging das nur einzeln. Umgekehrt melden Mitglieder Umzug, neue Telefonnummer oder ein neues Konto per
E-Mail oder Zettel – der Vorstand tippt ab. Beides soll in der App gehen, ohne Rechte oder Nachvollziehbarkeit aufzuweichen.

## Entscheidung

### Sammelbearbeitung (B2.1)

- **Auswahl** in der Mitgliederliste über „Mehrere auswählen“ (`?auswahl=1`, nur aktive Liste): Kästchen je Mitglied, „Alle
  auf dieser Seite“ und „Alle N Treffer auswählen“ (derselbe Filter wie die Liste: Suche, Status, Abteilung, eigenes Feld).
  Die Einzelauswahl gilt für die angezeigte Seite (höchstens 100 IDs, passt in eine Adresse); wer mehr will, nimmt alle Treffer.
- **Aktionen:** Abteilung zuordnen/entfernen, Status ändern, Beitragsart setzen (ab Datum, über den vorhandenen
  Beitragsdienst), Wert eines eigenen Felds setzen oder leeren, Einladung senden (vorhandener Einladungsdienst, Rolle
  wählbar, vorgewählt „Mitglied“), Etiketten drucken und CSV (vorhandene Listen aus ADR-0026 mit `ids` bzw. den Filtern).
- **Status:** nur Aktiv, Passiv, Ehrenmitglied. Austritt und Sperre sperren den Zugang und brauchen ein Datum bzw. eine
  bewusste Einzelentscheidung – das bleibt beim Einzelbearbeiten bzw. beim Austritt (ADR-0026). Ausgetretene und Gesperrte
  werden übersprungen („bitte einzeln ändern“).
- **Vorschau vor dem Ausführen:** gleiche Planung wie die Ausführung; Anzahl und Übersprungene mit Grund („23 Mitglieder,
  davon 4 übersprungen: keine E-Mail-Adresse (3), hat schon ein Konto (1)“). Einladung nur an Mitglieder mit E-Mail, ohne
  Konto, ohne offene Einladung, nicht ausgetreten/gesperrt; je E-Mail-Adresse nur eine Einladung (Familien teilen Adressen).
- **Rechte im Dienst je Mitglied:** Auswahl nur aus der Lesereichweite; Ändern mit `members:update` für genau dieses Mitglied
  (Abteilungsleitung nur eigene Abteilungen, Abteilungszuordnung nur zu eigenen Abteilungen). Beitragsart nur mit
  `finance:manage` (vereinsweit), Einladung nur mit `users:invite` und Kontaktrecht; Rolle nur, wenn man ihre Rechte selbst hat.
- **Obergrenze 500 je Aufruf**, darüber Hinweis „bitte eingrenzen“.
- **Sauber teilweise statt alles-oder-nichts:** Jedes Mitglied läuft in einer eigenen Transaktion mit eigenem
  Protokolleintrag (`member.updated`, `invitation.created`, `finance.assignment_created`); am Ende ein Sammeleintrag
  `members.bulk_action` mit Aktion und Zahlen. Begründung: Einladungen verschicken E-Mails, die sich nicht zurückrollen
  lassen; ein einzelnes Mitglied mit Konflikt (z. B. überschneidende Beitragsart) soll die übrigen nicht aufhalten. Der
  Bericht nennt Geänderte und Übersprungene mit Grund – man kann gezielt nacharbeiten.

### Selbstpflege mit Freigabe (B2.2)

- **Modell `MemberChangeRequest`** (Art `CONTACT` oder `BANK`, Stand offen/übernommen/abgelehnt/zurückgenommen). Höchstens ein
  offener Antrag je Mitglied und Art (Teilindex), entschieden heißt mit Zeitpunkt (CHECK).
- **Kontaktdaten:** Anschrift, Telefon, Kontakt-E-Mail (die E-Mail im Mitgliedsdatensatz – die Anmelde-Adresse bleibt
  geschützt), Geschlecht (freiwillig, m/w/d/ohne Angabe) und eigene Felder mit Sichtbarkeit „Mitglied darf es ändern“.
  Gespeichert wird je Feld alt → neu. Übernehmen/Ablehnen darf, wer das Mitglied ändern darf (`members:update`, Reichweite),
  Kontaktdaten nur mit Kontaktrecht, Geschlecht nur mit `members:read_private`. Werte, die man nicht sehen darf, zeigt die
  Liste als „(verborgen)“. Das Protokoll nennt nur die Felder, nie die Werte.
- **Vereinseinstellung** „Telefon und E-Mail ohne Freigabe sofort übernehmen“ (Standard aus, `Club.settings.selfService`):
  Dann gelten diese beiden Felder sofort (`member.self_updated`), der Rest des Antrags wartet auf Freigabe.
- **Kontowechsel für die Lastschrift** (nur sichtbar, wenn der Verein eine Gläubiger-ID eingerichtet hat): Kontoinhaber, neue
  IBAN (Prüfziffer geprüft, verschlüsselt wie Mandate, nur solange der Antrag offen ist; danach bleibt nur die maskierte
  IBAN), Zustimmungstext mit Name und Gläubiger-ID des Vereins; Wortlaut, Fassung (`MANDATE_CONSENT_VERSION`) und Zeitpunkt
  werden gespeichert. Die IBAN steht nie im Klartext im Protokoll. **Übernehmen nur mit `finance:manage`:** in einer
  Transaktion das geltende Mandat widerrufen (Grund „Kontowechsel“) und ein neues anlegen (Unterschriftsdatum = Tag der
  Zustimmung, Referenz nach der vorhandenen Nummernlogik) – die Regel „neues Konto = neues Mandat“ aus ADR-0016 bleibt.
  Der Zustimmungstext folgt dem verbreiteten Muster der SEPA-Basislastschrift; der Verein sollte ihn im Einzelfall prüfen
  lassen.
- **Vier Augen:** Den eigenen Antrag entscheidet immer jemand anderes (eigene Anträge erscheinen nicht in der eigenen Liste).
- **Benachrichtigung:** beim Eingang an alle, die entscheiden dürfen (App und E-Mail); nach der Entscheidung an das Mitglied,
  bei Ablehnung mit Begründung. In der Mitgliederliste zeigt der Knopf „Änderungen (n)“ die offenen Anträge.
- **Datenschutz:** Anträge stehen in der Auskunft (ohne verschlüsselte IBAN), werden mit dem Mitglied anonymisiert und
  **365 Tage nach der Entscheidung gelöscht** (`CHANGE_REQUEST_RETENTION_DAYS`, Aufbewahrungsjob). Begründung der Frist:
  Rückfragen („was wurde wann übernommen oder warum abgelehnt?“) lassen sich ein Jahr lang beantworten; das Ergebnis steht
  danach im Mitglied, wer wann entschieden hat im Änderungsprotokoll. Keine gesetzliche Frist – im Einzelfall prüfen lassen.
  Ein **offener Kontowechsel endet nach 90 Tagen** von selbst (`PENDING_BANK_REQUEST_MAX_DAYS`): Status „abgelehnt“ mit
  Hinweis, verschlüsselte IBAN gelöscht, Protokoll und Benachrichtigung an das Mitglied. So bleibt keine IBAN unbegrenzt
  liegen, wenn niemand entscheidet; ein Vierteljahr reicht für übliche Rückfragen (keine Rechtsfrist).
- **Übernehmen prüft erneut:** Eigene Felder werden beim Übernehmen gegen die aktuelle Definition geprüft. Ist ein Feld
  inzwischen archiviert, nicht mehr „Mitglied darf ändern“ oder passt der Wert nicht mehr (z. B. entfernte Auswahl-Option),
  bleibt es außen vor; die Benachrichtigung nennt nur die übernommenen Felder.
- **Dashboard:** Wer Anträge entscheiden darf, sieht offene Anträge als Hinweis auf dem Dashboard (mit Verweis auf die Liste).

## Folgen

- Kein neues Recht: Sammelbearbeitung und Anträge nutzen die vorhandenen Rechte mit Reichweite.
- Die Einzelauswahl endet beim Seitenwechsel – bewusst einfach; für große Mengen gibt es „alle Treffer“.
- Ein Kontowechsel ohne bisheriges Mandat legt einfach ein neues an.
- Offen: Bankverbindung im Beitrittsantrag (Paket C, Vereinseinstellung Standard aus).
