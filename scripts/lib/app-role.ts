import type pg from "pg";

/**
 * Eingeschränkte Datenbank-Rolle für die laufende Anwendung (docs/OPERATIONS.md, „Datenbank-Rollen“).
 *
 * Migrationen laufen als Besitzer der Tabellen; die Anwendung selbst darf nur Zeilen lesen, anlegen, ändern und löschen.
 * Sie kann deshalb weder Tabellen ändern noch die Schutz-Trigger der Finanzen (Festschreibung, Aufbewahrung) abschalten
 * – auch nicht, wenn jemand eine Lücke in der Anwendung fände. Superuser ist sie ohnehin nicht.
 *
 * Wiederholbar: nach jeder Migration aufrufen (Compose-Dienst `migrate`), dann gelten die Rechte auch für neue Tabellen.
 * Die Tests im Browser (E2E, Produktions-Rauchtest) lassen ihren Server ebenfalls mit dieser Rolle laufen.
 */

export const APP_ROLE = "vereinsflow_app";

/** Name einer Rolle: Kleinbuchstaben, Ziffern, `_` – wird ohne Anführungszeichen in SQL gesetzt. */
const ROLE_NAME = /^[a-z_][a-z0-9_]{0,62}$/;

export interface AppRoleOptions {
  /** Vorgabe: `vereinsflow_app`. */
  role?: string;
  /** Passwort der Rolle (mindestens 16 Zeichen). */
  password: string;
}

/**
 * Legt die Rolle an (falls nötig), setzt ihr Passwort und vergibt die Rechte in der Datenbank, mit der `client` verbunden
 * ist. `client` muss als Besitzer der Tabellen (bzw. als Superuser) verbunden sein.
 */
export async function ensureAppRole(client: pg.Client, options: AppRoleOptions): Promise<void> {
  const role = options.role ?? APP_ROLE;
  if (!ROLE_NAME.test(role)) throw new Error(`Ungültiger Rollenname: "${role}"`);
  if (options.password.length < 16)
    throw new Error("Das Passwort der Anwendungsrolle muss mindestens 16 Zeichen lang sein.");

  const { rows } = await client.query<{ database: string; owner: string }>(
    "SELECT current_database() AS database, current_user AS owner",
  );
  const { database, owner } = rows[0]!;
  if (owner === role)
    throw new Error(
      "Die Rechte vergibt der Besitzer der Tabellen, nicht die Anwendungsrolle selbst.",
    );

  await retryWhenConcurrent(async () => {
    await client.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = '${role}') THEN
          CREATE ROLE ${role} LOGIN;
        END IF;
      END
      $$`);
    await client.query(
      `ALTER ROLE ${role} WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD ${client.escapeLiteral(options.password)}`,
    );
  });
  await client.query(`GRANT CONNECT ON DATABASE ${client.escapeIdentifier(database)} TO ${role}`);
  await client.query(`GRANT USAGE ON SCHEMA public TO ${role}`);
  await client.query(
    `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${role}`,
  );
  await client.query(`GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO ${role}`);
  // Die Liste der Migrationen gehört den Migrationen.
  await client.query(`
    DO $$
    BEGIN
      IF to_regclass('public."_prisma_migrations"') IS NOT NULL THEN
        REVOKE ALL ON TABLE public."_prisma_migrations" FROM ${role};
      END IF;
    END
    $$`);
  // Tabellen künftiger Migrationen (vom selben Besitzer angelegt) bekommen dieselben Rechte.
  await client.query(
    `ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${role}`,
  );
  await client.query(
    `ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO ${role}`,
  );
}

/**
 * Rollen gelten für den ganzen Datenbank-Server, nicht je Datenbank: Richten zwei Läufe sie gleichzeitig ein (z. B. zwei E2E-Läufe
 * mit eigenen Datenbanken auf demselben Server), meldet PostgreSQL „tuple concurrently updated“ bzw. „already exists“ – dann
 * einfach noch einmal.
 */
async function retryWhenConcurrent(run: () => Promise<void>): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await run();
      return;
    } catch (error) {
      const code = (error as { code?: string }).code;
      const message = error instanceof Error ? error.message : "";
      const concurrent =
        code === "42710" || code === "23505" || /concurrently updated/i.test(message);
      if (!concurrent || attempt >= 5) throw error;
      await new Promise((resolve) => setTimeout(resolve, 100 * attempt));
    }
  }
}

/** Verbindungsadresse für die Anwendungsrolle zu derselben Datenbank wie `ownerUrl`. */
export function appRoleUrl(ownerUrl: string, password: string, role: string = APP_ROLE): string {
  const url = new URL(ownerUrl);
  url.username = role;
  url.password = password;
  return url.toString();
}
