# ADR-0017: Erinnerungen und Mahnungen – je Zahler eine Nachricht, drei Stufen, Ausbuchen

Status: gültig (November 2026)

## Kontext

Nicht jeder Beitrag wird pünktlich bezahlt. Bisher hat der Kassenwart überfällige Beiträge in „Offene Beiträge“ gesucht und
selbst eine E-Mail oder einen Brief geschrieben – ohne festzuhalten, wer wann erinnert wurde. Manche Mitglieder haben keine
E-Mail-Adresse. Und manches Geld ist nicht mehr zu bekommen (Austritt ohne Zahlung, verstorben, Kleinbetrag); dafür gab es
nur „Streichen“, das aber für Fehler gedacht ist.

## Entscheidung

- **Wer ist dran** (Seite „Erinnerungen“ unter Beiträge, dazu „Das steht an“ im Cockpit): offene Beiträge mit offenem Rest,
  die seit mindestens „Erinnern nach“ Tagen fällig sind (Standard 14), deren letzte Erinnerung mindestens „Nächste Stufe
  nach“ Tage her ist (Standard 14), die noch nicht die letzte Stufe erreicht haben und **nicht in einer offenen Lastschrift**
  stecken (der Einzug kommt ja noch). Gelöschte oder anonymisierte Zahler sind nicht erreichbar und deshalb nie dran –
  ihre Beiträge lassen sich ausbuchen.
- **Je Zahler eine Nachricht** mit allen seinen überfälligen Beiträgen (bei Familien der Zahler). Jeder Beitrag steigt eine
  Stufe: 1 Zahlungserinnerung, 2 Mahnung, 3 letzte Mahnung; die Nachricht trägt die höchste. Danach erinnert das Programm
  nicht mehr – der Vorstand entscheidet (Gespräch, Ratenzahlung, Ausbuchen, rechtliche Schritte).
- **Text** in der Sie-Form, sachlich und freundlich: Beiträge mit Nummer, Bezeichnung, Fälligkeit und offenem Betrag, Summe,
  Frist (14 Tage), Konto des Vereins (IBAN aus den Lastschrift-Einstellungen, falls hinterlegt), Verwendungszweck =
  Beitragsnummern, „Schon gezahlt? Dann ist diese Nachricht gegenstandslos“ und das Angebot, gemeinsam eine Lösung zu finden.
- **Weg:** per E-Mail (nach dem Speichern über den normalen Versand) an Zahler mit Adresse. Ohne Adresse ein **Brief**: eine
  Druckansicht mit einer A4-Seite je Zahler (Anschrift aus den Stammdaten, derselbe Text; eine Mahngebühr steht dort noch
  ohne Nummer, ihr Beitrag entsteht erst beim Vermerken); erst „als verschickt vermerken“ zählt (Stufe, Verlauf). Es
  wird nichts automatisch verschickt – der Kassenwart klickt.
- **Mahngebühr** auf Wunsch (Einstellung, 0–1.000 €) ab Stufe 2: ein eigener Beitrag „Mahngebühr (Mahnung)“ (Kategorie
  „Sonstige Einnahmen“, Zahlweg Überweisung, fällig mit der Frist), der selbst nicht gemahnt wird. Eine Mahngebühr darf der
  Verein nur verlangen, wenn Satzung oder Beitragsordnung sie vorsehen – das Feld sagt das.
- **Verlauf** (`ChargeReminder`): je Beitrag und Nachricht Stufe, Weg, Frist, ggf. Mahngebühr, wer und wann – unveränderlich
  (Trigger), gelöscht nur mit dem Verein. Er steht auf der Seite des Beitrags; jede Nachricht steht im Änderungsprotokoll.
  Ein erinnerter Beitrag hält wie bisher „Beitragslauf rückgängig“ auf.
- **Ausbuchen** (Seite des Beitrags, Grund Pflicht): Der offene Rest eines offenen Beitrags gilt als nicht mehr zu bekommen –
  endgültig, nicht während einer offenen Lastschrift. Bereits Bezahltes bleibt. Keine Buchung: Das Kassenbuch zeichnet nur
  Zahlungen auf; nicht eingenommenes Geld ändert es nicht.
- Rechte wie bei den Beiträgen: sehen mit `finance:read`, verschicken, einstellen und ausbuchen mit `finance:manage`. Unter der
  Sperre „Beiträge“, damit zwei gleichzeitige Klicks nicht doppelt erinnern.

## Folgen

- Ein Zeitplan (z. B. jeden Montag automatisch) kann später dazukommen; bis dahin erinnert „Das steht an“.
- Briefe druckt und verschickt der Verein selbst; Porto und Druck werden nicht erfasst.
- Wird ein gemahnter Beitrag ausgebucht, bleibt eine berechnete Mahngebühr offen – sie lässt sich ebenso ausbuchen.
- Die E-Mail enthält Beitragsnummern, Beträge und die IBAN des Vereins, keine Bankdaten des Mitglieds.
