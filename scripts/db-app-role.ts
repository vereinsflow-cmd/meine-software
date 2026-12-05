/**
 * Richtet die eingeschränkte Datenbank-Rolle der Anwendung ein (anlegen bzw. Passwort und Rechte aktualisieren, wiederholbar).
 *
 *   DATABASE_URL=<Verbindung als Besitzer> POSTGRES_APP_PASSWORD=<Passwort der Rolle> npm run db:app-role
 *
 * Im Betrieb ruft der Compose-Dienst `migrate` das nach jeder Migration auf (docker-compose.prod.yml). Hintergrund:
 * scripts/lib/app-role.ts und docs/OPERATIONS.md, Abschnitt „Datenbank-Rollen“.
 */
import "dotenv/config";
import pg from "pg";
import { APP_ROLE, ensureAppRole } from "./lib/app-role";

async function main(): Promise<number> {
  const url = process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL;
  const password = process.env.POSTGRES_APP_PASSWORD;
  const role = process.env.POSTGRES_APP_USER || APP_ROLE;
  if (!url || !password) {
    console.error(
      "Aufruf: DATABASE_URL=<Besitzer-Verbindung> POSTGRES_APP_PASSWORD=<Passwort> npm run db:app-role",
    );
    return 2;
  }
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await ensureAppRole(client, { role, password });
  } finally {
    await client.end();
  }
  console.log(`Datenbank-Rolle „${role}“ ist eingerichtet (nur Lesen und Schreiben von Zeilen).`);
  return 0;
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  },
);
