import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { APP_ROLE, appRoleUrl, ensureAppRole } from "../../scripts/lib/app-role";
import { APP_ROLE_TEST_PASSWORD } from "../setup/env";

/**
 * Eingeschränkte Datenbank-Rolle der Anwendung (scripts/lib/app-role.ts, docs/OPERATIONS.md „Datenbank-Rollen“): Sie liest und
 * schreibt Zeilen, kann aber weder Tabellen ändern noch die Schutz-Trigger (Festschreibung, unveränderliches Protokoll) umgehen.
 * Die CI prüft dasselbe zusätzlich im echten Compose-Aufbau.
 */

const ownerUrl = process.env.DATABASE_URL!;
let owner: pg.Client;
let app: pg.Client;

beforeAll(async () => {
  owner = new pg.Client({ connectionString: ownerUrl });
  await owner.connect();
  await ensureAppRole(owner, { password: APP_ROLE_TEST_PASSWORD });
  app = new pg.Client({ connectionString: appRoleUrl(ownerUrl, APP_ROLE_TEST_PASSWORD) });
  await app.connect();
});

afterAll(async () => {
  await app?.end();
  await owner?.end();
});

describe("Datenbank-Rolle der Anwendung", () => {
  it("meldet sich mit ihrem Passwort an und liest Zeilen", async () => {
    const { rows } = await app.query<{ role: string; clubs: number }>(
      'SELECT current_user AS role, count(*)::int AS clubs FROM "Club"',
    );
    expect(rows[0]).toEqual({ role: APP_ROLE, clubs: expect.any(Number) });
  });

  it.each([
    ['ALTER TABLE "AuditLog" DISABLE TRIGGER ALL', "Schutz-Trigger abschalten"],
    ['TRUNCATE "AuditLog"', "Protokoll leeren (TRUNCATE umgeht DELETE-Trigger)"],
    ['DROP TABLE "AuditLog"', "Tabelle löschen"],
    ['ALTER TABLE "Club" ADD COLUMN versuch int', "Tabelle ändern"],
    ["CREATE TABLE versuch (id int)", "eigene Tabelle anlegen"],
    ["SET session_replication_role = replica", "alle Trigger der Sitzung abschalten"],
  ])("verweigert: %s (%s)", async (sql) => {
    await expect(app.query(sql)).rejects.toMatchObject({ code: "42501" });
  });

  it("bekommt die Rechte auch an Tabellen späterer Migrationen", async () => {
    await owner.query("CREATE TABLE spaetere_migration (id int)");
    await app.query("INSERT INTO spaetere_migration VALUES (1)");
    await app.query("UPDATE spaetere_migration SET id = 2");
    const { rows } = await app.query<{ id: number }>("SELECT id FROM spaetere_migration");
    expect(rows).toEqual([{ id: 2 }]);
    await app.query("DELETE FROM spaetere_migration");
  });

  it("lässt sich wiederholt einrichten, aber nicht von der Rolle selbst", async () => {
    await ensureAppRole(owner, { password: APP_ROLE_TEST_PASSWORD });
    await expect(ensureAppRole(app, { password: APP_ROLE_TEST_PASSWORD })).rejects.toThrow(
      /Besitzer der Tabellen/,
    );
    await expect(ensureAppRole(owner, { password: "zu-kurz" })).rejects.toThrow(/16 Zeichen/);
    await expect(
      ensureAppRole(owner, { role: "app; DROP", password: APP_ROLE_TEST_PASSWORD }),
    ).rejects.toThrow(/Ungültiger Rollenname/);
  });
});
