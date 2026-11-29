# ADR-0021: „Mein Beitrag“ – jedes Mitglied sieht seine eigenen Beiträge, ohne Finanzrecht

Status: gültig (November 2026)

## Kontext

Mitglieder fragen den Kassenwart, was sie zahlen, ob ihre Überweisung angekommen ist und wohin sie überweisen sollen. Die
Finanzen sind nur mit „Finanzen ansehen“ sichtbar (vereinsweit) – das bekommen Mitglieder nicht. Jedes Mitglied hat aber
ein Recht auf Auskunft über die eigenen Daten (Art. 15 DSGVO), und die Antwort steht ohnehin in VereinsFlow.

## Entscheidung

- **Seite „Mein Beitrag“** (`/mein-beitrag`) unter „Persönlich“ in der Seitenleiste, im Benutzermenü und in der Suche – für
  jedes Konto, das mit einem Mitglied verknüpft ist. Es gibt **ausschließlich das eigene Mitglied** (`ctx.memberId`), nie
  ein anderes und nie über die Adresse wählbar; ein Finanzrecht ist nicht nötig (`getMyFees`).
- **Inhalt:** offener Betrag (Anzahl, davon überfällig), Guthaben, Lastschriftmandat (Referenz, IBAN maskiert, abgelaufen ja
  oder nein); „Dein Beitrag“ im laufenden Zeitraum – dieselbe Rechnung wie die Karte „Beitrag“ beim Mitglied (Beitragsart,
  Ermäßigung, Familie; beitragsfrei mit Grund; wer zahlt); „So zahlst du“: Empfänger, IBAN des Vereins (aus den
  Lastschrift-Einstellungen, sonst „bekommst du beim Vorstand“) und Verwendungszweck = Beitragsnummern – bzw. „wird per
  Lastschrift eingezogen“; die eigenen Beiträge (die das Mitglied als Zahler hat) mit Fälligkeit, Betrag und Stand (offen,
  überfällig, per Lastschrift, bezahlt am …, ausgebucht), neueste zuerst.
- Beiträge, die ein anderer zahlt (Familie, ausdrücklicher Zahler), stehen beim Zahler; das Mitglied sieht nur, wer zahlt.
- Ohne verknüpftes Mitglied oder ohne Beiträge im Verein: eine ruhige Seite mit Hinweis auf den Vorstand.

## Folgen

- Spenden und Zuwendungsbestätigungen des Mitglieds stehen (noch) nicht auf der Seite.
- Eine Familie sieht sich gegenseitig über den Familienbeitrag (Name der Familie und Zahler) – Beträge anderer Mitglieder
  stehen dort nicht.
- Ändern lässt sich hier nichts – Zahlweg, Mandat und Zahler pflegt der Kassenwart.
