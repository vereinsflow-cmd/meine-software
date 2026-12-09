-- =============================================================================
-- Recht „Mitglieder exportieren“ (members:export) für die Standardrolle Abteilungsleiter – Reichweite eigene Abteilungen
-- (Entscheidung des Inhabers vom 06.12.2026, ADR-0028)
--
-- Neue Vereine bekommen das Recht über src/server/permissions/defaults.ts – hier deckungsgleich halten
-- (tests/integration/department-lead-export.test.ts vergleicht beide).
--
-- Nur die Systemrolle DEPARTMENT_LEAD ("isSystem" = true). Eigene Rollen ("custom:…") bleiben unangetastet – auch wenn sie
-- „Abteilungsleiter“ heißen. Hat die Rolle das Recht schon (zweiter Lauf oder schon anders vergeben), bleibt es, wie es ist:
-- ON CONFLICT DO NOTHING überschreibt keine vorhandene Reichweite. Mehrfach ausführbar.
-- =============================================================================

-- Katalog sicherstellen (Modul und Beschreibung wörtlich aus src/server/permissions/catalog.ts).
INSERT INTO "Permission" ("key", "module", "description") VALUES
  ('members:export', 'Mitglieder', 'Mitglieder exportieren')
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "RolePermission" ("clubId", "roleId", "permissionKey", "scope")
SELECT r."clubId", r."id", 'members:export', 'DEPARTMENT'::"PermissionScope"
FROM "Role" r
WHERE r."isSystem" AND r."key" = 'DEPARTMENT_LEAD'
ON CONFLICT ("roleId", "permissionKey") DO NOTHING;
