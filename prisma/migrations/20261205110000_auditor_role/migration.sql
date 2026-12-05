-- =============================================================================
-- Standardrolle „Kassenprüfer“ (AUDITOR) für bestehende Vereine (ADR-0025)
--
-- Neue Vereine bekommen die Rolle über src/server/permissions/defaults.ts – die Rechteliste hier deckungsgleich halten
-- (tests/integration/auditor-role.test.ts vergleicht beide). Niemand bekommt die Rolle zugewiesen.
--
-- Mehrfach ausführbar: Die Rechte bekommt nur eine Rolle, die DIESE Anweisung gerade anlegt. Hat ein Verein die Rolle
-- schon (zweiter Lauf, oder ihre Rechte wurden inzwischen angepasst), bleibt sie unangetastet. Eigene Rollen
-- ("custom:…") sind nie betroffen – auch nicht, wenn eine davon schon „Kassenprüfer“ heißt.
-- =============================================================================

-- Die 16 Rechte zuerst im Katalog sicherstellen: Er wird sonst nur beim Anlegen eines Vereins abgeglichen.
-- Modul und Beschreibung wörtlich aus src/server/permissions/catalog.ts.
INSERT INTO "Permission" ("key", "module", "description") VALUES
  ('club:read', 'Verein', 'Vereinsdaten ansehen'),
  ('members:read', 'Mitglieder', 'Mitglieder ansehen (Stammdaten)'),
  ('members:read_contact', 'Mitglieder', 'Kontaktdaten ansehen (E-Mail, Telefon, Adresse)'),
  ('members:read_private', 'Mitglieder', 'Sensible Daten ansehen (Geburtsdatum, Notizen, Einwilligungen, Verlauf)'),
  ('departments:read', 'Abteilungen', 'Abteilungen ansehen'),
  ('events:read', 'Veranstaltungen', 'Veranstaltungen ansehen'),
  ('events:participate', 'Veranstaltungen', 'Zu- und Absagen für Veranstaltungen'),
  ('shifts:read', 'Helferplanung', 'Helferschichten ansehen'),
  ('shifts:signup', 'Helferplanung', 'Sich selbst in Schichten eintragen'),
  ('tasks:read', 'Aufgaben', 'Aufgaben ansehen'),
  ('tasks:update', 'Aufgaben', 'Status eigener Aufgaben ändern'),
  ('messages:read', 'Kommunikation', 'Nachrichten lesen'),
  ('messages:send', 'Kommunikation', 'Nachrichten versenden'),
  ('documents:read', 'Dokumente', 'Dokumente ansehen und herunterladen'),
  ('finance:read', 'Finanzen', 'Finanzen ansehen'),
  ('finance:export', 'Finanzen', 'Finanzdaten exportieren (Berichte, Steuerberater, Kassenprüfung)')
ON CONFLICT ("key") DO NOTHING;

-- "Role"."id" hat keinen Datenbank-Default (Prisma vergibt ihn), deshalb gen_random_uuid().
WITH created AS (
  INSERT INTO "Role" ("id", "clubId", "key", "name", "description", "isSystem", "createdAt", "updatedAt")
  SELECT gen_random_uuid()::text, c."id", 'AUDITOR', 'Kassenprüfer',
         'Prüft die Kasse: sieht alle Finanzen und exportiert sie für die Prüfung, ändert an den Finanzen aber nichts.',
         true, now(), now()
  FROM "Club" c
  ON CONFLICT ("clubId", "key") DO NOTHING
  RETURNING "id", "clubId"
)
INSERT INTO "RolePermission" ("clubId", "roleId", "permissionKey", "scope")
SELECT created."clubId", created."id", p.key, p.scope::"PermissionScope"
FROM created
CROSS JOIN (VALUES
  ('club:read', 'CLUB'), ('members:read', 'OWN'), ('members:read_contact', 'OWN'), ('members:read_private', 'OWN'),
  ('departments:read', 'CLUB'), ('events:read', 'CLUB'), ('events:participate', 'CLUB'), ('shifts:read', 'CLUB'),
  ('shifts:signup', 'CLUB'), ('tasks:read', 'OWN'), ('tasks:update', 'OWN'), ('messages:read', 'OWN'),
  ('messages:send', 'OWN'), ('documents:read', 'CLUB'), ('finance:read', 'CLUB'), ('finance:export', 'CLUB')
) AS p(key, scope)
ON CONFLICT ("roleId", "permissionKey") DO NOTHING;
