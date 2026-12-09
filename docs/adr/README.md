# Architekturentscheidungen (ADR)

Kurze Protokolle wichtiger Entscheidungen: **Was** wurde entschieden, **warum** und **was folgt daraus**. Sie erklären vor allem die
Abweichungen von den üblichen Standardlösungen. Eine Entscheidung wird nicht gelöscht, sondern durch eine neue ersetzt (Status „ersetzt durch …“).

| Nr.  | Entscheidung                                                                                                                           | Status |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| 0001 | [Eigene Authentifizierung statt Auth.js](0001-eigene-authentifizierung.md)                                                             | gültig |
| 0002 | [Mandantentrennung: Kontext, gefilterter Client, zusammengesetzte Fremdschlüssel](0002-mandantentrennung.md)                           | gültig |
| 0003 | [Zeit: UTC speichern, Berlin anzeigen, Kalendertage als Datum](0003-zeit-und-zeitzone.md)                                              | gültig |
| 0004 | [Rate-Limits, Sperren und Jobs in PostgreSQL – kein Redis, kein Worker](0004-postgres-statt-zusatzdienste.md)                          | gültig |
| 0005 | [Dateiablage im Dateisystem hinter geprüfter Route](0005-dateiablage.md)                                                               | gültig |
| 0006 | [Aufbewahrungsfristen und Anonymisierung statt hartem Löschen](0006-aufbewahrung-und-anonymisierung.md)                                | gültig |
| 0007 | [Versionen: Next.js 16, TypeScript 5.9, `proxy.ts`, CSP mit Nonce](0007-versionen-und-csp.md)                                          | gültig |
| 0008 | [UTF-8 überall (Windows-Falle bei der Datenbank)](0008-utf8-ueberall.md)                                                               | gültig |
| 0009 | [Vereinslogo: Rasterbild am Verein, geprüfte Route mit Mitgliedschaftsprüfung](0009-vereinslogo.md)                                    | gültig |
| 0010 | [Kassenbuch: Kopf und Zeilen, nur hinzufügen, Storno, Abschluss](0010-finanzen-kassenbuch.md)                                          | gültig |
| 0011 | [Mitgliedsbeiträge: Regeln mit Verlauf, tagesgenau und exakt gerechnet](0011-mitgliedsbeitraege.md)                                    | gültig |
| 0012 | [Beitragslauf: genau die Vorschau, kein Tag zweimal, rückgängig solange nichts bezahlt ist](0012-beitragslauf.md)                      | gültig |
| 0013 | [Spenden: Geldspende als Zeile im Kassenbuch, Sach- und Aufwandsspenden ohne Buchung, Status berechnet](0013-spenden.md)               | gültig |
| 0014 | [Zahlungen auf Beiträge: Einnahme im Kassenbuch, Zuordnung zu Beiträgen, Rest als Guthaben](0014-zahlungen.md)                         | gültig |
| 0015 | [Kontoauszug: einlesen ohne Doppelte, Vorschläge, ein Klick ins Kassenbuch](0015-kontoauszug.md)                                       | gültig |
| 0016 | [Lastschrift: Mandate, Einzug als SEPA-Datei, Rücklastschriften](0016-lastschrift.md)                                                  | gültig |
| 0017 | [Erinnerungen und Mahnungen: je Zahler eine Nachricht, drei Stufen, Ausbuchen](0017-erinnerungen.md)                                   | gültig |
| 0018 | [Zuwendungsbestätigungen: amtliche Muster, unveränderliches Doppel, Sammelbestätigung, Storno](0018-zuwendungsbestaetigungen.md)       | gültig |
| 0019 | [Berichte und Export: Kassenbericht aus den Buchungen, Buchungsjournal als CSV](0019-berichte-export.md)                               | gültig |
| 0020 | [Töpfe: Plan je Abteilung und Veranstaltung, verbraucht durch die Buchungen](0020-toepfe.md)                                           | gültig |
| 0021 | [„Mein Beitrag“: jedes Mitglied sieht seine eigenen Beiträge, ohne Finanzrecht](0021-mein-beitrag.md)                                  | gültig |
| 0022 | [Aufbewahrung der Finanzen: nach Ablauf der Frist bereinigen statt löschen](0022-aufbewahrung.md)                                      | gültig |
| 0023 | [Betrieb: Virenscan lehnt im Zweifel ab, Anwendung ohne Tabellenrechte, Proxy und Sicherung auf dem Server](0023-betrieb-startklar.md) | gültig |
| 0024 | [Zwei-Faktor-Pflicht für Plattform-Administratoren, Konto-Seite ohne Verein](0024-zwei-faktor-pflicht-plattform.md)                    | gültig |
| 0025 | [DATEV-Export und Standardrolle „Kassenprüfer“](0025-datev-export-kassenpruefer.md)                                                    | gültig |
| 0026 | [GiroCode, Austritt in der App, Listen und Adressetiketten](0026-girocode-austritt-listen.md)                                          | gültig |
| 0027 | [Papierkorb, Ämter mit Amtszeit, Nachricht melden und Nutzungsregeln](0027-papierkorb-aemter-melden.md)                                | gültig |
| 0028 | [Geschlecht, eigene Mitgliederfelder und Bestandsmeldung](0028-eigene-felder-bestandsmeldung.md)                                       | gültig |
| 0029 | [Mehrere Mitglieder auf einmal bearbeiten; eigene Daten mit Freigabe](0029-sammelbearbeitung-selbstpflege.md)                          | gültig |
| 0030 | [Vollständiger Beitrittsantrag](0030-vollstaendiger-beitrittsantrag.md)                                                                | gültig |
| 0031 | [Rundschreiben auch an Mitglieder ohne Konto](0031-rundschreiben-ohne-konto.md)                                                        | gültig |
| 0032 | [Umfragen und Terminfindung](0032-umfragen-terminfindung.md)                                                                           | gültig |

Vorlage für neue Einträge: Titel, Status, Kontext, Entscheidung, Folgen (Vor- und Nachteile, was nun zu beachten ist).
