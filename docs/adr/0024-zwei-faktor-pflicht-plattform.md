# ADR-0024: Zwei-Faktor-Pflicht für Plattform-Administratoren, Konto-Seite ohne Verein

Status: gültig (Dezember 2026)

## Kontext

Plattform-Administratoren legen Vereine an, laden deren ersten Administrator ein und deaktivieren Vereine – das mächtigste Konto der
Anwendung. Der erste von ihnen entsteht auf dem Server (`npm run admin:create`) und gehört keinem Verein an. „Mein Profil“ liegt aber im
Vereinsbereich und setzt einen Verein voraus; ohne Verein leitete es auf die Systemadministration um. Ausgerechnet dieses Konto konnte
deshalb weder sein Passwort ändern noch die Zwei-Faktor-Anmeldung einrichten oder sehen, wo es angemeldet ist. Seit 05.12.2026 läuft ein
Testserver im Internet mit genau so einem Konto.

## Entscheidung

- **Konto-Seite in der Systemadministration:** „Mein Konto“ unter `/system/konto` (Routengruppe `(platform)`, Link in der Kopfzeile) mit
  Zwei-Faktor-Anmeldung, Passwort, angemeldeten Geräten und Name. Sie nutzt dieselben Abschnitte wie „Mein Profil“
  (`modules/profile/components/account-sections.tsx`) und dieselben Server Actions – die brauchen nur die Sitzung, keinen Verein.
- **Zwei-Faktor-Anmeldung ist für Plattform-Administratoren Pflicht** (Entscheidung von Ben, 05.12.2026; zur Wahl standen auch „freiwillig
  mit Hinweis“ und „freiwillig“). Zugang zur Systemadministration hat nur, wer Plattform-Administrator ist, nicht gesperrt oder gelöscht –
  und die Zwei-Faktor-Anmeldung eingeschaltet hat (`modules/platform/access.ts`).
- **Durchgesetzt auf dem Server, frisch aus der Datenbank** (`server/platform/access.ts`): Seiten der Systemadministration leiten ohne
  Zwei-Faktor auf „Mein Konto“ um (`requirePlatformAdminPage()`), Server Actions (`requirePlatformAdmin()`) und alle Fachfunktionen in
  `server/platform/clubs.ts` antworten mit `FORBIDDEN` – die Actions vor jeder Eingabeprüfung. Ausschalten wirkt sofort, auch in einer
  offenen Sitzung. Nur der Rahmen (Layout) und die Konto-Seite prüfen ohne `twoFactorGate` – sonst käme niemand zum Einrichten.
- **Konto statt Sitzung:** Geprüft wird, ob das Konto die Zwei-Faktor-Anmeldung eingeschaltet hat, nicht, ob die Sitzung mit Code
  begonnen hat. Das genügt: Eingeschaltet wird nur mit Passwort und Code, dabei enden alle anderen Sitzungen; jede neue Anmeldung verlangt
  den Code, ein Passwort-Reset meldet nicht an.
- **Nur die Systemadministration:** Im Vereinsbereich gelten für dasselbe Konto die Regeln des Vereins (dort ist die Zwei-Faktor-Anmeldung
  bisher freiwillig, siehe ROADMAP).

## Folgen

- Nach dem Update muss jeder Plattform-Administrator – auch auf dem Testserver – zuerst die Zwei-Faktor-Anmeldung einrichten; bis dahin
  sieht er nur „Mein Konto“. Lokal gilt das ebenso für den Demo-Superadministrator.
- Sind Handy und Wiederherstellungscodes weg, setzt nur der Betreiber zurück (`npm run admin:reset-2fa`, docs/OPERATIONS.md); danach führt
  die Anmeldung wieder auf „Mein Konto“ zum Neu-Einrichten. Ein Handywechsel geht über Ausschalten und neu Einrichten – dazwischen ist die
  Systemadministration zu.
- Jede neue Seite der Systemadministration ruft `requirePlatformAdminPage()` ohne Option auf, jede neue Fachfunktion prüft über
  `assertPlatformAccess` (in `clubs.ts` über `assertPlatformAdmin`).
- E2E-Tests der Systemadministration legen je Test einen eigenen Plattform-Administrator an und richten seine Zwei-Faktor-Anmeldung über
  die Oberfläche ein (`loginPlatformAdmin` in `tests/e2e/helpers.ts`); der Demo-Superadministrator bleibt unverändert.
