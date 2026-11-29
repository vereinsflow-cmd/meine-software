# ADR-0020: Töpfe – Plan je Abteilung und Veranstaltung, verbraucht durch die Buchungen

Status: gültig (November 2026)

## Kontext

Viele Vereine geben ihren Abteilungen jedes Jahr einen Betrag („Topf“, Budget) und planen für größere Veranstaltungen, was
sie kosten dürfen. Bisher zeigte die Übersicht nur, was jede Abteilung ausgegeben und eingenommen hat – ohne Plan. Der
Kassenwart soll sehen, wo das Geld knapp wird, ohne dass das Programm Buchungen verhindert (bezahlt ist bezahlt).

## Entscheidung

- **Topf** (`FinanceBudget`): ein Betrag für eine Abteilung in einem Geschäftsjahr **oder** für eine Veranstaltung (genau ein
  Ziel, Datenbank-Prüfung; je Abteilung und Jahr bzw. je Veranstaltung höchstens einer). Optional „Einnahmen füllen den Topf
  auf“ (z. B. Startgelder, ein Zuschuss für genau diesen Zweck) und eine Notiz („Beschluss vom 12.01.“).
- **Verbrauch** aus den Buchungen mit dieser Abteilung (im Jahr) bzw. Veranstaltung (alle, auch vor und nach dem Tag) –
  gerechnet wie Übersicht und Kassenbericht: ein Storno zählt dorthin, wohin das Original gehörte, Umbuchungen nicht.
  Verfügbar = Topf (+ Einnahmen, falls gewählt); übrig = verfügbar − Ausgaben; verbraucht in Prozent abgerundet.
- **Stand:** im Plan, **fast leer** ab 90 %, **überschritten** bei negativem Rest. Fast leer und überschritten stehen unter
  „Das steht an“ (Abteilungen des laufenden Jahres, Veranstaltungen des Jahres). **Gesperrt wird nichts.**
- **Seite „Töpfe“** (über „Töpfe planen“ bei den Abteilungen der Übersicht; kein eigener Reiter, die Leiste ist voll): je
  Abteilung und je Veranstaltung des Jahres Topf, ausgegeben, eingenommen, übrig mit Balken; „Topf festlegen“, „Ändern“,
  „Topf entfernen“; das nächste Jahr lässt sich schon planen.
- **Übersicht:** Der Foto-Topf einer Abteilung mit Topf zeigt „Ausgegeben von 2.000 €“, den Verbrauch als Balken und „760 €
  übrig“ bzw. „120 € drüber“ mit Prozent statt „rein“ und Saldo; Abteilungen mit Topf erscheinen auch ohne Buchung.
- **Rechte und Protokoll:** ansehen mit `finance:read`, festlegen, ändern und entfernen mit `finance:manage`; jede Änderung
  steht im Änderungsprotokoll (mit altem Betrag).

## Folgen

- Ein Topf ist eine Planzahl, keine Buchung: Er ändert weder Kassenbuch noch Kassenbericht und lässt sich jederzeit ändern.
- Abteilungsleitungen sehen ihren Topf noch nicht – Finanzrechte gelten nur vereinsweit. Eine Ansicht „Mein Topf“ für die
  Abteilungsleitung wäre ein eigener Schritt (mit eigenem Recht).
- Wird eine Abteilung oder Veranstaltung gelöscht, gehen ihre Töpfe mit.
