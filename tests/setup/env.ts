/**
 * Feste Test-Konfiguration. Tests lesen bewusst NICHT die `.env` des Entwicklers,
 * damit sie niemals versehentlich gegen die Entwicklungsdatenbank laufen.
 */
export function applyTestEnv(overrides: Record<string, string> = {}): void {
  const values: Record<string, string> = {
    NODE_ENV: "test",
    APP_URL: "http://localhost:3000",
    APP_SECRET: "test-secret-test-secret-test-secret-1234",
    CRON_SECRET: "test-cron-secret-1234",
    SESSION_IDLE_MINUTES: "60",
    SESSION_MAX_DAYS: "14",
    MAIL_TRANSPORT: "log",
    TRUST_PROXY: "false",
    STORAGE_DIR: "./.local/test-storage",
    MAX_UPLOAD_MB: "5",
    // Keine Anfragen ins Internet: Tests, die die Datenleck-Prüfung brauchen, melden eine Attrappe an
    // (registerBreachedPasswordLookup in src/server/auth/breached-passwords.ts).
    PASSWORD_BREACH_CHECK: "false",
    ...overrides,
  };
  for (const [key, value] of Object.entries(values)) {
    process.env[key] = value;
  }
}

/** Verbindung zur Datenbank-Instanz (Superuser), in der die Test-Datenbanken angelegt werden. */
export const ADMIN_DATABASE_URL =
  process.env.TEST_DATABASE_ADMIN_URL ??
  "postgresql://vereinsflow:vereinsflow@localhost:5432/postgres";

export function databaseUrlFor(database: string): string {
  const url = new URL(ADMIN_DATABASE_URL);
  url.pathname = `/${database}`;
  return url.toString();
}

/**
 * Passwort der eingeschränkten Datenbank-Rolle `vereinsflow_app` in Test-Datenbanken (scripts/lib/app-role.ts). Die Server der
 * Browser-Tests (E2E, Produktions-Rauchtest) arbeiten mit dieser Rolle wie im Betrieb – nur für Tests, nie für echte Daten.
 */
export const APP_ROLE_TEST_PASSWORD = "vereinsflow-app-nur-fuer-tests";
