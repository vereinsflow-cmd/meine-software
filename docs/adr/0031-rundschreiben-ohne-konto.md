# ADR-0031: Rundschreiben auch an Mitglieder ohne Konto

Status: gültig (Dezember 2026)

## Kontext

Nachrichten erreichten nur Mitglieder mit aktivem Benutzerkonto; alle anderen zählten als „nicht erreicht“. In vielen
Vereinen haben gerade ältere Mitglieder kein Konto. Der Vorstand schrieb deshalb Einladungen und Rundschreiben doppelt –
einmal in der App, einmal per E-Mail-Programm oder Brief.

## Entscheidung

- **Je Nachricht zwei Schalter** (`Message.offlineEmail`, `Message.offlineLetters`), beim Verfassen unter „Mitglieder ohne
  Konto“ mit Vorschau „12 per E-Mail, 5 per Brief“; bei neuen Nachrichten **standardmäßig an**. Nur wer als Verein bzw.
  Leitung schreibt (wie Ankündigung und E-Mail), nie aus dem Chat. Rechte: `messages:send` wie bisher, kein neues Recht.
- **Einteilung beim Versand** (`src/lib/message-offline.ts`, Momentaufnahme je Empfänger in `MessageRecipient.channel`):
  Mitglieder mit aktivem Konto `APP`; ohne Konto `EMAIL` (E-Mail vorhanden und nicht abbestellt, Schalter an) vor `LETTER`
  (vollständige Anschrift, Schalter an); weder E-Mail noch Anschrift `UNREACHABLE`; erreichbar, aber Weg abgeschaltet
  `SKIPPED`. Sind beide Schalter aus, bleibt alles wie vorher (keine Zeilen für Mitglieder ohne Konto).
- **E-Mail über die Mail-Warteschlange**: Der Job „mail“ (`sendPendingCircularEmails`) versendet gedrosselt (höchstens 200
  je Lauf) und wiederholt Fehlschläge bis sechs Stunden nach dem Senden. Unmittelbar vor dem Versand prüft er erneut
  (zurückgerufen, Verein aktiv, abbestellt, Adresse vorhanden). Absendername „<Verein> über VereinsFlow“ mit der Adresse
  aus `MAIL_FROM`, Antwortadresse = `Club.contactEmail` (falls gesetzt). Inhalt = Betreff und Text, Fußzeile mit dem Grund
  und dem Abmeldelink (auch als Kopf `List-Unsubscribe`). **Kein Tracking:** keine Zählpixel, keine umgeschriebenen Links;
  „zugestellt“ heißt nur „an den Mailserver übergeben“. Nachrichten haben heute keine Anhänge; kämen welche hinzu, gingen
  sie nicht per Mail mit.
- **Abmelden**: je Mail ein zufälliges Token (256 Bit), gespeichert nur als SHA-256 an der Empfängerzeile
  (`unsubscribeTokenHash`). Die Seite `/rundschreiben/abmelden/<token>` ist ohne Anmeldung erreichbar und verlangt einen
  Knopfdruck (Virenscanner, die Links vorab öffnen, bestellen so nichts ab). Sie setzt `Member.circularEmailOptOutAt`
  (protokolliert als `member.circular_email_opt_out`). Abgemeldete bekommen künftig einen Brief. Die Verwaltung sieht und
  ändert die Einstellung am Mitglied (`members:update` mit Kontaktrecht, `member.circular_email_changed`).
- **Brief**: `/nachrichten/<id>/briefe` – je Empfänger eine A4-Seite nach DIN 5008 Form B (Briefkopf mit Vereinsname, Logo
  und Anschrift, Rücksendeangabe, Anschriftfeld für Fensterumschläge, Informationsblock mit Datum, Betreff, Text; Falz- und
  Lochmarken). `/nachrichten/<id>/etiketten` nutzt die Etiketten-Komponente aus ADR-0026. Beides zeigt die **heutige**
  Anschrift, braucht zusätzlich das Recht für Kontaktlisten und wird protokolliert (`message.letters_printed`).
- **Zustellübersicht** `/nachrichten/<id>/zustellung` (aus dem Menü der eigenen Blase im Chat): in der App (gelesen), per
  E-Mail (zugestellt, in Warteschlange, fehlgeschlagen, nicht gesendet), per Brief, nicht erreichbar mit Namen.
- **Datenschutz**: Die Auskunft (Art. 15) enthält `rundschreibenPerEmailAbbestelltAm` und – sobald die Person ein Konto hat –
  auch Rundschreiben, die sie vorher per E-Mail oder Brief bekam (mit Weg). Die Anonymisierung leert die Abmeldung und
  entwertet die Abmeldelinks. Eine Rechtsgrundlage wird hier bewusst nicht festgelegt; sie ist im Einzelfall zu prüfen
  (siehe `docs/PRIVACY.md`).

## Folgen

- Ein Versand erreicht alle Mitglieder einer Zielgruppe; der Vorstand sieht auf einen Blick, wer noch Post braucht.
- `MessageRecipient` hat jetzt Zeilen ohne Konto (`userId` leer). Lesestatistik und Posteingang zählen nur `APP`
  (Prüfregel: nur `APP` hat ein Konto; E-Mail-Stand und Abmeldelink nur bei `EMAIL`).
- Briefe werden nicht als „verschickt“ vermerkt; das Drucken und Kuvertieren bleibt beim Verein.
- Längere Texte laufen auf eine zweite Seite ohne Briefkopf; Maße des Anschriftfelds bitte mit einem Probedruck prüfen.
